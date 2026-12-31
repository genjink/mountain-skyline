/**
 * panorama_view.js
 * 360° 山の稜線パノラマ＋星空・太陽・月・惑星・軌道・大気差比較ビュー（Canvas 2D）。
 * ドラッグで方位・仰角のパン、マウスホイールで画角（FOV）ズーム、
 * 距離帯ごとの多層山並み描画、山頂ラベル、天体の軌道と稜線出没マーカーを描画。
 */

window.PanoramaView = (() => {
  const DEG2RAD = Math.PI / 180;

  function wrapAngleDiff(az, centerAz) {
    let d = ((az - centerAz + 540) % 360) - 180;
    return d;
  }

  function formatTimeHM(date) {
    const h = String(date.getHours()).padStart(2, '0');
    const m = String(date.getMinutes()).padStart(2, '0');
    return `${h}:${m}`;
  }

  class Controller {
    constructor(canvas, callbacks) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.callbacks = callbacks || {};

      // カメラ状態
      this.centerAz = 82;    // 視野中心方位角 [deg]
      this.centerAlt = 6;    // 視野中心仰角 [deg]
      this.fovDeg = 75;      // 水平視野角 [deg] (10°〜180°)

      this.dragging = false;
      this.lastX = 0;
      this.lastY = 0;
      this.hoverPos = null;

      this._bindEvents();
    }

    _bindEvents() {
      const c = this.canvas;
      c.addEventListener('mousedown', (e) => {
        this.dragging = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        c.style.cursor = 'grabbing';
      });

      window.addEventListener('mousemove', (e) => {
        const rect = c.getBoundingClientRect();
        if (e.clientX >= rect.left && e.clientX <= rect.right &&
            e.clientY >= rect.top && e.clientY <= rect.bottom) {
          this.hoverPos = { x: e.clientX - rect.left, y: e.clientY - rect.top };
          if (!this.dragging && this.callbacks.onHoverUpdate) {
            this.callbacks.onHoverUpdate();
          }
        } else if (!this.dragging) {
          this.hoverPos = null;
        }

        if (!this.dragging) return;
        const dx = e.clientX - this.lastX;
        const dy = e.clientY - this.lastY;
        this.lastX = e.clientX;
        this.lastY = e.clientY;

        const degPerPx = this.fovDeg / Math.max(1, rect.width);
        this.centerAz = ((this.centerAz - dx * degPerPx) % 360 + 360) % 360;
        this.centerAlt = Math.max(-15, Math.min(75, this.centerAlt + dy * degPerPx));

        if (this.callbacks.onCameraChange) {
          this.callbacks.onCameraChange(this.centerAz, this.centerAlt, this.fovDeg);
        }
      });

      window.addEventListener('mouseup', () => {
        if (this.dragging) {
          this.dragging = false;
          c.style.cursor = 'grab';
        }
      });

      c.addEventListener('wheel', (e) => {
        e.preventDefault();
        const factor = e.deltaY > 0 ? 1.18 : 0.85;
        this.fovDeg = Math.max(0.2, Math.min(180, this.fovDeg * factor));
        if (this.callbacks.onCameraChange) {
          this.callbacks.onCameraChange(this.centerAz, this.centerAlt, this.fovDeg);
        }
      }, { passive: false });

      // ダブルクリックでその方位・仰角を中心にする
      c.addEventListener('dblclick', (e) => {
        const rect = c.getBoundingClientRect();
        const pt = this.screenToAzAlt(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
        this.centerAz = pt.az;
        this.centerAlt = Math.max(-10, Math.min(70, pt.alt));
        if (this.callbacks.onCameraChange) {
          this.callbacks.onCameraChange(this.centerAz, this.centerAlt, this.fovDeg);
        }
      });

      // スマホ向けタッチ操作（1本指パン、2本指ピンチズーム）
      let touchMode = null; // 'pan' | 'pinch'
      let pinchStartDist = 0;
      let pinchStartFov = this.fovDeg;
      let lastTouchX = 0;
      let lastTouchY = 0;

      c.addEventListener('touchstart', (e) => {
        if (e.touches.length === 1) {
          touchMode = 'pan';
          this.dragging = true;
          this.hoverPos = null;
          lastTouchX = e.touches[0].clientX;
          lastTouchY = e.touches[0].clientY;
        } else if (e.touches.length === 2) {
          e.preventDefault();
          touchMode = 'pinch';
          this.dragging = true;
          this.hoverPos = null;
          const t0 = e.touches[0];
          const t1 = e.touches[1];
          pinchStartDist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
          pinchStartFov = this.fovDeg;
          lastTouchX = (t0.clientX + t1.clientX) * 0.5;
          lastTouchY = (t0.clientY + t1.clientY) * 0.5;
        }
      }, { passive: false });

      c.addEventListener('touchmove', (e) => {
        if (!touchMode) return;
        e.preventDefault();
        const rect = c.getBoundingClientRect();

        if (touchMode === 'pan' && e.touches.length === 1) {
          const tx = e.touches[0].clientX;
          const ty = e.touches[0].clientY;
          const dx = tx - lastTouchX;
          const dy = ty - lastTouchY;
          lastTouchX = tx;
          lastTouchY = ty;

          const degPerPx = this.fovDeg / Math.max(1, rect.width);
          this.centerAz = ((this.centerAz - dx * degPerPx) % 360 + 360) % 360;
          this.centerAlt = Math.max(-15, Math.min(75, this.centerAlt + dy * degPerPx));
          if (this.callbacks.onCameraChange) {
            this.callbacks.onCameraChange(this.centerAz, this.centerAlt, this.fovDeg);
          }
        } else if (e.touches.length === 2) {
          const t0 = e.touches[0];
          const t1 = e.touches[1];
          const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
          const midX = (t0.clientX + t1.clientX) * 0.5;
          const midY = (t0.clientY + t1.clientY) * 0.5;

          if (touchMode !== 'pinch') {
            touchMode = 'pinch';
            pinchStartDist = dist;
            pinchStartFov = this.fovDeg;
          } else {
            const scale = pinchStartDist / dist;
            this.fovDeg = Math.max(0.2, Math.min(180, pinchStartFov * scale));
            const degPerPx = this.fovDeg / Math.max(1, rect.width);
            this.centerAz = ((this.centerAz - (midX - lastTouchX) * degPerPx) % 360 + 360) % 360;
            this.centerAlt = Math.max(-15, Math.min(75, this.centerAlt + (midY - lastTouchY) * degPerPx));
          }
          lastTouchX = midX;
          lastTouchY = midY;
          if (this.callbacks.onCameraChange) {
            this.callbacks.onCameraChange(this.centerAz, this.centerAlt, this.fovDeg);
          }
        }
      }, { passive: false });

      c.addEventListener('touchend', (e) => {
        if (e.touches.length === 0) {
          touchMode = null;
          this.dragging = false;
        } else if (e.touches.length === 1) {
          touchMode = 'pan';
          lastTouchX = e.touches[0].clientX;
          lastTouchY = e.touches[0].clientY;
        }
      });

      c.addEventListener('touchcancel', () => {
        touchMode = null;
        this.dragging = false;
      });
    }

    setCamera(az, alt, fov) {
      if (Number.isFinite(az)) this.centerAz = ((az % 360) + 360) % 360;
      if (Number.isFinite(alt)) this.centerAlt = Math.max(-15, Math.min(75, alt));
      if (Number.isFinite(fov)) this.fovDeg = Math.max(0.2, Math.min(180, fov));
    }

    azAltToScreen(az, alt, w, h) {
      const pxPerDeg = w / this.fovDeg;
      const dAz = wrapAngleDiff(az, this.centerAz);
      const x = w * 0.5 + dAz * pxPerDeg;
      const y = h * 0.5 - (alt - this.centerAlt) * pxPerDeg;
      return { x, y, pxPerDeg };
    }

    screenToAzAlt(x, y, w, h) {
      const pxPerDeg = w / this.fovDeg;
      const az = ((this.centerAz + (x - w * 0.5) / pxPerDeg) % 360 + 360) % 360;
      const alt = this.centerAlt - (y - h * 0.5) / pxPerDeg;
      return { az, alt };
    }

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
        skyline,
        bodies,
        tracks,
        riseSetEvents,
        atmoParams,
        selectedBodyId,
        showTracks,
        showGhostNoRefraction,
        showPeaks,
        diskScale,
      } = state;

      const sun = bodies ? bodies.Sun : null;
      const sunAlt = sun ? sun.altApp : 10;
      const palette = Atmosphere.getSkyPalette(sunAlt);

      // 1. 空のグラデーション描画
      const yHorizon = this.azAltToScreen(this.centerAz, 0, w, h).y;
      const yTop = Math.min(0, yHorizon - h * 0.9);
      const skyGrad = ctx.createLinearGradient(0, yTop, 0, Math.max(h, yHorizon + 80));
      const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
      skyGrad.addColorStop(0, rgb(palette.zenith));
      skyGrad.addColorStop(0.55, rgb(palette.mid));
      skyGrad.addColorStop(0.88, rgb(palette.horizon));
      skyGrad.addColorStop(1, rgb(palette.horizon));
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, h);

      // 太陽方向の空のグロー（朝焼け・夕焼け）
      if (sun && sunAlt > -16 && sunAlt < 30) {
        const sunPos = this.azAltToScreen(sun.azimuth, Math.max(-2, sun.altApp), w, h);
        const glowR = Math.max(w * 0.55, 320);
        const glowGrad = ctx.createRadialGradient(sunPos.x, sunPos.y, 10, sunPos.x, sunPos.y, glowR);
        const intensity = sunAlt < -12 ? 0.25 : sunAlt < 6 ? 0.65 : 0.3;
        glowGrad.addColorStop(0, rgb(palette.glow, intensity));
        glowGrad.addColorStop(0.45, rgb(palette.glow, intensity * 0.35));
        glowGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glowGrad;
        ctx.fillRect(0, 0, w, h);
      }

      // 2. 実在恒星（約3.2等級まで・日時/緯度経度/大気差/低空減光に連動）
      let realStars = null;
      if (palette.starAlpha > 0.02 && window.StarCatalog && state.date) {
        realStars = StarCatalog.computeVisibleStars(state.date, state.lat, state.lon, atmoParams);
        for (const st of realStars) {
          const dAz = wrapAngleDiff(st.az, this.centerAz);
          if (Math.abs(dAz) > this.fovDeg * 0.6) continue;
          const p = this.azAltToScreen(st.az, st.altApp, w, h);
          if (p.y < 0 || p.y > h) continue;

          // 等級に応じた明るさとサイズ（-1.5等〜3.7等：3等級も星座が追いやすいよう視認性を確保）
          const magFactor = Math.max(0.52, Math.min(1.0, 1.05 - (st.mag + 0.4) * 0.135));
          const altFade = Math.max(0.38, Math.min(1.0, (st.altApp + 1.5) / 6.5));
          const alpha = Math.min(1.0, palette.starAlpha * magFactor * altFade * 1.25);
          if (alpha < 0.03) continue;

          const ext = Atmosphere.computeExtinctionRGB(st.altApp, atmoParams);
          const rC = Math.round(st.rgb[0] * ext.r);
          const gC = Math.round(st.rgb[1] * ext.g);
          const bC = Math.round(st.rgb[2] * ext.b);
          const r = Math.max(1.35, 2.85 - st.mag * 0.42);

          // ほのかな外周グロー（1等星は強め、2〜3等級も控えめなハローで視認性向上）
          const gMult = st.mag <= 1.5 ? 3.8 : 2.5;
          const gAlpha = st.mag <= 1.5 ? alpha * 0.62 : alpha * 0.34;
          const gR = r * gMult;
          const glow = ctx.createRadialGradient(p.x, p.y, 0.2, p.x, p.y, gR);
          glow.addColorStop(0, `rgba(${rC}, ${gC}, ${bC}, ${gAlpha.toFixed(2)})`);
          glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(p.x, p.y, gR, 0, Math.PI * 2);
          ctx.fill();

          // 本体
          ctx.fillStyle = `rgba(${rC}, ${gC}, ${bC}, ${alpha.toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();

          // 中心の明るい芯（暗い星でもくっきり見せる）
          ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, alpha * 0.85).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(0.65, r * 0.48), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 3. 仰角・方位角グリッド
      this._drawGrid(ctx, w, h, palette.starAlpha > 0.3);

      // 4. 天体の1日軌道（山より奥に描くため先に描画）
      if (showTracks && tracks) {
        this._drawTracks(ctx, w, h, tracks, selectedBodyId, riseSetEvents);
      }

      // 5. 天体本体（山に隠れるため山の前に描画）
      if (bodies) {
        this._drawCelestialBodies(ctx, w, h, bodies, atmoParams, selectedBodyId, diskScale);
      }

      // 6. 海面（水平線 eyeDipDeg 以下）＋ 多層山の稜線（奥→手前へ空気遠近法で重ね塗り）
      if (skyline) {
        this._drawSeaSurface(ctx, w, h, skyline, sun, sunAlt, palette);
        this._drawMountainLayers(ctx, w, h, skyline, sunAlt, palette);
      } else {
        // 地形未読込時は0°水平線を描画
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fillRect(0, yHorizon, w, Math.max(0, h - yHorizon));
      }

      // 6.5. 大気差なし（幾何学的位置）ゴースト比較（望遠ビューと同様、山陰に隠れても透けて確認できるように山の後に描画）
      if (bodies && showGhostNoRefraction && atmoParams.enabled) {
        this._drawRefractionGhosts(ctx, w, h, bodies, diskScale);
      }

      // 7. 山の稜線より上に見える天体ラベル & 稜線出没マーカー & 主要1等星名
      if (realStars && palette.starAlpha > 0.35) {
        ctx.save();
        ctx.font = '10px "Segoe UI", "Meiryo", sans-serif';
        ctx.textAlign = 'left';
        for (const st of realStars) {
          if (!st.name || (st.mag > 1.35 && st.name !== '北極星')) continue;
          const dAz = wrapAngleDiff(st.az, this.centerAz);
          if (Math.abs(dAz) > this.fovDeg * 0.49) continue;
          const horAlt = skyline ? skyline.getHorizonAlt(st.az) : 0;
          if (st.altApp <= horAlt + 0.15) continue;
          const p = this.azAltToScreen(st.az, st.altApp, w, h);
          if (p.y < 28 || p.y > h - 14) continue;
          ctx.fillStyle = `rgba(226, 232, 240, ${(palette.starAlpha * 0.75).toFixed(2)})`;
          ctx.fillText(st.name, p.x + 5, p.y - 3);
        }
        ctx.restore();
      }
      if (bodies) {
        this._drawCelestialLabels(ctx, w, h, bodies, skyline, selectedBodyId);
      }
      if (riseSetEvents && showTracks) {
        this._drawRiseSetMarkers(ctx, w, h, riseSetEvents, selectedBodyId);
      }

      // 8. 主要山頂ラベル
      if (skyline && showPeaks) {
        this._drawPeakLabels(ctx, w, h, skyline);
      }

      // 8.5. 山頂出没スポット検索で選択中の「目標の山頂」マーカーをパノラマ上にも強調表示
      if (skyline && state.summitFinder && state.summitFinder.enabled && state.summitFinder.peak) {
        this._drawTargetSummitMarker(ctx, w, h, skyline, state.summitFinder.peak);
      }

      // 9. マウスホバー時のクロスヘア＆方位・仰角・山の距離標高ツールチップ
      if (this.hoverPos && !this.dragging) {
        this._drawCrosshair(ctx, w, h, skyline);
      }

      // 10. 上部コンパスバー
      this._drawCompassBar(ctx, w);

      ctx.restore();
    }

    _drawGrid(ctx, w, h, isNight) {
      const pxPerDeg = w / this.fovDeg;
      ctx.save();
      ctx.lineWidth = 1;
      ctx.font = '11px "Segoe UI", sans-serif';

      // 水平仰角線 (0°強調、画角に応じた刻み)
      const altStep = this.fovDeg > 90 ? 10 : this.fovDeg > 35 ? 5 : this.fovDeg > 12 ? 2 : this.fovDeg > 4 ? 1 : this.fovDeg > 1.5 ? 0.5 : this.fovDeg > 0.6 ? 0.2 : 0.1;
      const minAlt = Math.floor((this.centerAlt - (h / pxPerDeg) * 0.6) / altStep) * altStep;
      const maxAlt = Math.ceil((this.centerAlt + (h / pxPerDeg) * 0.6) / altStep) * altStep;

      for (let alt = minAlt; alt <= maxAlt + 1e-6; alt += altStep) {
        const altClean = Math.round(alt * 100) / 100;
        const y = h * 0.5 - (altClean - this.centerAlt) * pxPerDeg;
        if (y < 24 || y > h - 10) continue;
        ctx.strokeStyle = altClean === 0
          ? 'rgba(56, 189, 248, 0.45)'
          : isNight ? 'rgba(255, 255, 255, 0.10)' : 'rgba(255, 255, 255, 0.18)';
        ctx.setLineDash(altClean === 0 ? [5, 4] : []);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();

        ctx.fillStyle = altClean === 0 ? 'rgba(125, 211, 252, 0.9)' : 'rgba(226, 232, 240, 0.65)';
        ctx.fillText(altClean === 0 ? '0° (理論水平線)' : `${altClean > 0 ? '+' : ''}${altClean}°`, 8, y - 4);
      }
      ctx.setLineDash([]);

      // 垂直方位角線
      const azStep = this.fovDeg > 110 ? 30 : this.fovDeg > 50 ? 15 : this.fovDeg > 15 ? 5 : this.fovDeg > 5 ? 2 : this.fovDeg > 1.5 ? 0.5 : this.fovDeg > 0.6 ? 0.2 : 0.1;
      const startAz = Math.floor((this.centerAz - this.fovDeg * 0.55) / azStep) * azStep;
      const endAz = Math.ceil((this.centerAz + this.fovDeg * 0.55) / azStep) * azStep;
      for (let a = startAz; a <= endAz + 1e-6; a += azStep) {
        const normAz = ((Math.round(a * 100) / 100) % 360 + 360) % 360;
        const p = this.azAltToScreen(normAz, 0, w, h);
        ctx.strokeStyle = (normAz % 90 === 0)
          ? 'rgba(255, 255, 255, 0.22)'
          : 'rgba(255, 255, 255, 0.08)';
        ctx.beginPath();
        ctx.moveTo(p.x, 24);
        ctx.lineTo(p.x, h);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawTracks(ctx, w, h, tracks, selectedBodyId) {
      ctx.save();
      for (const [bodyId, pts] of Object.entries(tracks)) {
        if (!pts || pts.length < 2) continue;
        const meta = Celestial.getBodyMeta(bodyId);
        if (!meta) continue;
        const isSel = bodyId === selectedBodyId;
        if (!isSel && bodyId !== 'Sun' && bodyId !== 'Moon') continue;

        ctx.strokeStyle = isSel ? meta.color : `${meta.color}66`;
        ctx.lineWidth = isSel ? 2.0 : 1.1;
        ctx.setLineDash(isSel ? [] : [4, 4]);

        ctx.beginPath();
        let penDown = false;
        let prevX = null;
        for (const pt of pts) {
          const dAz = wrapAngleDiff(pt.azimuth, this.centerAz);
          if (Math.abs(dAz) > this.fovDeg * 0.65 || pt.altApp < -12) {
            penDown = false;
            continue;
          }
          const s = this.azAltToScreen(pt.azimuth, pt.altApp, w, h);
          if (!penDown || (prevX !== null && Math.abs(s.x - prevX) > w * 0.4)) {
            ctx.moveTo(s.x, s.y);
            penDown = true;
          } else {
            ctx.lineTo(s.x, s.y);
          }
          prevX = s.x;
        }
        ctx.stroke();

        // 選択中天体の1時間ごとの時刻目盛り
        if (isSel) {
          ctx.setLineDash([]);
          ctx.fillStyle = meta.color;
          ctx.font = '10px "Segoe UI", sans-serif';
          for (const pt of pts) {
            if (pt.minutes % 60 !== 0 || pt.altApp < -2) continue;
            const dAz = wrapAngleDiff(pt.azimuth, this.centerAz);
            if (Math.abs(dAz) > this.fovDeg * 0.48) continue;
            const s = this.azAltToScreen(pt.azimuth, pt.altApp, w, h);
            if (s.y < 30 || s.y > h - 20) continue;
            ctx.beginPath();
            ctx.arc(s.x, s.y, 2.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillText(`${String(Math.floor(pt.minutes / 60) % 24).padStart(2, '0')}時`, s.x + 5, s.y - 4);
          }
        }
      }
      ctx.restore();
    }

    _drawRefractionGhosts(ctx, w, h, bodies, diskScale) {
      const pxPerDeg = w / this.fovDeg;
      const scaleMult = diskScale || 1.0;

      for (const meta of Celestial.getActiveBodies()) {
        const b = bodies[meta.id];
        if (!b) continue;
        const dAz = wrapAngleDiff(b.azimuth, this.centerAz);
        if (Math.abs(dAz) > this.fovDeg * 0.6) continue;
        if (b.altApp < -8) continue;
        if ((b.altApp - b.altTrue) <= 0.02) continue;

        const appPos = this.azAltToScreen(b.azimuth, b.altApp, w, h);
        const truePos = this.azAltToScreen(b.azimuth, b.altTrue, w, h);
        const isBig = meta.id === 'Sun' || meta.id === 'Moon';
        const rTrue = isBig ? Math.max(2.0, (b.angularDiamDeg * 0.5) * pxPerDeg * scaleMult) : 4.5;

        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.82)';
        ctx.lineWidth = 1.25;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(truePos.x, truePos.y, rTrue, 0, Math.PI * 2);
        ctx.stroke();

        // 屈折シフト線
        ctx.beginPath();
        ctx.moveTo(truePos.x, truePos.y);
        ctx.lineTo(appPos.x, appPos.y);
        ctx.stroke();
        ctx.restore();
      }
    }

    _drawCelestialBodies(ctx, w, h, bodies, atmoParams, selectedBodyId, diskScale) {
      const pxPerDeg = w / this.fovDeg;
      const scaleMult = diskScale || 1.0;

      for (const meta of Celestial.getActiveBodies()) {
        const b = bodies[meta.id];
        if (!b) continue;
        const dAz = wrapAngleDiff(b.azimuth, this.centerAz);
        if (Math.abs(dAz) > this.fovDeg * 0.6) continue;
        if (b.altApp < -8) continue;

        const appPos = this.azAltToScreen(b.azimuth, b.altApp, w, h);
        const ext = Atmosphere.computeExtinctionRGB(b.altApp, atmoParams);

        if (meta.isCustomTarget) {
          this._drawCustomDeepSkyTarget(ctx, appPos.x, appPos.y, b, ext, pxPerDeg, meta.id === selectedBodyId);
          continue;
        }

        if (meta.id === 'Sun') {
          const rx = Math.max(2.0, (b.angularDiamDeg * 0.5) * pxPerDeg * scaleMult);
          const flatRatio = 1 - (b.distortion.flatteningPercent || 0) / 100;
          const ry = Math.max(1.5, rx * flatRatio);

          // 太陽コロナ・グロー
          const rC = Math.round(255 * ext.r);
          const gC = Math.round(245 * ext.g);
          const bC = Math.round(210 * ext.b);
          const glow = ctx.createRadialGradient(appPos.x, appPos.y, rx * 0.4, appPos.x, appPos.y, rx * 4.5);
          glow.addColorStop(0, `rgba(${rC}, ${gC}, ${bC}, 0.85)`);
          glow.addColorStop(0.35, `rgba(${rC}, ${Math.round(gC * 0.85)}, ${Math.round(bC * 0.5)}, 0.35)`);
          glow.addColorStop(1, 'rgba(255, 160, 60, 0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(appPos.x, appPos.y, rx * 4.5, 0, Math.PI * 2);
          ctx.fill();

          // 扁平化した太陽円盤
          ctx.save();
          ctx.translate(appPos.x, appPos.y);
          ctx.scale(1, ry / rx);
          const discGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
          discGrad.addColorStop(0, `rgb(${Math.min(255, rC + 25)}, ${Math.min(255, gC + 20)}, ${Math.min(255, bC + 15)})`);
          discGrad.addColorStop(0.82, `rgb(${rC}, ${gC}, ${bC})`);
          discGrad.addColorStop(1, `rgb(${Math.round(rC * 0.88)}, ${Math.round(gC * 0.72)}, ${Math.round(bC * 0.55)})`);
          ctx.fillStyle = discGrad;
          ctx.beginPath();
          ctx.arc(0, 0, rx, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

        } else if (meta.id === 'Moon') {
          const rx = Math.max(2.0, (b.angularDiamDeg * 0.5) * pxPerDeg * scaleMult);
          const flatRatio = 1 - (b.distortion.flatteningPercent || 0) / 100;
          const ry = Math.max(1.5, rx * flatRatio);
          this._drawMoonDiscSmall(ctx, appPos.x, appPos.y, rx, ry, b, ext);

        } else {
          // 惑星
          const isSel = meta.id === selectedBodyId;
          const baseR = Math.max(2.6, Math.min(6.5, (3.2 - b.mag * 0.55)));
          const r = isSel ? Math.max(baseR, 5.2) : baseR;
          const rC = Math.round(parseInt(meta.color.slice(1, 3), 16) * ext.r);
          const gC = Math.round(parseInt(meta.color.slice(3, 5), 16) * ext.g);
          const bC = Math.round(parseInt(meta.color.slice(5, 7), 16) * ext.b);

          // 輝点のグロー
          const g = ctx.createRadialGradient(appPos.x, appPos.y, 0.5, appPos.x, appPos.y, r * 3.2);
          g.addColorStop(0, `rgba(${rC}, ${gC}, ${bC}, 0.95)`);
          g.addColorStop(0.4, `rgba(${rC}, ${gC}, ${bC}, 0.35)`);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(appPos.x, appPos.y, r * 3.2, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = `rgb(${rC}, ${gC}, ${bC})`;
          ctx.beginPath();
          ctx.arc(appPos.x, appPos.y, r, 0, Math.PI * 2);
          ctx.fill();

          // 土星の環（アイコン強調）
          if (meta.id === 'Saturn' && r >= 3.5) {
            ctx.save();
            ctx.strokeStyle = `rgba(${rC}, ${gC}, ${bC}, 0.85)`;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.ellipse(appPos.x, appPos.y, r * 2.1, r * 0.65, -0.35, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          if (isSel) {
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.arc(appPos.x, appPos.y, r + 5, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      }
    }

    /**
     * パノラマ上の月の満ち欠け＋正確な傾き＋扁平化＋大気赤化描画
     */
    _drawMoonDiscSmall(ctx, cx, cy, rx, ry, moon, ext) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);

      // 外周のほのかな月光グロー
      const glow = ctx.createRadialGradient(0, 0, rx * 0.6, 0, 0, rx * 2.8);
      glow.addColorStop(0, `rgba(${Math.round(235 * ext.r)}, ${Math.round(240 * ext.g)}, ${Math.round(255 * ext.b)}, ${0.28 * moon.phaseFraction})`);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, rx * 2.8, 0, Math.PI * 2);
      ctx.fill();

      // 地球照（暗部）ベース円
      ctx.fillStyle = 'rgba(42, 54, 78, 0.72)';
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();

      // 正確な明暗境界線の傾きに合わせて回転し、光っている部分を描画
      // brightLimbAngleDeg: 天頂(上)から時計回りの明るい縁方向。
      // Canvas座標で「右方向 (+x)」を明るい縁にするには rot = brightLimbAngleDeg - 90°
      const rotRad = ((moon.brightLimbAngleDeg || 90) - 90) * DEG2RAD;
      ctx.rotate(rotRad);

      const f = moon.phaseFraction; // 0=新月, 0.5=半月, 1=満月
      const litColor = `rgb(${Math.round(246 * ext.r)}, ${Math.round(242 * ext.g)}, ${Math.round(230 * ext.b)})`;
      ctx.fillStyle = litColor;

      if (f > 0.005) {
        ctx.beginPath();
        // 右半円（常に太陽側）
        ctx.arc(0, 0, rx, -Math.PI / 2, Math.PI / 2, false);
        // 明暗境界楕円のX半径: f=0 -> +rx (細い三日月), f=0.5 -> 0 (半月), f=1 -> -rx (満月)
        const k = Math.cos(moon.phaseAngleDeg * DEG2RAD); // 1=満月, 0=半月, -1=新月
        const termRx = Math.abs(k) * rx;
        if (k >= 0) {
          // 満月側 (左にも膨らむ)
          ctx.ellipse(0, 0, termRx, rx, 0, Math.PI / 2, -Math.PI / 2, false);
        } else {
          // 三日月側 (右側にえぐれる)
          ctx.ellipse(0, 0, termRx, rx, 0, Math.PI / 2, -Math.PI / 2, true);
        }
        ctx.closePath();
        ctx.fill();
      }

      // 細い輪郭リング（新月付近でも位置が分かるように）
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.35)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();
    }

    /**
     * 追加選択天体（星団・星雲・銀河・恒星・彗星）をパノラマ上に種別ごとに描画
     */
    _drawCustomDeepSkyTarget(ctx, cx, cy, b, ext, pxPerDeg, isSel) {
      ctx.save();
      const hex = b.color || '#c4b5fd';
      const rC = Math.round(parseInt(hex.slice(1, 3), 16) * ext.r);
      const gC = Math.round(parseInt(hex.slice(3, 5), 16) * ext.g);
      const bC = Math.round(parseInt(hex.slice(5, 7), 16) * ext.b);
      const angR = Math.max(7, Math.min(48, (b.angularDiamDeg || 0.5) * 0.5 * pxPerDeg));

      if (b.kind === 'comet') {
        // 彗星: 反太陽方向へ伸びるイオン・ダストの尾＋青緑のコマ＋核
        const tv = b.tailVec || { x: -0.5, y: 0.85 };
        const tailLen = Math.max(24, angR * 3.8);
        const angle = Math.atan2(-tv.y, tv.x); // Canvasは下が+y
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        const tailGrad = ctx.createLinearGradient(0, 0, tailLen, 0);
        tailGrad.addColorStop(0, `rgba(${rC}, ${gC}, ${bC}, 0.72)`);
        tailGrad.addColorStop(0.45, `rgba(${rC}, ${gC}, ${bC}, 0.25)`);
        tailGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = tailGrad;
        ctx.beginPath();
        ctx.moveTo(0, -3.2);
        ctx.lineTo(tailLen, -tailLen * 0.19);
        ctx.lineTo(tailLen, tailLen * 0.19);
        ctx.lineTo(0, 3.2);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        const coma = ctx.createRadialGradient(cx, cy, 1, cx, cy, Math.max(10, angR * 0.9));
        coma.addColorStop(0, `rgba(255, 255, 255, 0.95)`);
        coma.addColorStop(0.35, `rgba(${rC}, ${gC}, ${bC}, 0.65)`);
        coma.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = coma;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(10, angR * 0.9), 0, Math.PI * 2);
        ctx.fill();
      } else if (b.kind === 'cluster' || b.kind === 'globular') {
        // 散開星団・球状星団: ほのかな背景グロー＋複数の微星点
        const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, angR * 1.4);
        g.addColorStop(0, `rgba(${rC}, ${gC}, ${bC}, ${b.kind === 'globular' ? 0.65 : 0.32})`);
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, angR * 1.4, 0, Math.PI * 2);
        ctx.fill();

        const pts = b.kind === 'globular'
          ? [[0,0,2.2],[3,-2,1.2],[-3,2,1.2],[2,3,1.1],[-2,-3,1.1],[5,1,0.9],[-5,-1,0.9],[1,-5,0.9],[-1,5,0.9]]
          : [[-0.45,-0.2,1.8],[0.15,-0.35,2.0],[0.55,0.1,1.6],[-0.15,0.3,1.7],[0.35,0.45,1.3],[-0.6,0.35,1.2],[0.0,-0.05,1.9]];
        for (const [ox, oy, sr] of pts) {
          const px = b.kind === 'globular' ? cx + ox : cx + ox * angR;
          const py = b.kind === 'globular' ? cy + oy : cy + oy * angR;
          ctx.fillStyle = '#f8fafc';
          ctx.beginPath();
          ctx.arc(px, py, sr, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (b.kind === 'galaxy') {
        // 銀河: 傾いた楕円ハロー＋明るい中心核
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(-0.45);
        ctx.scale(1, 0.42);
        const g = ctx.createRadialGradient(0, 0, 1, 0, 0, angR * 1.5);
        g.addColorStop(0, `rgba(255, 250, 235, 0.92)`);
        g.addColorStop(0.38, `rgba(${rC}, ${gC}, ${bC}, 0.52)`);
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, angR * 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (b.kind === 'nebula') {
        // 星雲: 淡く広がるガス雲グロー
        const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, angR * 1.45);
        g.addColorStop(0, `rgba(255, 240, 250, 0.85)`);
        g.addColorStop(0.4, `rgba(${rC}, ${gC}, ${bC}, 0.48)`);
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, angR * 1.45, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // 恒星ターゲット
        const g = ctx.createRadialGradient(cx, cy, 0.5, cx, cy, 14);
        g.addColorStop(0, `rgba(255, 255, 255, 0.98)`);
        g.addColorStop(0.35, `rgba(${rC}, ${gC}, ${bC}, 0.55)`);
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, 14, 0, Math.PI * 2);
        ctx.fill();
      }

      // 選択リング（破線）
      if (isSel) {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
        ctx.lineWidth = 1.3;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(10, angR * 0.95), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    /**
     * 海面（水平線 eyeDipDeg 以下）を描画。山のない海方向でも水平線に沈む天体を正しく遮蔽する。
     */
    _drawSeaSurface(ctx, w, h, skyline, sun, sunAlt, palette) {
      const seaAlt = Number.isFinite(skyline.eyeDipDeg) ? skyline.eyeDipDeg : 0;
      const ySea = this.azAltToScreen(this.centerAz, seaAlt, w, h).y;
      if (ySea >= h) return;

      const topY = Math.max(0, ySea);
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
        seaBot = [12, 22, 42];
      } else {
        seaTop = [52, 102, 148];
        seaBot = [16, 46, 84];
      }

      const grad = ctx.createLinearGradient(0, topY, 0, h);
      grad.addColorStop(0, `rgb(${seaTop[0]}, ${seaTop[1]}, ${seaTop[2]})`);
      grad.addColorStop(1, `rgb(${seaBot[0]}, ${seaBot[1]}, ${seaBot[2]})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, topY, w, h - topY);

      // 太陽方向の海面の照り返し（光の道）
      if (sun && sunAlt > -10 && sunAlt < 35) {
        const sunPos = this.azAltToScreen(sun.azimuth, seaAlt, w, h);
        const reflW = Math.max(80, w * 0.22);
        const reflGrad = ctx.createRadialGradient(sunPos.x, topY, 4, sunPos.x, topY + (h - topY) * 0.25, reflW);
        const a = sunAlt < 6 ? 0.35 : 0.18;
        reflGrad.addColorStop(0, `rgba(${palette.glow[0]}, ${palette.glow[1]}, ${palette.glow[2]}, ${a})`);
        reflGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = reflGrad;
        ctx.fillRect(0, topY, w, h - topY);
      }

      // 水平線ライン
      if (ySea >= 24 && ySea <= h) {
        ctx.strokeStyle = isNight ? 'rgba(125, 211, 252, 0.38)' : 'rgba(224, 242, 254, 0.48)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, ySea);
        ctx.lineTo(w, ySea);
        ctx.stroke();
      }
    }

    /**
     * 6層の距離帯山並みを奥から手前へ空気遠近法グラデーションで描画
     */
    _drawMountainLayers(ctx, w, h, skyline, sunAlt, palette) {
      const pxPerDeg = w / this.fovDeg;
      const samples = Math.min(w, 900);
      const isNight = sunAlt < -5;
      const isTwilight = sunAlt >= -5 && sunAlt < 6;

      // 奥のレイヤー(index 0: 80-155km)から手前のレイヤー(index 5: 0-2.2km)まで順に塗る
      const numLayers = skyline.layers.length;
      const obsElev = skyline.observerElevM || 0;
      const refK = skyline.refractionK ?? 0.13;
      const curvFactor = (1 - refK) / (2 * 6371000);
      const eyeDipDeg = Number.isFinite(skyline.eyeDipDeg) ? skyline.eyeDipDeg : 0;
      const dHorizon = obsElev > 0
        ? Math.sqrt(2 * 6371000 * obsElev / Math.max(0.1, 1 - refK))
        : 0;

      for (let b = 0; b < numLayers; b++) {
        const layerAlt = skyline.layers[b];
        const depthT = b / (numLayers - 1); // 0 = 最遠, 1 = 最近景

        // この距離帯の手前側の海面仰角（山・島の裾野が海面に接するライン）
        // 水平線距離(dHorizon)より奥の距離帯は、水平線(eyeDipDeg)で底辺を止める
        // 最近景(b === numLayers - 1)の陸地は足元(画面下端)まで塗る
        let baseY;
        if (b === numLayers - 1) {
          baseY = h + 10;
        } else {
          const dMin = skyline.layerBands[b].minM;
          const seaAltBand = (dMin >= dHorizon)
            ? eyeDipDeg
            : Math.min(eyeDipDeg, Math.atan(-obsElev / dMin - curvFactor * dMin) * (180 / Math.PI));
          baseY = Math.min(h + 10, h * 0.5 - (seaAltBand - this.centerAlt) * pxPerDeg);
        }

        // 時間帯・距離に応じた山の色（遠景ほど空の地平線色に溶け込む空気遠近法）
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
          // 昼間：手前は深い濃緑〜藍、遠景は霞んだ青灰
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

        // 陸地・山が存在する連続区間ごとにポリゴンを構築（海の方位は塗らず海面を残す）
        const segments = [];
        let currSeg = null;
        let minY = h;
        for (let i = 0; i <= samples; i++) {
          const sx = (i / samples) * w;
          const az = ((this.centerAz + (sx - w * 0.5) / pxPerDeg) % 360 + 360) % 360;
          const fIdx = az / skyline.azStepDeg;
          const i0 = Math.floor(fIdx) % skyline.count;
          const i1 = (i0 + 1) % skyline.count;
          const frac = fIdx - Math.floor(fIdx);
          const a0 = layerAlt[i0];
          const a1 = layerAlt[i1];

          const has0 = a0 > -19;
          const has1 = a1 > -19;
          if (!has0 && !has1) {
            if (currSeg) {
              segments.push(currSeg);
              currSeg = null;
            }
            continue;
          }

          const alt = (has0 && has1)
            ? a0 + (a1 - a0) * frac
            : (has0 ? a0 : a1);
          const sy = h * 0.5 - (alt - this.centerAlt) * pxPerDeg;
          if (sy >= baseY) {
            if (currSeg) {
              segments.push(currSeg);
              currSeg = null;
            }
            continue;
          }
          if (sy < minY) minY = sy;

          if (!currSeg) currSeg = [];
          currSeg.push({ x: sx, y: sy });
        }
        if (currSeg) segments.push(currSeg);
        if (segments.length === 0) continue;

        const grad = ctx.createLinearGradient(0, Math.max(0, minY), 0, Math.max(minY + 10, baseY));
        grad.addColorStop(0, `rgb(${Math.round(baseR)}, ${Math.round(baseG)}, ${Math.round(baseB)})`);
        grad.addColorStop(1, `rgb(${Math.round(baseR * 0.58)}, ${Math.round(baseG * 0.62)}, ${Math.round(baseB * 0.72)})`);
        ctx.fillStyle = grad;
        ctx.strokeStyle = isNight
          ? `rgba(148, 175, 215, ${(0.08 + (1 - depthT) * 0.14).toFixed(2)})`
          : `rgba(220, 235, 255, ${(0.12 + (1 - depthT) * 0.22).toFixed(2)})`;
        ctx.lineWidth = b === numLayers - 1 ? 1.2 : 0.85;

        for (const seg of segments) {
          if (seg.length < 2) continue;
          ctx.beginPath();
          ctx.moveTo(seg[0].x, baseY);
          for (let k = 0; k < seg.length; k++) {
            ctx.lineTo(seg[k].x, seg[k].y);
          }
          ctx.lineTo(seg[seg.length - 1].x, baseY);
          ctx.closePath();
          ctx.fill();

          // 稜線上辺のみハイライト描画（海面底辺に不要な線を引かない）
          ctx.beginPath();
          ctx.moveTo(seg[0].x, seg[0].y);
          for (let k = 1; k < seg.length; k++) {
            ctx.lineTo(seg[k].x, seg[k].y);
          }
          ctx.stroke();
        }
      }

      // 最外郭の全体スカイライン線（くっきりした稜線輪郭）
      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const sx = (i / samples) * w;
        const az = ((this.centerAz + (sx - w * 0.5) / pxPerDeg) % 360 + 360) % 360;
        const alt = skyline.getHorizonAlt(az);
        const sy = h * 0.5 - (alt - this.centerAlt) * pxPerDeg;
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.strokeStyle = isNight ? 'rgba(125, 211, 252, 0.35)' : 'rgba(255, 255, 255, 0.32)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }

    _drawCelestialLabels(ctx, w, h, bodies, skyline, selectedBodyId) {
      ctx.save();
      ctx.font = '600 11px "Segoe UI", sans-serif';

      for (const meta of Celestial.getActiveBodies()) {
        const b = bodies[meta.id];
        if (!b) continue;
        const dAz = wrapAngleDiff(b.azimuth, this.centerAz);
        if (Math.abs(dAz) > this.fovDeg * 0.5) continue;
        if (b.altApp < -5) continue;

        const pos = this.azAltToScreen(b.azimuth, b.altApp, w, h);
        if (pos.y < 28 || pos.y > h - 18) continue;

        const horAlt = skyline ? skyline.getHorizonAlt(b.azimuth) : 0;
        const hidden = b.altApp + b.angularDiamDeg * 0.5 < horAlt;
        const isSel = meta.id === selectedBodyId;

        const label = `${meta.symbol} ${meta.name}${hidden ? ' (山陰)' : ''}`;
        const tw = ctx.measureText(label).width;
        const lx = pos.x + 12;
        const ly = pos.y - 8;

        ctx.fillStyle = isSel ? 'rgba(14, 116, 144, 0.85)' : 'rgba(15, 23, 42, 0.72)';
        ctx.strokeStyle = isSel ? '#38bdf8' : 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = 1;
        this._roundRect(ctx, lx - 4, ly - 11, tw + 8, 16, 4);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = hidden ? '#94a3b8' : meta.color;
        ctx.fillText(label, lx, ly + 1);
      }
      ctx.restore();
    }

    _drawRiseSetMarkers(ctx, w, h, riseSetEvents, selectedBodyId) {
      const info = riseSetEvents[selectedBodyId];
      if (!info) return;

      ctx.save();
      ctx.font = '600 10px "Segoe UI", sans-serif';
      for (const ev of info.terrainEvents) {
        const dAz = wrapAngleDiff(ev.azimuth, this.centerAz);
        if (Math.abs(dAz) > this.fovDeg * 0.5) continue;
        const pos = this.azAltToScreen(ev.azimuth, ev.horizonAlt, w, h);

        const col = ev.type === 'rise' ? '#fbbf24' : '#f87171';
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        const tag = `${ev.type === 'rise' ? '▲出' : '▼没'} ${formatTimeHM(ev.date)}`;
        const tw = ctx.measureText(tag).width;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        this._roundRect(ctx, pos.x - tw / 2 - 4, pos.y + 8, tw + 8, 16, 4);
        ctx.fill();
        ctx.fillStyle = col;
        ctx.fillText(tag, pos.x - tw / 2, pos.y + 19);
      }
      ctx.restore();
    }

    _drawPeakLabels(ctx, w, h, skyline) {
      if (!skyline.visiblePeaks || skyline.visiblePeaks.length === 0) return;
      ctx.save();
      ctx.font = '11px "Segoe UI", sans-serif';

      const placedBoxes = [];
      for (const peak of skyline.visiblePeaks) {
        const dAz = wrapAngleDiff(peak.azimuth, this.centerAz);
        if (Math.abs(dAz) > this.fovDeg * 0.48) continue;

        const pos = this.azAltToScreen(peak.azimuth, peak.altDeg, w, h);
        if (pos.y < 44 || pos.y > h - 30) continue;

        const text = `${peak.name} ${peak.elev}m`;
        const sub = `${peak.distanceKm.toFixed(1)}km`;
        const tw = Math.max(ctx.measureText(text).width, ctx.measureText(sub).width) + 10;
        const lx = pos.x - tw / 2;
        const ly = pos.y - 34;

        // 重なり回避
        const overlaps = placedBoxes.some(
          (b) => !(lx + tw + 6 < b.x || lx > b.x + b.w + 6 || ly + 26 < b.y || ly > b.y + b.h + 6)
        );
        if (overlaps) continue;
        placedBoxes.push({ x: lx, y: ly, w: tw, h: 24 });

        // 指示線
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.65)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pos.x, pos.y - 2);
        ctx.lineTo(pos.x, ly + 22);
        ctx.stroke();

        // ラベル本体
        ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
        this._roundRect(ctx, lx, ly, tw, 23, 4);
        ctx.fill();

        ctx.fillStyle = '#f8fafc';
        ctx.fillText(text, lx + 5, ly + 11);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '9.5px "Segoe UI", sans-serif';
        ctx.fillText(sub, lx + 5, ly + 20);
        ctx.font = '11px "Segoe UI", sans-serif';
      }
      ctx.restore();
    }

    /**
     * オプション機能（山頂出没スポット）で選択中の「目標の山頂」をパノラマ上に金色マーカーで強調表示
     */
    _drawTargetSummitMarker(ctx, w, h, skyline, peak) {
      if (!peak || !window.TerrainEngine) return;
      const bd = TerrainEngine.bearingAndDistance(skyline.lat, skyline.lon, peak.lat, peak.lon);
      if (bd.distanceM < 100) return;

      const k = skyline.refractionK ?? 0.13;
      const curvFactor = (1 - k) / (2 * 6371000);
      const obsElev = skyline.observerElevM || 0;
      const summitAltDeg = Math.atan((peak.elev - obsElev) / bd.distanceM - curvFactor * bd.distanceM) * (180 / Math.PI);
      const horAlt = skyline.getHorizonAlt(bd.azimuth);
      const occluded = summitAltDeg < horAlt - 0.18;
      const distKm = (bd.distanceM / 1000).toFixed(1);

      const dAz = wrapAngleDiff(bd.azimuth, this.centerAz);
      ctx.save();
      ctx.font = 'bold 11.5px "Segoe UI", "Meiryo", sans-serif';

      // 視野外にある場合は左右端に方向インジケータを表示
      if (Math.abs(dAz) > this.fovDeg * 0.49) {
        const isRight = dAz > 0;
        const text = isRight
          ? `⛰️ 目標: ${peak.name} (${bd.azimuth.toFixed(0)}°) ▶`
          : `◀ ⛰️ 目標: ${peak.name} (${bd.azimuth.toFixed(0)}°)`;
        const tw = ctx.measureText(text).width;
        const bx = isRight ? w - tw - 18 : 10;
        const by = 36;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.4;
        this._roundRect(ctx, bx, by, tw + 12, 22, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fde68a';
        ctx.fillText(text, bx + 6, by + 15);
        ctx.restore();
        return;
      }

      const pos = this.azAltToScreen(bd.azimuth, summitAltDeg, w, h);
      const py = Math.max(30, Math.min(h - 14, pos.y));

      // 目標山頂のレティクル（金色二重円＋十字）
      ctx.strokeStyle = occluded ? 'rgba(251, 191, 36, 0.65)' : '#fbbf24';
      ctx.lineWidth = 1.8;
      ctx.setLineDash(occluded ? [3, 3] : []);
      ctx.beginPath();
      ctx.arc(pos.x, py, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(pos.x, py, 3, 0, Math.PI * 2);
      ctx.fill();

      // 引き出し線＋ラベルボックス
      const label = `⛰️ 目標: ${peak.name} (${Math.round(peak.elev)}m / ${distKm}km)${occluded ? ' [山陰]' : ''}`;
      const tw = ctx.measureText(label).width;
      const boxW = tw + 14;
      const boxH = 22;
      const lx = Math.max(8, Math.min(w - boxW - 8, pos.x - boxW * 0.5));
      const ly = Math.max(30, py - 38);

      ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(pos.x, py - 9);
      ctx.lineTo(pos.x, ly + boxH);
      ctx.stroke();

      ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.4;
      this._roundRect(ctx, lx, ly, boxW, boxH, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#fef08a';
      ctx.fillText(label, lx + 7, ly + 15);
      ctx.restore();
    }

    _drawCrosshair(ctx, w, h, skyline) {
      const { x, y } = this.hoverPos;
      const pt = this.screenToAzAlt(x, y, w, h);
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x, 24);
      ctx.lineTo(x, h);
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
      ctx.setLineDash([]);

      let infoStr = `方位 ${pt.az.toFixed(1)}° (${Celestial.azimuthToCompass(pt.az)})  仰角 ${pt.alt >= 0 ? '+' : ''}${pt.alt.toFixed(2)}°`;
      if (skyline) {
        const hi = skyline.getHorizonInfo(pt.az);
        infoStr += `  |  稜線 ${hi.altDeg >= 0 ? '+' : ''}${hi.altDeg.toFixed(2)}° (${(hi.distM / 1000).toFixed(1)}km / 標高${Math.round(hi.elevM)}m)`;
      }

      ctx.font = '11px "Segoe UI", monospace';
      const tw = ctx.measureText(infoStr).width + 14;
      const bx = Math.min(w - tw - 8, Math.max(8, x + 12));
      const by = Math.max(30, y - 28);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      this._roundRect(ctx, bx, by, tw, 22, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(infoStr, bx + 7, by + 15);
      ctx.restore();
    }

    _drawCompassBar(ctx, w) {
      const pxPerDeg = w / this.fovDeg;
      ctx.save();
      ctx.fillStyle = 'rgba(10, 15, 30, 0.72)';
      ctx.fillRect(0, 0, w, 24);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.beginPath();
      ctx.moveTo(0, 24);
      ctx.lineTo(w, 24);
      ctx.stroke();

      const labels = {
        0: 'N 北', 45: 'NE 北東', 90: 'E 東', 135: 'SE 南東',
        180: 'S 南', 225: 'SW 南西', 270: 'W 西', 315: 'NW 北西',
      };
      ctx.font = '600 11px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';

      const step = this.fovDeg > 100 ? 15 : this.fovDeg > 40 ? 10 : this.fovDeg > 15 ? 5 : this.fovDeg > 5 ? 2 : this.fovDeg > 1.5 ? 0.5 : this.fovDeg > 0.6 ? 0.2 : 0.1;
      const start = Math.floor((this.centerAz - this.fovDeg * 0.55) / step) * step;
      const end = Math.ceil((this.centerAz + this.fovDeg * 0.55) / step) * step;

      for (let a = start; a <= end + 1e-6; a += step) {
        const norm = ((Math.round(a * 100) / 100) % 360 + 360) % 360;
        const x = w * 0.5 + wrapAngleDiff(norm, this.centerAz) * pxPerDeg;
        if (x < 0 || x > w) continue;

        if (labels[norm]) {
          ctx.fillStyle = norm === 0 ? '#f87171' : '#7dd3fc';
          ctx.fillText(labels[norm], x, 16);
        } else {
          ctx.fillStyle = '#94a3b8';
          ctx.font = '10px "Segoe UI", monospace';
          ctx.fillText(`${norm}°`, x, 16);
          ctx.font = '600 11px "Segoe UI", sans-serif';
        }
      }
      ctx.textAlign = 'left';
      ctx.restore();
    }

    _roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    }
  }

  return { Controller };
})();
