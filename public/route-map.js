'use strict';

const ROUTE_MAP_CENTER = { lat: 25.2048, lng: 55.2708 };
const ROUTE_MAP_DOT = '#174a3b';

function routeMapPoint(point) {
  return Array.isArray(point) ? { lat: point[0], lng: point[1] } : { lat: point.lat, lng: point.lng };
}

function createLeafletRouteMap(surface, driver) {
  const map = L.map(surface, { zoomControl: !driver }).setView(ROUTE_MAP_CENTER, 11);
  addStreetBasemap(map);
  const drawings = L.layerGroup().addTo(map);
  let location;
  return {
    draw({ markers, points, path }) {
      drawings.clearLayers();
      if (path.length > 1) {
        L.polyline(path, { color: '#fff', weight: 8, opacity: 0.9 }).addTo(drawings);
        L.polyline(path, { color: '#963f00', weight: 4, opacity: 0.85, dashArray: '1 9' }).addTo(drawings);
      }
      for (const { point, title } of points) {
        const dot = L.circleMarker(point, { radius: 8, color: ROUTE_MAP_DOT, fillOpacity: 0.9 });
        const label = document.createElement('span');
        label.textContent = title;
        dot.bindTooltip(label).addTo(drawings);
      }
      for (const marker of markers) {
        const pin = L.marker(marker.point, {
          icon: L.divIcon({ className: '', html: marker.html, iconSize: marker.size, iconAnchor: marker.anchor }),
          zIndexOffset: marker.priority,
        }).on('click', marker.onSelect);
        const label = document.createElement('span');
        label.textContent = marker.title;
        pin.bindTooltip(label).addTo(drawings);
      }
    },
    fit(points, sheetHeight) {
      if (!points.length) return;
      const bounds = L.latLngBounds(points);
      if (driver) {
        map.fitBounds(bounds, { paddingTopLeft: [30, 100], paddingBottomRight: [30, sheetHeight + 30], maxZoom: 15 });
      } else {
        map.fitBounds(bounds.pad(0.15), { maxZoom: 16 });
      }
    },
    focus(point, sheetHeight) {
      const zoom = Math.max(map.getZoom(), 14);
      if (!driver) return map.setView(point, zoom);
      const pixel = map.project(point, zoom).add([0, (sheetHeight - 90) / 2]);
      map.flyTo(map.unproject(pixel, zoom), zoom, { duration: 0.6 });
    },
    locate(point) {
      if (!location) {
        const icon = L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [22, 22], iconAnchor: [11, 11] });
        location = L.marker(point, { icon, interactive: false, zIndexOffset: -100 }).addTo(map);
      } else location.setLatLng(point);
    },
    resize: () => map.invalidateSize(),
    destroy: () => map.remove(),
  };
}

function createGoogleRouteMap(surface, driver, g) {
  const map = new g.Map(surface, {
    center: ROUTE_MAP_CENTER, zoom: 11, maxZoom: 20, mapTypeControl: false, streetViewControl: false,
    fullscreenControl: false, zoomControl: !driver, clickableIcons: false,
  });
  const drawings = [];
  let location;

  function overlay(point, html, anchor, priority, title, onSelect) {
    const node = document.createElement(onSelect ? 'button' : 'div');
    node.className = 'google-route-marker';
    node.title = title || '';
    node.style.zIndex = String(priority || 0);
    node.innerHTML = html;
    if (onSelect) {
      node.type = 'button';
      node.setAttribute('aria-label', title);
      node.onclick = onSelect;
      g.OverlayView.preventMapHitsFrom(node);
    }
    const overlay = new g.OverlayView();
    overlay.point = point;
    overlay.onAdd = () => overlay.getPanes().overlayMouseTarget.append(node);
    overlay.draw = () => {
      const pixel = overlay.getProjection()?.fromLatLngToDivPixel(overlay.point);
      if (pixel) node.style.transform = `translate(${pixel.x - anchor[0]}px, ${pixel.y - anchor[1]}px)`;
    };
    overlay.onRemove = () => node.remove();
    overlay.setMap(map);
    return overlay;
  }

  function clear() {
    for (const item of drawings.splice(0)) item.setMap(null);
  }

  return {
    map,
    draw({ markers, points, path }) {
      clear();
      if (path.length > 1) {
        const line = new g.Polyline({
          map, path: path.map(routeMapPoint), geodesic: false, clickable: false,
          strokeColor: '#963f00', strokeOpacity: 0,
          icons: [{ icon: { path: 'M 0,-1 0,1', strokeColor: '#963f00', strokeOpacity: 0.9, strokeWeight: 3, scale: 2 }, repeat: '11px' }],
        });
        drawings.push(line);
      }
      for (const { point, title } of points) {
        drawings.push(overlay(routeMapPoint(point), '<div class="google-route-endpoint"></div>', [8, 8], -1, title));
      }
      for (const marker of markers) {
        drawings.push(overlay(routeMapPoint(marker.point), marker.html, marker.anchor, marker.priority, marker.title, marker.onSelect));
      }
    },
    fit(points) {
      if (!points.length) return;
      const bounds = new g.LatLngBounds();
      points.forEach(point => bounds.extend(routeMapPoint(point)));
      const cap = driver ? 15 : 16;
      if (bounds.getNorthEast().equals(bounds.getSouthWest())) {
        map.setCenter(bounds.getCenter());
        map.setZoom(cap);
      } else {
        g.event.addListenerOnce(map, 'idle', () => { if (map.getZoom() > cap) map.setZoom(cap); });
        map.fitBounds(bounds, driver ? { top: 92, bottom: 25, left: 25, right: 25 } : 36);
      }
    },
    focus(point) {
      map.setZoom(Math.max(map.getZoom() || 11, 14));
      map.panTo(routeMapPoint(point));
    },
    locate(point) {
      if (!location) {
        location = overlay(routeMapPoint(point), '<div class="me"></div>', [11, 11], -100, '');
      } else {
        location.point = routeMapPoint(point);
        location.draw();
      }
    },
    resize: () => g.event.trigger(map, 'resize'),
    destroy() {
      clear();
      location?.setMap(null);
      g.event.clearInstanceListeners(map);
    },
  };
}

function createRouteMap(container, { driver = false, sheetHeight = () => 0 } = {}) {
  container.classList.add('route-map-host');
  const surface = (provider) => {
    const el = document.createElement('div');
    el.className = `route-map-surface route-map-${provider}`;
    container.append(el);
    return el;
  };

  let currentSurface = surface('leaflet');
  let current = createLeafletRouteMap(currentSurface, driver);
  let scene, view, position;

  function restoreView() {
    if (scene) current.draw(scene);
    if (view?.focus) current.focus(view.focus, sheetHeight());
    else if (view?.fit) current.fit(view.fit, sheetHeight());
    if (position) current.locate(position);
  }

  async function enableGoogle() {
    let googleSurface, googleMap;
    let timer;
    let active = false;
    let failed = false;
    function fallback() {
      if (failed) return;
      failed = true;
      clearTimeout(timer);
      googleMap?.destroy();
      googleSurface?.remove();
      if (!active) return;
      currentSurface = surface('leaflet');
      current = createLeafletRouteMap(currentSurface, driver);
      restoreView();
    }

    try {
      const res = await fetch('/api/browser-map', { cache: 'no-store', signal: AbortSignal.timeout(6000) });
      if (!res.ok) return;
      const { googleMapsBrowserKey } = await res.json();
      if (!googleMapsBrowserKey) return;
      const script = document.createElement('script');
      const url = new URL('https://maps.googleapis.com/maps/api/js');
      url.search = new URLSearchParams({ key: googleMapsBrowserKey, v: 'quarterly', loading: 'async', callback: 'routeGoogleMapsReady', language: LANG, region: 'AE' });
      script.src = url.href;
      script.async = true;
      script.referrerPolicy = 'origin';
      script.onerror = fallback;
      window.gm_authFailure = fallback;
      window.routeGoogleMapsReady = () => {
        if (failed) return;
        try {
          const g = window.google.maps;
          googleSurface = surface('google');
          googleSurface.style.visibility = 'hidden';
          googleMap = createGoogleRouteMap(googleSurface, driver, g);
          g.event.addListenerOnce(googleMap.map, 'tilesloaded', () => {
            if (failed) return;
            clearTimeout(timer);
            current.destroy();
            currentSurface.remove();
            current = googleMap;
            currentSurface = googleSurface;
            active = true;
            currentSurface.style.visibility = '';
            restoreView();
          });
        } catch { fallback(); }
      };
      timer = setTimeout(fallback, 15000);
      document.head.append(script);
    } catch { fallback(); }
  }
  void enableGoogle();

  return {
    draw(nextScene) { scene = nextScene; current.draw(scene); },
    fit(points) { view = { fit: points }; current.fit(points, sheetHeight()); },
    focus(point) { view = { focus: point }; current.focus(point, sheetHeight()); },
    locate(point) { position = point; current.locate(point); },
    resize() { current.resize(); },
  };
}
