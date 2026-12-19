'use strict';
/**
 * رسايل التأكيد والسؤال بتصميم الموقع بدل رسايل المتصفح.
 *   await uiConfirm(message, { okText, danger })      → true | false
 *   await uiPrompt(message, { okText, inputMode })    → النص | null
 * مستخدمة في لوحة الأوبريشن وتطبيق السواق.
 */
(function () {
  const CSS = `
  .uidlg { border: 0; padding: 0; margin: auto; width: min(400px, calc(100vw - 32px)); max-width: none; border-radius: 20px;
    background: #fff; color: #1f1e1b; box-shadow: 0 24px 70px #1f1e1b40; font: inherit; overflow: hidden; }
  .uidlg::backdrop { background: #1f1e1b80; }
  .uidlg[open] { animation: uidlg-in .18s ease-out; }
  @keyframes uidlg-in { from { opacity: 0; transform: translateY(10px) scale(.98); } }
  .uidlg form { display: grid; gap: 14px; padding: 24px 22px 20px; margin: 0; grid-template-columns: none; text-align: center; }
  .uidlg .uidlg-ic { width: 52px; height: 52px; margin: 0 auto; border-radius: 16px; display: grid; place-items: center; font-size: 26px;
    background: #fdf1e3; color: #b25f12; }
  .uidlg.danger .uidlg-ic { background: #fdecec; color: #d9363e; }
  .uidlg .uidlg-ic svg { width: 1em; height: 1em; }
  .uidlg .uidlg-msg { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.7; white-space: pre-line; overflow-wrap: anywhere; }
  .uidlg input { width: 100%; height: 50px; box-sizing: border-box; border: 1.5px solid #eae7e1; border-radius: 12px; padding: 0 14px;
    font: inherit; font-size: 18px; font-weight: 700; text-align: center; background: #fff; color: inherit; outline: none; }
  .uidlg input:focus { border-color: var(--dlg-ok, var(--aber-orange, #e88a2a)); box-shadow: 0 0 0 3px var(--dlg-ring, #fdf1e3); }
  .uidlg .uidlg-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 4px; }
  .uidlg .uidlg-actions button { height: 50px; min-height: 50px; width: 100%; margin: 0; border-radius: 14px; font: inherit; font-size: 16px;
    font-weight: 800; cursor: pointer; display: flex; align-items: center; justify-content: center; padding: 0 12px; box-shadow: none; }
  .uidlg .uidlg-cancel { background: #f3f1ed; color: #1f1e1b; border: 0; }
  .uidlg .uidlg-ok { background: var(--dlg-ok, var(--aber-orange, #e88a2a)); color: #fff; border: 0; }
  .uidlg.danger .uidlg-ok { background: #d9363e; }
  .uidlg .uidlg-cancel:hover { background: #ebe8e2; }
  .uidlg .uidlg-ok:hover { filter: brightness(.95); }
  .uidlg .uidlg-actions button:focus { outline: none; }
  .uidlg .uidlg-actions button:focus-visible { outline: 3px solid #e88a2a55; outline-offset: 2px; }
  `;
  let styled = false;
  const label = (key, fallback) => (typeof t === 'function' ? t(key) : fallback);
  const glyph = (name) => (typeof icon === 'function' ? icon(name) : '!');

  function open(message, options, withInput) {
    if (!styled) {
      const style = document.createElement('style');
      style.textContent = CSS;
      document.head.append(style);
      styled = true;
    }
    const { okText, cancelText, danger = false, inputMode = 'text', placeholder = '' } = options || {};
    return new Promise((resolve) => {
      const dlg = document.createElement('dialog');
      dlg.className = 'uidlg' + (danger ? ' danger' : '');
      const form = document.createElement('form');
      form.method = 'dialog';
      const mark = document.createElement('div');
      mark.className = 'uidlg-ic';
      mark.innerHTML = glyph(danger ? 'triangle-alert' : withInput ? 'pencil' : 'circle-alert');
      const text = document.createElement('p');
      text.className = 'uidlg-msg';
      text.textContent = message;
      form.append(mark, text);
      let field;
      if (withInput) {
        field = document.createElement('input');
        field.inputMode = inputMode;
        field.placeholder = placeholder;
        field.autocomplete = 'off';
        form.append(field);
      }
      const actions = document.createElement('div');
      actions.className = 'uidlg-actions';
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'uidlg-cancel';
      cancel.textContent = cancelText || label('cancel', 'Cancel');
      cancel.onclick = () => dlg.close('');
      const ok = document.createElement('button');
      ok.type = 'submit';
      ok.value = 'ok';
      ok.className = 'uidlg-ok';
      ok.textContent = okText || label('dlg_ok', 'OK');
      actions.append(cancel, ok);
      form.append(actions);
      dlg.append(form);
      dlg.addEventListener('close', () => {
        const accepted = dlg.returnValue === 'ok';
        dlg.remove();
        resolve(withInput ? (accepted ? field.value : null) : accepted);
      });
      dlg.addEventListener('click', (event) => { if (event.target === dlg) dlg.close(''); });
      document.body.append(dlg);
      dlg.showModal();
      (field || ok).focus();
    });
  }

  window.uiConfirm = (message, options) => open(message, options, false);
  window.uiPrompt = (message, options) => open(message, options, true);
})();
