/**
 * telephoto_view.js
 * 望遠レンズ拡大・大気歪み＆月の満ち欠け専用物理シミュレーター。
 *
 * 各ピクセルの「見かけ高度 h_app」から、大気屈折＋大気分散（R/G/B別）＋気温逆転層
 * （下位蜃気楼＝だるま太陽 / 上位蜃気楼＝段々・くびれ太陽 / 強ダクト）の逆写像
 * h_true = f(h_app, channel) を直接サンプリングして描画することで、
 * - 太陽・月の正確な縦方向扁平化
 * - だるま太陽（下位蜃気楼による下部反転連結）や段々太陽（逆転層によるくびれ・分裂）
 * - 大気分散による上端（青・緑＝グリーンフラッシュ傾向）と下端（赤・橙）の色ズレ
 * - 月の正確な満ち欠け・海模様・地球照・観測地に応じた傾き
 * - 手前の山の稜線（高解像度局所スカイライン）による食（オクルージョン）
 * - 大気差なし（幾何学的位置）の点線円比較
 * をリアルタイムに可視化する。
 */

window.TelephotoView = (() => {
  // 月の主要な「海（Maria）」と代表クレーターの球面正規化座標 (x: 東西, y: 南北)
  // 満月正面を基準としたリアルな模様生成用
  const LUNAR_FEATURES = [
    { x: -0.35, y:  0.34, rx: 0.29, ry: 0.25, darkness: 0.34 }, // 雨の海 (Mare Imbrium)
    { x: -0.58, y:  0.02, rx: 0.26, ry: 0.38, darkness: 0.30 }, // 嵐の大洋 (Oceanus Procellarum)
    { x:  0.18, y:  0.29, rx: 0.21, ry: 0.18, darkness: 0.33 }, // 晴れの海 (Mare Serenitatis)
    { x:  0.35, y:  0.04, rx: 0.23, ry: 0.20, darkness: 0.36 }, // 静かの海 (Mare Tranquillitatis)
    { x:  0.54, y: -0.11, rx: 0.16, ry: 0.20, darkness: 0.32 }, // 豊かの海 (Mare Fecunditatis)
    { x:  0.66, y:  0.22, rx: 0.11, ry: 0.12, darkness: 0.36 }, // 危難の海 (Mare Crisium)
    { x:  0.27, y: -0.25, rx: 0.14, ry: 0.14, darkness: 0.30 }, // 神酒の海 (Mare Nectaris)
    { x: -0.22, y: -0.24, rx: 0.22, ry: 0.16, darkness: 0.28 }, // 雲の海 (Mare Nubium)
    { x: -0.45, y: -0.33, rx: 0.14, ry: 0.13, darkness: 0.30 }, // 湿りの海 (Mare Humorum)
    { x: -0.02, y:  0.68, rx: 0.34, ry: 0.10, darkness: 0.26 }, // 氷の海 (Mare Frigoris)
    { x: -0.15, y: -0.63, rx: 0.06, ry: 0.06, darkness: -0.24 }, // ティコ（明るい光条クレーター）
    { x: -0.29, y:  0.14, rx: 0.06, ry: 0.06, darkness: -0.20 }, // コペルニクス
  ];

  // 月面アルベド（0.45〜1.05）を返す決定論的関数
  function sampleLunarAlbedo(nx, ny, npX, npY) {
    // 地平座標系 (nx, ny) を月の北極方向 (npX, npY) 基準の月面座標 (ux, uy) へ回転
    const ux = nx * npY - ny * npX;
    const uy = nx * npX + ny * npY;
    let albedo = 0.88;

    for (let i = 0; i < LUNAR_FEATURES.length; i++) {
      const f = LUNAR_FEATURES[i];
      const dx = (ux - f.x) / f.rx;
      const dy = (uy - f.y) / f.ry;
      const d2 = dx * dx + dy * dy;
      if (d2 < 2.2) {
        albedo -= f.darkness * Math.exp(-d2 * 1.45);
      }
    }

    // 微細なクレーターの凹凸感
    const detail = Math.sin(ux * 29.0 + uy * 17.0) * Math.cos(uy * 31.0 - ux * 13.0) * 0.035;
    return Math.max(0.35, Math.min(1.05, albedo + detail));
  }

  class Controller {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      // 物理ピクセル計算用オフスクリーンバッファ（高速・鮮明）
      this.bufCanvas = document.createElement('canvas');
      this.bufCanvas.width = 280;
      this.bufCanvas.height = 200;
      this.bufCtx = this.bufCanvas.getContext('2d');
      this.imgData = this.bufCtx.createImageData(280, 200);
    }

    /**
     * 望遠シミュレーション描画
     */
    render(state) {
      const canvas = this.canvas;
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;

      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = this.ctx;
      ctx.save();
      ctx.scale(dpr, dpr);
      const w = rect.width;
      const h = rect.height;

      const {
        bodies,
        selectedBodyId,
        atmoParams,
        skyline,
        localSkyline,
        showGhostNoRefraction,
        teleFovDeg,
      } = state;

      const body = bodies ? bodies[selectedBodyId] : null;
      const sun = bodies ? bodies.Sun : null;
      if (!body) {
        ctx.fillStyle = '#0b1120';
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
        return;
      }

      const isDiskBody = body.id === 'Sun' || body.id === 'Moon';
      const isCustomTarget = !!body.isCustomTarget;
      // 太陽・月・星団/星雲/彗星はユーザー指定の望遠視野角 (デフォルト 2.0°)、惑星は大きく見える望遠鏡モード (視直径の約7.5倍)
      const fovV = (isDiskBody || isCustomTarget)
        ? Math.max(teleFovDeg || 2.0, isCustomTarget ? (body.angularDiamDeg || 0.4) * 1.6 : 0)
        : Math.max(0.008, body.angularDiamDeg * 7.5);
      const aspect = w / h;
      const fovH = fovV * aspect;

      const centerAz = body.azimuth;
      const horizonAtBody = skyline ? skyline.getHorizonAlt(centerAz) : 0;
      // 中心高度: 天体が稜線付近にいるときは稜線も一緒にフレームに収まるよう見やすく配置
      const centerAlt = body.altApp;

      // 逆転層の基準高度を「対象方向の稜線（または0°）」に設定して、稜線直上で蜃気楼が出るようにする
      const effectiveAtmo = {
        ...atmoParams,
        mirageBaseAltDeg: Math.max(-0.5, horizonAtBody),
      };

      const bw = this.bufCanvas.width;
      const bh = this.bufCanvas.height;
      const data = this.imgData.data;

      // 空のベース背景色
      const sunAlt = sun ? sun.altApp : 5;
      const palette = Atmosphere.getSkyPalette(sunAlt);

      // 各行 (y = 0..bh-1) の見かけ高度と R/G/B 別の真高度・大気透過率を事前計算（高速化！）
      const hAppRow = new Float32Array(bh);
      const hTrueR = new Float32Array(bh);
      const hTrueG = new Float32Array(bh);
      const hTrueB = new Float32Array(bh);
      const extR = new Float32Array(bh);
      const extG = new Float32Array(bh);
      const extB = new Float32Array(bh);

      for (let y = 0; y < bh; y++) {
        const ny = (0.5 - (y + 0.5) / bh) * fovV; // 上=+
        const hApp = centerAlt + ny;
        hAppRow[y] = hApp;

        if (isDiskBody) {
          hTrueR[y] = Atmosphere.apparentToTrueAltitude(hApp, effectiveAtmo, 'R');
          hTrueG[y] = Atmosphere.apparentToTrueAltitude(hApp, effectiveAtmo, 'G');
          hTrueB[y] = Atmosphere.apparentToTrueAltitude(hApp, effectiveAtmo, 'B');
        } else {
          // 惑星望遠鏡モードでは大気分散が非常に目立つ！R/G/Bの屈折差をそのまま適用
          hTrueR[y] = Atmosphere.apparentToTrueAltitude(hApp, effectiveAtmo, 'R');
          hTrueG[y] = Atmosphere.apparentToTrueAltitude(hApp, effectiveAtmo, 'G');
          hTrueB[y] = Atmosphere.apparentToTrueAltitude(hApp, effectiveAtmo, 'B');
        }

        const ext = Atmosphere.computeExtinctionRGB(hApp, effectiveAtmo);
        extR[y] = ext.r;
        extG[y] = ext.g;
        extB[y] = ext.b;
      }

      // 天体の真の半径 [deg] と中心真高度
      const radiusDeg = Math.max(0.0005, body.angularDiamDeg * 0.5);
      const bodyTrueAlt = body.altTrue;
      const cosAlt = Math.max(0.05, Math.cos(bodyTrueAlt * Math.PI / 180));

      // 各列 (x = 0..bw-1) の実水平角距離 [deg] & 山の稜線高度
      // 画面の縦横スケールを等倍(正角)に保つため、dxDeg = fracX * fovH とし、
      // 地形方位角の参照時のみ dAz = dxDeg / cos(alt) に変換する
      const dxCol = new Float32Array(bw);
      const horAltCol = new Float32Array(bw);
      for (let x = 0; x < bw; x++) {
        const fracX = (x + 0.5) / bw - 0.5;
        const dxDeg = fracX * fovH;
        const dAz = dxDeg / cosAlt;
        dxCol[x] = dxDeg;

        if (localSkyline && Math.abs(dAz) <= localSkyline.fovDeg * 0.5) {
          const lf = ((dAz / localSkyline.fovDeg) + 0.5) * (localSkyline.samples - 1);
          const i0 = Math.max(0, Math.min(localSkyline.samples - 2, Math.floor(lf)));
          const t = lf - i0;
          horAltCol[x] = localSkyline.alts[i0] + (localSkyline.alts[i0 + 1] - localSkyline.alts[i0]) * t;
        } else if (skyline) {
          horAltCol[x] = skyline.getHorizonAlt(centerAz + dAz);
        } else {
          horAltCol[x] = 0;
        }
      }

      // 月・惑星用の3D光線ベクトルと地平座標系での自転軸北極ベクトル (右=+x, 上=+y)
      const lv = body.lightVec || { x: 0, y: 0, z: 1 };
      const np = body.northPoleVec || { x: 0, y: 1 };
      const npX = np.x;
      const npY = np.y;

      // 惑星の色
      const pR = parseInt(body.color.slice(1, 3), 16);
      const pG = parseInt(body.color.slice(3, 5), 16);
      const pB = parseInt(body.color.slice(5, 7), 16);
      const ringTiltDeg = body.ringTiltDeg || 0;
      const ringTiltRad = ringTiltDeg * Math.PI / 180;
      const ringSin = Math.max(0.06, Math.abs(Math.sin(ringTiltRad)));
      const ringFrontSign = ringTiltDeg >= 0 ? -1 : 1;

      // 天体サンプリング関数: 指定の (dxDeg, dyTrueDeg) での輝度 (0..1) を返す
      const evalBodyChannel = (dxDeg, dyTrueDeg, chIdx) => {
        const nx = dxDeg / radiusDeg;
        const ny = dyTrueDeg / radiusDeg;
        const r2 = nx * nx + ny * ny;

        if (body.id === 'Sun') {
          if (r2 > 1.0) {
            // 太陽のわずかな大気散乱ハロー
            const halo = Math.exp(-(r2 - 1.0) * 3.8) * 0.24;
            return halo;
          }
          // Eddington 周縁減光 (Limb Darkening): 中心が明るく縁がやや濃い
          const mu = Math.sqrt(Math.max(0, 1 - r2));
          const u = chIdx === 0 ? 0.48 : chIdx === 1 ? 0.62 : 0.74;
          return 1.0 - u * (1.0 - mu);
        }

        if (body.id === 'Moon') {
          if (r2 > 1.0) {
            const halo = Math.exp(-(r2 - 1.0) * 5.0) * 0.10 * body.phaseFraction;
            return halo;
          }
          const nz = Math.sqrt(Math.max(0, 1 - r2));
          const albedo = sampleLunarAlbedo(nx, ny, npX, npY);
          const ndotl = nx * lv.x + ny * lv.y + nz * lv.z;

          if (ndotl > 0) {
            // Lommel-Seeliger 風の月面反射（満月付近で縁まで均一に明るい月特有の質感）
            const diff = (ndotl / (ndotl + nz * 0.65)) * 1.42;
            return Math.min(1.0, albedo * (0.04 + 0.96 * diff));
          } else {
            // 地球照 (Earthshine): 暗部もほんのり青灰に浮かび上がる
            const es = 0.055 * (1 - 0.5 * body.phaseFraction);
            return albedo * es * (chIdx === 2 ? 1.25 : chIdx === 1 ? 1.05 : 0.85);
          }
        }

        // 惑星の自転軸基準ローカル座標: px = 赤道方向, py = 北極方向
        const px = nx * npY - ny * npX;
        const py = nx * npX + ny * npY;

        // 惑星 (水星・金星・火星・木星・土星)
        if (body.id === 'Saturn') {
          // 土星本体の扁平率 (極半径/赤道半径 ≈ 0.902)
          const pyObl = py / 0.902;
          const bodyR2 = px * px + pyObl * pyObl;

          // 土星の環（自転軸に直交する赤道面リング）
          const ryRing = py / ringSin;
          const rr2 = px * px + ryRing * ryRing;
          const inRing = rr2 >= 1.38 * 1.38 && rr2 <= 2.32 * 2.32;
          const inCassini = rr2 >= 1.92 * 1.92 && rr2 <= 2.02 * 2.02;
          const ringVisible = inRing && !inCassini;

          if (bodyR2 <= 1.0) {
            // 手前側の環が本体前面を横切る場合は環を優先
            if (ringVisible && py * ringFrontSign > 0) {
              return 0.78;
            }
            const nz = Math.sqrt(Math.max(0, 1 - bodyR2));
            const band = 0.88 + 0.12 * Math.sin(pyObl * 10);
            return Math.pow(nz, 0.35) * band;
          }
          if (ringVisible) {
            return 0.72;
          }
          return 0;
        }

        if (body.id === 'Jupiter') {
          // 木星の扁平率 (極半径/赤道半径 ≈ 0.935) と自転軸に沿った赤道縞模様
          const pyObl = py / 0.935;
          const bodyR2 = px * px + pyObl * pyObl;
          if (bodyR2 > 1.0) return 0;
          const nz = Math.sqrt(Math.max(0, 1 - bodyR2));
          // 北赤道縞(NEB)・南赤道縞(SEB)と高緯度の淡い縞
          const neb = Math.exp(-Math.pow((pyObl - 0.24) / 0.11, 2)) * 0.24;
          const seb = Math.exp(-Math.pow((pyObl + 0.27) / 0.13, 2)) * 0.26;
          const fine = 0.08 * Math.sin(pyObl * 18.0) * Math.cos(pyObl * 4.2);
          const polar = Math.pow(Math.abs(pyObl), 2.4) * 0.18;
          const band = Math.max(0.45, Math.min(1.05, 0.96 - neb - seb - polar + fine));
          return Math.pow(nz, 0.35) * band;
        }

        if (r2 > 1.0) return 0;
        const nz = Math.sqrt(Math.max(0, 1 - r2));
        if (body.id === 'Venus' || body.id === 'Mercury' || body.id === 'Mars') {
          const ndotl = nx * lv.x + ny * lv.y + nz * lv.z;
          const shade = ndotl > 0 ? 0.08 + 0.92 * Math.pow(ndotl, 0.65) : 0.03;
          return shade;
        }
        return Math.pow(nz, 0.4);
      };

      // ピクセル走査レンダリング
      for (let y = 0; y < bh; y++) {
        const hApp = hAppRow[y];
        const dyR = hTrueR[y] - bodyTrueAlt;
        const dyG = hTrueG[y] - bodyTrueAlt;
        const dyB = hTrueB[y] - bodyTrueAlt;

        // 空の縦グラデーション
        const skyT = Math.max(0, Math.min(1, (hApp + 1.5) / 14));
        const skyR = palette.horizon[0] + (palette.mid[0] - palette.horizon[0]) * skyT;
        const skyG = palette.horizon[1] + (palette.mid[1] - palette.horizon[1]) * skyT;
        const skyB = palette.horizon[2] + (palette.mid[2] - palette.horizon[2]) * skyT;

        const rowOffset = y * bw * 4;
        for (let x = 0; x < bw; x++) {
          const idx = rowOffset + x * 4;

          // 手前の山の稜線・海面による遮蔽（太陽・月・惑星すべて対応）
          if (hApp < horAltCol[x]) {
            const depth = Math.min(1, (horAltCol[x] - hApp) / Math.max(0.02, fovV * 0.4));
            const isEdge = (horAltCol[x] - hApp) < (fovV / bh) * 1.4;
            const eyeDip = skyline && Number.isFinite(skyline.eyeDipDeg) ? skyline.eyeDipDeg : 0;
            const isSea = horAltCol[x] <= eyeDip + 0.015;
            if (isSea) {
              // 海面と水平線ハイライト
              data[idx]     = isEdge ? Math.min(255, skyR * 0.55 + 40) : 10 + (1 - depth) * 20;
              data[idx + 1] = isEdge ? Math.min(255, skyG * 0.60 + 50) : 24 + (1 - depth) * 34;
              data[idx + 2] = isEdge ? Math.min(255, skyB * 0.70 + 65) : 48 + (1 - depth) * 52;
              data[idx + 3] = 255;
            } else {
              const mR = isEdge ? 42 : 12 + (1 - depth) * 14;
              const mG = isEdge ? 54 : 18 + (1 - depth) * 18;
              const mB = isEdge ? 72 : 28 + (1 - depth) * 24;
              data[idx] = mR;
              data[idx + 1] = mG;
              data[idx + 2] = mB;
              data[idx + 3] = 255;
            }
            continue;
          }

          const dxDeg = dxCol[x];
          const valR = evalBodyChannel(dxDeg, dyR, 0);
          const valG = evalBodyChannel(dxDeg, dyG, 1);
          const valB = evalBodyChannel(dxDeg, dyB, 2);

          // 天体色 × 大気透過率 + 空背景（加算合成的に自然な明るさを維持）
          let rBase = 255, gBase = 255, bBase = 255;
          if (body.id === 'Sun') {
            rBase = 255; gBase = 248; bBase = 232;
          } else if (body.id === 'Moon') {
            rBase = 244; gBase = 240; bBase = 230;
          } else {
            rBase = pR; gBase = pG; bBase = pB;
          }

          // 太陽・惑星は高輝度なので空にしっかり勝つ
          const boost = body.id === 'Sun' ? 1.25 : body.id === 'Moon' ? 1.05 : 1.15;
          const cR = Math.min(255, skyR * (1 - Math.min(0.92, valR)) + rBase * valR * extR[y] * boost);
          const cG = Math.min(255, skyG * (1 - Math.min(0.92, valG)) + gBase * valG * extG[y] * boost);
          const cB = Math.min(255, skyB * (1 - Math.min(0.92, valB)) + bBase * valB * extB[y] * boost);

          data[idx] = cR;
          data[idx + 1] = cG;
          data[idx + 2] = cB;
          data[idx + 3] = 255;
        }
      }

      this.bufCtx.putImageData(this.imgData, 0, 0);

      // 本Canvasへ滑らかに拡大描画
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.bufCanvas, 0, 0, w, h);

      // オーバーレイ（真円リファレンス・大気差なし幾何学位置・スケールバー・歪み注釈）
      const pxPerDegV = h / fovV;
      const pxPerDegH = w / fovH;

      // 1) 見かけ位置の「歪みなし真円」ガイド（薄い白点線：扁平化が一目で分かる！）
      if (isDiskBody && effectiveAtmo.enabled) {
        const rPx = radiusDeg * pxPerDegV;
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.30)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(w * 0.5, h * 0.5, rPx, 0, Math.PI * 2);
        ctx.stroke();

        // 2) 大気差なし（幾何学的真位置）のシアン点線円
        if (showGhostNoRefraction) {
          const yTrue = h * 0.5 - (body.altTrue - centerAlt) * pxPerDegV;
          if (yTrue > -rPx && yTrue < h + rPx) {
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
            ctx.lineWidth = 1.4;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.arc(w * 0.5, yTrue, rPx, 0, Math.PI * 2);
            ctx.stroke();

            ctx.setLineDash([]);
            ctx.fillStyle = '#7dd3fc';
            ctx.font = '10px "Segoe UI", sans-serif';
            ctx.fillText('大気差なし（真位置）', w * 0.5 + rPx + 6, Math.min(h - 8, Math.max(14, yTrue + 3)));
          }
        }
        ctx.restore();
      }

      // 3) 理論水平線 0° のライン
      const yZero = h * 0.5 - (0 - centerAlt) * pxPerDegV;
      if (yZero > 0 && yZero < h) {
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
        ctx.lineWidth = 1;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(0, yZero);
        ctx.lineTo(w, yZero);
        ctx.stroke();
        ctx.fillStyle = 'rgba(125, 211, 252, 0.85)';
        ctx.font = '10px "Segoe UI", sans-serif';
        ctx.fillText('0° 理論水平線', 6, yZero - 4);
        ctx.restore();
      }

      // 4) 画面四隅のテレメトリHUD
      ctx.save();
      const modeNames = {
        standard: '標準大気',
        inferior: '下位蜃気楼 (だるま)',
        superior: '上位蜃気楼 (段々)',
        duct: '強逆転層ダクト',
      };
      const modeLabel = effectiveAtmo.enabled ? (modeNames[effectiveAtmo.mirageMode] || '標準大気') : '大気差 OFF';
      const titleText = `${body.symbol} ${body.name} 望遠 (${modeLabel})`;
      let fovText;
      if (isDiskBody) {
        fovText = `視野 ${fovV.toFixed(1)}° / 視直径 ${(body.angularDiamDeg * 60).toFixed(1)}′`;
      } else {
        const tilt = Number.isFinite(body.northPoleAngleDeg) ? body.northPoleAngleDeg : 0;
        const tiltStr = (body.id === 'Jupiter' || body.id === 'Saturn')
          ? ` / 北極傾き ${tilt >= 0 ? '+' : ''}${tilt.toFixed(1)}°`
          : '';
        fovText = `視直径 ${body.angularDiamArcsec.toFixed(1)}″${tiltStr}`;
      }

      ctx.font = '600 11px "Segoe UI", sans-serif';
      const w1 = ctx.measureText(titleText).width;
      ctx.font = '10px "Segoe UI", monospace';
      const w2 = ctx.measureText(fovText).width;
      const boxW = Math.max(156, Math.ceil(Math.max(w1, w2)) + 16);

      ctx.fillStyle = 'rgba(10, 15, 30, 0.72)';
      ctx.fillRect(6, 6, boxW, 36);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 11px "Segoe UI", sans-serif';
      ctx.fillText(titleText, 12, 20);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px "Segoe UI", monospace';
      ctx.fillText(fovText, 12, 35);
      ctx.restore();

      ctx.restore();
    }
  }

  return { Controller };
})();
