/**
 * theta_export.js
 * RICOH THETA 同等の 360°×180° 正距円筒図法（Equirectangular 2:1）画像レンダラー
 * および GPano XMP（Google Photo Sphere / THETA 360°メタデータ）＋ EXIF GPS 埋め込みモジュール。
 */

window.ThetaExport = (() => {
  const DEG2RAD = Math.PI / 180;

  function wrapAzDiff(az, centerAz) {
    return ((az - centerAz + 540) % 360) - 180;
  }

  function azAltToEquirect(az, alt, centerAz, w, h) {
    const dAz = wrapAzDiff(az, centerAz);
    const x = (0.5 + dAz / 360) * w;
    const y = (0.5 - alt / 180) * h;
    return { x, y };
  }

  /**
   * 360°×180° 正距円筒図法 (2:1) Canvas を生成して描画
   */
  function renderEquirectangularCanvas(state, options = {}) {
    const width = options.width || 5376;
    const height = Math.round(width / 2);
    const centerAz = Number.isFinite(options.centerAz) ? ((options.centerAz % 360) + 360) % 360 : 0;
    const includeBodies = options.includeBodies !== false;
    const includeTracks = !!options.includeTracks;
    const includePeaks = !!options.includePeaks;
    const includeGrid = !!options.includeGrid;
    const transparentSky = !!options.transparentSky;
    const diskScale = Number.isFinite(options.diskScale) ? options.diskScale : (state.diskScale || 1.0);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');

    // 高解像度360°スカイラインをキャッシュ済みDEMから再計算（0.125°刻み = 2880点）
    const k = Atmosphere.terrainRefractionK(state.atmoParams);
    const obsElev = (state.groundElevM || 0) + (state.eyeOffsetM || 0);
    const skyline = TerrainEngine.computeSkylineProfile(state.lat, state.lon, obsElev, k, 0.125);

    const bodies = state.bodies;
    const tracks = state.tracks;
    const atmoParams = state.atmoParams;
    const sun = bodies ? bodies.Sun : null;
    const sunAlt = sun ? sun.altApp : 10;
    const palette = Atmosphere.getSkyPalette(sunAlt);
    const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

    const pxPerDeg = width / 360;
    const yHorizon = height * 0.5;

    // 1. 空のグラデーション（+90°天頂 -> 0°水平線 -> -90°天底）
    if (!transparentSky) {
      const skyGrad = ctx.createLinearGradient(0, 0, 0, yHorizon + height * 0.06);
      skyGrad.addColorStop(0, rgb(palette.zenith));
      skyGrad.addColorStop(0.58, rgb(palette.mid));
      skyGrad.addColorStop(0.94, rgb(palette.horizon));
      skyGrad.addColorStop(1, rgb(palette.horizon));
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, height);

      // 太陽方向の空のグロー（左右360°シームを跨いでも継ぎ目が出ないよう3回描画）
      if (sun && sunAlt > -16 && sunAlt < 35) {
        const sunPos = azAltToEquirect(sun.azimuth, Math.max(-2, sun.altApp), centerAz, width, height);
        const glowR = width * 0.28;
        const intensity = sunAlt < -12 ? 0.25 : sunAlt < 6 ? 0.65 : 0.28;
        for (const ox of [-width, 0, width]) {
          const gx = sunPos.x + ox;
          if (gx < -glowR || gx > width + glowR) continue;
          const glowGrad = ctx.createRadialGradient(gx, sunPos.y, 8, gx, sunPos.y, glowR);
          glowGrad.addColorStop(0, rgb(palette.glow, intensity));
          glowGrad.addColorStop(0.45, rgb(palette.glow, intensity * 0.35));
          glowGrad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = glowGrad;
          ctx.fillRect(0, 0, width, height);
        }
      }

      // 2. 実在恒星（約3.2等級まで・日時/緯度経度/大気差/低空減光に連動）
      if (palette.starAlpha > 0.02 && window.StarCatalog && state.date) {
        const starScale = width / 2048;
        const realStars = StarCatalog.computeVisibleStars(state.date, state.lat, state.lon, atmoParams);
        for (const st of realStars) {
          const p = azAltToEquirect(st.az, st.altApp, centerAz, width, height);
          const magFactor = Math.max(0.52, Math.min(1.0, 1.05 - (st.mag + 0.4) * 0.135));
          const altFade = Math.max(0.38, Math.min(1.0, (st.altApp + 1.5) / 6.5));
          const alpha = Math.min(1.0, palette.starAlpha * magFactor * altFade * 1.25);
          if (alpha < 0.03) continue;

          const ext = Atmosphere.computeExtinctionRGB(st.altApp, atmoParams);
          const rC = Math.round(st.rgb[0] * ext.r);
          const gC = Math.round(st.rgb[1] * ext.g);
          const bC = Math.round(st.rgb[2] * ext.b);
          const r = Math.max(1.35, 2.85 - st.mag * 0.42) * starScale;
          const cosAlt = Math.max(0.22, Math.cos(st.altApp * DEG2RAD));

          for (const ox of [-width, 0, width]) {
            const sx = p.x + ox;
            if (sx < -24 * starScale || sx > width + 24 * starScale) continue;

            ctx.save();
            ctx.translate(sx, p.y);
            ctx.scale(1 / cosAlt, 1);

            const gMult = st.mag <= 1.5 ? 3.8 : 2.5;
            const gAlpha = st.mag <= 1.5 ? alpha * 0.62 : alpha * 0.34;
            const gR = r * gMult;
            const glow = ctx.createRadialGradient(0, 0, 0.2, 0, 0, gR);
            glow.addColorStop(0, `rgba(${rC}, ${gC}, ${bC}, ${gAlpha.toFixed(2)})`);
            glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = glow;
            ctx.beginPath();
            ctx.arc(0, 0, gR, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = `rgba(${rC}, ${gC}, ${bC}, ${alpha.toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(0, 0, r, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, alpha * 0.85).toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(0, 0, Math.max(0.65 * starScale, r * 0.48), 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      }
    } else {
      ctx.clearRect(0, 0, width, height);
    }

    // 3. オプション: 方位・仰角グリッド
    if (includeGrid) {
      drawGrid360(ctx, width, height, centerAz, palette.starAlpha > 0.3);
    }

    // 4. オプション: 天体の1日軌道
    if (includeTracks && tracks && !transparentSky) {
      drawTracks360(ctx, width, height, centerAz, tracks, state.selectedBodyId);
    }

    // 5. オプション: 太陽・月・惑星本体（山より奥に描くため山の前に描画）
    if (includeBodies && bodies && !transparentSky) {
      drawBodies360(ctx, width, height, centerAz, pxPerDeg, bodies, atmoParams, state.selectedBodyId, diskScale);
    }

    // 6. 海面（水平線 eyeDipDeg 以下〜-90°天底）
    drawSeaSurface360(ctx, width, height, centerAz, skyline, sun, sunAlt, palette);

    // 7. 6層の距離帯山並み（奥→手前へ空気遠近法、全周360°シームレス、足元-90°まで描画）
    drawMountainLayers360(ctx, width, height, centerAz, skyline, sunAlt, palette);

    // 8. 足元（天底 -90°付近）の自然な地面グラデーション仕上げ（VR/THETAビューアでの極の違和感を低減）
    drawNadirGroundBlend(ctx, width, height, sunAlt);

    // 9. オプション: 主要山頂ラベル
    if (includePeaks && skyline.visiblePeaks) {
      drawPeakLabels360(ctx, width, height, centerAz, skyline);
    }

    return { canvas, width, height, centerAz };
  }

  function drawGrid360(ctx, w, h, centerAz, isNight) {
    ctx.save();
    const scale = w / 2048;
    ctx.lineWidth = Math.max(1, 1.2 * scale);
    ctx.font = `${Math.round(13 * scale)}px "Segoe UI", sans-serif`;

    for (let alt = -60; alt <= 75; alt += 15) {
      const y = (0.5 - alt / 180) * h;
      ctx.strokeStyle = alt === 0
        ? 'rgba(56, 189, 248, 0.55)'
        : isNight ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.22)';
      ctx.setLineDash(alt === 0 ? [8 * scale, 6 * scale] : []);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
      ctx.fillStyle = alt === 0 ? 'rgba(125,211,252,0.95)' : 'rgba(241,245,249,0.75)';
      ctx.fillText(alt === 0 ? '0°' : `${alt > 0 ? '+' : ''}${alt}°`, 12 * scale, y - 5 * scale);
    }
    ctx.setLineDash([]);

    const dirs = { 0: 'N (0°)', 45: 'NE', 90: 'E (90°)', 135: 'SE', 180: 'S (180°)', 225: 'SW', 270: 'W (270°)', 315: 'NW' };
    for (let az = 0; az < 360; az += 15) {
      const p = azAltToEquirect(az, 0, centerAz, w, h);
      const major = az % 45 === 0;
      ctx.strokeStyle = major ? 'rgba(255,255,255,0.26)' : 'rgba(255,255,255,0.09)';
      ctx.beginPath();
      ctx.moveTo(p.x, 0);
      ctx.lineTo(p.x, h);
      ctx.stroke();
      if (dirs[az]) {
        ctx.fillStyle = 'rgba(255,255,255,0.88)';
        ctx.textAlign = 'center';
        ctx.fillText(dirs[az], p.x, h * 0.5 - 10 * scale);
      }
    }
    ctx.restore();
  }

  function drawTracks360(ctx, w, h, centerAz, tracks, selectedBodyId) {
    const scale = w / 2048;
    ctx.save();
    for (const [bodyId, pts] of Object.entries(tracks)) {
      if (!pts || pts.length < 2) continue;
      const meta = Celestial.getBodyMeta(bodyId);
      if (!meta) continue;
      const isSel = bodyId === selectedBodyId;
      if (!isSel && bodyId !== 'Sun' && bodyId !== 'Moon') continue;

      ctx.strokeStyle = isSel ? meta.color : `${meta.color}70`;
      ctx.lineWidth = (isSel ? 2.4 : 1.3) * scale;
      ctx.setLineDash(isSel ? [] : [6 * scale, 6 * scale]);

      ctx.beginPath();
      let penDown = false;
      let prevX = null;
      for (const pt of pts) {
        if (pt.altApp < -12) {
          penDown = false;
          continue;
        }
        const s = azAltToEquirect(pt.azimuth, pt.altApp, centerAz, w, h);
        if (!penDown || (prevX !== null && Math.abs(s.x - prevX) > w * 0.45)) {
          ctx.moveTo(s.x, s.y);
          penDown = true;
        } else {
          ctx.lineTo(s.x, s.y);
        }
        prevX = s.x;
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBodies360(ctx, w, h, centerAz, pxPerDeg, bodies, atmoParams, selectedBodyId, diskScale) {
    const scale = w / 2048;
    for (const meta of Celestial.getActiveBodies()) {
      const b = bodies[meta.id];
      if (!b || b.altApp < -8) continue;

      const pos = azAltToEquirect(b.azimuth, b.altApp, centerAz, w, h);
      const ext = Atmosphere.computeExtinctionRGB(b.altApp, atmoParams);
      // 正距円筒図法での高仰角における水平引き伸ばし補正（1 / cos(alt)）
      const cosAlt = Math.max(0.25, Math.cos(b.altApp * DEG2RAD));

      for (const ox of [-w, 0, w]) {
        const cx = pos.x + ox;
        if (cx < -180 * scale || cx > w + 180 * scale) continue;

        if (meta.id === 'Sun') {
          const ryBase = Math.max(2.2 * scale, (b.angularDiamDeg * 0.5) * pxPerDeg * diskScale);
          const flatRatio = 1 - (b.distortion.flatteningPercent || 0) / 100;
          const ry = Math.max(1.5 * scale, ryBase * flatRatio);
          const rx = ryBase / cosAlt;

          const rC = Math.round(255 * ext.r);
          const gC = Math.round(245 * ext.g);
          const bC = Math.round(210 * ext.b);

          ctx.save();
          ctx.translate(cx, pos.y);
          ctx.scale(1 / cosAlt, 1);
          const glow = ctx.createRadialGradient(0, 0, ryBase * 0.4, 0, 0, ryBase * 4.8);
          glow.addColorStop(0, `rgba(${rC}, ${gC}, ${bC}, 0.85)`);
          glow.addColorStop(0.35, `rgba(${rC}, ${Math.round(gC * 0.85)}, ${Math.round(bC * 0.5)}, 0.35)`);
          glow.addColorStop(1, 'rgba(255, 160, 60, 0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(0, 0, ryBase * 4.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          ctx.save();
          ctx.translate(cx, pos.y);
          ctx.scale(rx / ryBase, ry / ryBase);
          const discGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, ryBase);
          discGrad.addColorStop(0, `rgb(${Math.min(255, rC + 25)}, ${Math.min(255, gC + 20)}, ${Math.min(255, bC + 15)})`);
          discGrad.addColorStop(0.82, `rgb(${rC}, ${gC}, ${bC})`);
          discGrad.addColorStop(1, `rgb(${Math.round(rC * 0.88)}, ${Math.round(gC * 0.72)}, ${Math.round(bC * 0.55)})`);
          ctx.fillStyle = discGrad;
          ctx.beginPath();
          ctx.arc(0, 0, ryBase, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (meta.id === 'Moon') {
          const rBase = Math.max(2.2 * scale, (b.angularDiamDeg * 0.5) * pxPerDeg * diskScale);
          const flatRatio = 1 - (b.distortion.flatteningPercent || 0) / 100;
          const ry = Math.max(1.5 * scale, rBase * flatRatio);
          const rx = rBase / cosAlt;

          ctx.save();
          ctx.translate(cx, pos.y);
          ctx.scale(rx / rBase, ry / rBase);

          const glow = ctx.createRadialGradient(0, 0, rBase * 0.6, 0, 0, rBase * 2.8);
          glow.addColorStop(0, `rgba(${Math.round(235 * ext.r)}, ${Math.round(240 * ext.g)}, ${Math.round(255 * ext.b)}, ${0.28 * b.phaseFraction})`);
          glow.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(0, 0, rBase * 2.8, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = 'rgba(42, 54, 78, 0.72)';
          ctx.beginPath();
          ctx.arc(0, 0, rBase, 0, Math.PI * 2);
          ctx.fill();

          const rotRad = ((b.brightLimbAngleDeg || 90) - 90) * DEG2RAD;
          ctx.rotate(rotRad);
          const f = b.phaseFraction;
          ctx.fillStyle = `rgb(${Math.round(246 * ext.r)}, ${Math.round(242 * ext.g)}, ${Math.round(230 * ext.b)})`;
          if (f > 0.005) {
            ctx.beginPath();
            ctx.arc(0, 0, rBase, -Math.PI / 2, Math.PI / 2, false);
            const kPhase = Math.cos(b.phaseAngleDeg * DEG2RAD);
            const termRx = Math.abs(kPhase) * rBase;
            ctx.ellipse(0, 0, termRx, rBase, 0, Math.PI / 2, -Math.PI / 2, kPhase < 0);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
        } else {
          const isSel = meta.id === selectedBodyId;
          const r = (isSel ? 4.8 : Math.max(2.2, Math.min(5.2, 3.0 - b.mag * 0.5))) * scale;
          const rC = Math.round(parseInt(meta.color.slice(1, 3), 16) * ext.r);
          const gC = Math.round(parseInt(meta.color.slice(3, 5), 16) * ext.g);
          const bC = Math.round(parseInt(meta.color.slice(5, 7), 16) * ext.b);

          const g = ctx.createRadialGradient(cx, pos.y, 0.5, cx, pos.y, r * 3.0);
          g.addColorStop(0, `rgba(${rC}, ${gC}, ${bC}, 0.95)`);
          g.addColorStop(0.45, `rgba(${rC}, ${gC}, ${bC}, 0.35)`);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(cx, pos.y, r * 3.0, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = `rgb(${rC}, ${gC}, ${bC})`;
          ctx.beginPath();
          ctx.arc(cx, pos.y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  function drawSeaSurface360(ctx, w, h, centerAz, skyline, sun, sunAlt, palette) {
    const seaAlt = Number.isFinite(skyline.eyeDipDeg) ? skyline.eyeDipDeg : 0;
    const ySea = (0.5 - seaAlt / 180) * h;
    if (ySea >= h) return;

    const isNight = sunAlt < -5;
    const isTwilight = sunAlt >= -5 && sunAlt < 6;
    let seaTop, seaBot;
    if (isNight) {
      seaTop = [14, 26, 48];
      seaBot = [6, 12, 24];
    } else if (isTwilight) {
      seaTop = [
        Math.round(palette.horizon[0] * 0.42 + 18),
        Math.round(palette.horizon[1] * 0.42 + 24),
        Math.round(palette.horizon[2] * 0.55 + 38),
      ];
      seaBot = [10, 18, 36];
    } else {
      seaTop = [52, 102, 148];
      seaBot = [14, 40, 74];
    }

    const grad = ctx.createLinearGradient(0, ySea, 0, h);
    grad.addColorStop(0, `rgb(${seaTop[0]}, ${seaTop[1]}, ${seaTop[2]})`);
    grad.addColorStop(0.45, `rgb(${seaBot[0]}, ${seaBot[1]}, ${seaBot[2]})`);
    grad.addColorStop(1, `rgb(${Math.round(seaBot[0] * 0.7)}, ${Math.round(seaBot[1] * 0.7)}, ${Math.round(seaBot[2] * 0.75)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, ySea, w, h - ySea);

    // 太陽方向の海面の照り返し（シームレス）
    if (sun && sunAlt > -10 && sunAlt < 35) {
      const sunPos = azAltToEquirect(sun.azimuth, seaAlt, centerAz, w, h);
      const reflW = w * 0.14;
      const a = sunAlt < 6 ? 0.35 : 0.18;
      for (const ox of [-w, 0, w]) {
        const rx = sunPos.x + ox;
        if (rx < -reflW || rx > w + reflW) continue;
        const reflGrad = ctx.createRadialGradient(rx, ySea, 4, rx, ySea + (h - ySea) * 0.14, reflW);
        reflGrad.addColorStop(0, `rgba(${palette.glow[0]}, ${palette.glow[1]}, ${palette.glow[2]}, ${a})`);
        reflGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = reflGrad;
        ctx.fillRect(0, ySea, w, h - ySea);
      }
    }
  }

  function drawMountainLayers360(ctx, w, h, centerAz, skyline, sunAlt, palette) {
    const isNight = sunAlt < -5;
    const isTwilight = sunAlt >= -5 && sunAlt < 6;
    const numLayers = skyline.layers.length;
    const obsElev = skyline.observerElevM || 0;
    const refK = skyline.refractionK ?? 0.13;
    const curvFactor = (1 - refK) / (2 * 6371000);
    const eyeDipDeg = Number.isFinite(skyline.eyeDipDeg) ? skyline.eyeDipDeg : 0;
    const dHorizon = obsElev > 0
      ? Math.sqrt(2 * 6371000 * obsElev / Math.max(0.1, 1 - refK))
      : 0;

    // 360°全周サンプル数（最大2880）
    const samples = Math.min(w, skyline.count);

    for (let b = 0; b < numLayers; b++) {
      const layerAlt = skyline.layers[b];
      const depthT = b / (numLayers - 1);

      let baseY;
      if (b === numLayers - 1) {
        baseY = h + 2;
      } else {
        const dMin = skyline.layerBands[b].minM;
        const seaAltBand = (dMin >= dHorizon)
          ? eyeDipDeg
          : Math.min(eyeDipDeg, Math.atan(-obsElev / dMin - curvFactor * dMin) * (180 / Math.PI));
        baseY = Math.min(h + 2, (0.5 - seaAltBand / 180) * h);
      }

      let baseR, baseG, baseB;
      if (isNight) {
        baseR = 10 + (1 - depthT) * 14;
        baseG = 16 + (1 - depthT) * 20;
        baseB = 30 + (1 - depthT) * 32;
      } else if (isTwilight) {
        baseR = 18 + (1 - depthT) * (palette.horizon[0] * 0.45);
        baseG = 22 + (1 - depthT) * (palette.horizon[1] * 0.42);
        baseB = 38 + (1 - depthT) * (palette.horizon[2] * 0.55);
      } else {
        const near = [24, 38, 42];
        const far = [
          palette.horizon[0] * 0.58 + 38,
          palette.horizon[1] * 0.62 + 44,
          palette.horizon[2] * 0.72 + 52,
        ];
        const haze = Math.pow(1 - depthT, 1.35);
        baseR = near[0] + (far[0] - near[0]) * haze;
        baseG = near[1] + (far[1] - near[1]) * haze;
        baseB = near[2] + (far[2] - near[2]) * haze;
      }

      const segments = [];
      let currSeg = null;

      for (let i = 0; i <= samples; i++) {
        const frac = i / samples;
        const x = frac * w;
        const az = ((centerAz - 180 + frac * 360) % 360 + 360) % 360;
        const fIdx = az / skyline.azStepDeg;
        const i0 = Math.floor(fIdx) % skyline.count;
        const i1 = (i0 + 1) % skyline.count;
        const t = fIdx - Math.floor(fIdx);
        const a0 = layerAlt[i0];
        const a1 = layerAlt[i1];

        if (a0 <= -19.5 && a1 <= -19.5) {
          if (currSeg) {
            segments.push(currSeg);
            currSeg = null;
          }
          continue;
        }
        const alt = (a0 <= -19.5) ? a1 : (a1 <= -19.5) ? a0 : (a0 + (a1 - a0) * t);
        const y = (0.5 - alt / 180) * h;

        if (!currSeg) currSeg = [];
        currSeg.push({ x, y });
      }
      if (currSeg) segments.push(currSeg);

      if (segments.length === 0) continue;

      const gradTop = Math.max(0, h * 0.35);
      const mtnGrad = ctx.createLinearGradient(0, gradTop, 0, baseY);
      mtnGrad.addColorStop(0, `rgb(${Math.round(baseR * 1.12)}, ${Math.round(baseG * 1.12)}, ${Math.round(baseB * 1.12)})`);
      mtnGrad.addColorStop(0.55, `rgb(${Math.round(baseR)}, ${Math.round(baseG)}, ${Math.round(baseB)})`);
      mtnGrad.addColorStop(1, `rgb(${Math.round(baseR * 0.62)}, ${Math.round(baseG * 0.65)}, ${Math.round(baseB * 0.72)})`);

      for (const seg of segments) {
        if (seg.length < 2) continue;
        ctx.fillStyle = mtnGrad;
        ctx.beginPath();
        ctx.moveTo(seg[0].x, baseY);
        for (const p of seg) ctx.lineTo(p.x, p.y);
        ctx.lineTo(seg[seg.length - 1].x, baseY);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = isNight
          ? `rgba(148, 163, 184, ${(0.08 + depthT * 0.1).toFixed(2)})`
          : `rgba(255, 255, 255, ${(0.06 + (1 - depthT) * 0.12).toFixed(2)})`;
        ctx.lineWidth = Math.max(1, (w / 2048) * 0.9);
        ctx.beginPath();
        ctx.moveTo(seg[0].x, seg[0].y);
        for (let i = 1; i < seg.length; i++) ctx.lineTo(seg[i].x, seg[i].y);
        ctx.stroke();
      }
    }
  }

  function drawNadirGroundBlend(ctx, w, h, sunAlt) {
    const isNight = sunAlt < -5;
    const startY = h * 0.62;
    const grad = ctx.createLinearGradient(0, startY, 0, h);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(0.55, isNight ? 'rgba(6, 10, 18, 0.45)' : 'rgba(14, 22, 26, 0.38)');
    grad.addColorStop(1, isNight ? 'rgba(4, 7, 14, 0.88)' : 'rgba(12, 18, 22, 0.82)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, startY, w, h - startY);
  }

  function drawPeakLabels360(ctx, w, h, centerAz, skyline) {
    const scale = w / 2048;
    const placed = [];
    ctx.save();
    ctx.font = `bold ${Math.round(12 * scale)}px "Segoe UI", "Meiryo", sans-serif`;
    ctx.textAlign = 'center';

    for (const pk of skyline.visiblePeaks) {
      const p = azAltToEquirect(pk.azimuth, pk.altDeg, centerAz, w, h);
      if (p.x < 40 * scale || p.x > w - 40 * scale) continue;
      if (placed.some((px) => Math.abs(px - p.x) < 95 * scale)) continue;
      placed.push(p.x);

      const labelY = p.y - 16 * scale;
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = Math.max(1, scale);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 2 * scale);
      ctx.lineTo(p.x, labelY + 4 * scale);
      ctx.stroke();

      const text = `${pk.name} ${Math.round(pk.elev)}m`;
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.fillRect(p.x - tw * 0.5 - 5 * scale, labelY - 11 * scale, tw + 10 * scale, 16 * scale);
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(text, p.x, labelY + 1 * scale);
    }
    ctx.restore();
  }

  // =========================================================
  // JPEG メタデータ埋め込み (RICOH THETA / Google GPano XMP + EXIF GPS)
  // =========================================================

  function buildGPanoXmpBytes(width, height, headingDeg) {
    const heading = (((headingDeg % 360) + 360) % 360).toFixed(1);
    const xmpXml =
      `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>\n` +
      `<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="MountainSkyline360">\n` +
      ` <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">\n` +
      `  <rdf:Description rdf:about="" xmlns:GPano="http://ns.google.com/photos/1.0/panorama/">\n` +
      `   <GPano:ProjectionType>equirectangular</GPano:ProjectionType>\n` +
      `   <GPano:UsePanoramaViewer>True</GPano:UsePanoramaViewer>\n` +
      `   <GPano:FullPanoWidthPixels>${width}</GPano:FullPanoWidthPixels>\n` +
      `   <GPano:FullPanoHeightPixels>${height}</GPano:FullPanoHeightPixels>\n` +
      `   <GPano:CroppedAreaImageWidthPixels>${width}</GPano:CroppedAreaImageWidthPixels>\n` +
      `   <GPano:CroppedAreaImageHeightPixels>${height}</GPano:CroppedAreaImageHeightPixels>\n` +
      `   <GPano:CroppedAreaLeftPixels>0</GPano:CroppedAreaLeftPixels>\n` +
      `   <GPano:CroppedAreaTopPixels>0</GPano:CroppedAreaTopPixels>\n` +
      `   <GPano:PoseHeadingDegrees>${heading}</GPano:PoseHeadingDegrees>\n` +
      `   <GPano:PosePitchDegrees>0.0</GPano:PosePitchDegrees>\n` +
      `   <GPano:PoseRollDegrees>0.0</GPano:PoseRollDegrees>\n` +
      `  </rdf:Description>\n` +
      ` </rdf:RDF>\n` +
      `</x:xmpmeta>\n` +
      `<?xpacket end="w"?>`;

    const header = 'http://ns.adobe.com/xap/1.0/\0';
    const encoder = new TextEncoder();
    const hBytes = encoder.encode(header);
    const xBytes = encoder.encode(xmpXml);
    const payloadLen = hBytes.length + xBytes.length;
    const segLen = payloadLen + 2;

    const out = new Uint8Array(4 + payloadLen);
    out[0] = 0xFF;
    out[1] = 0xE1; // APP1
    out[2] = (segLen >> 8) & 0xFF;
    out[3] = segLen & 0xFF;
    out.set(hBytes, 4);
    out.set(xBytes, 4 + hBytes.length);
    return out;
  }

  /**
   * 最小限かつ規格準拠の EXIF APP1 セグメント（Make/Model/DateTime + GPS緯度経度標高・方位）を生成
   */
  function buildExifApp1Bytes(lat, lon, elevM, date, headingDeg) {
    const buf = [];
    const pushU16 = (v) => { buf.push((v >> 8) & 0xFF, v & 0xFF); };
    const pushU32 = (v) => { buf.push((v >>> 24) & 0xFF, (v >>> 16) & 0xFF, (v >>> 8) & 0xFF, v & 0xFF); };
    const pushStr = (s) => { for (let i = 0; i < s.length; i++) buf.push(s.charCodeAt(i) & 0xFF); };

    const degToDMS = (deg) => {
      const a = Math.abs(deg);
      const d = Math.floor(a);
      const mFloat = (a - d) * 60;
      const m = Math.floor(mFloat);
      const s = Math.round((mFloat - m) * 60 * 100);
      return [[d, 1], [m, 1], [s, 100]];
    };

    const pad2 = (n) => String(n).padStart(2, '0');
    const dtStr = `${date.getFullYear()}:${pad2(date.getMonth() + 1)}:${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}\0`;
    const makeStr = 'RICOH\0';
    const modelStr = 'THETA Mountain Skyline 360\0';
    const softStr = 'MountainSkyline360\0';

    // TIFF ヘッダ (Big Endian "MM")
    const tiffStart = 0;
    pushStr('MM');
    pushU16(42);
    pushU32(8); // IFD0 offset

    // IFD0 エントリ: Make(0x010F), Model(0x0110), Software(0x0131), DateTime(0x0132), GPSInfoIFDPointer(0x8825)
    const ifd0Count = 5;
    const ifd0Size = 2 + ifd0Count * 12 + 4;
    let dataCursor = 8 + ifd0Size;

    const makeOff = dataCursor; dataCursor += makeStr.length;
    const modelOff = dataCursor; dataCursor += modelStr.length;
    const softOff = dataCursor; dataCursor += softStr.length;
    const dtOff = dataCursor; dataCursor += dtStr.length;
    if (dataCursor % 2 === 1) dataCursor++;
    const gpsIfdOff = dataCursor;

    // IFD0 書き込み
    pushU16(ifd0Count);
    const writeEntry = (tag, type, count, valOrOff) => {
      pushU16(tag);
      pushU16(type);
      pushU32(count);
      pushU32(valOrOff);
    };
    writeEntry(0x010F, 2, makeStr.length, makeOff);
    writeEntry(0x0110, 2, modelStr.length, modelOff);
    writeEntry(0x0131, 2, softStr.length, softOff);
    writeEntry(0x0132, 2, dtStr.length, dtOff);
    writeEntry(0x8825, 4, 1, gpsIfdOff);
    pushU32(0); // next IFD

    // IFD0 文字列データ
    pushStr(makeStr);
    pushStr(modelStr);
    pushStr(softStr);
    pushStr(dtStr);
    if ((buf.length - tiffStart) % 2 === 1) buf.push(0);

    // GPS IFD エントリ (8個):
    // VersionID(0), LatRef(1), Lat(2), LonRef(3), Lon(4), AltRef(5), Alt(6), ImgDirRef(16), ImgDir(17) -> 9個
    const gpsCount = 9;
    const gpsSize = 2 + gpsCount * 12 + 4;
    let gpsDataOff = gpsIfdOff + gpsSize;

    const latOff = gpsDataOff; gpsDataOff += 24; // 3 rationals
    const lonOff = gpsDataOff; gpsDataOff += 24;
    const altOff = gpsDataOff; gpsDataOff += 8;
    const dirOff = gpsDataOff; gpsDataOff += 8;

    pushU16(gpsCount);
    // 0x0000 GPSVersionID: 2.3.0.0
    writeEntry(0x0000, 1, 4, (2 << 24) | (3 << 16));
    // 0x0001 GPSLatitudeRef: 'N\0' or 'S\0'
    writeEntry(0x0001, 2, 2, ((lat >= 0 ? 78 : 83) << 24));
    // 0x0002 GPSLatitude
    writeEntry(0x0002, 5, 3, latOff);
    // 0x0003 GPSLongitudeRef: 'E\0' or 'W\0'
    writeEntry(0x0003, 2, 2, ((lon >= 0 ? 69 : 87) << 24));
    // 0x0004 GPSLongitude
    writeEntry(0x0004, 5, 3, lonOff);
    // 0x0005 GPSAltitudeRef: 0 (海抜上)
    writeEntry(0x0005, 1, 1, 0);
    // 0x0006 GPSAltitude
    writeEntry(0x0006, 5, 1, altOff);
    // 0x0010 GPSImgDirectionRef: 'T\0' (真北基準)
    writeEntry(0x0010, 2, 2, (84 << 24));
    // 0x0011 GPSImgDirection
    writeEntry(0x0011, 5, 1, dirOff);
    pushU32(0);

    // GPS Rational データ
    for (const [n, d] of degToDMS(lat)) { pushU32(n); pushU32(d); }
    for (const [n, d] of degToDMS(lon)) { pushU32(n); pushU32(d); }
    pushU32(Math.max(0, Math.round(elevM * 10))); pushU32(10);
    pushU32(Math.round((((headingDeg % 360) + 360) % 360) * 10)); pushU32(10);

    const exifHeader = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"
    const payloadLen = exifHeader.length + buf.length;
    const segLen = payloadLen + 2;
    const out = new Uint8Array(4 + payloadLen);
    out[0] = 0xFF;
    out[1] = 0xE1;
    out[2] = (segLen >> 8) & 0xFF;
    out[3] = segLen & 0xFF;
    out.set(exifHeader, 4);
    out.set(buf, 4 + exifHeader.length);
    return out;
  }

  /**
   * JPEG バイナリに EXIF GPS + GPano XMP を注入し、THETA互換360° JPEG Blob を生成
   */
  function injectThetaMetadataIntoJpeg(jpegBytes, meta) {
    if (jpegBytes.length < 4 || jpegBytes[0] !== 0xFF || jpegBytes[1] !== 0xD8) {
      return jpegBytes;
    }
    const exifSeg = buildExifApp1Bytes(meta.lat, meta.lon, meta.elevM, meta.date, meta.headingDeg);
    const xmpSeg = buildGPanoXmpBytes(meta.width, meta.height, meta.headingDeg);

    const rest = jpegBytes.subarray(2);
    const out = new Uint8Array(2 + exifSeg.length + xmpSeg.length + rest.length);
    let offset = 0;
    out[offset++] = 0xFF;
    out[offset++] = 0xD8;
    out.set(exifSeg, offset); offset += exifSeg.length;
    out.set(xmpSeg, offset); offset += xmpSeg.length;
    out.set(rest, offset);
    return out;
  }

  function buildSuggestedFilename(state, options) {
    const d = state.date || new Date();
    const pad2 = (n) => String(n).padStart(2, '0');
    const datePart = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}_${pad2(d.getHours())}${pad2(d.getMinutes())}`;
    const latStr = `${Math.abs(state.lat).toFixed(4)}${state.lat >= 0 ? 'N' : 'S'}`;
    const lonStr = `${Math.abs(state.lon).toFixed(4)}${state.lon >= 0 ? 'E' : 'W'}`;
    const ext = options.format === 'png' ? 'png' : 'jpg';
    const tag = options.transparentSky ? 'Stellarium360' : 'THETA360';
    return `${tag}_${latStr}_${lonStr}_${datePart}.${ext}`;
  }

  /**
   * 360°画像を生成し、Blob + ファイル名を返す
   */
  async function generateThetaImage(state, options = {}) {
    const isPng = options.format === 'png' || !!options.transparentSky;
    const rendered = renderEquirectangularCanvas(state, {
      ...options,
      transparentSky: !!options.transparentSky,
    });

    const mime = isPng ? 'image/png' : 'image/jpeg';
    const quality = isPng ? undefined : 0.94;

    const rawBlob = await new Promise((resolve, reject) => {
      rendered.canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Canvas encoding failed'))),
        mime,
        quality
      );
    });

    let finalBlob = rawBlob;
    if (!isPng) {
      const rawBytes = new Uint8Array(await rawBlob.arrayBuffer());
      const enriched = injectThetaMetadataIntoJpeg(rawBytes, {
        width: rendered.width,
        height: rendered.height,
        headingDeg: rendered.centerAz,
        lat: state.lat,
        lon: state.lon,
        elevM: (state.groundElevM || 0) + (state.eyeOffsetM || 0),
        date: state.date || new Date(),
      });
      finalBlob = new Blob([enriched], { type: 'image/jpeg' });
    }

    return {
      blob: finalBlob,
      filename: buildSuggestedFilename(state, { ...options, format: isPng ? 'png' : 'jpg' }),
      width: rendered.width,
      height: rendered.height,
      mime,
    };
  }

  /**
   * 生成した360°画像を保存（デスクトップEXE時はネイティブ保存ダイアログ、Web時はダウンロード）
   */
  async function saveThetaImage(result) {
    // デスクトップEXE（内蔵ローカルサーバーの /api/save-theta）が使える場合はネイティブ保存ダイアログを使用
    if (window.__MOUNTAIN_DESKTOP_EXE__) {
      const res = await fetch(`/api/save-theta?filename=${encodeURIComponent(result.filename)}`, {
        method: 'POST',
        headers: { 'Content-Type': result.mime },
        body: result.blob,
      });
      const json = await res.json();
      return json;
    }

    // 通常ブラウザ: ダウンロード
    const url = URL.createObjectURL(result.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = result.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return { saved: true, path: result.filename };
  }

  return {
    generateThetaImage,
    saveThetaImage,
  };
})();
