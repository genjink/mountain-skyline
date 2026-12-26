/**
 * dem_terrain.js
 * 国土地理院 標高タイル (dem_png) & AWS Open Data Terrain Tiles (Terrarium) を用いた
 * 高速マルチ解像度 DEM 標高取得・360°多層稜線レイマーチング・主要山頂可視判定エンジン。
 */

window.TerrainEngine = (() => {
  const DEG2RAD = Math.PI / 180;
  const RAD2DEG = 180 / Math.PI;
  const EARTH_R = 6371000; // meters
  const TILE_SIZE = 256;

  // メモリキャッシュ: key = "src/z/x/y" -> Float32Array(256*256) | null
  const tileCache = new Map();
  const inflight = new Map();

  // オフスクリーンCanvas（再利用）
  const decodeCanvas = document.createElement('canvas');
  decodeCanvas.width = TILE_SIZE;
  decodeCanvas.height = TILE_SIZE;
  const decodeCtx = decodeCanvas.getContext('2d', { willReadFrequently: true });

  // 日本の主要山岳データ（パノラマ上の山名・標高・距離ラベル表示用）
  const MAJOR_PEAKS = [
    { name: '富士山 (剣ヶ峰)', lat: 35.360625, lon: 138.727363, elev: 3776 },
    { name: '北岳', lat: 35.674444, lon: 138.238889, elev: 3193 },
    { name: '間ノ岳', lat: 35.646111, lon: 138.228333, elev: 3190 },
    { name: '奥穂高岳', lat: 36.289167, lon: 137.648056, elev: 3190 },
    { name: '槍ヶ岳', lat: 36.341944, lon: 137.647500, elev: 3180 },
    { name: '悪沢岳', lat: 35.500833, lon: 138.182500, elev: 3141 },
    { name: '赤石岳', lat: 35.461111, lon: 138.157222, elev: 3121 },
    { name: '御嶽山', lat: 35.892778, lon: 137.480278, elev: 3067 },
    { name: '塩見岳', lat: 35.573889, lon: 138.183056, elev: 3047 },
    { name: '仙丈ヶ岳', lat: 35.720000, lon: 138.183611, elev: 3033 },
    { name: '乗鞍岳', lat: 36.106389, lon: 137.553611, elev: 3026 },
    { name: '立山 (大汝山)', lat: 36.575833, lon: 137.619722, elev: 3015 },
    { name: '聖岳', lat: 35.422500, lon: 138.139722, elev: 3013 },
    { name: '剱岳', lat: 36.623333, lon: 137.617222, elev: 2999 },
    { name: '甲斐駒ヶ岳', lat: 35.757778, lon: 138.236944, elev: 2967 },
    { name: '木曽駒ヶ岳', lat: 35.789444, lon: 137.804444, elev: 2956 },
    { name: '白馬岳', lat: 36.758611, lon: 137.758611, elev: 2932 },
    { name: '薬師岳', lat: 36.468889, lon: 137.544722, elev: 2926 },
    { name: '赤岳 (八ヶ岳)', lat: 35.970833, lon: 138.370000, elev: 2899 },
    { name: '鹿島槍ヶ岳', lat: 36.624444, lon: 137.796111, elev: 2889 },
    { name: '鳳凰山 (観音岳)', lat: 35.702778, lon: 138.303333, elev: 2841 },
    { name: '白山', lat: 36.155000, lon: 136.771389, elev: 2702 },
    { name: '金峰山', lat: 35.871389, lon: 138.625278, elev: 2599 },
    { name: '浅間山', lat: 36.406389, lon: 138.523056, elev: 2568 },
    { name: '日光白根山', lat: 36.798333, lon: 139.374167, elev: 2578 },
    { name: '蓼科山', lat: 36.103611, lon: 138.295000, elev: 2531 },
    { name: '男体山', lat: 36.765000, lon: 139.490833, elev: 2486 },
    { name: '甲武信ヶ岳', lat: 35.908889, lon: 138.728889, elev: 2475 },
    { name: '妙高山', lat: 36.890278, lon: 138.113611, elev: 2454 },
    { name: '燧ヶ岳', lat: 36.955278, lon: 139.288611, elev: 2356 },
    { name: '鳥海山', lat: 39.099444, lon: 140.048889, elev: 2236 },
    { name: '苗場山', lat: 36.845833, lon: 138.690278, elev: 2145 },
    { name: '大菩薩嶺', lat: 35.748611, lon: 138.845556, elev: 2057 },
    { name: '岩手山', lat: 39.852500, lon: 141.001111, elev: 2038 },
    { name: '雲取山', lat: 35.855556, lon: 138.943889, elev: 2017 },
    { name: '石鎚山', lat: 33.767500, lon: 133.115000, elev: 1982 },
    { name: '谷川岳', lat: 36.837222, lon: 138.928889, elev: 1977 },
    { name: '剣山', lat: 33.853611, lon: 134.094167, elev: 1955 },
    { name: '毛無山', lat: 35.415000, lon: 138.538056, elev: 1964 },
    { name: '三ツ峠山', lat: 35.556111, lon: 138.807222, elev: 1785 },
    { name: '蔵王山 (熊野岳)', lat: 38.143611, lon: 140.439722, elev: 1841 },
    { name: '赤城山 (黒檜山)', lat: 36.560278, lon: 139.193056, elev: 1828 },
    { name: '磐梯山', lat: 37.600833, lon: 140.072222, elev: 1816 },
    { name: '久住山', lat: 33.082222, lon: 131.240833, elev: 1786 },
    { name: '大山 (鳥取)', lat: 35.371111, lon: 133.540000, elev: 1729 },
    { name: '霧島山 (韓国岳)', lat: 31.934444, lon: 130.861667, elev: 1700 },
    { name: '大台ヶ原山', lat: 34.185278, lon: 136.109167, elev: 1695 },
    { name: '蛭ヶ岳 (丹沢)', lat: 35.486111, lon: 139.138056, elev: 1673 },
    { name: '岩木山', lat: 40.655833, lon: 140.303056, elev: 1625 },
    { name: '阿蘇山 (高岳)', lat: 32.884167, lon: 131.104167, elev: 1592 },
    { name: '阿蘇山 (中岳)', lat: 32.884444, lon: 131.084444, elev: 1506 },
    { name: '阿蘇山 (根子岳)', lat: 32.893611, lon: 131.148611, elev: 1433 },
    { name: '祖母山', lat: 32.828056, lon: 131.347222, elev: 1756 },
    { name: '市房山', lat: 32.313611, lon: 131.101111, elev: 1721 },
    { name: '雲仙岳 (平成新山)', lat: 32.761111, lon: 130.299444, elev: 1483 },
    { name: '金峰山 (熊本)', lat: 32.813611, lon: 130.639167, elev: 665 },
    { name: '丹沢山', lat: 35.474444, lon: 139.162778, elev: 1567 },
    { name: '塔ノ岳', lat: 35.455000, lon: 139.163056, elev: 1491 },
    { name: '箱根山 (神山)', lat: 35.233056, lon: 139.020556, elev: 1438 },
    { name: '天城山', lat: 34.862778, lon: 139.001944, elev: 1406 },
    { name: '伊吹山', lat: 35.417778, lon: 136.406111, elev: 1377 },
    { name: '大山 (丹沢)', lat: 35.440833, lon: 139.231111, elev: 1252 },
    { name: '桜島 (御岳)', lat: 31.593333, lon: 130.657222, elev: 1117 },
    { name: '開聞岳', lat: 31.180278, lon: 130.528333, elev: 924 },
    { name: '筑波山', lat: 36.225556, lon: 140.106667, elev: 877 },
    { name: '比叡山', lat: 35.061111, lon: 135.833611, elev: 848 },
    { name: '六甲山', lat: 34.778056, lon: 135.263611, elev: 931 },
    { name: '高尾山', lat: 35.625278, lon: 139.243611, elev: 599 },
    { name: '大雪山 (旭岳)', lat: 43.663611, lon: 142.854167, elev: 2291 },
    { name: '羊蹄山', lat: 42.826667, lon: 140.811389, elev: 1898 },
    { name: '利尻山', lat: 45.178611, lon: 141.241944, elev: 1721 },
    { name: '宮之浦岳', lat: 30.336111, lon: 130.504167, elev: 1936 },
  ];

  // Web Mercator 座標変換
  function latLonToTileFloat(lat, lon, z) {
    const n = Math.pow(2, z);
    const latRad = Math.max(-85.0511, Math.min(85.0511, lat)) * DEG2RAD;
    const x = ((lon + 180) / 360) * n;
    const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
    return { x, y };
  }

  function isInJapan(lat, lon) {
    return lat >= 20 && lat <= 46 && lon >= 122 && lon <= 154;
  }

  /**
   * 標高タイル画像を読み込み Float32Array (256x256) にデコード
   * source: 'gsi' | 'terrarium'
   */
  function loadDemTile(source, z, x, y) {
    const n = 1 << z;
    const wx = ((x % n) + n) % n;
    if (y < 0 || y >= n) return Promise.resolve(null);

    const key = `${source}/${z}/${wx}/${y}`;
    if (tileCache.has(key)) return Promise.resolve(tileCache.get(key));
    if (inflight.has(key)) return inflight.get(key);

    const url = source === 'gsi'
      ? `https://cyberjapandata.gsi.go.jp/xyz/dem_png/${z}/${wx}/${y}.png`
      : `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${wx}/${y}.png`;

    const promise = new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          decodeCtx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
          decodeCtx.drawImage(img, 0, 0, TILE_SIZE, TILE_SIZE);
          const pixels = decodeCtx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
          const elev = new Float32Array(TILE_SIZE * TILE_SIZE);

          if (source === 'gsi') {
            for (let i = 0, p = 0; i < elev.length; i++, p += 4) {
              const r = pixels[p];
              const g = pixels[p + 1];
              const b = pixels[p + 2];
              const v = (r << 16) + (g << 8) + b;
              if (v === 8388608) {
                elev[i] = 0; // データなし(水域) -> 0m
              } else if (v < 8388608) {
                elev[i] = v * 0.01;
              } else {
                elev[i] = (v - 16777216) * 0.01;
              }
            }
          } else {
            // Terrarium encoding: (R * 256 + G + B / 256) - 32768
            // 海域には海底地形(負の標高)が含まれるため、海面(0m)でクランプする
            for (let i = 0, p = 0; i < elev.length; i++, p += 4) {
              const h = (pixels[p] * 256 + pixels[p + 1] + pixels[p + 2] / 256) - 32768;
              elev[i] = h > 0 ? h : 0;
            }
          }

          tileCache.set(key, elev);
          resolve(elev);
        } catch (err) {
          tileCache.set(key, null);
          resolve(null);
        } finally {
          inflight.delete(key);
        }
      };
      img.onerror = () => {
        tileCache.set(key, null);
        inflight.delete(key);
        resolve(null);
      };
      img.src = url;
    });

    inflight.set(key, promise);
    return promise;
  }

  /**
   * バイリニア補間付きキャッシュ標高参照（同期・高速）
   */
  function sampleCachedTile(source, z, lat, lon) {
    const tf = latLonToTileFloat(lat, lon, z);
    const n = 1 << z;
    const tx = Math.floor(tf.x);
    const ty = Math.floor(tf.y);
    const wx = ((tx % n) + n) % n;
    const key = `${source}/${z}/${wx}/${ty}`;
    const data = tileCache.get(key);
    if (!data) return null;

    const fx = (tf.x - tx) * TILE_SIZE - 0.5;
    const fy = (tf.y - ty) * TILE_SIZE - 0.5;
    const x0 = Math.max(0, Math.min(TILE_SIZE - 1, Math.floor(fx)));
    const y0 = Math.max(0, Math.min(TILE_SIZE - 1, Math.floor(fy)));
    const x1 = Math.min(TILE_SIZE - 1, x0 + 1);
    const y1 = Math.min(TILE_SIZE - 1, y0 + 1);
    const dx = Math.max(0, Math.min(1, fx - x0));
    const dy = Math.max(0, Math.min(1, fy - y0));

    const v00 = data[y0 * TILE_SIZE + x0];
    const v10 = data[y0 * TILE_SIZE + x1];
    const v01 = data[y1 * TILE_SIZE + x0];
    const v11 = data[y1 * TILE_SIZE + x1];

    const v0 = v00 + (v10 - v00) * dx;
    const v1 = v01 + (v11 - v01) * dx;
    return v0 + (v1 - v0) * dy;
  }

  /**
   * 観測地点の標高を最高精度(z=14)で取得
   */
  async function getPointElevation(lat, lon) {
    const preferGsi = isInJapan(lat, lon);
    const z = 14;
    const tf = latLonToTileFloat(lat, lon, z);
    const tx = Math.floor(tf.x);
    const ty = Math.floor(tf.y);

    if (preferGsi) {
      const gsiTile = await loadDemTile('gsi', z, tx, ty);
      if (gsiTile) {
        const val = sampleCachedTile('gsi', z, lat, lon);
        if (val !== null && val > -500) return val;
      }
    }

    const terTile = await loadDemTile('terrarium', z, tx, ty);
    if (terTile) {
      const val = sampleCachedTile('terrarium', z, lat, lon);
      if (val !== null) return val;
    }

    // まれにz=14が欠損する場合はz=12にフォールバック
    const tf12 = latLonToTileFloat(lat, lon, 12);
    await loadDemTile('terrarium', 12, Math.floor(tf12.x), Math.floor(tf12.y));
    return sampleCachedTile('terrarium', 12, lat, lon) ?? 0;
  }

  /**
   * 半径 radiusM を覆うタイル座標一覧を列挙
   */
  function listTilesInRadius(lat, lon, z, radiusM) {
    const dLat = (radiusM / EARTH_R) * RAD2DEG;
    const dLon = dLat / Math.max(0.15, Math.cos(lat * DEG2RAD));
    const tl = latLonToTileFloat(lat + dLat, lon - dLon, z);
    const br = latLonToTileFloat(lat - dLat, lon + dLon, z);

    const minX = Math.floor(tl.x);
    const maxX = Math.floor(br.x);
    const minY = Math.floor(tl.y);
    const maxY = Math.floor(br.y);

    const tiles = [];
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        tiles.push({ z, x, y });
      }
    }
    return tiles;
  }

  /**
   * 同時接続数を制限しながらタイルをバッチダウンロード
   */
  async function fetchTileBatch(requests, concurrency = 12, onProgress = null) {
    let done = 0;
    const total = requests.length;
    let idx = 0;

    async function worker() {
      while (idx < total) {
        const myIdx = idx++;
        const req = requests[myIdx];
        const data = await loadDemTile(req.source, req.z, req.x, req.y);
        // GSIが404だった場合、同座標のTerrariumをフォールバックロード
        if (!data && req.source === 'gsi') {
          await loadDemTile('terrarium', req.z, req.x, req.y);
        }
        done++;
        if (onProgress) onProgress(done, total);
      }
    }

    const workers = [];
    for (let i = 0; i < Math.min(concurrency, total); i++) {
      workers.push(worker());
    }
    await Promise.all(workers);
  }

  /**
   * 距離と方位角から目標点の緯度経度（球面大圏近似：高速かつ160kmで数m精度）
   */
  function destinationPointFast(lat0Rad, lon0Rad, cosLat0, sinLat0, sinAz, cosAz, distM) {
    const ang = distM / EARTH_R;
    const sinAng = Math.sin(ang);
    const cosAng = Math.cos(ang);
    const sinLat = sinLat0 * cosAng + cosLat0 * sinAng * cosAz;
    const lat = Math.asin(Math.max(-1, Math.min(1, sinLat)));
    const lon = lon0Rad + Math.atan2(sinAz * sinAng * cosLat0, cosAng - sinLat0 * sinLat);
    return { lat: lat * RAD2DEG, lon: lon * RAD2DEG };
  }

  /**
   * 2地点間の方位角 [deg] と大圏距離 [m]
   */
  function bearingAndDistance(lat1, lon1, lat2, lon2) {
    const p1 = lat1 * DEG2RAD;
    const p2 = lat2 * DEG2RAD;
    const dp = (lat2 - lat1) * DEG2RAD;
    const dl = (lon2 - lon1) * DEG2RAD;

    const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    const dist = EARTH_R * c;

    const y = Math.sin(dl) * Math.cos(p2);
    const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    const az = ((Math.atan2(y, x) * RAD2DEG) + 360) % 360;
    return { azimuth: az, distanceM: dist };
  }

  // 距離帯レイヤー定義（空気遠近法の重ね描き用）
  const LAYER_BANDS = [
    { name: '超遠景', minM: 80000, maxM: 155000 },
    { name: '遠景',   minM: 40000, maxM: 80000 },
    { name: '中遠景', minM: 18000, maxM: 40000 },
    { name: '中景',   minM: 7000,  maxM: 18000 },
    { name: '近中景', minM: 2200,  maxM: 7000 },
    { name: '近景',   minM: 80,    maxM: 2200 },
  ];

  // レイマーチングの距離ステップ配列を事前生成（近距離は細かく、遠距離は効率的に）
  function buildDistanceSteps(maxRangeM = 155000) {
    const steps = [];
    // 80m〜1000m: 35m刻み
    for (let d = 80; d < 1000; d += 35) steps.push({ d, z: 13 });
    // 1km〜5.5km: 75m刻み
    for (let d = 1000; d < 5500; d += 75) steps.push({ d, z: 13 });
    // 5.5km〜18km: 180m刻み
    for (let d = 5500; d < 18000; d += 180) steps.push({ d, z: 11 });
    // 18km〜35km: 320m刻み
    for (let d = 18000; d < 35000; d += 320) steps.push({ d, z: 11 });
    // 35km〜80km: 600m刻み
    for (let d = 35000; d < 80000; d += 600) steps.push({ d, z: 9 });
    // 80km〜maxRange: 950m刻み
    for (let d = 80000; d <= maxRangeM; d += 950) steps.push({ d, z: 9 });
    return steps;
  }

  const DISTANCE_STEPS = buildDistanceSteps(155000);

  /**
   * 任意地点のマルチ解像度DEMタイルをプリロード
   */
  async function preloadSurroundingDem(lat, lon, onProgress = null) {
    const inJapan = isInJapan(lat, lon);
    const reqs = [];
    const seen = new Set();

    const addRing = (source, z, radiusM) => {
      const tiles = listTilesInRadius(lat, lon, z, radiusM);
      for (const t of tiles) {
        const k = `${source}/${t.z}/${t.x}/${t.y}`;
        if (!seen.has(k)) {
          seen.add(k);
          reqs.push({ source, z: t.z, x: t.x, y: t.y });
        }
      }
    };

    // 近距離 5.5km: z=13 (日本国内はGSI優先、海外はTerrarium)
    addRing(inJapan ? 'gsi' : 'terrarium', 13, 5800);
    // 中距離 35km: z=11 (Terrarium - 404ゼロで全域高速)
    addRing('terrarium', 11, 36000);
    // 遠距離 155km: z=9 (Terrarium)
    addRing('terrarium', 9, 156000);

    await fetchTileBatch(reqs, 14, onProgress);
  }

  /**
   * 標高サンプリング（zレベルに応じた最適なキャッシュを参照）
   */
  function sampleElevationFast(lat, lon, z, preferGsi) {
    if (z === 13 && preferGsi) {
      const g = sampleCachedTile('gsi', 13, lat, lon);
      if (g !== null) return g;
    }
    const t = sampleCachedTile('terrarium', z, lat, lon);
    if (t !== null) return t;
    // フォールバック階層
    if (z > 11) {
      const t11 = sampleCachedTile('terrarium', 11, lat, lon);
      if (t11 !== null) return t11;
    }
    const t9 = sampleCachedTile('terrarium', 9, lat, lon);
    return t9 !== null ? t9 : 0;
  }

  /**
   * 360° 全周の山の稜線プロフィール（0.25°刻み = 1440点）＋6層レイヤーを計算
   * キャッシュ済みタイルのみ使うため同期実行・約50〜120msで完了！
   */
  function computeSkylineProfile(lat, lon, observerElevM, refractionK = 0.13, azStepDeg = 0.25) {
    const count = Math.round(360 / azStepDeg);
    const maxAlt = new Float32Array(count);
    const maxDist = new Float32Array(count);
    const maxElev = new Float32Array(count);
    const layers = LAYER_BANDS.map(() => new Float32Array(count));

    const lat0Rad = lat * DEG2RAD;
    const lon0Rad = lon * DEG2RAD;
    const cosLat0 = Math.cos(lat0Rad);
    const sinLat0 = Math.sin(lat0Rad);
    const curvFactor = (1 - refractionK) / (2 * EARTH_R);
    const preferGsi = isInJapan(lat, lon);
    // 海・水平線の下限（地球曲率による眼高俯角: dip = -sqrt(2*(1-k)*h0/R)）
    const eyeDipDeg = observerElevM > 0
      ? -Math.sqrt(2 * Math.max(0.1, 1 - refractionK) * observerElevM / EARTH_R) * RAD2DEG
      : 0;

    for (let i = 0; i < count; i++) {
      const azRad = (i * azStepDeg) * DEG2RAD;
      const sinAz = Math.sin(azRad);
      const cosAz = Math.cos(azRad);

      let bestAlt = -20;
      let bestDist = 155000;
      let bestElev = 0;

      // 各距離帯の最大仰角初期化
      const layerBest = [-20, -20, -20, -20, -20, -20];

      for (let s = 0; s < DISTANCE_STEPS.length; s++) {
        const { d, z } = DISTANCE_STEPS[s];
        const pt = destinationPointFast(lat0Rad, lon0Rad, cosLat0, sinLat0, sinAz, cosAz, d);
        const h = sampleElevationFast(pt.lat, pt.lon, z, preferGsi);
        const dh = h - observerElevM;
        const slope = dh / d - curvFactor * d;
        const altDeg = Math.atan(slope) * RAD2DEG;

        if (altDeg > bestAlt) {
          bestAlt = altDeg;
          bestDist = d;
          bestElev = h;
        }

        // 対応する山・陸地レイヤーに記録（海面 0m は専用の海面描画に任せる）
        if (h > 0.5) {
          for (let b = 0; b < LAYER_BANDS.length; b++) {
            if (d >= LAYER_BANDS[b].minM && d < LAYER_BANDS[b].maxM) {
              if (altDeg > layerBest[b]) layerBest[b] = altDeg;
              break;
            }
          }
        }
      }

      if (bestAlt < eyeDipDeg) {
        maxAlt[i] = eyeDipDeg;
        maxDist[i] = observerElevM > 0
          ? Math.sqrt(2 * EARTH_R * observerElevM / Math.max(0.1, 1 - refractionK))
          : 0;
        maxElev[i] = 0;
      } else {
        maxAlt[i] = bestAlt;
        maxDist[i] = bestDist;
        maxElev[i] = bestElev;
      }
      for (let b = 0; b < LAYER_BANDS.length; b++) {
        layers[b][i] = layerBest[b];
      }
    }

    // 見える山頂リストを抽出
    const visiblePeaks = computeVisiblePeaks(lat, lon, observerElevM, refractionK, maxAlt, azStepDeg);

    return {
      lat,
      lon,
      observerElevM,
      refractionK,
      eyeDipDeg,
      azStepDeg,
      count,
      maxAlt,
      maxDist,
      maxElev,
      layers,
      layerBands: LAYER_BANDS,
      visiblePeaks,
      getHorizonAlt(azDeg) {
        const norm = ((azDeg % 360) + 360) % 360;
        const fIdx = norm / azStepDeg;
        const i0 = Math.floor(fIdx) % count;
        const i1 = (i0 + 1) % count;
        const frac = fIdx - Math.floor(fIdx);
        return maxAlt[i0] + (maxAlt[i1] - maxAlt[i0]) * frac;
      },
      getHorizonInfo(azDeg) {
        const norm = ((azDeg % 360) + 360) % 360;
        const idx = Math.round(norm / azStepDeg) % count;
        return {
          altDeg: this.getHorizonAlt(azDeg),
          distM: maxDist[idx],
          elevM: maxElev[idx],
        };
      },
    };
  }

  /**
   * 望遠レンズビュー向け: 指定方位範囲 [azCenter - halfFov, azCenter + halfFov] の
   * 高密度スカイライン（例: 0.025°刻み）をオンデマンド計算
   */
  function computeLocalHighResSkyline(lat, lon, observerElevM, refractionK, azCenterDeg, fovDeg, samples = 240) {
    const alts = new Float32Array(samples);
    const dists = new Float32Array(samples);
    const lat0Rad = lat * DEG2RAD;
    const lon0Rad = lon * DEG2RAD;
    const cosLat0 = Math.cos(lat0Rad);
    const sinLat0 = Math.sin(lat0Rad);
    const curvFactor = (1 - refractionK) / (2 * EARTH_R);
    const preferGsi = isInJapan(lat, lon);
    const eyeDipDeg = observerElevM > 0
      ? -Math.sqrt(2 * Math.max(0.1, 1 - refractionK) * observerElevM / EARTH_R) * RAD2DEG
      : 0;

    for (let i = 0; i < samples; i++) {
      const t = i / (samples - 1) - 0.5;
      const azDeg = ((azCenterDeg + t * fovDeg) % 360 + 360) % 360;
      const azRad = azDeg * DEG2RAD;
      const sinAz = Math.sin(azRad);
      const cosAz = Math.cos(azRad);

      let bestAlt = eyeDipDeg;
      let bestDist = 155000;

      for (let s = 0; s < DISTANCE_STEPS.length; s++) {
        const { d, z } = DISTANCE_STEPS[s];
        const pt = destinationPointFast(lat0Rad, lon0Rad, cosLat0, sinLat0, sinAz, cosAz, d);
        const h = sampleElevationFast(pt.lat, pt.lon, z, preferGsi);
        const altDeg = Math.atan((h - observerElevM) / d - curvFactor * d) * RAD2DEG;
        if (altDeg > bestAlt) {
          bestAlt = altDeg;
          bestDist = d;
        }
      }
      alts[i] = bestAlt;
      dists[i] = bestDist;
    }

    return { azCenterDeg, fovDeg, samples, alts, dists };
  }

  /**
   * 観測地点から見える主要山頂（手前の稜線に隠れていない山）を特定
   */
  function computeVisiblePeaks(lat, lon, observerElevM, refractionK, maxAlt, azStepDeg) {
    const count = maxAlt.length;
    const curvFactor = (1 - refractionK) / (2 * EARTH_R);
    const visible = [];

    for (const peak of MAJOR_PEAKS) {
      const { azimuth, distanceM } = bearingAndDistance(lat, lon, peak.lat, peak.lon);
      if (distanceM < 500 || distanceM > 220000) continue;

      const altDeg = Math.atan((peak.elev - observerElevM) / distanceM - curvFactor * distanceM) * RAD2DEG;
      const idx = Math.round(azimuth / azStepDeg) % count;
      const skylineAtAz = maxAlt[idx];

      // 山頂の計算仰角がスカイライン付近（DEM解像度の丸め誤差 -0.22° 以内）なら可視とみなす
      if (altDeg >= skylineAtAz - 0.22 && altDeg > -2.0) {
        visible.push({
          ...peak,
          azimuth,
          distanceKm: distanceM / 1000,
          altDeg: Math.max(altDeg, skylineAtAz),
        });
      }
    }

    // 標高・距離で重要度ソート（ラベル重複回避のため）
    visible.sort((a, b) => (b.elev / (b.distanceKm + 15)) - (a.elev / (a.distanceKm + 15)));
    return visible;
  }

  /**
   * 任意地点の周辺 radiusM の指定ズームDEMタイルをプリロード（キャッシュ済みはスキップ）
   */
  async function preloadAreaDem(lat, lon, radiusM = 51000, z = 11, onProgress = null) {
    const tiles = listTilesInRadius(lat, lon, z, radiusM);
    const reqs = [];
    for (const t of tiles) {
      const key = `terrarium/${t.z}/${t.x}/${t.y}`;
      if (!tileCache.has(key)) {
        reqs.push({ source: 'terrarium', z: t.z, x: t.x, y: t.y });
      }
    }
    if (reqs.length === 0) {
      if (onProgress) onProgress(1, 1);
      return;
    }
    await fetchTileBatch(reqs, 14, onProgress);
  }

  /**
   * 任意地点群（山頂出没スポット周辺コリドー）の高精細DEMタイルをピンポイントでプリロード
   * spots: Array<{ lat, lon, distKm }>
   *   distKm <= 50km -> z=13 (国内GSI dem_png優先 / 約15mメッシュ)
   *   distKm >  50km -> z=12 (Terrarium / 約31mメッシュ)
   */
  async function preloadCorridorDem(spots, onProgress = null) {
    if (!spots || spots.length === 0) {
      if (onProgress) onProgress(1, 1);
      return;
    }
    const reqs = [];
    const seen = new Set();
    const MAX_TILES = 140;

    for (const sp of spots) {
      const isNear = sp.distKm <= 50;
      const z = isNear ? 13 : 12;
      const source = isNear && isInJapan(sp.lat, sp.lon) ? 'gsi' : 'terrarium';
      const bufM = isNear ? 900 : 1600;
      const tiles = listTilesInRadius(sp.lat, sp.lon, z, bufM);
      for (const t of tiles) {
        const key = `${source}/${t.z}/${t.x}/${t.y}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (!tileCache.has(key)) {
          reqs.push({ source, z: t.z, x: t.x, y: t.y });
          if (reqs.length >= MAX_TILES) break;
        }
      }
      if (reqs.length >= MAX_TILES) break;
    }

    if (reqs.length === 0) {
      if (onProgress) onProgress(1, 1);
      return;
    }
    await fetchTileBatch(reqs, 14, onProgress);
  }

  /**
   * キャッシュ済みDEMから任意地点の標高を同期取得（z=14 -> 13 -> 12 -> 11 -> 9 の順にフォールバック）
   */
  function sampleElevationAt(lat, lon, preferredZ = 11) {
    const preferGsi = isInJapan(lat, lon);
    if (preferredZ >= 14) {
      if (preferGsi) {
        const g14 = sampleCachedTile('gsi', 14, lat, lon);
        if (g14 !== null && g14 > -500) return g14;
      }
      const t14 = sampleCachedTile('terrarium', 14, lat, lon);
      if (t14 !== null) return t14;
    }
    if (preferredZ >= 13) {
      if (preferGsi) {
        const g13 = sampleCachedTile('gsi', 13, lat, lon);
        if (g13 !== null && g13 > -500) return g13;
      }
      const t13 = sampleCachedTile('terrarium', 13, lat, lon);
      if (t13 !== null) return t13;
    }
    if (preferredZ >= 12) {
      const t12 = sampleCachedTile('terrarium', 12, lat, lon);
      if (t12 !== null) return t12;
    }
    const t11 = sampleCachedTile('terrarium', 11, lat, lon);
    if (t11 !== null) return t11;
    const t9 = sampleCachedTile('terrarium', 9, lat, lon);
    return t9 !== null ? t9 : 0;
  }

  /**
   * 起点(lat, lon)から方位azDeg、距離distMの目標点
   */
  function destinationPoint(lat, lon, azDeg, distM) {
    const lat0Rad = lat * DEG2RAD;
    const lon0Rad = lon * DEG2RAD;
    const azRad = azDeg * DEG2RAD;
    return destinationPointFast(
      lat0Rad,
      lon0Rad,
      Math.cos(lat0Rad),
      Math.sin(lat0Rad),
      Math.sin(azRad),
      Math.cos(azRad),
      distM
    );
  }

  return {
    preloadSurroundingDem,
    preloadAreaDem,
    preloadCorridorDem,
    getPointElevation,
    sampleElevationAt,
    computeSkylineProfile,
    computeLocalHighResSkyline,
    bearingAndDistance,
    destinationPoint,
    MAJOR_PEAKS,
  };
})();
