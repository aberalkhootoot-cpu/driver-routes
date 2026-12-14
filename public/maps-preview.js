'use strict';

function addStreetBasemap(map) {
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxNativeZoom: 19,
    maxZoom: 20,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
}

function mapsExternalTarget() {
  return window.AndroidApp ? '_self' : '_blank';
}

function showGoogleMap(lat, lng) {
  const point = `${lat},${lng}`;
  // Use the share embed URL directly so a redirect does not leave an Android WebView.
  const embed = new URL('https://www.google.com/maps/embed');
  embed.searchParams.set('pb', `!1m3!2m1!1s${point}!6i16`);
  const directions = new URL('https://www.google.com/maps/dir/');
  directions.search = new URLSearchParams({ api: '1', destination: point, travelmode: 'driving' });

  const dialog = document.createElement('dialog');
  dialog.className = 'map-preview';
  dialog.innerHTML = '<header><strong id="googleMapTitle"></strong><button type="button" class="map-close"></button></header><iframe allowfullscreen></iframe><footer><a rel="noopener"></a></footer>';
  dialog.setAttribute('aria-labelledby', 'googleMapTitle');
  dialog.querySelector('strong').textContent = t('google_maps');
  const close = dialog.querySelector('button');
  close.textContent = t('close');
  close.onclick = () => dialog.close();
  const frame = dialog.querySelector('iframe');
  frame.title = t('google_maps');
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.src = embed.href;
  const external = dialog.querySelector('a');
  external.textContent = t('open_gmaps');
  external.href = directions.href;
  external.target = mapsExternalTarget();
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}
