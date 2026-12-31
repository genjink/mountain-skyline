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
      // 山頂出没スポット検索（オプション機能）用レイヤーグループ
      this.summitGroup = L.layerGroup().addTo(this.map);

      // 山頂ピックモード状態
      this.pickPeakMode = false;
      this.onPeakPick = null;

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

      this.marker.bindTooltip('📍 観測地（ドラッグで移動）', {
        direction: 'top',
        offset: [0, -10],
        className: 'summit-spot-tooltip',
      });

      this.marker.on('dragend', () => {
        const pos = this.marker.getLatLng();
        if (this.onLocationSelect) this.onLocationSelect(pos.lat, pos.lng);
      });

      this.map.on('click', (e) => {
        if (this.pickPeakMode) {
          const cb = this.onPeakPick;
          this.setPickPeakMode(false, null);
          if (cb) cb(e.latlng.lat, e.latlng.lng);
          return;
        }
        this.marker.setLatLng(e.latlng);
        if (this.onLocationSelect) this.onLocationSelect(e.latlng.lat, e.latlng.lng);
      });

      this.lat = 32.8062;
      this.lon = 130.7058;
    }

    setPickPeakMode(enabled, onPeakPick = null) {
      this.pickPeakMode = !!enabled;
      this.onPeakPick = enabled ? onPeakPick : null;
      const container = this.map.getContainer();
      if (container) {
        container.classList.toggle('map-pick-peak-cursor', this.pickPeakMode);
      }
    }

    clearSummitAlignment() {
      this.summitGroup.clearLayers();
    }

    fitSummitRadius(peak, radiusKm = 50) {
      if (!peak) return;
      const dLat = (radiusKm * 1000 / EARTH_R) * RAD2DEG;
      const dLon = dLat / Math.max(0.2, Math.cos(peak.lat * DEG2RAD));
      const bounds = L.latLngBounds(
        [peak.lat - dLat, peak.lon - dLon],
        [peak.lat + dLat, peak.lon + dLon]
      );
      this.map.fitBounds(bounds, { padding: [18, 18], animate: true });
    }

    /**
     * 山頂出没重なり地点（半径50km・標高考慮）の図示オーバーレイを描画
     */
    renderSummitAlignment(result, options = {}) {
      this.summitGroup.clearLayers();
      if (!result || !result.peak) return;

      const {
        showOccluded = true,
        bodyMeta = { symbol: '☀', name: '太陽' },
        onSpotJump = null,
      } = options;

      const peak = result.peak;
      const radiusKm = result.maxRadiusKm || 50;
      const radiusM = radiusKm * 1000;

      // 検索範囲円 & 内側の目安円
      L.circle([peak.lat, peak.lon], {
        radius: radiusM,
        color: '#38bdf8',
        weight: 1.5,
        dashArray: '6, 6',
        opacity: 0.7,
        fillColor: '#38bdf8',
        fillOpacity: 0.03,
        interactive: false,
      }).addTo(this.summitGroup);

      const innerRingsKm = radiusKm >= 150 ? [50, 100] : [radiusKm * 0.5];
      for (const rk of innerRingsKm) {
        L.circle([peak.lat, peak.lon], {
          radius: rk * 1000,
          color: '#94a3b8',
          weight: 1,
          dashArray: '3, 6',
          opacity: 0.42,
          fill: false,
          interactive: false,
        }).addTo(this.summitGroup);
      }

      const formatHMS = (d) =>
        `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
      const formatHM = (d) =>
        `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

      const buildPopupNode = (pt) => {
        const wrap = document.createElement('div');
        wrap.className = 'summit-popup';
        const isRise = pt.branch === 'rise';
        const kindLabel = isRise ? '▲ 山頂から出' : '▼ 山頂へ没';
        const kindClass = isRise ? 'sp-rise' : 'sp-set';
        const losHtml = pt.occluded
          ? '<span class="sp-los-bad">△ 手前の地形に遮蔽</span>'
          : '<span class="sp-los-ok">◎ 見通し良好</span>';
        const elevStr = pt.groundElevM < 0.5
          ? '0m (海面/低地)'
          : `${Math.round(pt.groundElevM)}m`;

        wrap.innerHTML = `
          <div class="sp-head">
            <span class="sp-tag ${kindClass}">${kindLabel}</span>
            <strong>${bodyMeta.symbol} ${bodyMeta.name} × ${peak.name}</strong>
          </div>
          <div class="sp-grid">
            <div><span>重なる時刻</span><strong>${formatHMS(pt.time)}</strong></div>
            <div><span>山頂まで</span><strong>${pt.distKm.toFixed(1)} km</strong></div>
            <div><span>観測地標高</span><strong>${elevStr}</strong></div>
            <div><span>山頂仰角</span><strong>${pt.summitAltDeg >= 0 ? '+' : ''}${pt.summitAltDeg.toFixed(2)}°</strong></div>
            <div><span>山頂方位</span><strong>${pt.azimuthToPeak.toFixed(1)}°</strong></div>
            <div><span>見通し</span>${losHtml}</div>
          </div>
        `;

        if (onSpotJump) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'sp-jump-btn';
          btn.textContent = '📍 この地点・時刻のパノラマへ移動';
          btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            this.map.closePopup();
            onSpotJump(pt);
          });
          wrap.appendChild(btn);
        }
        return wrap;
      };

      const findNearestPoint = (pts, latlng) => {
        let best = pts[0];
        let bestD = Infinity;
        for (const p of pts) {
          const d = (p.lat - latlng.lat) ** 2 + (p.lon - latlng.lng) ** 2;
          if (d < bestD) {
            bestD = d;
            best = p;
          }
        }
        return best;
      };

      const drawSegments = (segments, colorVis, colorOcc) => {
        for (const seg of segments) {
          if (seg.occluded && !showOccluded) continue;
          const latlngs = seg.points.map((p) => [p.lat, p.lon]);
          if (latlngs.length === 0) continue;

          if (latlngs.length === 1) {
            const pt = seg.points[0];
            const cm = L.circleMarker(latlngs[0], {
              radius: seg.occluded ? 3.5 : 5,
              color: '#0f172a',
              weight: 1.5,
              fillColor: seg.occluded ? colorOcc : colorVis,
              fillOpacity: seg.occluded ? 0.55 : 0.95,
            }).addTo(this.summitGroup);
            cm.on('click', (e) => {
              L.DomEvent.stopPropagation(e);
              L.popup({ maxWidth: 270 })
                .setLatLng([pt.lat, pt.lon])
                .setContent(buildPopupNode(pt))
                .openOn(this.map);
            });
            continue;
          }

          if (!seg.occluded) {
            // 視認性を高める暗い縁取りライン
            L.polyline(latlngs, {
              color: '#090d1a',
              weight: 7,
              opacity: 0.55,
              lineCap: 'round',
              lineJoin: 'round',
              interactive: false,
            }).addTo(this.summitGroup);
          }

          const line = L.polyline(latlngs, {
            color: seg.occluded ? colorOcc : colorVis,
            weight: seg.occluded ? 2.5 : 4,
            opacity: seg.occluded ? 0.58 : 0.95,
            dashArray: seg.occluded ? '4, 6' : null,
            lineCap: 'round',
            lineJoin: 'round',
          }).addTo(this.summitGroup);

          line.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
            const pt = findNearestPoint(seg.points, e.latlng);
            if (!pt) return;
            L.popup({ maxWidth: 270 })
              .setLatLng([pt.lat, pt.lon])
              .setContent(buildPopupNode(pt))
              .openOn(this.map);
          });
        }
      };

      drawSegments(result.riseSegments || [], '#fbbf24', '#d97706');
      drawSegments(result.setSegments || [], '#fb7185', '#e11d48');

      // クリックしやすいマイルストーン点（約5km間隔）
      for (const pt of result.milestones || []) {
        if (pt.occluded && !showOccluded) continue;
        const isRise = pt.branch === 'rise';
        const fillCol = isRise
          ? (pt.occluded ? '#b45309' : '#fde047')
          : (pt.occluded ? '#be123c' : '#fda4af');

        const mk = L.circleMarker([pt.lat, pt.lon], {
          radius: pt.occluded ? 4 : 5.5,
          color: '#0f172a',
          weight: 1.8,
          fillColor: fillCol,
          fillOpacity: pt.occluded ? 0.65 : 0.98,
        }).addTo(this.summitGroup);

        mk.bindTooltip(
          `${isRise ? '▲出' : '▼没'} ${pt.distKm.toFixed(0)}km ・ ${formatHM(pt.time)} ・ 標高${Math.round(pt.groundElevM)}m${pt.occluded ? ' (遮蔽)' : ''}`,
          { direction: 'top', offset: [0, -6], className: 'summit-spot-tooltip' }
        );

        mk.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          L.popup({ maxWidth: 270 })
            .setLatLng([pt.lat, pt.lon])
            .setContent(buildPopupNode(pt))
            .openOn(this.map);
        });
      }

      // 選択した山頂ピン
      const peakIcon = L.divIcon({
        className: 'summit-peak-icon',
        html: '<div class="summit-peak-badge">⛰️</div>',
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });

      const peakMarker = L.marker([peak.lat, peak.lon], {
        icon: peakIcon,
        zIndexOffset: 500,
      }).addTo(this.summitGroup);

      peakMarker.bindTooltip(
        `<strong>${peak.name}</strong> (${Math.round(peak.elev)}m)`,
        { permanent: true, direction: 'top', offset: [0, -14], className: 'summit-peak-label' }
      );
      peakMarker.on('click', (e) => L.DomEvent.stopPropagation(e));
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
