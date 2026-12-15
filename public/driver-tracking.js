'use strict';

let trackingPort;
let sharingPhase = 'off';
const sharingActive = () => ['starting', 'waiting', 'live', 'offline'].includes(sharingPhase);

function sendTrackingCommand(action, extra = {}) {
  trackingPort?.postMessage(JSON.stringify({ action, ...extra }));
}

function renderDriverTracking() {
  const button = $('shareLocation');
  button.classList.toggle('hidden', !window.AndroidApp);
  const label = t(sharingActive() ? 'tracking_stop' : 'tracking_start');
  button.title = label;
  button.setAttribute('aria-label', label);
  button.classList.toggle('sharing', sharingActive());
  button.innerHTML = icon('map-pin');
  const status = $('sharingStatus');
  status.classList.toggle('hidden', sharingPhase === 'off' || !window.AndroidApp);
  status.textContent = t('tracking_' + sharingPhase);
}

function initDriverTracking() {
  window.addEventListener('message', event => {
    // A native WebView message arrives without a sender window.
    if (!window.AndroidApp || event.source !== null || event.data !== 'driver-routes-location' || event.ports.length !== 1) return;
    trackingPort?.close();
    trackingPort = event.ports[0];
    trackingPort.onmessage = ({ data }) => {
      if (typeof data !== 'string' || !/^(?:off|starting|waiting|live|offline|ended|error|location_permission|location_disabled|notification_permission)$/.test(data)) return;
      sharingPhase = data;
      renderDriverTracking();
    };
    sendTrackingCommand('status');
  });
  $('shareLocation').onclick = async () => {
    if (!trackingPort) { toast(t('tracking_install'), 4500); return; }
    if (sharingActive()) { sendTrackingCommand('stop'); return; }
    if (state.token && await uiConfirm(t('tracking_consent'))) sendTrackingCommand('start', { token: state.token });
  };
  setInterval(() => { if (state.token && !document.hidden) sendTrackingCommand('status'); }, 4000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sendTrackingCommand('status'); });
}
