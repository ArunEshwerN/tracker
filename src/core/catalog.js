/* Readable names for languages and regions, plus the viewer's region. */

import * as store from './store.js';

const LANGUAGE_CODES = [
  'en', 'ar', 'bn', 'zh', 'cs', 'da', 'nl', 'fi', 'fr', 'de', 'el', 'he', 'hi', 'hu', 'id', 'it',
  'ja', 'kn', 'ko', 'ml', 'mr', 'no', 'fa', 'pl', 'pt', 'pa', 'ro', 'ru', 'es', 'sv', 'ta', 'te',
  'th', 'tr', 'uk', 'ur', 'vi',
];

export const REGION_CODES = [
  'AR', 'AT', 'AU', 'BE', 'BR', 'CA', 'CH', 'CL', 'CO', 'CZ', 'DE', 'DK', 'ES', 'FI', 'FR', 'GB',
  'GR', 'HK', 'HU', 'ID', 'IE', 'IL', 'IN', 'IT', 'JP', 'KR', 'MX', 'MY', 'NL', 'NO', 'NZ', 'PH',
  'PL', 'PT', 'RO', 'SE', 'SG', 'TH', 'TR', 'TW', 'US', 'ZA',
];

function displayName(type, code) {
  try {
    return new Intl.DisplayNames(['en'], { type }).of(code) || code;
  } catch {
    return code;
  }
}

export const languageName = code => (code ? displayName('language', code) : '');
export const regionName = code => (code ? displayName('region', code) : '');

const byLabel = (a, b) => a[1].localeCompare(b[1]);

export const LANGUAGES = [
  ['', 'Any language'],
  ...LANGUAGE_CODES.map(code => [code, languageName(code)]).sort(byLabel),
];

export function languageOptions(selected = '') {
  return LANGUAGES.map(([code, label]) =>
    `<option value="${code}" ${code === selected ? 'selected' : ''}>${label}</option>`).join('');
}

export function regionOptions(selected = '') {
  const codes = selected && !REGION_CODES.includes(selected)
    ? [...REGION_CODES, selected]
    : REGION_CODES;

  return codes
    .map(code => [code, regionName(code)])
    .sort(byLabel)
    .map(([code, label]) =>
      `<option value="${code}" ${code === selected ? 'selected' : ''}>${label}</option>`)
    .join('');
}

export async function getRegion() {
  const fallback = (navigator.language?.split('-')[1] || 'US').toUpperCase();
  return (await store.getSetting('discover.region', fallback)) || fallback;
}
