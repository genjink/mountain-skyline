/**
 * summit_finder.js
 * 選択した山の山頂から対象天体が出没（重なって見える）地点を、
 * 半径50kmまで観測地点の実DEM標高・地球曲率・大気屈折・見通し遮蔽を考慮して算出するエンジン。
 */

window.SummitFinder = (() => {
  const DEG2RAD = Math.PI / 180;
  const RAD2DEG = 180 / Math.PI;
  const EARTH_R = 6371000;

  function normalizeAz(az) {
    return ((az % 360) + 360) % 360;
  }

  function shortestAzDiff(a, b) {
    let d = normalizeAz(a - b);
    if (d > 180) d -= 360;
    return d;
  }

  /**
   * 対象日の指定天体の日周軌道から「出（上昇枝）」と「没（下降枝）」のセグメントを抽出
   */
  function buildDiurnalBranches(bodyId, baseDate, peak, atmoParams) {
    const observer = new Astronomy.Observer(peak.lat, peak.lon, peak.elev || 0);
    const dayStartMs = new Date(
      baseDate.getFullYear(),
      baseDate.getMonth(),
      baseDate.getDate(),
      0, 0, 0, 0
    ).getTime();
    const dayEndMs = dayStartMs + 86400000;

    // 日界付近の出没も取りこぼさないよう前後30分のマージンを含めて3分刻みでサンプリング
    const stepMs = 3 * 60000;
    const samples = [];
    for (let ms = dayStartMs - 30 * 60000; ms <= dayEndMs + 30 * 60000; ms += stepMs) {
      const d = new Date(ms);
      const eq = Astronomy.Equator(bodyId, d, observer, true, true);
      const hor = Astronomy.Horizon(d, observer, eq.ra, eq.dec);
      const altApp = Atmosphere.trueToApparentAltitude(hor.altitude, atmoParams);
      samples.push({
        ms,
        az: normalizeAz(hor.azimuth),
        altTrue: hor.altitude,
        altApp,
      });
    }

    const branches = [];
    let current = null;

    for (let i = 0; i < samples.length - 1; i++) {
      const s0 = samples[i];
      const s1 = samples[i + 1];
      const inWindow = (s0.altApp >= -3.0 && s0.altApp <= 65.0) || (s1.altApp >= -3.0 && s1.altApp <= 65.0);
      if (!inWindow) {
        if (current && current.points.length >= 2) branches.push(current);
        current = null;
        continue;
      }

      const dAlt = s1.altApp - s0.altApp;
      if (Math.abs(dAlt) < 1e-6) continue;
      const type = dAlt > 0 ? 'rise' : 'set';

      if (!current || current.type !== type) {
        if (current && current.points.length >= 2) branches.push(current);
        current = {
          type,
          points: [{ ms: s0.ms, az: s0.az, altApp: s0.altApp }],
        };
      }

      const prevPt = current.points[current.points.length - 1];
      const unwrappedAz = prevPt.az + shortestAzDiff(s1.az, prevPt.az);
      current.points.push({ ms: s1.ms, az: unwrappedAz, altApp: s1.altApp });
    }
    if (current && current.points.length >= 2) branches.push(current);

    // 各枝の高度・方位範囲を事前計算
    for (const b of branches) {
      let minAlt = Infinity;
      let maxAlt = -Infinity;
      let minAz = Infinity;
      let maxAz = -Infinity;
      for (const p of b.points) {
        if (p.altApp < minAlt) minAlt = p.altApp;
        if (p.altApp > maxAlt) maxAlt = p.altApp;
        if (p.az < minAz) minAz = p.az;
        if (p.az > maxAz) maxAz = p.az;
      }
      b.minAlt = minAlt;
      b.maxAlt = maxAlt;
      b.minAz = minAz;
      b.maxAz = maxAz;
    }

    return { branches, dayStartMs, dayEndMs };
  }

  /**
   * 枝の指定高度範囲 [altLo, altHi] に含まれる方位角範囲 [azMin, azMax] を取得
   */
  function getAzRangeForAltRange(branch, altLo, altHi) {
    const pts = branch.points;
    let azMin = Infinity;
    let azMax = -Infinity;

    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const segMin = Math.min(p0.altApp, p1.altApp);
      const segMax = Math.max(p0.altApp, p1.altApp);
      if (segMax < altLo || segMin > altHi) continue;

      const dAlt = p1.altApp - p0.altApp;
      const t0 = Math.abs(dAlt) < 1e-6 ? 0 : Math.max(0, Math.min(1, (altLo - p0.altApp) / dAlt));
      const t1 = Math.abs(dAlt) < 1e-6 ? 1 : Math.max(0, Math.min(1, (altHi - p0.altApp) / dAlt));
      const a0 = p0.az + (p1.az - p0.az) * t0;
      const a1 = p0.az + (p1.az - p0.az) * t1;
      azMin = Math.min(azMin, a0, a1, p0.altApp >= altLo && p0.altApp <= altHi ? p0.az : Infinity);
      azMax = Math.max(azMax, a0, a1, p0.altApp >= altLo && p0.altApp <= altHi ? p0.az : -Infinity);
    }

    if (!Number.isFinite(azMin) || !Number.isFinite(azMax)) return null;
    return { azMin, azMax };
  }

  /**
   * 枝上で指定方位角 azDeg を通過する瞬間の (altApp, ms, dAltPerAz) を補間取得
   */
  function lookupBranchByAz(branch, azDeg) {
    const pts = branch.points;
    // unwrap された範囲に収まるよう azDeg を ±360 調整
    const midAz = (branch.minAz + branch.maxAz) * 0.5;
    const targetAz = midAz + shortestAzDiff(azDeg, midAz);
    if (targetAz < branch.minAz - 0.01 || targetAz > branch.maxAz + 0.01) return null;

    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const lo = Math.min(p0.az, p1.az);
      const hi = Math.max(p0.az, p1.az);
      if (targetAz >= lo && targetAz <= hi) {
        const dAz = p1.az - p0.az;
        const t = Math.abs(dAz) < 1e-6 ? 0.5 : (targetAz - p0.az) / dAz;
        const altApp = p0.altApp + (p1.altApp - p0.altApp) * t;
        const ms = p0.ms + (p1.ms - p0.ms) * t;
        const dAltPerAz = Math.abs(dAz) > 1e-5 ? (p1.altApp - p0.altApp) / dAz : 0;
        return { altApp, ms, dAltPerAz };
      }
    }
    return null;
  }

  /**
   * 観測地点 (lat, lon, obsElevM) における、天体が指定方位 targetAzDeg を通過する精密時刻と高度を算出
   * （最大50kmの緯度経度差および月の地心視差を厳密補正）
   */
  function evaluateExactAtObserver(bodyId, approxMs, lat, lon, obsElevM, targetAzDeg, atmoParams) {
    const obs = new Astronomy.Observer(lat, lon, obsElevM);
    const evalAt = (ms) => {
      const d = new Date(ms);
      const eq = Astronomy.Equator(bodyId, d, obs, true, true);
      const hor = Astronomy.Horizon(d, obs, eq.ra, eq.dec);
      return {
        az: normalizeAz(hor.azimuth),
        altApp: Atmosphere.trueToApparentAltitude(hor.altitude, atmoParams),
      };
    };

    let ms = approxMs;
    const dt = 30000; // 30秒差分
    for (let iter = 0; iter < 3; iter++) {
      const c = evalAt(ms);
      const errAz = shortestAzDiff(targetAzDeg, c.az);
      if (Math.abs(errAz) < 0.002) {
        return { ms, altApp: c.altApp, az: c.az };
      }
      const n = evalAt(ms + dt);
      const dAzPerMs = shortestAzDiff(n.az, c.az) / dt;
      if (Math.abs(dAzPerMs) < 1e-9) break;
      const step = Math.max(-10 * 60000, Math.min(10 * 60000, errAz / dAzPerMs));
      ms += step;
    }

    const fin = evalAt(ms);
    return { ms, altApp: fin.altApp, az: fin.az };
  }

  /**
   * 観測地点 O から山頂 P への見通し（手前の山・稜線による遮蔽）をDEMで判定
   */
  function checkLineOfSight(obsLat, obsLon, obsElevM, peak, summitAltDeg, distM, curvFactor) {
    const bd = TerrainEngine.bearingAndDistance(obsLat, obsLon, peak.lat, peak.lon);
    const steps = Math.max(24, Math.min(180, Math.round(distM / 250)));
    // 山頂近傍(95%以降)は山頂自身の斜面ピクセルと干渉するため除外
    const maxFrac = 0.95;
    const minFrac = Math.min(0.04, 120 / Math.max(1, distM));
    // 高精細DEM(z=13/z=12)の微小誤差を吸収する許容角
    const tolDeg = 0.06;

    for (let i = 1; i < steps; i++) {
      const frac = minFrac + (i / steps) * (maxFrac - minFrac);
      const d = distM * frac;
      const pt = TerrainEngine.destinationPoint(obsLat, obsLon, bd.azimuth, d);
      const h = TerrainEngine.sampleElevationAt(pt.lat, pt.lon, 13);
      const altDeg = Math.atan((h - obsElevM) / d - curvFactor * d) * RAD2DEG;
      if (altDeg > summitAltDeg + tolDeg) {
        return true; // occluded
      }
    }
    return false; // visible
  }

  /**
   * 連続する距離リング上の解を地図描画用のポリライン群へ連結
   */
  function buildSegments(points) {
    if (!points.length) return [];

    // 距離ごとにグループ化
    const byRing = new Map();
    for (const p of points) {
      if (!byRing.has(p.ringIdx)) byRing.set(p.ringIdx, []);
      byRing.get(p.ringIdx).push(p);
    }
    const ringIndices = Array.from(byRing.keys()).sort((a, b) => a - b);

    const activeChains = [];
    const finishedChains = [];

    for (const rIdx of ringIndices) {
      const ringPts = byRing.get(rIdx);
      const usedChain = new Set();
      const nextActive = [];

      for (const pt of ringPts) {
        // 高密度メッシュ間隔に合わせて連結許容距離を最適化（谷・尾根の分離を忠実に維持）
        const maxLinkDistM =
          pt.distKm <= 20 ? 950 :
          pt.distKm <= 50 ? 1500 :
          pt.distKm <= 100 ? 2400 : 3500;
        let bestChainIdx = -1;
        let bestDist = maxLinkDistM;

        for (let c = 0; c < activeChains.length; c++) {
          if (usedChain.has(c)) continue;
          const chain = activeChains[c];
          if (chain.occluded !== pt.occluded) continue;
          const last = chain.points[chain.points.length - 1];
          if (pt.ringIdx - last.ringIdx > 2) continue;
          const bd = TerrainEngine.bearingAndDistance(last.lat, last.lon, pt.lat, pt.lon);
          if (bd.distanceM < bestDist) {
            bestDist = bd.distanceM;
            bestChainIdx = c;
          }
        }

        if (bestChainIdx >= 0) {
          usedChain.add(bestChainIdx);
          activeChains[bestChainIdx].points.push(pt);
          nextActive.push(activeChains[bestChainIdx]);
        } else {
          nextActive.push({
            branch: pt.branch,
            occluded: pt.occluded,
            points: [pt],
          });
        }
      }

      for (let c = 0; c < activeChains.length; c++) {
        if (!usedChain.has(c)) {
          finishedChains.push(activeChains[c]);
        }
      }
      activeChains.length = 0;
      activeChains.push(...nextActive);
    }

    finishedChains.push(...activeChains);
    return finishedChains;
  }

  /**
   * 粗探索用（Pass 1: コリドー特定）の距離リング配列
   */
  function buildCoarseRingDistancesKm(maxRadiusKm) {
    const dists = [];
    const d1 = Math.min(50, maxRadiusKm);
    for (let d = 1.0; d <= d1 + 1e-6; d += 1.0) {
      dists.push(Math.round(d * 10) / 10);
    }
    if (maxRadiusKm > 50) {
      for (let d = 52.0; d <= maxRadiusKm + 1e-6; d += 2.0) {
        dists.push(Math.round(d * 10) / 10);
      }
    }
    if (dists.length === 0 || dists[dists.length - 1] < maxRadiusKm - 0.1) {
      dists.push(maxRadiusKm);
    }
    return dists;
  }

  /**
   * 高精細本探索用（Pass 2: 高密度メッシュ描画）の距離リング配列
   * 1-20km: 150m刻み / 20-50km: 250m刻み / 50-100km: 400m刻み / 100-150km: 600m刻み
   */
  function buildFineRingDistancesKm(maxRadiusKm) {
    const dists = [];
    const pushRange = (start, end, step) => {
      for (let d = start; d <= end + 1e-6; d += step) {
        dists.push(Math.round(d * 100) / 100);
      }
    };
    const d1 = Math.min(20, maxRadiusKm);
    pushRange(1.0, d1, 0.15);
    if (maxRadiusKm > 20) {
      const d2 = Math.min(50, maxRadiusKm);
      pushRange(20.25, d2, 0.25);
    }
    if (maxRadiusKm > 50) {
      const d3 = Math.min(100, maxRadiusKm);
      pushRange(50.4, d3, 0.4);
    }
    if (maxRadiusKm > 100) {
      pushRange(100.6, maxRadiusKm, 0.6);
    }
    if (dists.length === 0 || dists[dists.length - 1] < maxRadiusKm - 0.05) {
      dists.push(maxRadiusKm);
    }
    return dists;
  }

  /**
   * 指定リング群で観測地点標高を考慮したゼロ交差探索を実行
   * highRes=false: Pass 1（高速コリドー検出・遮蔽判定省略）
   * highRes=true : Pass 2（高精細DEM z=13/12・45m方位メッシュ・8回二分法・精密視差補正・高精細見通し判定）
   */
  function solveRings({
    filteredBranches,
    ringDistancesKm,
    peakObj,
    bodyId,
    atmoParams,
    eyeOffsetM,
    curvFactor,
    dayStartMs,
    dayEndMs,
    highRes,
  }) {
    const risePoints = [];
    const setPoints = [];
    const preferredZ = highRes ? 13 : 11;
    const bisectIters = highRes ? 8 : 5;

    for (const branch of filteredBranches) {
      const targetList = branch.type === 'rise' ? risePoints : setPoints;

      for (let rIdx = 0; rIdx < ringDistancesKm.length; rIdx++) {
        const distKm = ringDistancesKm[rIdx];
        const distM = distKm * 1000;

        // 距離 d における山頂仰角の取りうる範囲を概算（観測点標高 0m 〜 peakElev+800m）
        const maxSummitAlt = Math.atan((peakObj.elev - eyeOffsetM) / distM - curvFactor * distM) * RAD2DEG;
        const minSummitAlt = Math.max(
          -2.5,
          Math.atan((-800 - eyeOffsetM) / distM - curvFactor * distM) * RAD2DEG
        );

        const azRange = getAzRangeForAltRange(branch, minSummitAlt - 1.0, maxSummitAlt + 1.0);
        if (!azRange) continue;

        // 緯度差・月視差の余裕を距離に応じて確保（50kmで±2.5°、150kmで±4.3°）
        const azMarginDeg = 1.6 + (distKm / 50) * 0.9;
        const alphaStart = azRange.azMin + 180 - azMarginDeg;
        const alphaEnd = azRange.azMax + 180 + azMarginDeg;
        const spanDeg = Math.max(0.5, alphaEnd - alphaStart);

        // 方位メッシュ間隔:
        //   Pass 2 (高精細): 50km以内 約45m / 50km超 約90m (0.025°〜0.16°)
        //   Pass 1 (粗探索): 50km以内 約220m / 50km超 約450m
        const arcSpacingM = highRes
          ? (distKm <= 50 ? 45 : 90)
          : (distKm <= 50 ? 220 : 450);
        const minStepDeg = highRes ? 0.025 : 0.09;
        const maxStepDeg = highRes ? 0.16 : 0.32;
        const maxSteps = highRes ? 360 : 120;
        const idealStep = Math.max(minStepDeg, Math.min(maxStepDeg, (arcSpacingM / distM) * RAD2DEG));
        const steps = Math.max(6, Math.min(maxSteps, Math.ceil(spanDeg / idealStep)));
        const dAlpha = spanDeg / steps;

        const evalResidual = (alphaDeg) => {
          const obsPt = TerrainEngine.destinationPoint(peakObj.lat, peakObj.lon, alphaDeg, distM);
          const groundElevM = TerrainEngine.sampleElevationAt(obsPt.lat, obsPt.lon, preferredZ);
          const obsElevM = groundElevM + eyeOffsetM;
          const bd = TerrainEngine.bearingAndDistance(obsPt.lat, obsPt.lon, peakObj.lat, peakObj.lon);
          const summitAltDeg = Math.atan((peakObj.elev - obsElevM) / bd.distanceM - curvFactor * bd.distanceM) * RAD2DEG;
          const hit = lookupBranchByAz(branch, bd.azimuth);
          if (!hit) return null;
          return {
            res: hit.altApp - summitAltDeg,
            obsPt,
            groundElevM,
            obsElevM,
            bd,
            summitAltDeg,
            hit,
          };
        };

        let prevAlpha = alphaStart;
        let prevEval = evalResidual(prevAlpha);

        for (let s = 1; s <= steps; s++) {
          const currAlpha = alphaStart + s * dAlpha;
          const currEval = evalResidual(currAlpha);

          if (
            prevEval &&
            currEval &&
            ((prevEval.res <= 0 && currEval.res >= 0) || (prevEval.res >= 0 && currEval.res <= 0))
          ) {
            let loA = prevAlpha;
            let hiA = currAlpha;
            let loRes = prevEval.res;
            let bestEval = currEval;

            for (let it = 0; it < bisectIters; it++) {
              const midA = (loA + hiA) * 0.5;
              const midEval = evalResidual(midA);
              if (!midEval) break;
              bestEval = midEval;
              if ((loRes <= 0 && midEval.res <= 0) || (loRes >= 0 && midEval.res >= 0)) {
                loA = midA;
                loRes = midEval.res;
              } else {
                hiA = midA;
              }
            }

            let solvedAlpha = (loA + hiA) * 0.5;
            let solved = bestEval;

            if (!highRes) {
              // Pass 1 はコリドー位置特定のみ（高速）
              targetList.push({
                lat: solved.obsPt.lat,
                lon: solved.obsPt.lon,
                distKm: solved.bd.distanceM / 1000,
              });
            } else {
              // Pass 2: 観測地点自身の緯度経度・月視差を考慮した精密天体位置補正（最大3回）
              let exactBody = evaluateExactAtObserver(
                bodyId,
                solved.hit.ms,
                solved.obsPt.lat,
                solved.obsPt.lon,
                solved.obsElevM,
                solved.bd.azimuth,
                atmoParams
              );

              for (let ref = 0; ref < 3; ref++) {
                const errAlt = exactBody.altApp - solved.summitAltDeg;
                if (Math.abs(errAlt) < 0.02) break;
                const slope = solved.hit.dAltPerAz;
                if (Math.abs(slope) < 0.05) break;
                const shiftDeg = Math.max(-2.5, Math.min(2.5, -errAlt / slope));
                const nextAlpha = solvedAlpha + shiftDeg;
                const nextEval = evalResidual(nextAlpha);
                if (!nextEval) break;
                solvedAlpha = nextAlpha;
                solved = nextEval;
                exactBody = evaluateExactAtObserver(
                  bodyId,
                  exactBody.ms,
                  solved.obsPt.lat,
                  solved.obsPt.lon,
                  solved.obsElevM,
                  solved.bd.azimuth,
                  atmoParams
                );
              }

              // 対象日（00:00〜24:00）内の現象かつ誤差0.15°以内のみ採用
              if (
                exactBody.ms >= dayStartMs &&
                exactBody.ms <= dayEndMs &&
                Math.abs(exactBody.altApp - solved.summitAltDeg) <= 0.15
              ) {
                const occluded = checkLineOfSight(
                  solved.obsPt.lat,
                  solved.obsPt.lon,
                  solved.obsElevM,
                  peakObj,
                  solved.summitAltDeg,
                  solved.bd.distanceM,
                  curvFactor
                );

                targetList.push({
                  ringIdx: rIdx,
                  branch: branch.type,
                  lat: solved.obsPt.lat,
                  lon: solved.obsPt.lon,
                  distKm: solved.bd.distanceM / 1000,
                  groundElevM: solved.groundElevM,
                  obsElevM: solved.obsElevM,
                  summitAltDeg: solved.summitAltDeg,
                  azimuthToPeak: solved.bd.azimuth,
                  time: new Date(exactBody.ms),
                  occluded,
                });
              }
            }
          }

          prevAlpha = currAlpha;
          prevEval = currEval;
        }
      }
    }

    return { risePoints, setPoints };
  }

  /**
   * 選択した山・天体・日付に対し、指定半径(最大150km)までの山頂出没重なり地点を
   * 2パス高精細コリドーメッシュ（50km以内: GSI z=13 約15m / 50km超: z=12 約31m）で算出
   *
   * @param {object} options
   *   peak: { name, lat, lon, elev }
   *   bodyId: 'Sun' | 'Moon' | ...
   *   date: Date
   *   atmoParams: object
   *   eyeOffsetM: number
   *   eventFilter: 'both' | 'rise' | 'set'
   *   maxRadiusKm: number (default 50)
   *   onProgress: function(done, total, stage)
   */
  async function computeAlignmentLocus(options) {
    const {
      peak,
      bodyId,
      date,
      atmoParams,
      eyeOffsetM = 2,
      eventFilter = 'both',
      maxRadiusKm = 50,
      onProgress = null,
    } = options;

    // 1. 広域ベースDEMプリロード（見通し判定およびPass 1コリドー特定用）
    const innerRadiusM = Math.min(maxRadiusKm + 1, 51) * 1000;
    if (maxRadiusKm <= 50) {
      await TerrainEngine.preloadAreaDem(peak.lat, peak.lon, innerRadiusM, 11, (done, total) => {
        if (onProgress) onProgress(done, total, 'base');
      });
    } else {
      await TerrainEngine.preloadAreaDem(peak.lat, peak.lon, innerRadiusM, 11, (done, total) => {
        if (onProgress) onProgress(done, total + 25, 'base');
      });
      await TerrainEngine.preloadAreaDem(peak.lat, peak.lon, (maxRadiusKm + 2) * 1000, 9, (done, total) => {
        if (onProgress) onProgress(done + 49, total + 49, 'base');
      });
    }

    // 山頂標高が未設定の場合はDEMから補完
    let peakElev = peak.elev;
    if (!Number.isFinite(peakElev)) {
      peakElev = await TerrainEngine.getPointElevation(peak.lat, peak.lon);
    }
    const peakObj = { ...peak, elev: peakElev };

    // 2. 対象日の天体の出・没ブランチを構築
    const { branches, dayStartMs, dayEndMs } = buildDiurnalBranches(bodyId, date, peakObj, atmoParams);
    const filteredBranches = branches.filter((b) => eventFilter === 'both' || b.type === eventFilter);

    const k = Atmosphere.terrainRefractionK(atmoParams);
    const curvFactor = (1 - k) / (2 * EARTH_R);

    // 3. Pass 1: 粗探索で出没スポットのコリドー位置を高速特定
    const coarseRes = solveRings({
      filteredBranches,
      ringDistancesKm: buildCoarseRingDistancesKm(maxRadiusKm),
      peakObj,
      bodyId,
      atmoParams,
      eyeOffsetM,
      curvFactor,
      dayStartMs,
      dayEndMs,
      highRes: false,
    });

    // 4. 出没スポット周囲の高精細DEM（z=13 GSI ~15m / 50km超 z=12 ~31m）をピンポイント取得
    const corridorSpots = [...coarseRes.risePoints, ...coarseRes.setPoints];
    if (corridorSpots.length > 0 && TerrainEngine.preloadCorridorDem) {
      await TerrainEngine.preloadCorridorDem(corridorSpots, (done, total) => {
        if (onProgress) onProgress(done, total, 'corridor');
      });
    }

    // 5. Pass 2: 高精細DEM & 高密度メッシュ（150m〜600m径刻み × 45m〜90m方位刻み）で精密再計算
    const { risePoints, setPoints } = solveRings({
      filteredBranches,
      ringDistancesKm: buildFineRingDistancesKm(maxRadiusKm),
      peakObj,
      bodyId,
      atmoParams,
      eyeOffsetM,
      curvFactor,
      dayStartMs,
      dayEndMs,
      highRes: true,
    });

    const riseSegments = buildSegments(risePoints);
    const setSegments = buildSegments(setPoints);

    // マイルストーン（クリックしやすい代表点）を半径に応じた間隔で抽出（50km以下=5km、100km=10km、150km=15km）
    const milestoneStepKm = maxRadiusKm <= 50 ? 5 : maxRadiusKm <= 100 ? 10 : 15;
    const pickMilestones = (pts) => {
      const out = [];
      const seenBuckets = new Set();
      // 見通し良好な点を優先
      const sorted = [...pts].sort((a, b) => Number(a.occluded) - Number(b.occluded) || a.distKm - b.distKm);
      for (const p of sorted) {
        const bucket = Math.round(p.distKm / milestoneStepKm);
        if (bucket < 1) continue;
        const key = `${p.branch}_${bucket}`;
        if (!seenBuckets.has(key)) {
          seenBuckets.add(key);
          out.push(p);
        }
      }
      return out.sort((a, b) => a.distKm - b.distKm);
    };

    const visibleRiseCount = risePoints.filter((p) => !p.occluded).length;
    const visibleSetCount = setPoints.filter((p) => !p.occluded).length;

    return {
      peak: peakObj,
      bodyId,
      date: new Date(date.getTime()),
      maxRadiusKm,
      risePoints,
      setPoints,
      riseSegments,
      setSegments,
      milestones: [...pickMilestones(risePoints), ...pickMilestones(setPoints)],
      stats: {
        totalPoints: risePoints.length + setPoints.length,
        visibleRise: visibleRiseCount,
        visibleSet: visibleSetCount,
        occludedTotal: (risePoints.length - visibleRiseCount) + (setPoints.length - visibleSetCount),
      },
    };
  }

  return {
    computeAlignmentLocus,
  };
})();
