/**
 * map_view.js
 * Leaflet を用いた観測地点選択マップ。
 * 国土地理院地図（標準・淡色・航空写真）・OSM 切替、視野角コーン（FOV）、
 * 太陽・月・惑星の出没方位ライン表示、プリセット絶景スポット対応。
 */

window.MapView = (() => {
  const DEG2RAD = Math.PI / 180;
  const RAD2DEG = 180 / Math.PI;
  const EARTH_R = 6371000;

  // 絶景・天体観測の定番プリセット地点
  const PRESETS = [
    { name: '熊本市（熊本城付近・阿蘇方面）', lat: 32.8062, lon: 130.7058, az: 82, desc: '熊本市街から東に阿蘇山・西に金峰山や雲仙を望む' },
    { name: '大観峰（阿蘇外輪山・熊本）', lat: 32.9896, lon: 131.0695, az: 165, desc: '阿蘇五岳（涅槃像）と日の出・月の出' },
    { name: '山中湖 パノラマ台（富士山・南西）', lat: 35.4144, lon: 138.9163, az: 246, desc: 'ダイヤモンド富士・パール富士の名所' },
    { name: '田貫湖 北岸（富士山・東）', lat: 35.3442, lon: 138.5637, az: 84, desc: 'ダブルダイヤモンド富士の聖地' },
    { name: '高尾山 山頂（富士山・西南西）', lat: 35.6251, lon: 139.2436, az: 240, desc: '冬至のダイヤモンド富士スポット' },
    { name: '上高地 河童橋（穂高連峰）', lat: 36.2489, lon: 137.6380, az: 16, desc: '穂高連峰の急峻な稜線を間近に望む' },
    { name: '美ヶ原 王ヶ頭（北アルプス・八ヶ岳）', lat: 36.2255, lon: 138.1069, az: 270, desc: '360°大パノラマ・標高2034m' },
    { name: '東京スカイツリー展望台相当（+450m）', lat: 35.7101, lon: 139.8107, az: 249, eyeOffset: 450, desc: '都心から富士山・丹沢の稜線を一望' },
    { name: '函館山 山頂（津軽海峡・水平線）', lat: 41.7591, lon: 140.7042, az: 255, desc: '海面越しの下位蜃気楼（だるま太陽）観察に最適' },
  ];

  function destLatLon(lat, lon, azDeg, distM) {
    const p1 = lat * DEG2RAD;
    const l1 = lon * DEG2RAD;
    const brng = azDeg * DEG2RAD;
    const dr = distM / EARTH_R;
    const sinP2 = Math.sin(p1) * Math.cos(dr) + Math.cos(p1) * Math.sin(dr) * Math.cos(brng);
    const p2 = Math.asin(Math.max(-1, Math.min(1, sinP2)));
    const l2 = l1 + Math.atan2(Math.sin(brng) * Math.sin(dr) * Math.cos(p1), Math.cos(dr) - Math.sin(p1) * sinP2);
    return [p2 * RAD2DEG, l2 * RAD2DEG];
  }

  class Controller {
    constructor(containerId, onLocationSelect, onViewDirectionDrag) {
      this.onLocationSelect = onLocationSelect;
      this.onViewDirectionDrag = onViewDirectionDrag;

      this.map = L.map(containerId, {
        center: [32.8062, 130.7058],
        zoom: 11,
        zoomControl: true,
        attributionControl: true,
      });

      // ベースマップ定義
      this.baseLayers = {
        '地理院 淡色': L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', {
          attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">国土地理院</a>',
          maxZoom: 18,
        }),
        '地理院 標準': L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png', {
          attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">国土地理院</a>',
          maxZoom: 18,
        }),
        '地理院 航空写真': L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg', {
          attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">国土地理院</a>',
          maxZoom: 18,
        }),
        'OpenStreetMap': L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap contributors',
          maxZoom: 19,
        }),
      };

      this.baseLayers['地理院 淡色'].addTo(this.map);
      L.control.layers(this.baseLayers, null, { position: 'topright', collapsed: true }).addTo(this.map);

      // オーバーレイ用レイヤーグループ
      this.overlayGroup = L.layerGroup().addTo(this.map);

      // 観測点マーカー
      const pinIcon = L.divIcon({
        className: 'observer-pin-icon',
        html: '<div class="observer-pin-dot"></div><div class="observer-pin-pulse"></div>',
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });

      this.marker = L.marker([32.8062, 130.7058], {
        icon: pinIcon,
        draggable: true,
      }).addTo(this.map);

      this.marker.on('dragend', () => {
        const pos = this.marker.getLatLng();
        if (this.onLocationSelect) this.onLocationSelect(pos.lat, pos.lng);
      });

      this.map.on('click', (e) => {
        this.marker.setLatLng(e.latlng);
        if (this.onLocationSelect) this.onLocationSelect(e.latlng.lat, e.latlng.lng);
      });

      this.lat = 32.8062;
      this.lon = 130.7058;
    }

    setLocation(lat, lon, panMap = true) {
      this.lat = lat;
      this.lon = lon;
      this.marker.setLatLng([lat, lon]);
      if (panMap) {
        this.map.setView([lat, lon], Math.max(this.map.getZoom(), 10), { animate: true });
      }
    }

    /**
     * 視野角コーン（FOV）・中心視線・天体出没方位ラインを更新
     */
    updateOverlays(viewAzDeg, fovDeg, riseSetEvents, bodies, selectedBodyId) {
      this.overlayGroup.clearLayers();
      const lat = this.lat;
      const lon = this.lon;

      // ズームに応じた視線ライン長 [m]
      const zoom = this.map.getZoom();
      const lineDistM = Math.min(140000, Math.max(3000, 450000 / Math.pow(2, zoom - 6)));

      // 視野角 (FOV) 扇形ポリゴン
      const halfFov = Math.min(89, fovDeg / 2);
      const pts = [[lat, lon]];
      const steps = 20;
      for (let i = 0; i <= steps; i++) {
        const az = viewAzDeg - halfFov + (i / steps) * (halfFov * 2);
        pts.push(destLatLon(lat, lon, az, lineDistM * 0.72));
      }
      pts.push([lat, lon]);

      L.polygon(pts, {
        color: '#38bdf8',
        weight: 1.5,
        opacity: 0.75,
        fillColor: '#38bdf8',
        fillOpacity: 0.14,
        interactive: false,
      }).addTo(this.overlayGroup);

      // 中心視線ライン
      L.polyline([[lat, lon], destLatLon(lat, lon, viewAzDeg, lineDistM)], {
        color: '#7dd3fc',
        weight: 2,
        dashArray: '6, 5',
        opacity: 0.9,
        interactive: false,
      }).addTo(this.overlayGroup);

      // 選択中天体の現在方位ライン
      if (bodies && bodies[selectedBodyId]) {
        const b = bodies[selectedBodyId];
        L.polyline([[lat, lon], destLatLon(lat, lon, b.azimuth, lineDistM * 0.95)], {
          color: b.color,
          weight: 2.5,
          opacity: 0.9,
          interactive: false,
        }).addTo(this.overlayGroup);
      }

      // 太陽と月の稜線出没方位ライン
      if (riseSetEvents) {
        const drawBodyLines = (id, riseColor, setColor) => {
          const info = riseSetEvents[id];
          if (!info) return;
          for (const ev of info.terrainEvents) {
            const col = ev.type === 'rise' ? riseColor : setColor;
            const endPt = destLatLon(lat, lon, ev.azimuth, lineDistM * 0.85);
            L.polyline([[lat, lon], endPt], {
              color: col,
              weight: id === selectedBodyId ? 2.2 : 1.3,
              opacity: id === selectedBodyId ? 0.85 : 0.45,
              dashArray: ev.type === 'rise' ? null : '3, 5',
              interactive: false,
            }).addTo(this.overlayGroup);
          }
        };
        drawBodyLines('Sun', '#f59e0b', '#ef4444');
        drawBodyLines('Moon', '#a5b4fc', '#6366f1');
      }
    }

    invalidateSize() {
      this.map.invalidateSize();
    }
  }

  return { Controller, PRESETS };
})();
