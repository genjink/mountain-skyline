/**
 * comet_calc.js
 * MPC 1行軌道要素（Soft00Cmt.txt / COBS）を用いた彗星の精密軌道計算エンジン。
 * 楕円（ケプラー方程式）・放物線（バーカー方程式）・双曲線軌道すべてに対応し、
 * 任意の日時における J2000 赤経・赤緯・地心距離・日心距離・予測光度(m1) を算出する。
 */

window.CometCalc = (() => {
  const DEG2RAD = Math.PI / 180;
  const RAD2DEG = 180 / Math.PI;
  const K_GAUSS = 0.01720209895; // ガウス引力定数 [rad/day]
  const OBLIQ_J2000 = 23.4392911 * DEG2RAD;
  const COS_EPS = Math.cos(OBLIQ_J2000);
  const SIN_EPS = Math.sin(OBLIQ_J2000);

  // 内蔵MPC 1行軌道要素（IAU Minor Planet Center Soft00Cmt.txt 準拠・2024〜2028年の主要明るい彗星40個）
  const BUILTIN_MPC_LINES = [
    '    CK24G030  2025 01 13.4417  0.093701  1.000011  108.2369  220.5585  116.8320  20261230   9.0  4.0  C/2024 G3 (ATLAS)                                        MPC194189',
    '    CK24S010  2024 10 28.1591  0.007933  0.999904   70.2705  348.5585  142.2959  20261230  12.6  4.0  C/2024 S1 (ATLAS)                                        MPEC 2026-R26',
    '0096P         2028 05 12.1266  0.115976  0.961733   14.7536   93.9440   57.5398  20261230  13.0  4.8  96P/Machholz                                             MPC191601',
    '    CK23A030  2024 09 27.8679  0.391188  1.000187  308.5998   21.7004  139.0950  20261230   6.5  3.2  C/2023 A3 (Tsuchinshan-ATLAS)                            MPEC 2026-O98',
    '0012P         2024 04 21.2239  0.782072  0.954755  199.0397  255.8701   74.1345  20261230   5.0  6.0  12P/Pons-Brooks                                          MPEC 2026-TI5',
    '    CK24E010  2026 01 20.8170  0.565487  1.000341  243.6064  108.0548   75.1672  20261230   7.0  4.0  C/2024 E1 (Wierzchos)                                    MPEC 2026-O98',
    '    CK25F020  2025 05  1.1324  0.334217  1.000164  153.8682  329.8074   90.3861  20261230  11.2  4.0  C/2025 F2 (SWAN)                                         MPC194195',
    '    CK25A060  2025 11  8.5112  0.529771  0.995590  132.9536  108.1005  143.6634  20261230   8.6  4.0  C/2025 A6 (Lemmon)                                       MPEC 2026-U70',
    '    CK26C010  2028 11  6.8237  1.152191  1.000042  310.7155    3.6218   99.5712  20261230   4.4  4.0  C/2026 C1 (Tsuchinshan)                                  MPEC 2026-P55',
    '    CK25K010  2025 10  8.3954  0.334507  1.000217  271.0480   97.5777  147.8698  20261230  12.2  4.0  C/2025 K1 (ATLAS)                                        MPEC 2026-TI5',
    '0013P         2024 06 30.2792  1.175372  0.930721   64.4471   85.8340   44.6435  20261230   5.0  6.0  13P/Olbers                                               MPEC 2026-O98',
    '0022P         2028 06 27.1884  1.320099  0.596140  166.7003  119.8617    5.2531  20261230   3.0 10.4  22P/Kopff                                                MPC191594',
    '0045P         2027 08 31.8047  0.558415  0.817330  327.9629   87.6667    4.3235  20261230  13.5  8.0  45P/Honda-Mrkos-Pajdusakova                              MPC191596',
    '    CK21S030  2024 02 14.6884  1.318548  0.999883    6.8374  215.5462   58.6013  20261230   5.5  4.0  C/2021 S3 (PANSTARRS)                                    MPEC 2026-O98',
    '    CK25R030  2026 04 19.8845  0.498585  1.000306  162.2249   38.7020  124.7294  20261230  12.2  4.0  C/2025 R3 (PANSTARRS)                                    MPEC 2026-N12',
    '    CK25R020  2025 09 12.7847  0.504203  0.994126  308.3671  335.3165    4.4729  20261230  12.4  4.0  C/2025 R2 (SWAN)                                         MPEC 2026-N12',
    '0002P         2027 02 10.2273  0.338582  0.847330  187.2888  334.0197   11.3479  20261230  14.7  4.0  2P/Encke                                                 MPC xxxxx',
    '    CK26B040  2026 01 28.2019  0.315255  0.994819   89.8760  310.9477   80.6770  20261230  15.4  4.0  C/2026 B4 (SWAN)                                         MPEC 2026-XI4',
    '0141P         2026 04 23.0098  0.807120  0.735931  153.6630  241.7436   13.9608  20261230  12.0 12.0  141P/Machholz                                            MPC191605',
    '0021P         2025 03 25.3342  1.007146  0.711286  172.9342  195.2437   32.0953  20261230   9.0  6.0  21P/Giacobini-Zinner                                     MPC191594',
    '0154P         2024 06 12.8182  1.551753  0.676025   47.8680  342.9962   17.6423  20261230   2.5 12.0  154P/Brewington                                          MPC191606',
    '0024P         2026 01  8.3493  1.184224  0.708206   58.4992   78.2697   11.5009  20261230   6.5 14.0  24P/Schaumasse                                           MPEC 2026-XI4',
    '    CK26P030  2026 09  3.7017  0.324572  0.997874   72.8055  328.5879  108.9962  20261230  16.6  4.0  C/2026 P3 (SWAN)                                         MPEC 2026-V18',
    '    CK23R020  2024 08 12.3167  0.904864  1.000457  337.3829  188.8228   30.7072  20261230  10.5  4.0  C/2023 R2 (PANSTARRS)                                    MPC194185',
    '0003I         2025 10 29.4825  1.356507  6.139884  128.0055  322.1535  175.1129  20251121   8.0  4.0  3I/ATLAS                                                 MPEC 2026-G41',
    '0210P         2025 11 22.6997  0.524699  0.833968  345.9539   93.7999   10.2864  20261230  14.3  4.0  210P/Christensen                                         MPEC 2026-R26',
    '0161P         2026 11 27.1771  1.265110  0.836145   47.0642    1.4741   95.7923  20261230   8.5  6.0  161P/Hartley-IRAS                                        MPEC 2026-YA2',
    '0073P         2027 12 23.3713  0.917507  0.700295  214.7054   52.1675    6.2125  20261230  11.5  6.0  73P/Schwassmann-Wachmann                                 MPC191599',
    '0041P         2028 02 15.6020  1.049421  0.660099   62.2043  140.9785    9.2165  20261230  10.0 16.0  41P/Tuttle-Giacobini-Kresak                              MPC191596',
    '0062P         2023 12 25.4710  1.265730  0.624642   47.3852   68.6456    4.7345  20261230   8.0 10.0  62P/Tsuchinshan                                          MPC191598',
    '0249P         2025 02  1.2020  0.509106  0.816826   67.8868  237.1543    8.1731  20261230  15.5  4.0  249P/LINEAR                                              MPC191616',
    '    CK25V010  2025 11 16.5705  0.462517  1.007778   47.5643   91.8716  112.6938  20261230  16.3  4.0  C/2025 V1 (Borisov)                                      MPC191592',
    '    CK26B020  2026 01 10.0998  1.284165  0.997452   47.2938  234.6340   59.5851  20261230   9.7  4.0  C/2026 B2 (Sun-Gao)                                      MPEC 2026-Q97',
    '0015P         2028 02  9.8738  0.998395  0.715775  347.8498   13.7292    6.7833  20261230  12.0  4.0  15P/Finlay                                               MPC191594',
    '0019P         2028 12 11.7451  1.308719  0.637375  352.0203   74.2122   29.2986  20261230  10.4  4.0  19P/Borrelly                                             MPEC 2026-R26',
    '0144P         2024 01 25.8428  1.401305  0.634697  216.4208  242.9137    3.9288  20261230   8.5  8.0  144P/Kushida                                             MPC191605',
    '0088P         2026 03 18.7370  1.357662  0.563235  235.8452   56.6713    4.3819  20261230  11.0  6.0  88P/Howell                                               MPEC 2026-YA2',
    '0220P         2026 06 14.1064  1.559315  0.500246  180.5581  150.0845    8.1207  20261230  12.3  4.0  220P/McNaught                                            MPC xxxxx',
    '0010P         2026 08  2.0957  1.417680  0.537420  195.4541  117.7965   12.0271  20261230  13.0  4.0  10P/Tempel                                               MPC xxxxx',
    '0029P         2034 03 12.6984  5.798173  0.042897   51.0902  312.3984    9.3548  20261230   4.0  4.0  29P/Schwassmann-Wachmann                                 MPEC 2026-RA1',
  ];

  let catalogComets = [];

  function dateToJD(date) {
    return date.getTime() / 86400000 + 2440587.5;
  }

  function ymdToJD(year, month, dayFloat) {
    let y = year;
    let m = month;
    if (m <= 2) {
      y -= 1;
      m += 12;
    }
    const A = Math.floor(y / 100);
    const B = 2 - A + Math.floor(A / 4);
    return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + dayFloat + B - 1524.5;
  }

  /**
   * MPC 1行彗星軌道要素フォーマット (Soft00Cmt.txt) をパース
   */
  function parseMpcLine(line) {
    if (!line || line.length < 100) return null;
    try {
      const desig = line.slice(0, 12).trim();
      const tpYear = parseInt(line.slice(14, 18).trim(), 10);
      const tpMonth = parseInt(line.slice(19, 21).trim(), 10);
      const tpDay = parseFloat(line.slice(22, 29).trim());
      const q = parseFloat(line.slice(30, 39).trim());
      const e = parseFloat(line.slice(41, 49).trim());
      const omega = parseFloat(line.slice(51, 59).trim());
      const node = parseFloat(line.slice(61, 69).trim());
      const inc = parseFloat(line.slice(71, 79).trim());
      const H = parseFloat(line.slice(91, 95).trim());
      const K = parseFloat(line.slice(96, 100).trim());
      const name = line.slice(102, 158).trim() || desig;

      if (!Number.isFinite(tpYear) || !Number.isFinite(tpMonth) || !Number.isFinite(tpDay) ||
          !Number.isFinite(q) || !Number.isFinite(e) || !Number.isFinite(omega) ||
          !Number.isFinite(node) || !Number.isFinite(inc) || q <= 0) {
        return null;
      }

      const tpJD = ymdToJD(tpYear, tpMonth, tpDay);
      const wRad = omega * DEG2RAD;
      const omRad = node * DEG2RAD;
      const iRad = inc * DEG2RAD;
      const cw = Math.cos(wRad), sw = Math.sin(wRad);
      const cO = Math.cos(omRad), sO = Math.sin(omRad);
      const ci = Math.cos(iRad), si = Math.sin(iRad);

      // 黄道座標系へのベクトル基底 (P, Q)
      const Px = cO * cw - sO * sw * ci;
      const Py = sO * cw + cO * sw * ci;
      const Pz = sw * si;
      const Qx = -cO * sw - sO * cw * ci;
      const Qy = -sO * sw + cO * cw * ci;
      const Qz = cw * si;

      // 赤道 J2000 基底へ事前回転
      const eqP = [Px, Py * COS_EPS - Pz * SIN_EPS, Py * SIN_EPS + Pz * COS_EPS];
      const eqQ = [Qx, Qy * COS_EPS - Qz * SIN_EPS, Qy * SIN_EPS + Qz * COS_EPS];

      return {
        id: `Comet_${desig.replace(/[^A-Za-z0-9]/g, '_')}`,
        desig,
        name,
        tpJD,
        q,
        e,
        H: Number.isFinite(H) ? H : 10.0,
        K: Number.isFinite(K) ? K : 4.0,
        eqP,
        eqQ,
      };
    } catch {
      return null;
    }
  }

  function loadMpcText(text) {
    const lines = String(text || '').split(/\r?\n/);
    const parsed = [];
    const seen = new Set();
    for (const line of lines) {
      const c = parseMpcLine(line);
      if (c && !seen.has(c.id)) {
        seen.add(c.id);
        parsed.push(c);
      }
    }
    if (parsed.length > 0) {
      catalogComets = parsed;
    }
    return catalogComets.length;
  }

  /**
   * 任意日時における彗星の J2000 赤経・赤緯・地心距離・日心距離・予測光度(m1) を算出
   */
  function computePosition(comet, date) {
    const jd = dateToJD(date);
    const dt = jd - comet.tpJD;
    const q = comet.q;
    const e = comet.e;

    let xp, yp;
    if (e < 0.999999) {
      // 楕円軌道
      const a = q / (1 - e);
      const n = K_GAUSS / Math.pow(a, 1.5);
      let M = n * dt;
      // [-pi, pi] へ正規化
      M = ((M + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
      let E = M + e * Math.sin(M);
      for (let it = 0; it < 12; it++) {
        const f = E - e * Math.sin(E) - M;
        const fp = 1 - e * Math.cos(E);
        const dE = f / fp;
        E -= dE;
        if (Math.abs(dE) < 1e-10) break;
      }
      xp = a * (Math.cos(E) - e);
      yp = a * Math.sqrt(Math.max(0, 1 - e * e)) * Math.sin(E);
    } else if (e <= 1.000001) {
      // 放物線軌道（バーカー方程式: s^3 + 3s = 2W）
      const W = (3 * K_GAUSS * dt) / (Math.SQRT2 * Math.pow(q, 1.5));
      const Y = Math.cbrt(W + Math.sqrt(W * W + 1));
      const s = Y - 1 / Y;
      xp = q * (1 - s * s);
      yp = 2 * q * s;
    } else {
      // 双曲線軌道
      const a = q / (e - 1);
      const n = K_GAUSS / Math.pow(a, 1.5);
      const M = n * dt;
      let H = Math.asinh(M / e);
      for (let it = 0; it < 15; it++) {
        const f = e * Math.sinh(H) - H - M;
        const fp = e * Math.cosh(H) - 1;
        const dH = f / fp;
        H -= dH;
        if (Math.abs(dH) < 1e-10) break;
      }
      xp = a * (e - Math.cosh(H));
      yp = a * Math.sqrt(e * e - 1) * Math.sinh(H);
    }

    const rAU = Math.hypot(xp, yp);
    // 日心赤道 J2000 座標
    const hx = comet.eqP[0] * xp + comet.eqQ[0] * yp;
    const hy = comet.eqP[1] * xp + comet.eqQ[1] * yp;
    const hz = comet.eqP[2] * xp + comet.eqQ[2] * yp;

    // 地球の日心赤道 J2000 座標
    const earth = Astronomy.HelioVector('Earth', date);
    const gx = hx - earth.x;
    const gy = hy - earth.y;
    const gz = hz - earth.z;

    const deltaAU = Math.hypot(gx, gy, gz);
    const raHours = (((Math.atan2(gy, gx) * RAD2DEG) / 15) % 24 + 24) % 24;
    const decDeg = Math.asin(Math.max(-1, Math.min(1, gz / Math.max(1e-9, deltaAU)))) * RAD2DEG;
    const mag = comet.H + 5 * Math.log10(Math.max(1e-4, deltaAU)) + 2.5 * comet.K * Math.log10(Math.max(1e-4, rAU));

    return {
      ra: raHours,
      dec: decDeg,
      dist: deltaAU,
      rAU,
      mag,
    };
  }

  /**
   * 指定日時に maxMag 等級より明るい彗星一覧を明るい順に返す
   */
  function listBrightComets(date, maxMag = 12.5) {
    const out = [];
    for (const c of catalogComets) {
      const pos = computePosition(c, date);
      if (Number.isFinite(pos.mag) && pos.mag <= maxMag) {
        out.push({
          ...c,
          magNow: pos.mag,
          raNow: pos.ra,
          decNow: pos.dec,
          distAU: pos.dist,
          rAU: pos.rAU,
        });
      }
    }
    out.sort((a, b) => a.magNow - b.magNow);
    return out;
  }

  function findCometById(id) {
    return catalogComets.find((c) => c.id === id) || null;
  }

  // 初期化: 内蔵MPC要素をロード
  loadMpcText(BUILTIN_MPC_LINES.join('\n'));

  const MPC_LIVE_URL = 'https://www.minorplanetcenter.net/iau/Ephemerides/Comets/Soft00Cmt.txt';
  const CACHE_KEY_TEXT = 'mpc_soft00cmt_text_v1';
  const CACHE_KEY_TS = 'mpc_soft00cmt_ts_v1';
  const CACHE_TTL_MS = 6 * 3600 * 1000; // 6時間キャッシュ

  let liveSourceLabel = '内蔵MPC要素';

  /**
   * アクセス時に IAU MPC 公式 Soft00Cmt.txt (CORS対応) から最新の全彗星軌道要素を自動取得
   * 6時間は localStorage キャッシュを利用し、オフライン時は内蔵40彗星にフォールバック
   */
  async function fetchLatestFromMpc(force = false) {
    try {
      if (!force) {
        const ts = Number(localStorage.getItem(CACHE_KEY_TS) || 0);
        const cached = localStorage.getItem(CACHE_KEY_TEXT);
        if (cached && (Date.now() - ts) < CACHE_TTL_MS) {
          const n = loadMpcText(cached);
          if (n > 0) {
            liveSourceLabel = `MPC最新 (${n}彗星)`;
            return { updated: true, count: n, fromCache: true };
          }
        }
      }
    } catch {}

    try {
      const res = await fetch(MPC_LIVE_URL, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const n = loadMpcText(text);
      if (n > 0) {
        liveSourceLabel = `MPC最新 (${n}彗星)`;
        try {
          localStorage.setItem(CACHE_KEY_TEXT, text);
          localStorage.setItem(CACHE_KEY_TS, String(Date.now()));
        } catch {}
        return { updated: true, count: n, fromCache: false };
      }
    } catch (err) {
      console.warn('MPC live comet fetch failed, using built-in elements:', err);
    }
    return { updated: false, count: catalogComets.length, fromCache: false };
  }

  return {
    loadMpcText,
    fetchLatestFromMpc,
    computePosition,
    listBrightComets,
    findCometById,
    getSourceLabel: () => liveSourceLabel,
    getAllCount: () => catalogComets.length,
  };
})();
