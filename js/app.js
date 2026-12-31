/**
 * app.js
 * アプリケーション全体の状態管理・イベント連携・DEM非同期更新・アニメーション再生。
 */

(() => {
  // 初期状態: 熊本市（熊本城付近・阿蘇方面を望む）
  const now = new Date();
  const state = {
    lat: 32.8062,
    lon: 130.7058,
    groundElevM: 48,
    eyeOffsetM: 2,
    date: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 6, 30, 0),
    selectedBodyId: 'Sun',

    atmoParams: {
      enabled: true,
      tempC: 10,
      pressureHpa: 1013,
      mirageMode: 'standard',
      mirageStrength: 1.0,
      dispersionBoost: 1.5,
    },

    showTracks: true,
    showGhostNoRefraction: true,
    showPeaks: true,
    diskScale: 1.0,
    teleFovDeg: 2.0,

    // 計算済みキャッシュ
    skyline: null,
    localSkyline: null,
    localSkylineKey: '',
    bodies: null,
    tracks: null,
    tracksDateKey: '',
    riseSetEvents: null,
    riseSetKey: '',

    // アニメーション再生
    playing: false,
    playSpeedMinPerSec: 2,
    lastFrameTime: 0,
    loadToken: 0,

    // オプション機能: 山頂×天体出没スポット検索（半径50km・標高考慮）
    summitFinder: {
      enabled: false,
      peak: null,
      customPeak: null,
      eventFilter: 'both',
      showOccluded: true,
      maxRadiusKm: 50,
      result: null,
      token: 0,
      lastKey: '',
    },
  };

  // DOM 要素参照
  const el = {
    presetSelect: document.getElementById('preset-select'),
    searchForm: document.getElementById('search-form'),
    searchInput: document.getElementById('search-input'),
    btnGps: document.getElementById('btn-gps'),
    btnMapGps: document.getElementById('btn-map-gps'),
    btnViewMode: document.getElementById('btn-view-mode'),
    demStatus: document.getElementById('dem-status'),
    demStatusText: document.getElementById('dem-status-text'),
    demOverlay: document.getElementById('dem-progress-overlay'),
    demProgressText: document.getElementById('dem-progress-text'),
    demProgressFill: document.getElementById('dem-progress-fill'),

    panoramaCanvas: document.getElementById('panorama-canvas'),
    telephotoCanvas: document.getElementById('telephoto-canvas'),
    moonMiniCanvas: document.getElementById('moon-mini-canvas'),

    cameraReadout: document.getElementById('camera-readout'),
    bodySelector: document.getElementById('body-selector'),
    selExtraBody: document.getElementById('sel-extra-body'),
    customTargetModal: document.getElementById('custom-target-modal'),
    btnCustomTargetClose: document.getElementById('btn-custom-target-close'),
    btnCustomTargetCancel: document.getElementById('btn-custom-target-cancel'),
    btnCustomTargetApply: document.getElementById('btn-custom-target-apply'),
    inpCtName: document.getElementById('inp-ct-name'),
    selCtKind: document.getElementById('sel-ct-kind'),
    inpCtRa: document.getElementById('inp-ct-ra'),
    inpCtDec: document.getElementById('inp-ct-dec'),
    inpCtMag: document.getElementById('inp-ct-mag'),
    ctError: document.getElementById('ct-error'),
    btnFocusBody: document.getElementById('btn-focus-body'),
    btnFovWide: document.getElementById('btn-fov-wide'),
    btnFovStd: document.getElementById('btn-fov-std'),
    btnFovZoom: document.getElementById('btn-fov-zoom'),

    chkTracks: document.getElementById('chk-tracks'),
    chkGhost: document.getElementById('chk-ghost'),
    chkPeaks: document.getElementById('chk-peaks'),
    rngDiskScale: document.getElementById('rng-disk-scale'),
    lblDiskScale: document.getElementById('lbl-disk-scale'),

    chkAtmoEnabled: document.getElementById('chk-atmo-enabled'),
    selMirageMode: document.getElementById('sel-mirage-mode'),
    rngTemp: document.getElementById('rng-temp'),
    lblTemp: document.getElementById('lbl-temp'),
    rngPressure: document.getElementById('rng-pressure'),
    lblPressure: document.getElementById('lbl-pressure'),
    rngMirage: document.getElementById('rng-mirage'),
    lblMirage: document.getElementById('lbl-mirage'),
    rngDispersion: document.getElementById('rng-dispersion'),
    lblDispersion: document.getElementById('lbl-dispersion'),
    rngTeleFov: document.getElementById('rng-tele-fov'),
    lblTeleFov: document.getElementById('lbl-tele-fov'),
    btnAutoPressure: document.getElementById('btn-auto-pressure'),

    metRefraction: document.getElementById('met-refraction'),
    metFlattening: document.getElementById('met-flattening'),
    metDispersion: document.getElementById('met-dispersion'),
    metAirmass: document.getElementById('met-airmass'),

    moonPhaseName: document.getElementById('moon-phase-name'),
    moonAge: document.getElementById('moon-age'),
    moonIllum: document.getElementById('moon-illum'),
    moonDiam: document.getElementById('moon-diam'),
    moonTiltInfo: document.getElementById('moon-tilt-info'),

    locCoords: document.getElementById('loc-coords'),
    locElev: document.getElementById('loc-elev'),
    inpLat: document.getElementById('inp-lat'),
    inpLon: document.getElementById('inp-lon'),
    inpEye: document.getElementById('inp-eye'),
    btnApplyCoords: document.getElementById('btn-apply-coords'),

    btnThetaExport: document.getElementById('btn-theta-export'),
    thetaModal: document.getElementById('theta-modal'),
    btnThetaClose: document.getElementById('btn-theta-close'),
    btnThetaCancel: document.getElementById('btn-theta-cancel'),
    btnThetaRun: document.getElementById('btn-theta-run'),
    selThetaRes: document.getElementById('sel-theta-res'),
    selThetaFormat: document.getElementById('sel-theta-format'),
    selThetaHeading: document.getElementById('sel-theta-heading'),
    chkThetaBodies: document.getElementById('chk-theta-bodies'),
    chkThetaTracks: document.getElementById('chk-theta-tracks'),
    chkThetaPeaks: document.getElementById('chk-theta-peaks'),
    chkThetaGrid: document.getElementById('chk-theta-grid'),
    thetaExportStatus: document.getElementById('theta-export-status'),

    panelMap: document.getElementById('panel-map'),
    mapModeBadge: document.getElementById('map-mode-badge'),
    mapModeBanner: document.getElementById('map-mode-banner'),
    btnCancelPickPeak: document.getElementById('btn-cancel-pick-peak'),

    btnHeaderSummit: document.getElementById('btn-header-summit'),
    btnSummitFinder: document.getElementById('btn-summit-finder'),
    summitFinderBar: document.getElementById('summit-finder-bar'),
    selSummitPeak: document.getElementById('sel-summit-peak'),
    btnPickPeak: document.getElementById('btn-pick-peak'),
    selSummitRadius: document.getElementById('sel-summit-radius'),
    selSummitEvent: document.getElementById('sel-summit-event'),
    chkSummitOccluded: document.getElementById('chk-summit-occluded'),
    btnSummitJumpBest: document.getElementById('btn-summit-jump-best'),
    btnSummitFit: document.getElementById('btn-summit-fit'),
    btnSummitClose: document.getElementById('btn-summit-close'),
    summitFinderStatus: document.getElementById('summit-finder-status'),

    inpDate: document.getElementById('inp-date'),
    inpTime: document.getElementById('inp-time'),
    rngTime: document.getElementById('rng-time'),
    btnNow: document.getElementById('btn-now'),
    btnPlay: document.getElementById('btn-play'),
    selPlaySpeed: document.getElementById('sel-play-speed'),
    celestialTbody: document.getElementById('celestial-tbody'),
  };

  function getObserverElev() {
    return (state.groundElevM || 0) + (state.eyeOffsetM || 0);
  }

  function formatHM(d) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function formatDateInput(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function setStatus(kind, text) {
    el.demStatus.className = `status-pill status-${kind}`;
    el.demStatusText.textContent = text;
  }

  // ビューインスタンス初期化
  const panorama = new PanoramaView.Controller(el.panoramaCanvas, {
    onCameraChange: () => {
      updateCameraReadout();
      renderAll();
    },
    onHoverUpdate: () => {
      panorama.render(state);
    },
  });

  const telephoto = new TelephotoView.Controller(el.telephotoCanvas);

  const mapView = new MapView.Controller('map-container', (lat, lon) => {
    selectLocation(lat, lon, { panMap: false });
  });

  // プリセットドロップダウン構築
  function initPresets() {
    el.presetSelect.innerHTML = '';
    MapView.PRESETS.forEach((p, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = p.name;
      el.presetSelect.appendChild(opt);
    });
  }

  // 天体選択ピル構築（太陽系固定7天体 ＋ 選択中の追加天体）
  function initBodySelector() {
    el.bodySelector.innerHTML = '';
    for (const meta of Celestial.getActiveBodies()) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `body-pill${meta.id === state.selectedBodyId ? ' active' : ''}`;
      btn.dataset.bodyId = meta.id;
      btn.textContent = `${meta.symbol} ${meta.name}`;
      btn.addEventListener('click', () => {
        state.selectedBodyId = meta.id;
        refreshBodyPills();
        recomputeLocalSkylineIfNeeded();
        renderAll();
        updateCelestialTable();
        refreshSummitFinderIfNeeded();
      });
      el.bodySelector.appendChild(btn);
    }
  }

  // 星団・星雲・銀河・恒星・明るい彗星プルダウン構築（選択日に応じて彗星光度を自動算出）
  function initExtraBodySelector() {
    if (!el.selExtraBody) return;
    const prevVal = el.selExtraBody.value;
    el.selExtraBody.innerHTML = '<option value="">＋ 星団・恒星・彗星...</option>';

    // 1. 明るい彗星（選択日時の予測等級順・最大12件）
    if (window.CometCalc) {
      let brightComets = CometCalc.listBrightComets(state.date, 12.5);
      if (brightComets.length < 6) {
        brightComets = CometCalc.listBrightComets(state.date, 16.0).slice(0, 10);
      } else {
        brightComets = brightComets.slice(0, 15);
      }
      if (brightComets.length > 0) {
        const ogComet = document.createElement('optgroup');
        const srcTag = CometCalc.getSourceLabel ? CometCalc.getSourceLabel() : 'MPC';
        ogComet.label = `☄️ 明るい彗星（${formatDateInput(state.date)} / ${srcTag}）`;
        for (const c of brightComets) {
          const opt = document.createElement('option');
          opt.value = `comet:${c.id}`;
          opt.textContent = `☄ ${c.name} (${c.magNow.toFixed(1)}等)`;
          ogComet.appendChild(opt);
        }
        el.selExtraBody.appendChild(ogComet);
      }
    }

    // 2. 星団・星雲・銀河・主な恒星
    const groups = new Map();
    for (const t of Celestial.EXTRA_TARGETS) {
      if (!groups.has(t.group)) groups.set(t.group, []);
      groups.get(t.group).push(t);
    }
    for (const [groupName, items] of groups.entries()) {
      const og = document.createElement('optgroup');
      og.label = groupName;
      for (const item of items) {
        const opt = document.createElement('option');
        opt.value = item.id;
        opt.textContent = `${item.symbol} ${item.name}`;
        og.appendChild(opt);
      }
      el.selExtraBody.appendChild(og);
    }

    const ogCustom = document.createElement('optgroup');
    ogCustom.label = '任意座標（新彗星など）';
    const optCustom = document.createElement('option');
    optCustom.value = '__custom__';
    optCustom.textContent = '☄️ 彗星・任意天体（赤経/赤緯を入力）...';
    ogCustom.appendChild(optCustom);
    el.selExtraBody.appendChild(ogCustom);

    if (prevVal && el.selExtraBody.querySelector(`option[value="${prevVal}"]`)) {
      el.selExtraBody.value = prevVal;
    }
  }

  function parseSexagesimalOrFloat(str, isRa) {
    const s = String(str || '').trim().replace(/[°度′'″"hHmMsS]+/g, ':').replace(/:+$/g, '');
    if (!s) return NaN;
    if (!s.includes(':')) {
      const v = parseFloat(s);
      return Number.isFinite(v) ? v : NaN;
    }
    const sign = s.startsWith('-') ? -1 : 1;
    const parts = s.replace(/^[+-]/, '').split(':').map((p) => parseFloat(p));
    if (parts.some((n) => !Number.isFinite(n))) return NaN;
    const d = parts[0] || 0;
    const m = parts[1] || 0;
    const sec = parts[2] || 0;
    const val = sign * (d + m / 60 + sec / 3600);
    if (isRa && (val < 0 || val >= 24)) return NaN;
    if (!isRa && (val < -90 || val > 90)) return NaN;
    return val;
  }

  function applyExtraTargetAndSelect(target) {
    Celestial.setExtraTarget(target);
    if (target) {
      state.selectedBodyId = target.id;
    } else if (!Celestial.getBodyMeta(state.selectedBodyId)) {
      state.selectedBodyId = 'Sun';
    }
    initBodySelector();
    recomputeAstronomy(true);
    renderAll();
    refreshSummitFinderIfNeeded();
  }

  function bindExtraBodyEvents() {
    if (!el.selExtraBody) return;

    const openCustomModal = () => {
      if (el.ctError) el.ctError.classList.add('hidden');
      el.customTargetModal?.classList.remove('hidden');
    };
    const closeCustomModal = () => {
      el.customTargetModal?.classList.add('hidden');
      // キャンセル時はプルダウンを現在のアクティブ追加天体に戻す
      const cur = Celestial.getExtraTarget();
      el.selExtraBody.value = cur && Celestial.EXTRA_TARGETS.some((t) => t.id === cur.id) ? cur.id : '';
    };

    el.selExtraBody.addEventListener('change', () => {
      const val = el.selExtraBody.value;
      if (!val) {
        applyExtraTargetAndSelect(null);
        return;
      }
      if (val === '__custom__') {
        openCustomModal();
        return;
      }
      if (val.startsWith('comet:') && window.CometCalc) {
        const cid = val.slice(6);
        const comet = CometCalc.findCometById(cid);
        if (comet) {
          const pos = CometCalc.computePosition(comet, state.date);
          applyExtraTargetAndSelect({
            id: comet.id,
            cometId: comet.id,
            name: `${comet.name} (${pos.mag.toFixed(1)}等)`,
            symbol: '☄',
            color: '#67e8f9',
            kind: 'comet',
            raHours: pos.ra,
            decDeg: pos.dec,
            mag: pos.mag,
            diamDeg: 0.6,
          });
        }
        return;
      }
      const preset = Celestial.EXTRA_TARGETS.find((t) => t.id === val);
      if (preset) {
        applyExtraTargetAndSelect(preset);
      }
    });

    el.btnCustomTargetClose?.addEventListener('click', closeCustomModal);
    el.btnCustomTargetCancel?.addEventListener('click', closeCustomModal);
    el.customTargetModal?.addEventListener('click', (e) => {
      if (e.target === el.customTargetModal) closeCustomModal();
    });

    el.btnCustomTargetApply?.addEventListener('click', () => {
      const name = (el.inpCtName?.value || '').trim() || '指定彗星';
      const kind = el.selCtKind?.value || 'comet';
      const raHours = parseSexagesimalOrFloat(el.inpCtRa?.value, true);
      const decDeg = parseSexagesimalOrFloat(el.inpCtDec?.value, false);
      const mag = parseFloat(el.inpCtMag?.value);

      if (!Number.isFinite(raHours) || raHours < 0 || raHours >= 24) {
        if (el.ctError) {
          el.ctError.textContent = '赤経 RA は 0〜24時間（例: 05:35 または 5.58）で入力してください。';
          el.ctError.classList.remove('hidden');
        }
        return;
      }
      if (!Number.isFinite(decDeg) || decDeg < -90 || decDeg > 90) {
        if (el.ctError) {
          el.ctError.textContent = '赤緯 Dec は -90〜+90度（例: -05:23 または +24.1）で入力してください。';
          el.ctError.classList.remove('hidden');
        }
        return;
      }

      const symbols = { comet: '☄', cluster: '✨', nebula: '☁', galaxy: '🌀', star: '★' };
      const colors = { comet: '#67e8f9', cluster: '#93c5fd', nebula: '#f9a8d4', galaxy: '#fde68a', star: '#e0f2fe' };
      const diams = { comet: 0.6, cluster: 1.0, nebula: 0.8, galaxy: 1.2, star: 0.15 };

      applyExtraTargetAndSelect({
        id: 'CustomTarget',
        name,
        symbol: symbols[kind] || '☄',
        color: colors[kind] || '#67e8f9',
        kind,
        raHours,
        decDeg,
        mag: Number.isFinite(mag) ? mag : 4.0,
        diamDeg: diams[kind] || 0.5,
      });
      el.customTargetModal?.classList.add('hidden');
    });
  }

  function refreshBodyPills() {
    el.bodySelector.querySelectorAll('.body-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.bodyId === state.selectedBodyId);
    });
  }

  function syncTimeInputs() {
    el.inpDate.value = formatDateInput(state.date);
    el.inpTime.value = formatHM(state.date);
    el.rngTime.value = String(state.date.getHours() * 60 + state.date.getMinutes());
  }

  function updateCameraReadout() {
    const az = panorama.centerAz;
    const alt = panorama.centerAlt;
    const fov = panorama.fovDeg;
    const fovStr = fov < 2 ? fov.toFixed(2) : fov < 10 ? fov.toFixed(1) : fov.toFixed(0);
    el.cameraReadout.textContent =
      `方位 ${az.toFixed(1)}° (${Celestial.azimuthToCompass(az)}) / 仰角 ${alt >= 0 ? '+' : ''}${alt.toFixed(1)}° / 画角 ${fovStr}°`;
  }

  /**
   * 観測地点変更 → 標高取得 → DEMタイル取得 → 360°稜線計算 → 全天体出没再計算
   */
  async function selectLocation(lat, lon, opts = {}) {
    const myToken = ++state.loadToken;
    state.lat = Number(lat.toFixed(5));
    state.lon = Number(lon.toFixed(5));
    if (Number.isFinite(opts.eyeOffset)) {
      state.eyeOffsetM = opts.eyeOffset;
      el.inpEye.value = String(opts.eyeOffset);
    }

    el.inpLat.value = state.lat.toFixed(4);
    el.inpLon.value = state.lon.toFixed(4);
    el.locCoords.textContent = `${state.lat.toFixed(4)}°${state.lat >= 0 ? 'N' : 'S'}, ${state.lon.toFixed(4)}°${state.lon >= 0 ? 'E' : 'W'}`;
    mapView.setLocation(state.lat, state.lon, opts.panMap !== false);

    if (Number.isFinite(opts.focusAz)) {
      const targetAlt = Number.isFinite(opts.focusAlt) ? opts.focusAlt : 5.5;
      const targetFov = Number.isFinite(opts.focusFov) ? opts.focusFov : panorama.fovDeg;
      panorama.setCamera(opts.focusAz, targetAlt, targetFov);
      updateCameraReadout();
    }

    setStatus('loading', '標高データ読込中...');
    el.demOverlay.classList.remove('hidden');
    el.demProgressFill.style.width = '8%';
    el.demProgressText.textContent = '観測点の標高と周囲155kmのDEMタイルを取得中...';

    try {
      const groundElev = await TerrainEngine.getPointElevation(state.lat, state.lon);
      if (myToken !== state.loadToken) return;
      state.groundElevM = Math.max(0, groundElev);
      el.locElev.textContent = `標高 ${Math.round(state.groundElevM)}m (+${state.eyeOffsetM}m)`;

      // 標高に応じた標準気圧を自動調整（初回やプリセット切替時）
      if (opts.autoPressure !== false) {
        const autoP = Math.round(Atmosphere.pressureFromElevation(getObserverElev()));
        state.atmoParams.pressureHpa = autoP;
        el.rngPressure.value = String(autoP);
        el.lblPressure.textContent = `${autoP} hPa`;
      }

      await TerrainEngine.preloadSurroundingDem(state.lat, state.lon, (done, total) => {
        if (myToken !== state.loadToken) return;
        const pct = Math.round((done / Math.max(1, total)) * 90) + 8;
        el.demProgressFill.style.width = `${pct}%`;
        el.demProgressText.textContent = `標高タイル取得中 (${done} / ${total})`;
      });
      if (myToken !== state.loadToken) return;

      recomputeSkyline();
      recomputeAstronomy(true);

      // 初期ロード時やプリセット切替時、もし現在時刻で選択天体が沈んでいたら、
      // そのまま維持しつつユーザーが見たい方向を見せる
      if (opts.jumpToSunrise) {
        const sunEv = state.riseSetEvents?.Sun?.terrainEvents?.[0];
        if (sunEv) {
          state.date = new Date(sunEv.date.getTime());
          syncTimeInputs();
          recomputeAstronomy(false);
          if (!Number.isFinite(opts.focusAz)) {
            panorama.setCamera(sunEv.azimuth, Math.max(3, sunEv.horizonAlt + 2), 68);
          }
        }
      }

      setStatus('idle', `稜線計算完了 (半径155km)`);
    } catch (err) {
      console.error('DEM load error:', err);
      setStatus('error', '標高取得エラー');
    } finally {
      if (myToken === state.loadToken) {
        el.demOverlay.classList.add('hidden');
        renderAll();
      }
    }
  }

  /**
   * キャッシュ済みDEMから360°稜線を高速再計算（大気条件・地上高変更時に即応）
   */
  function recomputeSkyline() {
    const k = Atmosphere.terrainRefractionK(state.atmoParams);
    state.skyline = TerrainEngine.computeSkylineProfile(
      state.lat,
      state.lon,
      getObserverElev(),
      k,
      0.25
    );
    state.localSkylineKey = '';
    state.riseSetKey = '';
  }

  /**
   * 望遠ビュー用の高解像度局所スカイラインを必要なときだけ更新
   */
  function recomputeLocalSkylineIfNeeded() {
    if (!state.skyline || !state.bodies) return;
    const b = state.bodies[state.selectedBodyId];
    if (!b) {
      state.localSkyline = null;
      return;
    }
    const isDiskBody = b.id === 'Sun' || b.id === 'Moon';
    const k = Atmosphere.terrainRefractionK(state.atmoParams);
    const cosAlt = Math.max(0.1, Math.cos(b.altTrue * Math.PI / 180));
    const fovH = isDiskBody
      ? Math.max(3.5, (state.teleFovDeg * 1.8) / cosAlt)
      : Math.max(0.3, (b.angularDiamDeg * 18) / cosAlt);
    const azBucket = isDiskBody ? Math.round(b.azimuth * 4) : Math.round(b.azimuth * 20);
    const key = `${b.id}|${state.lat.toFixed(4)}|${state.lon.toFixed(4)}|${getObserverElev().toFixed(1)}|${k.toFixed(3)}|${azBucket}|${fovH.toFixed(2)}`;
    if (key === state.localSkylineKey) return;

    state.localSkyline = TerrainEngine.computeLocalHighResSkyline(
      state.lat,
      state.lon,
      getObserverElev(),
      k,
      b.azimuth,
      fovH,
      220
    );
    state.localSkylineKey = key;
  }

  /**
   * 天体位置・日周軌道・山の稜線出没イベントを再計算
   */
  function recomputeAstronomy(forceDaily = false) {
    const elev = getObserverElev();
    state.bodies = Celestial.computeAllBodies(state.date, state.lat, state.lon, elev, state.atmoParams);

    const dayKey = `${formatDateInput(state.date)}|${state.lat.toFixed(3)}|${state.lon.toFixed(3)}|${state.atmoParams.enabled}|${state.atmoParams.tempC}|${state.atmoParams.pressureHpa}`;
    if (forceDaily || state.tracksDateKey !== dayKey) {
      const tracks = {};
      for (const meta of Celestial.getActiveBodies()) {
        tracks[meta.id] = Celestial.computeDailyTrack(meta.id, state.date, state.lat, state.lon, elev, state.atmoParams, 10);
      }
      state.tracks = tracks;
      state.tracksDateKey = dayKey;
    }

    const rsKey = `${dayKey}|${state.skyline ? state.skyline.refractionK.toFixed(3) : 'none'}|${elev.toFixed(0)}`;
    if (forceDaily || state.riseSetKey !== rsKey) {
      const horFn = state.skyline
        ? (az) => state.skyline.getHorizonAlt(az)
        : () => 0;
      state.riseSetEvents = Celestial.computeRiseSetEvents(state.date, state.lat, state.lon, elev, state.atmoParams, horFn);
      state.riseSetKey = rsKey;
    }

    recomputeLocalSkylineIfNeeded();
    updateMetricsAndMoonCard();
    updateCelestialTable();
  }

  /**
   * 大気歪みメトリクスと月の満ち欠け専用カードを更新
   */
  function updateMetricsAndMoonCard() {
    if (!state.bodies) return;
    const b = state.bodies[state.selectedBodyId];
    if (b && b.distortion) {
      const d = b.distortion;
      const k = Atmosphere.terrainRefractionK(state.atmoParams);
      el.metRefraction.textContent = `+${d.refractionCenterArcmin.toFixed(2)}′`;
      el.metFlattening.textContent = `${d.flatteningPercent.toFixed(1)}%`;
      el.metDispersion.textContent = `${d.dispersionArcsec.toFixed(1)}″`;
      el.metAirmass.textContent = `${d.airmass.toFixed(1)} / k=${k.toFixed(2)}`;
    }

    // 月の満ち欠けカード更新
    const moon = state.bodies.Moon;
    if (moon) {
      el.moonPhaseName.textContent = moon.moonPhaseName;
      el.moonAge.textContent = moon.moonAgeDays.toFixed(1);
      el.moonIllum.textContent = `${(moon.phaseFraction * 100).toFixed(1)}%`;
      el.moonDiam.textContent = `${(moon.angularDiamDeg * 60).toFixed(1)}′`;
      el.moonTiltInfo.textContent =
        `明るい縁の向き: 天頂から ${Math.round(moon.brightLimbAngleDeg)}°（${moon.waxing ? '満ちていく月' : '欠けていく月'}）`;
      drawMiniMoon(moon);
    }
  }

  /**
   * 月の満ち欠け専用ミニCanvas（観測地・時刻に応じた正確な傾きと海模様）
   */
  function drawMiniMoon(moon) {
    const c = el.moonMiniCanvas;
    const ctx = c.getContext('2d');
    const w = c.width;
    const h = c.height;
    const cx = w / 2;
    const cy = h / 2;
    const r = w * 0.43;

    ctx.clearRect(0, 0, w, h);

    // 暗部（地球照）
    ctx.fillStyle = '#1b263b';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // ピクセル単位で3D球面＋海模様を描画
    const img = ctx.getImageData(0, 0, w, h);
    const data = img.data;
    const lv = moon.lightVec || { x: 0, y: 0, z: 1 };

    for (let y = 0; y < h; y++) {
      const ny = (cy - y) / r;
      for (let x = 0; x < w; x++) {
        const nx = (x - cx) / r;
        const r2 = nx * nx + ny * ny;
        if (r2 > 1.0) continue;
        const nz = Math.sqrt(1 - r2);
        const ndotl = nx * lv.x + ny * lv.y + nz * lv.z;

        // 簡易海模様
        const mare = Math.sin(nx * 5.2 + 0.6) * Math.cos(ny * 4.5 - 0.3) * 0.14 + 0.88;
        let lum;
        if (ndotl > 0) {
          lum = Math.min(1, mare * (0.08 + 0.92 * (ndotl / (ndotl + nz * 0.55)) * 1.32));
        } else {
          lum = 0.08 * mare;
        }

        const idx = (y * w + x) * 4;
        data[idx] = Math.round(245 * lum + 12 * (1 - lum));
        data[idx + 1] = Math.round(238 * lum + 18 * (1 - lum));
        data[idx + 2] = Math.round(218 * lum + 34 * (1 - lum));
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // 上方向（天頂）を示す小さな目印
    ctx.fillStyle = 'rgba(125, 211, 252, 0.7)';
    ctx.beginPath();
    ctx.moveTo(cx, 2);
    ctx.lineTo(cx - 3, 6);
    ctx.lineTo(cx + 3, 6);
    ctx.closePath();
    ctx.fill();
  }

  /**
   * 全天体（太陽・月・惑星）の現在位置と山の稜線出没テーブルを更新
   */
  function updateCelestialTable() {
    if (!state.bodies || !state.riseSetEvents) return;
    const tbody = el.celestialTbody;
    tbody.innerHTML = '';

    for (const meta of Celestial.getActiveBodies()) {
      const b = state.bodies[meta.id];
      const rs = state.riseSetEvents[meta.id];
      if (!b || !rs) continue;
      const horAlt = state.skyline ? state.skyline.getHorizonAlt(b.azimuth) : 0;
      const limb = (meta.id === 'Sun' || meta.id === 'Moon') ? b.angularDiamDeg * 0.5 : 0;

      let statusHtml = '<span class="status-tag tag-below">地平下</span>';
      if (b.altApp + limb > horAlt) {
        statusHtml = '<span class="status-tag tag-visible">可視</span>';
      } else if (b.altApp + limb > 0) {
        statusHtml = '<span class="status-tag tag-blocked">山陰</span>';
      }

      const tr = document.createElement('tr');
      if (meta.id === state.selectedBodyId) tr.className = 'selected-row';
      tr.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        state.selectedBodyId = meta.id;
        refreshBodyPills();
        recomputeLocalSkylineIfNeeded();
        updateMetricsAndMoonCard();
        updateCelestialTable();
        renderAll();
        refreshSummitFinderIfNeeded();
      });

      const rises = rs.terrainEvents.filter((ev) => ev.type === 'rise');
      const sets = rs.terrainEvents.filter((ev) => ev.type === 'set');
      const flatRise = rs.flatEvents.find((ev) => ev.type === 'rise');
      const flatSet = rs.flatEvents.find((ev) => ev.type === 'set');

      const riseCellHtml = rises.length
        ? rises.map((ev, idx) =>
            `<button class="jump-btn jump-rise" data-body="${meta.id}" data-kind="rise" data-idx="${idx}" title="稜線から出る瞬間へ移動（方位 ${ev.azimuth.toFixed(1)}° / 稜線仰角 ${ev.horizonAlt.toFixed(1)}°）">▲ ${formatHM(ev.date)}</button>`
          ).join('')
        : '<span class="flat-times">—</span>';

      const setCellHtml = sets.length
        ? sets.map((ev, idx) =>
            `<button class="jump-btn jump-set" data-body="${meta.id}" data-kind="set" data-idx="${idx}" title="稜線へ沈む瞬間へ移動（方位 ${ev.azimuth.toFixed(1)}° / 稜線仰角 ${ev.horizonAlt.toFixed(1)}°）">▼ ${formatHM(ev.date)}</button>`
          ).join('')
        : '<span class="flat-times">—</span>';

      const culm = rs.culmination;
      const culmAltStr = culm ? `${culm.altitude >= 0 ? '+' : ''}${culm.altitude.toFixed(1)}°` : '--';
      const culmCellHtml = culm
        ? `<button class="jump-btn jump-culm${culm.aboveTerrain ? '' : ' jump-culm-below'}" data-body="${meta.id}" data-kind="culm" data-idx="0" title="南中（最高高度）の瞬間へ移動（方位 ${culm.azimuth.toFixed(1)}° / 見かけ高度 ${culmAltStr} / 稜線 ${culm.horizonAlt.toFixed(1)}°）">★ ${formatHM(culm.date)} <small>(${culmAltStr})</small></button>`
        : '<span class="flat-times">—</span>';

      const flatHtml = `${flatRise ? formatHM(flatRise.date) : '--:--'} / ${flatSet ? formatHM(flatSet.date) : '--:--'}`;

      tr.innerHTML = `
        <td>
          <div class="body-cell" style="color:${meta.color}">
            <span>${meta.symbol}</span>
            <span>${meta.name}</span>
            ${statusHtml}
          </div>
        </td>
        <td style="font-family: Consolas, monospace;">
          ${b.azimuth.toFixed(1)}° (${Celestial.azimuthToCompass(b.azimuth)}) /
          <strong>${b.altApp >= 0 ? '+' : ''}${b.altApp.toFixed(2)}°</strong>
        </td>
        <td>${riseCellHtml}</td>
        <td>${culmCellHtml}</td>
        <td>${setCellHtml}</td>
        <td class="flat-times">${flatHtml}</td>
      `;

      tbody.appendChild(tr);
    }

    // 出没・南中ジャンプボタンのイベント登録
    tbody.querySelectorAll('.jump-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bodyId = btn.dataset.body;
        const kind = btn.dataset.kind;
        const idx = Number(btn.dataset.idx);

        if (kind === 'culm') {
          const culm = state.riseSetEvents[bodyId]?.culmination;
          if (!culm) return;
          state.selectedBodyId = bodyId;
          state.date = new Date(culm.date.getTime());
          syncTimeInputs();
          refreshBodyPills();
          recomputeAstronomy(false);
          panorama.setCamera(culm.azimuth, Math.max(-5, Math.min(72, culm.altitude)), Math.min(panorama.fovDeg, 65));
          updateCameraReadout();
          renderAll();
          return;
        }

        const list = state.riseSetEvents[bodyId].terrainEvents.filter((ev) => ev.type === kind);
        const ev = list[idx];
        if (!ev) return;

        // 太陽・月は上端接触時刻のため、円盤が稜線に掛かって歪みが最も見やすい瞬間(+/-90秒)へ微調整
        const offsetMs = (bodyId === 'Sun' || bodyId === 'Moon')
          ? (kind === 'rise' ? 90000 : -90000)
          : 0;
        state.selectedBodyId = bodyId;
        state.date = new Date(ev.date.getTime() + offsetMs);
        syncTimeInputs();
        refreshBodyPills();
        recomputeAstronomy(false);
        panorama.setCamera(ev.azimuth, Math.max(1.5, ev.horizonAlt + 1.5), Math.min(panorama.fovDeg, 55));
        updateCameraReadout();
        renderAll();
      });
    });
  }

  /**
   * 3つのビジュアルビューを同期描画
   */
  function renderAll() {
    panorama.render(state);
    telephoto.render(state);
    mapView.updateOverlays(
      panorama.centerAz,
      panorama.fovDeg,
      state.riseSetEvents,
      state.bodies,
      state.selectedBodyId
    );
  }

  /**
   * PC表示 / スマホ表示モード切替
   */
  let currentViewMode = 'pc';

  function applyViewMode(mode, save = true) {
    currentViewMode = mode === 'mobile' ? 'mobile' : 'pc';
    document.body.classList.toggle('mobile-mode', currentViewMode === 'mobile');
    document.body.classList.toggle('pc-mode', currentViewMode === 'pc');
    if (el.btnViewMode) {
      el.btnViewMode.textContent = currentViewMode === 'mobile' ? '🖥 PC表示' : '📱 スマホ表示';
      el.btnViewMode.title = currentViewMode === 'mobile'
        ? 'PC向け2カラム表示に切り替え'
        : 'スマホ向け1カラム表示に切り替え';
    }
    if (save) {
      try { localStorage.setItem('skyline_view_mode', currentViewMode); } catch {}
    }
    requestAnimationFrame(() => {
      mapView.invalidateSize();
      renderAll();
    });
  }

  function initViewMode() {
    let saved = null;
    try { saved = localStorage.getItem('skyline_view_mode'); } catch {}
    if (saved === 'mobile' || saved === 'pc') {
      applyViewMode(saved, false);
    } else {
      const isNarrow = window.innerWidth <= 820;
      applyViewMode(isNarrow ? 'mobile' : 'pc', false);
    }
  }

  /**
   * スマホ / PC の GPS で現在地と現在時刻を取得して反映
   */
  function locateByGps() {
    if (!navigator.geolocation) {
      setStatus('error', 'このブラウザはGPS非対応です');
      return;
    }
    const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!window.isSecureContext && !isLocal) {
      setStatus('error', 'GPSはHTTPS環境でのみ利用可能です');
      return;
    }

    const setGpsBtnsDisabled = (flag) => {
      if (el.btnGps) el.btnGps.disabled = flag;
      if (el.btnMapGps) el.btnMapGps.disabled = flag;
    };

    setStatus('loading', 'GPSで現在地を取得中...');
    setGpsBtnsDisabled(true);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        setGpsBtnsDisabled(false);
        const { latitude, longitude, accuracy } = pos.coords;
        state.date = new Date();
        syncTimeInputs();
        await selectLocation(latitude, longitude, { panMap: true, autoPressure: true });
        const accStr = Number.isFinite(accuracy) ? ` (±${Math.round(accuracy)}m)` : '';
        setStatus('idle', `GPS現在地・現在時刻を反映${accStr}`);
      },
      (err) => {
        setGpsBtnsDisabled(false);
        if (err.code === err.PERMISSION_DENIED) {
          setStatus('error', '位置情報の許可が拒否されました');
        } else if (err.code === err.TIMEOUT) {
          setStatus('error', 'GPS取得がタイムアウトしました');
        } else {
          setStatus('error', '現在地を取得できませんでした');
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
    );
  }

  /**
   * 国土地理院の住所・地名検索APIによる地名ジャンプ
   */
  async function searchPlace(query) {
    if (!query.trim()) return;
    setStatus('loading', `「${query}」を検索中...`);
    try {
      const url = `https://msearch.gsi.go.jp/address-search/AddressSearch?q=${encodeURIComponent(query.trim())}`;
      const res = await fetch(url);
      const list = await res.json();
      if (Array.isArray(list) && list.length > 0 && list[0].geometry?.coordinates) {
        const [lon, lat] = list[0].geometry.coordinates;
        await selectLocation(lat, lon, { panMap: true });
      } else {
        setStatus('error', `「${query}」が見つかりません`);
      }
    } catch (err) {
      console.error(err);
      setStatus('error', '検索に失敗しました');
    }
  }

  // アニメーション再生ループ
  function animationLoop(ts) {
    if (!state.playing) return;
    if (state.lastFrameTime > 0) {
      const dtSec = Math.min(0.2, (ts - state.lastFrameTime) / 1000);
      const deltaMs = dtSec * state.playSpeedMinPerSec * 60000;
      state.date = new Date(state.date.getTime() + deltaMs);
      syncTimeInputs();
      recomputeAstronomy(false);
      renderAll();
    }
    state.lastFrameTime = ts;
    requestAnimationFrame(animationLoop);
  }

  function togglePlay() {
    state.playing = !state.playing;
    el.btnPlay.textContent = state.playing ? '⏸ 停止' : '▶ 再生';
    if (state.playing) {
      state.lastFrameTime = 0;
      requestAnimationFrame(animationLoop);
    }
  }

  // UIイベントバインド
  function bindEvents() {
    el.presetSelect.addEventListener('change', () => {
      const p = MapView.PRESETS[Number(el.presetSelect.value)];
      if (!p) return;
      selectLocation(p.lat, p.lon, {
        focusAz: p.az,
        eyeOffset: p.eyeOffset ?? 2,
        panMap: true,
      });
    });

    el.searchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      searchPlace(el.searchInput.value);
    });

    if (el.btnGps) {
      el.btnGps.addEventListener('click', locateByGps);
    }
    if (el.btnMapGps) {
      el.btnMapGps.addEventListener('click', locateByGps);
    }

    if (el.btnViewMode) {
      el.btnViewMode.addEventListener('click', () => {
        applyViewMode(currentViewMode === 'mobile' ? 'pc' : 'mobile', true);
      });
    }

    el.btnApplyCoords.addEventListener('click', () => {
      const lat = parseFloat(el.inpLat.value);
      const lon = parseFloat(el.inpLon.value);
      const eye = Math.max(0, parseFloat(el.inpEye.value) || 0);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      state.eyeOffsetM = eye;
      selectLocation(lat, lon, { eyeOffset: eye, panMap: true });
    });

    el.inpEye.addEventListener('change', () => {
      state.eyeOffsetM = Math.max(0, parseFloat(el.inpEye.value) || 0);
      el.locElev.textContent = `標高 ${Math.round(state.groundElevM)}m (+${state.eyeOffsetM}m)`;
      if (state.skyline) {
        recomputeSkyline();
        recomputeAstronomy(true);
        renderAll();
      }
      refreshSummitFinderIfNeeded();
    });

    // カメラ操作ボタン
    el.btnFocusBody.addEventListener('click', () => {
      const b = state.bodies?.[state.selectedBodyId];
      if (!b) return;
      panorama.setCamera(b.azimuth, Math.max(-5, Math.min(70, b.altApp)), panorama.fovDeg);
      updateCameraReadout();
      renderAll();
    });

    el.btnFovWide.addEventListener('click', () => {
      panorama.setCamera(null, null, 120);
      updateCameraReadout();
      renderAll();
    });
    el.btnFovStd.addEventListener('click', () => {
      panorama.setCamera(null, null, 70);
      updateCameraReadout();
      renderAll();
    });
    el.btnFovZoom.addEventListener('click', () => {
      panorama.setCamera(null, null, 25);
      updateCameraReadout();
      renderAll();
    });

    // 表示トグル
    el.chkTracks.addEventListener('change', () => { state.showTracks = el.chkTracks.checked; renderAll(); });
    el.chkGhost.addEventListener('change', () => { state.showGhostNoRefraction = el.chkGhost.checked; renderAll(); });
    el.chkPeaks.addEventListener('change', () => { state.showPeaks = el.chkPeaks.checked; renderAll(); });
    el.rngDiskScale.addEventListener('input', () => {
      state.diskScale = parseFloat(el.rngDiskScale.value);
      el.lblDiskScale.textContent = `${state.diskScale.toFixed(1)}x`;
      renderAll();
    });

    // 大気パラメータ変更ハンドラ
    const onAtmoChange = (affectTerrain = false) => {
      if (affectTerrain && state.skyline) {
        recomputeSkyline();
      }
      recomputeAstronomy(true);
      renderAll();
      if (affectTerrain) {
        refreshSummitFinderIfNeeded();
      }
    };

    el.chkAtmoEnabled.addEventListener('change', () => {
      state.atmoParams.enabled = el.chkAtmoEnabled.checked;
      onAtmoChange(true);
    });

    el.selMirageMode.addEventListener('change', () => {
      state.atmoParams.mirageMode = el.selMirageMode.value;
      onAtmoChange(true);
    });

    el.rngTemp.addEventListener('input', () => {
      state.atmoParams.tempC = parseFloat(el.rngTemp.value);
      el.lblTemp.textContent = `${state.atmoParams.tempC}°C`;
      onAtmoChange(true);
    });

    el.rngPressure.addEventListener('input', () => {
      state.atmoParams.pressureHpa = parseFloat(el.rngPressure.value);
      el.lblPressure.textContent = `${state.atmoParams.pressureHpa} hPa`;
      onAtmoChange(true);
    });

    el.rngMirage.addEventListener('input', () => {
      state.atmoParams.mirageStrength = parseFloat(el.rngMirage.value);
      el.lblMirage.textContent = `${state.atmoParams.mirageStrength.toFixed(1)}x`;
      onAtmoChange(true);
    });

    el.rngDispersion.addEventListener('input', () => {
      state.atmoParams.dispersionBoost = parseFloat(el.rngDispersion.value);
      el.lblDispersion.textContent = `${state.atmoParams.dispersionBoost.toFixed(1)}x`;
      recomputeAstronomy(false);
      renderAll();
    });

    el.rngTeleFov.addEventListener('input', () => {
      state.teleFovDeg = parseFloat(el.rngTeleFov.value);
      el.lblTeleFov.textContent = `${state.teleFovDeg.toFixed(1)}°`;
      recomputeLocalSkylineIfNeeded();
      renderAll();
    });

    el.btnAutoPressure.addEventListener('click', () => {
      const autoP = Math.round(Atmosphere.pressureFromElevation(getObserverElev()));
      state.atmoParams.pressureHpa = autoP;
      el.rngPressure.value = String(autoP);
      el.lblPressure.textContent = `${autoP} hPa`;
      onAtmoChange(true);
    });

    // 日時操作
    el.inpDate.addEventListener('change', () => {
      const [y, m, d] = el.inpDate.value.split('-').map(Number);
      if (!y || !m || !d) return;
      state.date.setFullYear(y, m - 1, d);
      initExtraBodySelector();
      recomputeAstronomy(true);
      renderAll();
      refreshSummitFinderIfNeeded();
    });

    el.inpTime.addEventListener('change', () => {
      const [hh, mm] = el.inpTime.value.split(':').map(Number);
      if (!Number.isFinite(hh) || !Number.isFinite(mm)) return;
      state.date.setHours(hh, mm, 0, 0);
      el.rngTime.value = String(hh * 60 + mm);
      recomputeAstronomy(false);
      renderAll();
    });

    el.rngTime.addEventListener('input', () => {
      const mins = Number(el.rngTime.value);
      state.date.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
      el.inpTime.value = formatHM(state.date);
      recomputeAstronomy(false);
      renderAll();
    });

    document.querySelectorAll('.step-btns button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const stepMin = Number(btn.dataset.step);
        state.date = new Date(state.date.getTime() + stepMin * 60000);
        syncTimeInputs();
        recomputeAstronomy(false);
        renderAll();
      });
    });

    el.btnNow.addEventListener('click', () => {
      state.date = new Date();
      syncTimeInputs();
      initExtraBodySelector();
      recomputeAstronomy(true);
      renderAll();
      refreshSummitFinderIfNeeded();
    });

    el.btnPlay.addEventListener('click', togglePlay);
    el.selPlaySpeed.addEventListener('change', () => {
      state.playSpeedMinPerSec = parseFloat(el.selPlaySpeed.value);
    });

    window.addEventListener('resize', () => {
      mapView.invalidateSize();
      renderAll();
    });
  }

  // =========================================================
  // オプション機能: 山頂×天体出没スポット検索（半径50km・標高考慮）
  // =========================================================
  function initSummitPeaks() {
    if (!el.selSummitPeak) return;
    el.selSummitPeak.innerHTML = '';
    TerrainEngine.MAJOR_PEAKS.forEach((p, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = `${p.name} (${p.elev}m)`;
      el.selSummitPeak.appendChild(opt);
    });
  }

  function findNearestMajorPeakIndex(lat, lon) {
    let bestIdx = 0;
    let bestDist = Infinity;
    TerrainEngine.MAJOR_PEAKS.forEach((p, idx) => {
      const bd = TerrainEngine.bearingAndDistance(lat, lon, p.lat, p.lon);
      if (bd.distanceM < bestDist) {
        bestDist = bd.distanceM;
        bestIdx = idx;
      }
    });
    return bestIdx;
  }

  function setCustomSummitPeakOption(peak) {
    if (!el.selSummitPeak) return;
    let opt = el.selSummitPeak.querySelector('option[value="custom"]');
    if (!opt) {
      opt = document.createElement('option');
      opt.value = 'custom';
      el.selSummitPeak.insertBefore(opt, el.selSummitPeak.firstChild);
    }
    opt.textContent = `★ ${peak.name} (${Math.round(peak.elev)}m)`;
    el.selSummitPeak.value = 'custom';
  }

  function getSummitFinderKey() {
    const sf = state.summitFinder;
    const p = sf.peak;
    if (!p) return '';
    const extra = Celestial.getExtraTarget();
    const extraSig = extra && state.selectedBodyId === extra.id
      ? `${extra.raHours.toFixed(4)}:${extra.decDeg.toFixed(4)}`
      : '';
    return [
      formatDateInput(state.date),
      state.selectedBodyId,
      extraSig,
      p.lat.toFixed(5),
      p.lon.toFixed(5),
      Math.round(p.elev),
      sf.maxRadiusKm,
      sf.eventFilter,
      state.eyeOffsetM,
      state.atmoParams.enabled,
      state.atmoParams.tempC,
      state.atmoParams.pressureHpa,
    ].join('|');
  }

  function focusPanoramaOnPeak(peak) {
    if (!peak || !window.TerrainEngine) return;
    const bd = TerrainEngine.bearingAndDistance(state.lat, state.lon, peak.lat, peak.lon);
    if (bd.distanceM < 100) return;
    const k = Atmosphere.terrainRefractionK(state.atmoParams);
    const curvFactor = (1 - k) / (2 * 6371000);
    const obsElev = getObserverElev();
    const summitAltDeg = Math.atan((peak.elev - obsElev) / bd.distanceM - curvFactor * bd.distanceM) * (180 / Math.PI);
    panorama.setCamera(bd.azimuth, Math.max(-5, Math.min(45, summitAltDeg + 1.2)), panorama.fovDeg);
    updateCameraReadout();
    renderAll();
  }

  function jumpToSummitSpot(pt, scrollToPanorama = true) {
    if (!pt) return;
    state.date = new Date(pt.time.getTime());
    syncTimeInputs();
    if (scrollToPanorama && el.panoramaCanvas) {
      el.panoramaCanvas.closest('.panel-panorama')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    selectLocation(pt.lat, pt.lon, {
      focusAz: pt.azimuthToPeak,
      focusAlt: pt.summitAltDeg,
      focusFov: Math.min(panorama.fovDeg, 42),
      panMap: false,
    });
  }

  function renderSummitFinderResult() {
    const sf = state.summitFinder;
    if (!sf.enabled || !sf.result) {
      mapView.clearSummitAlignment();
      return;
    }
    const bodyMeta = Celestial.getBodyMeta(sf.result.bodyId) || Celestial.BODIES[0];
    mapView.renderSummitAlignment(sf.result, {
      showOccluded: sf.showOccluded,
      bodyMeta,
      onSpotJump: (pt) => jumpToSummitSpot(pt, true),
    });
  }

  async function runSummitFinder(opts = {}) {
    const sf = state.summitFinder;
    if (!sf.enabled || !sf.peak) return;

    const myToken = ++sf.token;
    const bodyMeta = Celestial.getBodyMeta(state.selectedBodyId) || Celestial.BODIES[0];
    if (el.summitFinderStatus) {
      el.summitFinderStatus.textContent = `${sf.peak.name} 周辺${sf.maxRadiusKm}kmの標高データを取得中...`;
    }

    if (opts.focusPeak) {
      focusPanoramaOnPeak(sf.peak);
    } else {
      renderAll();
    }

    if (opts.fitBounds) {
      mapView.fitSummitRadius(sf.peak, sf.maxRadiusKm);
    }

    try {
      const result = await SummitFinder.computeAlignmentLocus({
        peak: sf.peak,
        bodyId: state.selectedBodyId,
        date: state.date,
        atmoParams: state.atmoParams,
        eyeOffsetM: state.eyeOffsetM,
        eventFilter: sf.eventFilter,
        maxRadiusKm: sf.maxRadiusKm,
        onProgress: (done, total, stage) => {
          if (myToken !== sf.token || !el.summitFinderStatus) return;
          if (stage === 'corridor') {
            el.summitFinderStatus.textContent = `${sf.peak.name} 出没スポット周辺の高精細DEM取得中 (${done}/${total})...`;
          } else {
            el.summitFinderStatus.textContent = `${sf.peak.name} 周辺${sf.maxRadiusKm}kmの標高取得中 (${done}/${total})...`;
          }
        },
      });
      if (myToken !== sf.token || !sf.enabled) return;

      sf.result = result;
      sf.lastKey = getSummitFinderKey();
      renderSummitFinderResult();

      const st = result.stats;
      const dateStr = formatDateInput(state.date);
      if (el.summitFinderStatus) {
        if (st.totalPoints === 0) {
          el.summitFinderStatus.textContent =
            `${bodyMeta.symbol}${bodyMeta.name} × ${result.peak.name} (${dateStr}): 半径${sf.maxRadiusKm}km以内に重なり地点はありません`;
        } else {
          el.summitFinderStatus.textContent =
            `${bodyMeta.symbol}${bodyMeta.name} × ${result.peak.name} (${dateStr}・半径${sf.maxRadiusKm}km): 見通し良好 出${st.visibleRise} / 没${st.visibleSet}地点（遮蔽${st.occludedTotal}）— ライン・点クリックで移動`;
        }
      }
    } catch (err) {
      console.error('SummitFinder error:', err);
      if (myToken === sf.token && el.summitFinderStatus) {
        el.summitFinderStatus.textContent = '山頂出没地点の計算中にエラーが発生しました';
      }
    }
  }

  function refreshSummitFinderIfNeeded() {
    const sf = state.summitFinder;
    if (!sf.enabled || !sf.peak) return;
    const key = getSummitFinderKey();
    if (key !== sf.lastKey) {
      runSummitFinder({ fitBounds: false });
    }
  }

  function setPickPeakUi(active) {
    if (el.panelMap) {
      el.panelMap.classList.toggle('is-pick-peak', active);
    }
    if (el.mapModeBanner) {
      el.mapModeBanner.classList.toggle('hidden', !active);
    }
    if (el.mapModeBadge) {
      el.mapModeBadge.classList.toggle('mode-peak', active);
      el.mapModeBadge.classList.toggle('mode-observer', !active);
      el.mapModeBadge.textContent = active
        ? '⛰️ 目標の山頂を指定中（地図クリック）'
        : '📍 観測地を指定中（地図クリックで移動）';
    }
    if (el.btnPickPeak) {
      el.btnPickPeak.classList.toggle('btn-toggle-active', active);
      el.btnPickPeak.textContent = active ? '⛰️ 山頂指定中… (解除)' : '🗺️ 地図で山頂指定';
    }
  }

  function cancelPickPeakMode() {
    mapView.setPickPeakMode(false, null);
    setPickPeakUi(false);
  }

  function setSummitFinderEnabled(enabled, scrollToMap = false) {
    const sf = state.summitFinder;
    sf.enabled = !!enabled;
    if (el.btnSummitFinder) {
      el.btnSummitFinder.classList.toggle('btn-toggle-active', sf.enabled);
    }
    if (el.btnHeaderSummit) {
      el.btnHeaderSummit.classList.toggle('btn-toggle-active', sf.enabled);
    }
    if (el.summitFinderBar) {
      el.summitFinderBar.classList.toggle('hidden', !sf.enabled);
    }

    // 地図サイズの変化をLeafletに通知
    requestAnimationFrame(() => mapView.invalidateSize());

    if (!sf.enabled) {
      sf.token++;
      cancelPickPeakMode();
      mapView.clearSummitAlignment();
      renderAll();
      return;
    }

    if (scrollToMap && el.summitFinderBar) {
      el.summitFinderBar.closest('.panel-map')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    // 初回ON時は現在の観測地に最も近い主要山岳を自動選択
    if (!sf.peak) {
      const nearestIdx = findNearestMajorPeakIndex(state.lat, state.lon);
      sf.peak = TerrainEngine.MAJOR_PEAKS[nearestIdx];
      if (el.selSummitPeak) el.selSummitPeak.value = String(nearestIdx);
    }
    runSummitFinder({ fitBounds: true, focusPeak: true });
  }

  function bindSummitFinderEvents() {
    if (el.btnHeaderSummit) {
      el.btnHeaderSummit.addEventListener('click', () => {
        setSummitFinderEnabled(!state.summitFinder.enabled, true);
      });
    }
    if (!el.btnSummitFinder) return;

    el.btnSummitFinder.addEventListener('click', () => {
      setSummitFinderEnabled(!state.summitFinder.enabled, false);
    });

    if (el.btnSummitClose) {
      el.btnSummitClose.addEventListener('click', () => {
        setSummitFinderEnabled(false);
      });
    }

    if (el.selSummitPeak) {
      el.selSummitPeak.addEventListener('change', () => {
        const val = el.selSummitPeak.value;
        if (val === 'custom' && state.summitFinder.customPeak) {
          state.summitFinder.peak = state.summitFinder.customPeak;
        } else {
          const idx = Number(val);
          if (TerrainEngine.MAJOR_PEAKS[idx]) {
            state.summitFinder.peak = TerrainEngine.MAJOR_PEAKS[idx];
          }
        }
        runSummitFinder({ fitBounds: true, focusPeak: true });
      });
    }

    if (el.btnPickPeak) {
      el.btnPickPeak.addEventListener('click', () => {
        const nextMode = !mapView.pickPeakMode;
        if (nextMode) {
          setPickPeakUi(true);
          if (el.summitFinderStatus) {
            el.summitFinderStatus.textContent = '地図上の任意の山頂をクリックしてください（標高を自動取得します）';
          }
          mapView.setPickPeakMode(true, async (lat, lon) => {
            setPickPeakUi(false);
            if (el.summitFinderStatus) {
              el.summitFinderStatus.textContent = '指定地点の標高を取得中...';
            }
            const elev = Math.max(0, await TerrainEngine.getPointElevation(lat, lon));
            const customPeak = {
              name: `指定山頂 (${lat.toFixed(3)}°, ${lon.toFixed(3)}°)`,
              lat,
              lon,
              elev,
              isCustom: true,
            };
            state.summitFinder.customPeak = customPeak;
            state.summitFinder.peak = customPeak;
            setCustomSummitPeakOption(customPeak);
            runSummitFinder({ fitBounds: true, focusPeak: true });
          });
        } else {
          cancelPickPeakMode();
        }
      });
    }

    if (el.btnCancelPickPeak) {
      el.btnCancelPickPeak.addEventListener('click', cancelPickPeakMode);
    }

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && mapView.pickPeakMode) {
        cancelPickPeakMode();
      }
    });

    if (el.selSummitRadius) {
      el.selSummitRadius.addEventListener('change', () => {
        const r = Number(el.selSummitRadius.value);
        if (!Number.isFinite(r) || r <= 0) return;
        state.summitFinder.maxRadiusKm = r;
        if (el.btnSummitFit) {
          el.btnSummitFit.textContent = `${r}km全体`;
        }
        runSummitFinder({ fitBounds: true });
      });
    }

    if (el.selSummitEvent) {
      el.selSummitEvent.addEventListener('change', () => {
        state.summitFinder.eventFilter = el.selSummitEvent.value;
        runSummitFinder({ fitBounds: false });
      });
    }

    if (el.chkSummitOccluded) {
      el.chkSummitOccluded.addEventListener('change', () => {
        state.summitFinder.showOccluded = el.chkSummitOccluded.checked;
        renderSummitFinderResult();
      });
    }

    if (el.btnSummitJumpBest) {
      el.btnSummitJumpBest.addEventListener('click', () => {
        const res = state.summitFinder.result;
        if (!res) return;
        const allPts = [...(res.risePoints || []), ...(res.setPoints || [])];
        if (allPts.length === 0) {
          if (el.summitFinderStatus) {
            el.summitFinderStatus.textContent = '移動できる山頂出没スポットが見つかりませんでした';
          }
          return;
        }
        const visiblePts = allPts.filter((p) => !p.occluded);
        const candidates = visiblePts.length > 0 ? visiblePts : allPts;
        let best = candidates[0];
        let bestDist = Infinity;
        for (const pt of candidates) {
          const bd = TerrainEngine.bearingAndDistance(state.lat, state.lon, pt.lat, pt.lon);
          if (bd.distanceM < bestDist) {
            bestDist = bd.distanceM;
            best = pt;
          }
        }
        jumpToSummitSpot(best, true);
      });
    }

    if (el.btnSummitFit) {
      el.btnSummitFit.addEventListener('click', () => {
        if (state.summitFinder.peak) {
          mapView.fitSummitRadius(state.summitFinder.peak, state.summitFinder.maxRadiusKm);
        }
      });
    }
  }

  // =========================================================
  // THETA 360° 全天球画像出力モーダル
  // =========================================================
  function bindThetaExportEvents() {
    if (!el.btnThetaExport || !el.thetaModal) return;

    const openModal = () => {
      el.thetaModal.classList.remove('hidden');
      if (el.thetaExportStatus) {
        const elev = Math.round(getObserverElev());
        el.thetaExportStatus.textContent =
          `対象: ${state.lat.toFixed(4)}°, ${state.lon.toFixed(4)}° (標高 ${elev}m) / ${formatDateInput(state.date)} ${formatHM(state.date)}`;
      }
    };

    const closeModal = () => {
      el.thetaModal.classList.add('hidden');
    };

    el.btnThetaExport.addEventListener('click', openModal);
    if (el.btnThetaClose) el.btnThetaClose.addEventListener('click', closeModal);
    if (el.btnThetaCancel) el.btnThetaCancel.addEventListener('click', closeModal);
    el.thetaModal.addEventListener('click', (e) => {
      if (e.target === el.thetaModal) closeModal();
    });

    if (el.btnThetaRun) {
      el.btnThetaRun.addEventListener('click', async () => {
        if (!window.ThetaExport) return;
        if (!state.skyline) {
          el.thetaExportStatus.textContent = '標高データの読み込み完了後にお試しください。';
          return;
        }

        el.btnThetaRun.disabled = true;
        const width = Number(el.selThetaRes?.value || 5376);
        const fmtVal = el.selThetaFormat?.value || 'theta-jpg';
        const headingVal = el.selThetaHeading?.value || '0';
        const centerAz = headingVal === 'camera' ? panorama.centerAz : Number(headingVal);

        el.thetaExportStatus.textContent = `360°×180° 全天球画像 (${width}×${width / 2}) をレンダリング中...`;

        try {
          // UI描画を1フレーム反映してから高解像度レンダリングを実行
          await new Promise((r) => setTimeout(r, 30));
          const result = await ThetaExport.generateThetaImage(state, {
            width,
            centerAz,
            format: fmtVal === 'theta-jpg' ? 'jpg' : 'png',
            transparentSky: fmtVal === 'png-alpha',
            includeBodies: el.chkThetaBodies ? el.chkThetaBodies.checked : true,
            includeTracks: el.chkThetaTracks ? el.chkThetaTracks.checked : false,
            includePeaks: el.chkThetaPeaks ? el.chkThetaPeaks.checked : false,
            includeGrid: el.chkThetaGrid ? el.chkThetaGrid.checked : false,
            diskScale: state.diskScale,
          });

          const mb = (result.blob.size / (1024 * 1024)).toFixed(2);
          el.thetaExportStatus.textContent = `生成完了 (${result.width}×${result.height}, ${mb} MB) — 保存先を選択してください...`;

          const saveRes = await ThetaExport.saveThetaImage(result);
          if (saveRes && saveRes.saved) {
            el.thetaExportStatus.textContent = `✅ 保存完了: ${saveRes.path || result.filename} (${result.width}×${result.height}, ${mb} MB)`;
          } else if (saveRes && saveRes.cancelled) {
            el.thetaExportStatus.textContent = '保存をキャンセルしました。';
          } else {
            el.thetaExportStatus.textContent = `保存に失敗しました: ${saveRes?.error || '不明なエラー'}`;
          }
        } catch (err) {
          console.error('ThetaExport error:', err);
          el.thetaExportStatus.textContent = `エラー: ${err.message || err}`;
        } finally {
          el.btnThetaRun.disabled = false;
        }
      });
    }
  }

  // 起動処理
  function boot() {
    initViewMode();
    initPresets();
    initBodySelector();
    initExtraBodySelector();
    initSummitPeaks();
    syncTimeInputs();
    bindEvents();
    bindExtraBodyEvents();
    bindSummitFinderEvents();
    bindThetaExportEvents();
    updateCameraReadout();

    // バックグラウンドで IAU MPC 公式の最新彗星軌道要素 (Soft00Cmt.txt) を自動取得してリスト更新
    if (window.CometCalc && CometCalc.fetchLatestFromMpc) {
      CometCalc.fetchLatestFromMpc().then((res) => {
        if (res && res.updated) {
          initExtraBodySelector();
        }
      });
    }

    // 初期地点（熊本）をロードし、日の出（または日の入）が見やすい時刻へ
    const firstPreset = MapView.PRESETS[0];
    selectLocation(firstPreset.lat, firstPreset.lon, {
      focusAz: firstPreset.az,
      eyeOffset: firstPreset.eyeOffset ?? 2,
      panMap: true,
      jumpToSunrise: true,
    });
  }

  boot();
})();
