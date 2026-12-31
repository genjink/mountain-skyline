/**
 * astronomy_calc.js
 * astronomy-engine を用いた太陽・月・惑星の高精度位置計算、
 * 月の満ち欠け・3D照射ベクトル・月齢計算、および山の稜線を考慮した真の出没時刻ソルバー。
 */

window.Celestial = (() => {
  const DEG2RAD = Math.PI / 180;
  const RAD2DEG = 180 / Math.PI;
  const AU_KM = 149597870.7;

  const BODIES = [
    { id: 'Sun',     name: '太陽',   symbol: '☀', color: '#ffd479', radiusKm: 696340,  isMajor: true },
    { id: 'Moon',    name: '月',     symbol: '☾', color: '#e8edf7', radiusKm: 1737.4,  isMajor: true },
    { id: 'Mercury', name: '水星',   symbol: '☿', color: '#c4b8a8', radiusKm: 2439.7,  isMajor: false },
    { id: 'Venus',   name: '金星',   symbol: '♀', color: '#fff3d1', radiusKm: 6051.8,  isMajor: true },
    { id: 'Mars',    name: '火星',   symbol: '♂', color: '#ff8a61', radiusKm: 3389.5,  isMajor: true },
    { id: 'Jupiter', name: '木星',   symbol: '♃', color: '#f3d4a0', radiusKm: 71492,   isMajor: true },
    { id: 'Saturn',  name: '土星',   symbol: '♄', color: '#e6cf98', radiusKm: 60268,   isMajor: true },
  ];

  // 追加選択可能な星団・星雲・銀河・主要恒星プリセット（J2000赤経[h]・赤緯[deg]）
  const EXTRA_TARGETS = [
    // 星団・星雲・銀河
    { id: 'M45',      group: '星団・星雲・銀河', name: 'M45 プレアデス星団（すばる）', symbol: '✨', color: '#93c5fd', kind: 'cluster',  raHours: 3.7914,  decDeg:  24.1167, mag: 1.6, diamDeg: 1.6 },
    { id: 'M42',      group: '星団・星雲・銀河', name: 'M42 オリオン大星雲',          symbol: '☁', color: '#f9a8d4', kind: 'nebula',   raHours: 5.5881,  decDeg:  -5.3911, mag: 4.0, diamDeg: 1.0 },
    { id: 'M31',      group: '星団・星雲・銀河', name: 'M31 アンドロメダ銀河',        symbol: '🌀', color: '#fde68a', kind: 'galaxy',   raHours: 0.7122,  decDeg:  41.2689, mag: 3.4, diamDeg: 2.6 },
    { id: 'SgrA',     group: '星団・星雲・銀河', name: '天の川 銀河中心（いて座）',    symbol: '🌌', color: '#fcd34d', kind: 'galaxy',   raHours: 17.7611, decDeg: -29.0078, mag: 2.0, diamDeg: 2.2 },
    { id: 'M44',      group: '星団・星雲・銀河', name: 'M44 プレセペ星団',            symbol: '✨', color: '#bfdbfe', kind: 'cluster',  raHours: 8.6733,  decDeg:  19.6667, mag: 3.1, diamDeg: 1.4 },
    { id: 'NGC869',   group: '星団・星雲・銀河', name: 'ペルセウス座二重星団',        symbol: '✨', color: '#bae6fd', kind: 'cluster',  raHours: 2.3333,  decDeg:  57.1333, mag: 3.7, diamDeg: 0.9 },
    { id: 'M7',       group: '星団・星雲・銀河', name: 'M7 トレミー星団',             symbol: '✨', color: '#cbd5e1', kind: 'cluster',  raHours: 17.8975, decDeg: -34.7933, mag: 3.3, diamDeg: 1.2 },
    { id: 'M13',      group: '星団・星雲・銀河', name: 'M13 ヘルクレス座球状星団',    symbol: '✺', color: '#fef08a', kind: 'globular', raHours: 16.6949, decDeg:  36.4613, mag: 5.8, diamDeg: 0.35 },
    { id: 'OmegaCen', group: '星団・星雲・銀河', name: 'オメガ星団 (NGC 5139)',       symbol: '✺', color: '#fde68a', kind: 'globular', raHours: 13.4464, decDeg: -47.4795, mag: 3.7, diamDeg: 0.6 },
    { id: 'M8',       group: '星団・星雲・銀河', name: 'M8 干潟星雲',                 symbol: '☁', color: '#fda4af', kind: 'nebula',   raHours: 18.0608, decDeg: -24.3833, mag: 6.0, diamDeg: 1.0 },
    { id: 'M1',       group: '星団・星雲・銀河', name: 'M1 かに星雲',                 symbol: '☁', color: '#a5f3fc', kind: 'nebula',   raHours: 5.5755,  decDeg:  22.0145, mag: 8.4, diamDeg: 0.2 },

    // 主な恒星（1等星・カノープス・アケルナル・北極星など）
    { id: 'Star_Sirius',     group: '主な恒星', name: 'シリウス (-1.5等)',      symbol: '★', color: '#dbeafe', kind: 'star', raHours: 6.7525,  decDeg: -16.7161, mag: -1.46, diamDeg: 0.12 },
    { id: 'Star_Canopus',    group: '主な恒星', name: 'カノープス (-0.6等)',    symbol: '★', color: '#fef9c3', kind: 'star', raHours: 6.3992,  decDeg: -52.6957, mag: -0.62, diamDeg: 0.12 },
    { id: 'Star_Arcturus',   group: '主な恒星', name: 'アルクトゥルス (-0.1等)', symbol: '★', color: '#fdba74', kind: 'star', raHours: 14.2610, decDeg:  19.1824, mag: -0.05, diamDeg: 0.12 },
    { id: 'Star_Vega',       group: '主な恒星', name: 'ベガ (0.0等)',           symbol: '★', color: '#e0f2fe', kind: 'star', raHours: 18.6156, decDeg:  38.7837, mag:  0.03, diamDeg: 0.12 },
    { id: 'Star_Capella',    group: '主な恒星', name: 'カペラ (0.1等)',         symbol: '★', color: '#fef08a', kind: 'star', raHours: 5.2782,  decDeg:  45.9980, mag:  0.08, diamDeg: 0.12 },
    { id: 'Star_Rigel',      group: '主な恒星', name: 'リゲル (0.2等)',         symbol: '★', color: '#bfdbfe', kind: 'star', raHours: 5.2423,  decDeg:  -8.2016, mag:  0.18, diamDeg: 0.12 },
    { id: 'Star_Procyon',    group: '主な恒星', name: 'プロキオン (0.4等)',     symbol: '★', color: '#fef9c3', kind: 'star', raHours: 7.6550,  decDeg:   5.2250, mag:  0.40, diamDeg: 0.12 },
    { id: 'Star_Achernar',   group: '主な恒星', name: 'アケルナル (0.5等)',     symbol: '★', color: '#bfdbfe', kind: 'star', raHours: 1.6286,  decDeg: -57.2367, mag:  0.45, diamDeg: 0.12 },
    { id: 'Star_Gacrux',     group: '主な恒星', name: 'ガクルックス / 南十字γ (1.6等)', symbol: '★', color: '#fb923c', kind: 'star', raHours: 12.5194, decDeg: -57.1132, mag: 1.59, diamDeg: 0.12 },
    { id: 'Star_Betelgeuse', group: '主な恒星', name: 'ベテルギウス (0.5等)',   symbol: '★', color: '#fb923c', kind: 'star', raHours: 5.9195,  decDeg:   7.4071, mag:  0.45, diamDeg: 0.12 },
    { id: 'Star_Altair',     group: '主な恒星', name: 'アルタイル (0.8等)',     symbol: '★', color: '#f1f5f9', kind: 'star', raHours: 19.8464, decDeg:   8.8683, mag:  0.76, diamDeg: 0.12 },
    { id: 'Star_Acrux',      group: '主な恒星', name: 'アクルックス / 南十字星 (0.8等)', symbol: '★', color: '#93c5fd', kind: 'star', raHours: 12.4433, decDeg: -63.0991, mag: 0.77, diamDeg: 0.12 },
    { id: 'Star_Aldebaran',  group: '主な恒星', name: 'アルデバラン (0.9等)',   symbol: '★', color: '#fdba74', kind: 'star', raHours: 4.5987,  decDeg:  16.5093, mag:  0.87, diamDeg: 0.12 },
    { id: 'Star_Spica',      group: '主な恒星', name: 'スピカ (1.0等)',         symbol: '★', color: '#93c5fd', kind: 'star', raHours: 13.4199, decDeg: -11.1613, mag:  0.98, diamDeg: 0.12 },
    { id: 'Star_Antares',    group: '主な恒星', name: 'アンタレス (1.1等)',     symbol: '★', color: '#f87171', kind: 'star', raHours: 16.4901, decDeg: -26.4320, mag:  1.06, diamDeg: 0.12 },
    { id: 'Star_Pollux',     group: '主な恒星', name: 'ポルックス (1.2等)',     symbol: '★', color: '#fed7aa', kind: 'star', raHours: 7.7553,  decDeg:  28.0262, mag:  1.16, diamDeg: 0.12 },
    { id: 'Star_Fomalhaut',  group: '主な恒星', name: 'フォーマルハウト (1.2等)', symbol: '★', color: '#e2e8f0', kind: 'star', raHours: 22.9608, decDeg: -29.6222, mag:  1.17, diamDeg: 0.12 },
    { id: 'Star_Deneb',      group: '主な恒星', name: 'デネブ (1.3等)',         symbol: '★', color: '#e0f2fe', kind: 'star', raHours: 20.6905, decDeg:  45.2803, mag:  1.25, diamDeg: 0.12 },
    { id: 'Star_Regulus',    group: '主な恒星', name: 'レグルス (1.4等)',       symbol: '★', color: '#dbeafe', kind: 'star', raHours: 10.1395, decDeg:  11.9672, mag:  1.36, diamDeg: 0.12 },
    { id: 'Star_Polaris',    group: '主な恒星', name: '北極星 / ポラリス (2.0等)', symbol: '★', color: '#fef9c3', kind: 'star', raHours: 2.5303,  decDeg:  89.2641, mag:  1.97, diamDeg: 0.12 },
  ];

  // 現在アクティブな追加天体（星団・恒星・彗星など。null = 太陽系のみ）
  let extraTarget = null;

  function setExtraTarget(target) {
    if (!target) {
      extraTarget = null;
      return;
    }
    extraTarget = {
      id: target.id || 'CustomTarget',
      name: target.name || '彗星/指定天体',
      symbol: target.symbol || (target.kind === 'comet' ? '☄' : '✦'),
      color: target.color || (target.kind === 'comet' ? '#67e8f9' : '#c4b5fd'),
      kind: target.kind || 'comet',
      cometId: target.cometId || null,
      raHours: Number(target.raHours) || 0,
      decDeg: Number(target.decDeg) || 0,
      mag: Number.isFinite(target.mag) ? target.mag : 4.0,
      diamDeg: Number.isFinite(target.diamDeg) ? target.diamDeg : 0.45,
      isCustomTarget: true,
    };
  }

  function getExtraTarget() {
    return extraTarget;
  }

  function getActiveBodies() {
    return extraTarget ? [...BODIES, extraTarget] : BODIES;
  }

  function getBodyMeta(bodyId) {
    return getActiveBodies().find((b) => b.id === bodyId) || null;
  }

  /**
   * 太陽系天体・追加天体（星団・恒星・軌道計算彗星・任意赤経赤緯）を統一的に赤道座標で返す
   */
  function getEquator(bodyId, date, observer) {
    if (extraTarget && bodyId === extraTarget.id) {
      if (extraTarget.cometId && window.CometCalc) {
        const comet = CometCalc.findCometById(extraTarget.cometId);
        if (comet) {
          const pos = CometCalc.computePosition(comet, date);
          extraTarget.mag = pos.mag;
          extraTarget.raHours = pos.ra;
          extraTarget.decDeg = pos.dec;
          return { ra: pos.ra, dec: pos.dec, dist: pos.dist };
        }
      }
      return { ra: extraTarget.raHours, dec: extraTarget.decDeg, dist: 1.0 };
    }
    return Astronomy.Equator(bodyId, date, observer, true, true);
  }

  // 各天体の自転軸北極の赤道座標 (J2000 / IAU 2015, deg)
  const POLE_COORDS = {
    Moon:    { raDeg: 270.000, decDeg: 66.539 },
    Mars:    { raDeg: 317.681, decDeg: 52.887 },
    Jupiter: { raDeg: 268.057, decDeg: 64.495 },
    Saturn:  { raDeg:  40.589, decDeg: 83.537 },
  };

  // 月相の和名
  function getMoonPhaseName(phaseDeg) {
    const p = ((phaseDeg % 360) + 360) % 360;
    if (p < 11.25 || p >= 348.75) return '新月（朔）';
    if (p < 33.75) return '繊月（二日月〜三日月）';
    if (p < 78.75) return '三日月〜六日月';
    if (p < 101.25) return '上弦の月';
    if (p < 146.25) return '十日夜〜十三夜';
    if (p < 168.75) return '小望月（十四夜）';
    if (p < 191.25) return '満月（望）';
    if (p < 213.75) return '十六夜〜立待月';
    if (p < 258.75) return '居待月〜更待月';
    if (p < 281.25) return '下弦の月';
    if (p < 326.25) return '有明月（二十三夜〜）';
    return '晦日月（三十日月）';
  }

  function makeObserver(lat, lon, elevM) {
    return new Astronomy.Observer(lat, lon, elevM || 0);
  }

  /**
   * 特定日時の全天体（太陽・月・惑星）の精密状態を取得
   */
  function computeAllBodies(date, lat, lon, elevM, atmoParams) {
    const observer = makeObserver(lat, lon, elevM);
    const results = {};

    // まず太陽を計算（月の照射ベクトル計算に使うため）
    const sunEq = Astronomy.Equator('Sun', date, observer, true, true);
    const sunHor = Astronomy.Horizon(date, observer, sunEq.ra, sunEq.dec);

    const activeBodies = getActiveBodies();
    for (const meta of activeBodies) {
      const eq = meta.id === 'Sun'
        ? sunEq
        : getEquator(meta.id, date, observer);
      const hor = meta.id === 'Sun'
        ? sunHor
        : Astronomy.Horizon(date, observer, eq.ra, eq.dec);

      const distKm = eq.dist * AU_KM;
      const angularDiamDeg = meta.isCustomTarget
        ? (meta.diamDeg || 0.3)
        : 2 * Math.asin(Math.min(0.9999, meta.radiusKm / distKm)) * RAD2DEG;
      const altTrue = hor.altitude;
      const az = ((hor.azimuth % 360) + 360) % 360;
      const altApp = Atmosphere.trueToApparentAltitude(altTrue, atmoParams);
      const distortion = Atmosphere.computeDistortionMetrics(altTrue, angularDiamDeg, atmoParams);

      let illum = null;
      let mag = meta.id === 'Sun' ? -26.74 : (meta.isCustomTarget ? (meta.mag ?? 4.0) : 0);
      let phaseFraction = 1.0;
      let phaseAngleDeg = 0;
      let ringTiltDeg = 0;

      if (meta.id !== 'Sun' && !meta.isCustomTarget) {
        illum = Astronomy.Illumination(meta.id, date);
        mag = illum.mag;
        phaseFraction = illum.phase_fraction;
        phaseAngleDeg = illum.phase_angle;
        ringTiltDeg = illum.ring_tilt || 0;
      }

      const info = {
        ...meta,
        raHours: eq.ra,
        decDeg: eq.dec,
        distAU: eq.dist,
        distKm,
        azimuth: az,
        altTrue,
        altApp,
        angularDiamDeg,
        angularDiamArcsec: angularDiamDeg * 3600,
        mag,
        phaseFraction,
        phaseAngleDeg,
        ringTiltDeg,
        distortion,
      };

      // 彗星の尾の向き（反太陽方向ベクトル）
      if (meta.isCustomTarget && meta.kind === 'comet') {
        const dAz = (sunHor.azimuth - hor.azimuth) * DEG2RAD;
        const altC = altTrue * DEG2RAD;
        const altS = sunHor.altitude * DEG2RAD;
        const tx = Math.cos(altS) * Math.sin(dAz);
        const ty = Math.cos(altC) * Math.sin(altS) - Math.sin(altC) * Math.cos(altS) * Math.cos(dAz);
        const tLen = Math.hypot(tx, ty) || 1;
        // 太陽と反対方向（反太陽方向）
        info.tailVec = { x: -tx / tLen, y: -ty / tLen };
      }

      // 月・惑星（特に金星・月）の太陽照射方向ベクトル（地平座標系）を計算
      if (meta.id === 'Moon' || meta.id === 'Venus' || meta.id === 'Mercury' || meta.id === 'Mars') {
        const dAz = (sunHor.azimuth - hor.azimuth) * DEG2RAD;
        const altM = altTrue * DEG2RAD;
        const altS = sunHor.altitude * DEG2RAD;

        // 月/惑星から太陽への接線方向ベクトル (右=+x, 上=+y)
        const tx = Math.cos(altS) * Math.sin(dAz);
        const ty = Math.cos(altM) * Math.sin(altS) - Math.sin(altM) * Math.cos(altS) * Math.cos(dAz);
        const tLen = Math.hypot(tx, ty) || 1;
        const ux = tx / tLen;
        const uy = ty / tLen;

        // 3D光線ベクトル: 位相角 0°(満) -> (0,0,1), 90°(半) -> (ux,uy,0), 180°(新) -> (0,0,-1)
        const alphaRad = phaseAngleDeg * DEG2RAD;
        const sinA = Math.sin(alphaRad);
        const cosA = Math.cos(alphaRad);

        info.lightVec = {
          x: ux * sinA,
          y: uy * sinA,
          z: cosA,
        };
        // 天頂(上)から時計回りの明るい縁の方位角 [deg]
        info.brightLimbAngleDeg = ((Math.atan2(ux, uy) * RAD2DEG) + 360) % 360;
      }

      // 地平座標系（画面: 右=+x, 上=+y）での「天の北極」および「天体の自転軸北極」方向を計算
      // 1) パララクティック角: 天体(az, altTrue) -> 天の北極(az=0, alt=lat) の接線単位ベクトル
      const phiRad = lat * DEG2RAD;
      const azRad = az * DEG2RAD;
      const altRad = altTrue * DEG2RAD;
      const ncpTx = -Math.cos(phiRad) * Math.sin(azRad);
      const ncpTy = Math.cos(altRad) * Math.sin(phiRad) - Math.sin(altRad) * Math.cos(phiRad) * Math.cos(azRad);
      const ncpLen = Math.hypot(ncpTx, ncpTy) || 1;
      const uNx = ncpTx / ncpLen;
      const uNy = ncpTy / ncpLen;
      // 天の北極から東（画面上は反時計回り90°）の単位ベクトル
      const uEx = -uNy;
      const uEy = uNx;
      info.parallacticAngleDeg = Math.atan2(uNx, uNy) * RAD2DEG;

      const pole = POLE_COORDS[meta.id];
      if (pole) {
        // 2) 天の北極から東へ測る自転軸北極の位置角 P [rad]
        const raRad = eq.ra * 15 * DEG2RAD;
        const decRad = eq.dec * DEG2RAD;
        const ra0Rad = pole.raDeg * DEG2RAD;
        const dec0Rad = pole.decDeg * DEG2RAD;
        const dRa = ra0Rad - raRad;
        const paRad = Math.atan2(
          Math.cos(dec0Rad) * Math.sin(dRa),
          Math.sin(dec0Rad) * Math.cos(decRad) - Math.cos(dec0Rad) * Math.sin(decRad) * Math.cos(dRa)
        );
        const cosP = Math.cos(paRad);
        const sinP = Math.sin(paRad);
        const pVecX = cosP * uNx + sinP * uEx;
        const pVecY = cosP * uNy + sinP * uEy;
        info.axisPaDeg = paRad * RAD2DEG;
        info.northPoleVec = { x: pVecX, y: pVecY };
        // 天頂(+y)から時計回りの北極傾き角 [deg]（+が右傾き、-が左傾き）
        info.northPoleAngleDeg = Math.atan2(pVecX, pVecY) * RAD2DEG;
      } else {
        info.axisPaDeg = 0;
        info.northPoleVec = { x: uNx, y: uNy };
        info.northPoleAngleDeg = info.parallacticAngleDeg;
      }

      if (meta.id === 'Moon') {
        const moonPhaseDeg = Astronomy.MoonPhase(date);
        info.moonPhaseDeg = moonPhaseDeg;
        info.moonPhaseName = getMoonPhaseName(moonPhaseDeg);
        info.waxing = moonPhaseDeg < 180;

        // 直前の新月から精密月齢を計算
        try {
          const prevNew = Astronomy.SearchMoonPhase(0, date, -31);
          if (prevNew) {
            info.moonAgeDays = (date.getTime() - prevNew.date.getTime()) / 86400000;
          } else {
            info.moonAgeDays = (moonPhaseDeg / 360) * 29.530588;
          }
        } catch {
          info.moonAgeDays = (moonPhaseDeg / 360) * 29.530588;
        }
      }

      results[meta.id] = info;
    }

    return results;
  }

  /**
   * 指定日の指定天体の日周軌道（24時間分）を計算
   */
  function computeDailyTrack(bodyId, baseDate, lat, lon, elevM, atmoParams, stepMinutes = 10) {
    const observer = makeObserver(lat, lon, elevM);
    const startOfDay = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 0, 0, 0, 0);
    const points = [];

    for (let min = 0; min <= 1440; min += stepMinutes) {
      const d = new Date(startOfDay.getTime() + min * 60000);
      const eq = getEquator(bodyId, d, observer);
      const hor = Astronomy.Horizon(d, observer, eq.ra, eq.dec);
      const altTrue = hor.altitude;
      const altApp = Atmosphere.trueToApparentAltitude(altTrue, atmoParams);
      points.push({
        date: d,
        minutes: min,
        azimuth: ((hor.azimuth % 360) + 360) % 360,
        altTrue,
        altApp,
      });
    }
    return points;
  }

  /**
   * 山の稜線プロファイルを考慮した「真の出没時刻」と「理論地平線(0°)の出没時刻」を全天体分計算
   *
   * @param {Date} baseDate 対象日（ローカル日付）
   * @param {number} lat
   * @param {number} lon
   * @param {number} elevM
   * @param {object} atmoParams
   * @param {function(number): number} getHorizonAltDeg 方位角 [0..360) -> 山の稜線の見かけ仰角 [deg]
   */
  function computeRiseSetEvents(baseDate, lat, lon, elevM, atmoParams, getHorizonAltDeg) {
    const observer = makeObserver(lat, lon, elevM);
    const startOfDay = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 0, 0, 0, 0);
    const eventsByBody = {};

    const evalBody = (bodyId, ms) => {
      const d = new Date(ms);
      const eq = getEquator(bodyId, d, observer);
      const hor = Astronomy.Horizon(d, observer, eq.ra, eq.dec);
      const az = ((hor.azimuth % 360) + 360) % 360;
      const altApp = Atmosphere.trueToApparentAltitude(hor.altitude, atmoParams);
      return { az, altTrue: hor.altitude, altApp };
    };

    for (const meta of getActiveBodies()) {
      // 太陽と月は上端（半視直径約0.265°）での初出・没入を使う（標準天文定義に準拠）
      const limbOffsetDeg = (meta.id === 'Sun' || meta.id === 'Moon') ? 0.265 : 0.0;

      const stepMs = 10 * 60000;
      const terrainEvents = [];
      const flatEvents = [];

      let prevMs = startOfDay.getTime();
      let prevState = evalBody(meta.id, prevMs);
      let prevTerrainDiff = (prevState.altApp + limbOffsetDeg) - getHorizonAltDeg(prevState.az);
      let prevFlatDiff = (prevState.altApp + limbOffsetDeg) - 0.0;

      // 最高高度（南中）も記録
      let maxAlt = prevState.altApp;
      let maxMs = prevMs;
      let maxAz = prevState.az;

      for (let i = 1; i <= 144; i++) {
        const currMs = startOfDay.getTime() + i * stepMs;
        const currState = evalBody(meta.id, currMs);
        const currTerrainDiff = (currState.altApp + limbOffsetDeg) - getHorizonAltDeg(currState.az);
        const currFlatDiff = (currState.altApp + limbOffsetDeg) - 0.0;

        if (currState.altApp > maxAlt) {
          maxAlt = currState.altApp;
          maxMs = currMs;
          maxAz = currState.az;
        }

        // 山の稜線との交差（二分法で精密化）
        if ((prevTerrainDiff <= 0 && currTerrainDiff > 0) || (prevTerrainDiff >= 0 && currTerrainDiff < 0)) {
          const isRise = currTerrainDiff > prevTerrainDiff;
          let lo = prevMs;
          let hi = currMs;
          let loVal = prevTerrainDiff;
          let midState = currState;
          for (let iter = 0; iter < 12; iter++) {
            const mid = (lo + hi) * 0.5;
            midState = evalBody(meta.id, mid);
            const midVal = (midState.altApp + limbOffsetDeg) - getHorizonAltDeg(midState.az);
            if ((loVal <= 0 && midVal <= 0) || (loVal >= 0 && midVal >= 0)) {
              lo = mid;
              loVal = midVal;
            } else {
              hi = mid;
            }
          }
          const exactMs = (lo + hi) * 0.5;
          const exactState = evalBody(meta.id, exactMs);
          terrainEvents.push({
            type: isRise ? 'rise' : 'set',
            date: new Date(exactMs),
            azimuth: exactState.az,
            altitude: exactState.altApp,
            horizonAlt: getHorizonAltDeg(exactState.az),
          });
        }

        // 理論地平線 0° との交差
        if ((prevFlatDiff <= 0 && currFlatDiff > 0) || (prevFlatDiff >= 0 && currFlatDiff < 0)) {
          const isRise = currFlatDiff > prevFlatDiff;
          let lo = prevMs;
          let hi = currMs;
          let loVal = prevFlatDiff;
          for (let iter = 0; iter < 10; iter++) {
            const mid = (lo + hi) * 0.5;
            const msState = evalBody(meta.id, mid);
            const midVal = (msState.altApp + limbOffsetDeg);
            if ((loVal <= 0 && midVal <= 0) || (loVal >= 0 && midVal >= 0)) {
              lo = mid;
              loVal = midVal;
            } else {
              hi = mid;
            }
          }
          const exactMs = (lo + hi) * 0.5;
          const exactState = evalBody(meta.id, exactMs);
          flatEvents.push({
            type: isRise ? 'rise' : 'set',
            date: new Date(exactMs),
            azimuth: exactState.az,
            altitude: exactState.altApp,
          });
        }

        prevMs = currMs;
        prevState = currState;
        prevTerrainDiff = currTerrainDiff;
        prevFlatDiff = currFlatDiff;
      }

      // 南中（最高高度）時刻を三分探索で±数秒精度まで精密化
      let cLo = Math.max(startOfDay.getTime(), maxMs - stepMs);
      let cHi = Math.min(startOfDay.getTime() + 144 * stepMs, maxMs + stepMs);
      for (let iter = 0; iter < 10; iter++) {
        const m1 = cLo + (cHi - cLo) / 3;
        const m2 = cHi - (cHi - cLo) / 3;
        const s1 = evalBody(meta.id, m1);
        const s2 = evalBody(meta.id, m2);
        if (s1.altApp < s2.altApp) {
          cLo = m1;
        } else {
          cHi = m2;
        }
      }
      const exactCulmMs = (cLo + cHi) * 0.5;
      const exactCulm = evalBody(meta.id, exactCulmMs);
      const culmHorizonAlt = getHorizonAltDeg(exactCulm.az);

      eventsByBody[meta.id] = {
        meta,
        terrainEvents,
        flatEvents,
        culmination: {
          date: new Date(exactCulmMs),
          altitude: exactCulm.altApp,
          azimuth: exactCulm.az,
          horizonAlt: culmHorizonAlt,
          aboveTerrain: (exactCulm.altApp + limbOffsetDeg) > culmHorizonAlt,
        },
      };
    }

    return eventsByBody;
  }

  /**
   * 方位角 [deg] -> 16方位の日本語表記
   */
  function azimuthToCompass(azDeg) {
    const dirs = ['北', '北北東', '北東', '東北東', '東', '東南東', '南東', '南南東',
                  '南', '南南西', '南西', '西南西', '西', '西北西', '北西', '北北西'];
    const idx = Math.round((((azDeg % 360) + 360) % 360) / 22.5) % 16;
    return dirs[idx];
  }

  return {
    BODIES,
    EXTRA_TARGETS,
    setExtraTarget,
    getExtraTarget,
    getActiveBodies,
    getBodyMeta,
    getEquator,
    computeAllBodies,
    computeDailyTrack,
    computeRiseSetEvents,
    getMoonPhaseName,
    azimuthToCompass,
  };
})();
