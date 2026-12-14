'use strict';

function parseMoney(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : NaN;
  if (typeof value !== 'string') return NaN;
  const text = value.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15))
    .replace(/[\u061c\u200e\u200f]/g, '').trim()
    .replace(/^(?:AED|د\s*\.?\s*إ\.?)\s*|\s*(?:AED|د\s*\.?\s*إ\.?)$/gi, '')
    .replace(/٫/g, '.').replace(/٬/g, ',');
  if (!/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)$/.test(text)) return NaN;
  const amount = Number(text.replace(/,/g, ''));
  return Number.isFinite(amount) ? amount : NaN;
}

module.exports = { parseMoney };
