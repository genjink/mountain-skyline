/**
 * atmosphere.js
 * 大気屈折（大気差）、扁平化、大気分散、気温逆転層（蜃気楼・だるま太陽・段々太陽）、
 * 大気減光・赤化、空のトワイライト色彩モデル。
 */

window.Atmosphere = (() => {
  const DEG2RAD = Math.PI / 180;

  /**
   * 標高 (m) から国際標準大気 (ISA) の気圧 (hPa) を推定
   */
  function pressureFromElevation(elevM) {
    const h = Math.max(-500, Math.min(11000, elevM || 0));
    return 1013.25 * Math.pow(1 - 2.25577e-5 * h, 5.25588);
  }

  /**
   * 気温・気圧による屈折スケーリング係数（基準: 1010 hPa, 10°C）
   */
  function ptFactor(pressureHpa, tempC) {
    const p = Number.isFinite(pressureHpa) ? pressureHpa : 1010;
    const t = Number.isFinite(tempC) ? tempC : 10;
    return (p / 1010) * (283 / (273.15 + t));
  }

  /**
   * Bennett (1982) による標準大気差: 見かけ高度 hAppDeg [deg] -> 屈折量 R [deg]
   * h_true = h_app - R
   * 低高度 (-2°以下) でも発散しないよう滑らかに処理
   */
  function bennettRefractionDeg(hAppDeg, pressureHpa = 1010, tempC = 10) {
    const scale = ptFactor(pressureHpa, tempC);
    if (hAppDeg >= 89.95) return 0;

    let R0Arcmin;
    if (hAppDeg >= -1.2) {
      const argDeg = hAppDeg + 7.31 / (hAppDeg + 4.4);
      R0Arcmin = 1.0 / Math.tan(argDeg * DEG2RAD);
      // 90°での微小オフセット補正
      R0Arcmin -= 0.0019279;
    } else {
      // -1.2°未満は接線勾配を保ちつつ滑らかに飽和（物理的に地平線下での発散を防止）
      const hRef = -1.2;
      const argRef = hRef + 7.31 / (hRef + 4.4);
      const rRef = 1.0 / Math.tan(argRef * DEG2RAD) - 0.0019279;
      const dh = hAppDeg - hRef; // 負の値
      R0Arcmin = rRef + Math.max(-15, -8.5 * Math.tanh(-dh * 0.7));
    }

    return Math.max(0, (R0Arcmin * scale) / 60);
  }

  /**
   * Sæmundsson (1986) による標準大気差: 真高度 hTrueDeg [deg] -> 屈折量 R [deg]
   * h_app = h_true + R
   */
  function saemundssonRefractionDeg(hTrueDeg, pressureHpa = 1010, tempC = 10) {
    const scale = ptFactor(pressureHpa, tempC);
    if (hTrueDeg >= 89.95) return 0;

    let R0Arcmin;
    if (hTrueDeg >= -1.8) {
      const argDeg = hTrueDeg + 10.3 / (hTrueDeg + 5.11);
      R0Arcmin = 1.02 / Math.tan(argDeg * DEG2RAD);
      R0Arcmin -= 0.0019279;
    } else {
      const hRef = -1.8;
      const argRef = hRef + 10.3 / (hRef + 5.11);
      const rRef = 1.02 / Math.tan(argRef * DEG2RAD) - 0.0019279;
      const dh = hTrueDeg - hRef; // 負
      R0Arcmin = rRef * Math.exp(dh * 0.18);
    }

    return Math.max(0, (R0Arcmin * scale) / 60);
  }

  /**
   * 波長チャンネルに応じた分散係数 (Cauchy / Ciddor 近似)
   * channel: 'R' (~650nm), 'G' (~550nm), 'B' (~450nm)
   * dispersionBoost: 1.0 が物理標準、ユーザーが分かりやすく観察するため最大 4.0 倍まで可変
   */
  function dispersionMultiplier(channel, dispersionBoost = 1.0) {
    // 550nm に対する屈折率 (n-1) の相対差: R ≈ -0.0072, B ≈ +0.0115
    const boost = Number.isFinite(dispersionBoost) ? dispersionBoost : 1.0;
    if (channel === 'R') return 1.0 - 0.0078 * boost;
    if (channel === 'B') return 1.0 + 0.0122 * boost;
    return 1.0;
  }

  /**
   * 見かけ高度 hAppDeg [deg] の視線が宇宙空間で向く「真の高度 hTrueDeg [deg]」を計算する逆写像。
   * 大気モード（標準 / 下位蜃気楼=だるま太陽 / 上位蜃気楼=段々・くびれ太陽 / 強逆転層）と
   * 波長ごとの大気分散をすべて統合。
   *
   * @param {number} hAppDeg 見かけ高度 [deg]
   * @param {object} params { enabled, pressureHpa, tempC, mirageMode, mirageStrength, mirageBaseAltDeg, dispersionBoost }
   * @param {'R'|'G'|'B'} channel
   */
  function apparentToTrueAltitude(hAppDeg, params, channel = 'G') {
    if (!params || !params.enabled) {
      return hAppDeg;
    }

    const dispMult = dispersionMultiplier(channel, params.dispersionBoost ?? 1.0);
    const stdRef = bennettRefractionDeg(hAppDeg, params.pressureHpa, params.tempC) * dispMult;
    let hTrue = hAppDeg - stdRef;

    const mode = params.mirageMode || 'standard';
    const strength = Math.max(0, Math.min(2.0, params.mirageStrength ?? 1.0));
    if (mode === 'standard' || strength <= 0.001) {
      return hTrue;
    }

    // 逆転層の基準高度（通常は手前の稜線・水平線付近）
    const hBase = Number.isFinite(params.mirageBaseAltDeg) ? params.mirageBaseAltDeg : 0.0;
    const dh = hAppDeg - hBase;

    if (mode === 'inferior') {
      // 下位蜃気楼（暖かい海面/地表の上に冷気 → だるま太陽 / Omega Sun）
      // 基準高度付近で光線が上向きに折り返すため、hTrue(hApp) が非単調（極小を持つ）になる
      // dh が 0 〜 0.25° の狭い層で強い負の屈折異常（上に曲げ返される -> より高い真高度を見る）
      const sigma = 0.095;
      const peak = 0.165 * strength * dispMult;
      // 低高度の薄い加熱層: dh=0 付近で真高度が引き上げられる -> 反転像が下にくっつく
      const anomaly = peak * Math.exp(-Math.pow((dh - 0.04) / sigma, 2));
      hTrue += anomaly;
    } else if (mode === 'superior') {
      // 上位蜃気楼（気温逆転層ダクト → 段々太陽・くびれ・壺型・Mock Mirage）
      // 複数の薄い気温逆転層が階段状・波状の屈折率勾配を作る
      const duct1 = 0.055 * strength * dispMult * Math.sin((dh - 0.18) * 19.0) * Math.exp(-Math.pow((dh - 0.22) / 0.24, 2));
      const duct2 = 0.048 * strength * dispMult * Math.tanh((dh - 0.28) / 0.045) * Math.exp(-Math.pow((dh - 0.28) / 0.35, 2));
      hTrue -= (duct1 + duct2 * 0.65);
    } else if (mode === 'duct') {
      // 強い放射冷却・多層ダクト（四角い太陽・スライス・緑閃光が出やすい極端な屈折）
      const step1 = 0.062 * strength * dispMult * Math.tanh((dh - 0.14) / 0.025);
      const step2 = -0.052 * strength * dispMult * Math.tanh((dh - 0.30) / 0.028);
      const wave = 0.036 * strength * dispMult * Math.sin(dh * 32.0) * Math.exp(-Math.pow((dh - 0.25) / 0.28, 2));
      const env = Math.exp(-Math.pow((dh - 0.22) / 0.55, 2));
      hTrue -= (step1 + step2 + wave) * env;
    }

    return hTrue;
  }

  /**
   * 真高度 hTrueDeg [deg] -> 見かけ高度 hAppDeg [deg]
   * bennettRefractionDeg の厳密な逆関数をニュートン法で解き、
   * パノラマ(順写像)と望遠ビュー(逆写像)の大気差位置を全高度で完全一致させる。
   */
  function trueToApparentAltitude(hTrueDeg, params) {
    if (!params || !params.enabled) {
      return hTrueDeg;
    }
    const p = params.pressureHpa;
    const t = params.tempC;
    let hApp = hTrueDeg + saemundssonRefractionDeg(hTrueDeg, p, t);
    const eps = 0.001;
    for (let i = 0; i < 6; i++) {
      const f0 = (hApp - bennettRefractionDeg(hApp, p, t)) - hTrueDeg;
      if (Math.abs(f0) < 1e-7) break;
      const f1 = ((hApp + eps) - bennettRefractionDeg(hApp + eps, p, t)) - hTrueDeg;
      let df = (f1 - f0) / eps;
      if (!Number.isFinite(df) || Math.abs(df) < 0.05) df = 0.5;
      hApp -= f0 / df;
    }
    return hApp;
  }

  /**
   * 天体の大気歪みメトリクスを算出（扁平率・屈折角・上下屈折差・大気分散・エアマス）
   */
  function computeDistortionMetrics(hTrueCenterDeg, angularDiamDeg, params) {
    const rRadius = (angularDiamDeg || 0.53) / 2;
    const hTrueTop = hTrueCenterDeg + rRadius;
    const hTrueBot = hTrueCenterDeg - rRadius;

    if (!params || !params.enabled) {
      return {
        refractionCenterArcmin: 0,
        refractionTopArcmin: 0,
        refractionBotArcmin: 0,
        apparentCenterDeg: hTrueCenterDeg,
        apparentVertDiamDeg: angularDiamDeg,
        flatteningPercent: 0,
        dispersionArcsec: 0,
        airmass: computeAirmass(hTrueCenterDeg),
      };
    }

    const hAppCenter = trueToApparentAltitude(hTrueCenterDeg, params);
    const hAppTop = trueToApparentAltitude(hTrueTop, params);
    const hAppBot = trueToApparentAltitude(hTrueBot, params);
    const rCenter = hAppCenter - hTrueCenterDeg;
    const rTop = hAppTop - hTrueTop;
    const rBot = hAppBot - hTrueBot;
    const appVertDiam = Math.max(0.01, hAppTop - hAppBot);
    const flattening = Math.max(0, (1 - appVertDiam / Math.max(0.0001, angularDiamDeg)) * 100);

    // 青(450nm)と赤(650nm)の屈折角差 [arcsec]
    const dispFrac = dispersionMultiplier('B', params.dispersionBoost ?? 1.0) -
                     dispersionMultiplier('R', params.dispersionBoost ?? 1.0);
    const dispersionArcsec = rCenter * 3600 * dispFrac;

    return {
      refractionCenterArcmin: rCenter * 60,
      refractionTopArcmin: rTop * 60,
      refractionBotArcmin: rBot * 60,
      apparentCenterDeg: hAppCenter,
      apparentVertDiamDeg: appVertDiam,
      flatteningPercent: flattening,
      dispersionArcsec,
      airmass: computeAirmass(hAppCenter),
    };
  }

  /**
   * Kasten & Young (1989) のエアマス計算（地平線付近で約38）
   */
  function computeAirmass(hAppDeg) {
    const h = Math.max(-1.0, hAppDeg);
    const denom = Math.sin(Math.max(0.0, h) * DEG2RAD) + 0.50572 * Math.pow(h + 6.07995, -1.6364);
    if (!Number.isFinite(denom) || denom <= 0.02) return 38.0;
    return Math.min(40.0, 1.0 / denom);
  }

  /**
   * エアマスに基づく大気透過率（RGB別：Rayleigh散乱 + エアロゾル減光）
   * 太陽・月が地平線付近で赤〜橙色になる現象を物理的に再現
   */
  function computeExtinctionRGB(hAppDeg, params) {
    if (!params || !params.enabled) {
      return { r: 1, g: 1, b: 1, airmass: 1 };
    }
    const am = computeAirmass(hAppDeg);
    const pScale = (params.pressureHpa || 1013) / 1013.25;
    const m = am * pScale;

    // 光学的厚さ τ(λ) — Rayleigh (λ^-4) + 軽いエアロゾル
    const tauR = 0.055;
    const tauG = 0.115;
    const tauB = 0.245;

    // 見た目の露出ダイナミックレンジ補正のため、やや圧縮したガンマを適用
    const r = Math.exp(-tauR * Math.pow(m, 0.72));
    const g = Math.exp(-tauG * Math.pow(m, 0.75));
    const b = Math.exp(-tauB * Math.pow(m, 0.78));

    // 色相のバランスを維持しつつ、極低高度でも真っ黒にならず深紅に輝くよう正規化ブレンド
    const maxC = Math.max(r, 0.001);
    const brightness = Math.pow(maxC, 0.45);
    return {
      r: Math.min(1, (r / maxC) * brightness),
      g: Math.min(1, (g / maxC) * brightness),
      b: Math.min(1, (b / maxC) * brightness),
      rawR: r,
      rawG: g,
      rawB: b,
      airmass: am,
    };
  }

  /**
   * 地形レイマーチング用の大気屈折係数 k
   * 標準大気 k ≈ 0.13〜0.17。逆転層がある場合は k が大きくなり、遠くの山が浮き上がる。
   */
  function terrainRefractionK(params) {
    if (!params || !params.enabled) return 0.0;
    const p = params.pressureHpa || 1013;
    const tk = (params.tempC ?? 10) + 273.15;
    // 標準気温減率 dT/dz = -0.0065 K/m
    let dTdz = -0.0065;
    const s = params.mirageStrength ?? 1.0;
    if (params.mirageMode === 'inferior') {
      dTdz = -0.015 * s; // 強い逓減（地表加熱）-> 遠景は沈み込む
    } else if (params.mirageMode === 'superior') {
      dTdz = 0.018 * s; // 逆転層 -> 遠景が浮き上がる
    } else if (params.mirageMode === 'duct') {
      dTdz = 0.032 * s; // 強い逆転ダクト
    }
    const k = 503 * (p / (tk * tk)) * (0.0343 + dTdz);
    return Math.max(-0.5, Math.min(0.85, k));
  }

  /**
   * 太陽高度に応じた空の色彩パレット（天頂・中空・地平線・太陽方向グロー）
   */
  function getSkyPalette(sunAltDeg) {
    // 複数の太陽高度キーフレームを線形補間
    const stops = [
      { alt: -18, zenith: [5, 9, 20], mid: [10, 17, 36], horizon: [18, 28, 52], glow: [22, 34, 62], starAlpha: 1.0 },
      { alt: -12, zenith: [8, 14, 34], mid: [18, 28, 58], horizon: [38, 46, 78], glow: [75, 58, 86], starAlpha: 0.85 },
      { alt: -6,  zenith: [16, 28, 66], mid: [44, 58, 104], horizon: [148, 92, 88], glow: [232, 118, 68], starAlpha: 0.35 },
      { alt: -1.5,zenith: [26, 52, 112], mid: [78, 102, 152], horizon: [232, 134, 78], glow: [255, 168, 82], starAlpha: 0.05 },
      { alt: 2,   zenith: [32, 78, 148], mid: [98, 142, 194], horizon: [248, 182, 118], glow: [255, 206, 130], starAlpha: 0.0 },
      { alt: 8,   zenith: [28, 92, 176], mid: [94, 154, 218], horizon: [198, 216, 236], glow: [255, 232, 186], starAlpha: 0.0 },
      { alt: 25,  zenith: [22, 86, 178], mid: [82, 152, 224], horizon: [182, 214, 240], glow: [255, 248, 226], starAlpha: 0.0 },
      { alt: 90,  zenith: [18, 76, 168], mid: [74, 146, 222], horizon: [176, 212, 240], glow: [255, 252, 240], starAlpha: 0.0 },
    ];

    const lerp = (a, b, t) => a + (b - a) * t;
    const lerpRGB = (c1, c2, t) => [
      Math.round(lerp(c1[0], c2[0], t)),
      Math.round(lerp(c1[1], c2[1], t)),
      Math.round(lerp(c1[2], c2[2], t)),
    ];

    if (sunAltDeg <= stops[0].alt) return stops[0];
    if (sunAltDeg >= stops[stops.length - 1].alt) return stops[stops.length - 1];

    for (let i = 0; i < stops.length - 1; i++) {
      const s0 = stops[i];
      const s1 = stops[i + 1];
      if (sunAltDeg >= s0.alt && sunAltDeg <= s1.alt) {
        const t = (sunAltDeg - s0.alt) / (s1.alt - s0.alt);
        return {
          zenith: lerpRGB(s0.zenith, s1.zenith, t),
          mid: lerpRGB(s0.mid, s1.mid, t),
          horizon: lerpRGB(s0.horizon, s1.horizon, t),
          glow: lerpRGB(s0.glow, s1.glow, t),
          starAlpha: lerp(s0.starAlpha, s1.starAlpha, t),
        };
      }
    }
    return stops[0];
  }

  return {
    pressureFromElevation,
    ptFactor,
    bennettRefractionDeg,
    saemundssonRefractionDeg,
    dispersionMultiplier,
    apparentToTrueAltitude,
    trueToApparentAltitude,
    computeDistortionMetrics,
    computeAirmass,
    computeExtinctionRGB,
    terrainRefractionK,
    getSkyPalette,
  };
})();
