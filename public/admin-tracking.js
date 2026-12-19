'use strict';

let locationsRequest;
let driverLocations = { drivers: [], now: 0 };
let locationsReceived = 0;

function renderDriverLocations() {
  if (!map) return;
  const area = $('driverLocations');
  const selection = $('driverFilter').value;
  const driverId = currentDriverId();
  const unknownNow = driverLocations.now + Math.max(0, Date.now() - locationsReceived);
  const drivers = selection === 'none' ? [] : driverLocations.drivers.filter(driver => !driverId || driverId === driver.driver_id);
  const markers = [];
  const buttons = [];
  for (const driver of drivers) {
    const hasPoint = driver.sampled_at !== null;
    const live = hasPoint && !driver.stopped_at && driver.current_fix &&
      unknownNow - driver.sampled_at <= 90000;
    const status = driver.stopped_at ? 'tracking_off' : live ? 'tracking_live' :
      hasPoint ? 'tracking_last' : driver.started_at ? 'tracking_waiting' : 'tracking_off';
    const time = hasPoint ? new Date(driver.sampled_at).toLocaleString(LANG_INFO[LANG].locale, {
      dateStyle: 'short', timeStyle: 'short',
    }) : '';
    const summary = [t(status), time].filter(Boolean).join(' · ');
    const button = document.createElement('button');
    button.className = 'small location-driver' + (live ? ' live' : '');
    button.type = 'button';
    const name = document.createElement('bdi');
    name.textContent = driver.name;
    const detail = document.createElement('small');
    detail.textContent = summary;
    button.append(name, detail);
    if (hasPoint) {
      button.onclick = () => focusStopMap(driver);
      markers.push({ point: driver, live, label: driver.name, title: summary });
    } else button.disabled = true;
    buttons.push(button);
  }
  area.replaceChildren(...buttons);
  area.classList.toggle('hidden', !buttons.length);
  map.drawDriverLocations(markers);
  if (typeof renderNextCard === 'function' && st.route) renderNextCard();
}

function refreshDriverLocations() {
  if (locationsRequest || document.hidden || $('main').classList.contains('hidden') ||
      $('tab-stops').classList.contains('hidden')) return;
  locationsRequest = api('GET', '/api/dispatch/locations', undefined, AbortSignal.timeout(8000))
    .then(response => {
      driverLocations = response;
      locationsReceived = Date.now();
    }).catch(() => {}).finally(() => {
      locationsRequest = null;
      renderDriverLocations();
    });
}
