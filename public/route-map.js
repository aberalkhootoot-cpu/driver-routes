'use strict';

const ROUTE_MAP_CENTER = { lat: 25.2048, lng: 55.2708 };
const OPENFREEMAP_ATTRIBUTION = '<a href="https://openfreemap.org/">OpenFreeMap</a> · © <a href="https://openmaptiles.org/">OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const ROAD_ATTRIBUTION = 'Powered by <a href="https://www.geoapify.com/">Geoapify</a>';

function addStreetBasemap(map) {
  let vectorLayer;
  let timer;
  let fallback = false;

  function useRaster() {
    if (fallback) return;
    fallback = true;
    clearTimeout(timer);
    if (vectorLayer) {
      // onAdd may have created a container before a WebGL initialization failure.
      map.off(vectorLayer.getEvents(), vectorLayer);
      try { vectorLayer.remove(); } catch { vectorLayer.getContainer()?.remove(); }
    }
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxNativeZoom: 19,
      maxZoom: 20,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
  }

  if (!window.MaplibreGLLeaflet?.MaplibreGL) return useRaster();
  try {
    vectorLayer = new MaplibreGLLeaflet.MaplibreGL({
      style: 'https://tiles.openfreemap.org/styles/bright',
      attributionControl: { customAttribution: OPENFREEMAP_ATTRIBUTION },
      canvasContextAttributes: { antialias: false },
      fadeDuration: 0,
    });
    vectorLayer.addTo(map);
    const gl = vectorLayer.getMaplibreMap();
    timer = setTimeout(useRaster, 8000);
    gl.once('load', () => clearTimeout(timer));
    gl.on('webglcontextlost', useRaster);
  } catch {
    useRaster();
  }
}

function createRouteMap(container, { driver = false, sheetHeight = () => 0, lineColor = '#963f00' } = {}) {
  const map = L.map(container, { zoomControl: !driver, maxZoom: 20 }).setView(ROUTE_MAP_CENTER, 11);
  addStreetBasemap(map);
  const pins = L.layerGroup().addTo(map);
  const outline = L.polyline([], { color: '#fff', weight: 8, opacity: 0.95, interactive: false }).addTo(map);
  const line = L.polyline([], { color: lineColor, weight: 4, opacity: 0.9, interactive: false }).addTo(map);
  let location;
  let livePins;
  let routeAttribution;
  let request;

  function drawLine(points, onRoad) {
    outline.setLatLngs(points);
    line.setLatLngs(points).setStyle({ dashArray: onRoad ? null : '2 9' });
    const control = map.attributionControl;
    if (routeAttribution) control.removeAttribution(routeAttribution);
    routeAttribution = onRoad ? ROAD_ATTRIBUTION : points.length > 1 ? t('route_approximate') : '';
    if (routeAttribution) control.addAttribution(routeAttribution);
  }

  function updatePath(path, loadRoadShape) {
    const key = loadRoadShape && path.length > 1 ? path.map(p => `${p.lat},${p.lng}`).join('|') : '';
    if (key && request?.key === key && (!request.retryAt || Date.now() < request.retryAt)) {
      drawLine(request.lines || path, !!request.lines);
      return;
    }
    request?.controller.abort();
    request = null;
    drawLine(path, false);
    if (!key) return;

    const current = { key, controller: new AbortController() };
    request = current;
    loadRoadShape(current.controller.signal).then(result => {
      if (request !== current) return;
      if (result.waypoints === key && result.lines?.length) {
        current.lines = result.lines;
        drawLine(current.lines, true);
      } else {
        current.retryAt = Date.now() + 60000;
      }
    }).catch(() => { current.retryAt = Date.now() + 60000; });
  }

  return {
    draw({ markers, points, path, loadRoadShape }) {
      updatePath(path, loadRoadShape);
      pins.clearLayers();
      for (const { point, title, destination } of points) {
        const dot = L.circleMarker(point, {
          radius: destination ? 8 : 7, color: '#fff', weight: 2,
          fillColor: destination ? '#963f00' : '#174a3b', fillOpacity: 1,
        });
        const label = document.createElement('span');
        label.textContent = title;
        dot.bindTooltip(label).addTo(pins);
      }
      for (const marker of markers) {
        const pin = L.marker(marker.point, {
          icon: L.divIcon({ className: '', html: marker.html, iconSize: marker.size, iconAnchor: marker.anchor }),
          zIndexOffset: marker.priority,
        }).on('click', marker.onSelect);
        const label = document.createElement('span');
        label.textContent = marker.title;
        pin.bindTooltip(label).addTo(pins);
      }
    },
    fit(points) {
      if (!points.length) return;
      const bounds = L.latLngBounds(points);
      if (driver) {
        map.fitBounds(bounds, { paddingTopLeft: [30, 100], paddingBottomRight: [30, sheetHeight() + 30], maxZoom: 15 });
      } else {
        map.fitBounds(bounds.pad(0.15), { maxZoom: 16 });
      }
    },
    focus(point) {
      const zoom = Math.max(map.getZoom(), 14);
      if (!driver) return map.setView(point, zoom);
      const pixel = map.project(point, zoom).add([0, (sheetHeight() - 90) / 2]);
      map.flyTo(map.unproject(pixel, zoom), zoom, { duration: 0.6 });
    },
    locate(point) {
      if (!location) {
        const icon = L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [22, 22], iconAnchor: [11, 11] });
        location = L.marker(point, { icon, interactive: false, zIndexOffset: -100 }).addTo(map);
      } else {
        location.setLatLng(point);
      }
    },
    drawDriverLocations(locations) {
      livePins ||= L.layerGroup().addTo(map);
      livePins.clearLayers();
      for (const item of locations) {
        const label = document.createElement('span');
        label.className = 'live-driver-pin' + (item.live ? ' live' : '');
        label.textContent = item.label;
        const tooltip = document.createElement('span');
        tooltip.textContent = item.title;
        L.marker(item.point, {
          icon: L.divIcon({ className: '', html: label, iconSize: null, iconAnchor: [0, 30] }),
          zIndexOffset: 1100,
        }).bindTooltip(tooltip).addTo(livePins);
      }
    },
    resize: () => map.invalidateSize(),
  };
}
