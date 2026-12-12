// Site language (French or English): detection, switching, locale-aware formats and a small translation helper.

export const LANGS = ['fr', 'en'];

const STORAGE_KEY = 'chronique.lang';

// Stored choice when valid, else French when the browser prefers French, else English.
function detectLang() {
  let stored = null;
  try {
    stored = localStorage.getItem(STORAGE_KEY);
  } catch {
    stored = null;
  }
  if (LANGS.includes(stored)) return stored;
  return (navigator.language ?? '').startsWith('fr') ? 'fr' : 'en';
}

// Computed once at module load.
const CURRENT = detectLang();

document.documentElement.lang = CURRENT;

// Current site language code: 'fr' or 'en'.
export function lang() {
  return CURRENT;
}

// Stores the language choice and reloads the page so that every view is rendered in it.
export function setLang(code) {
  if (!LANGS.includes(code)) return;
  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {
    // Storage unavailable: the reload below keeps the current language.
  }
  location.reload();
}

// BCP 47 locale for number and date formats.
export function locale() {
  return CURRENT === 'fr' ? 'fr-FR' : 'en-GB';
}

// Builds t(key, params) from a dictionary { fr: { key: value }, en: { key: value } }.
// A value is a string with {name} placeholders, or a function called with the params.
// Falls back to the French text, then to the key itself.
export function makeT(dict) {
  return (key, params) => {
    const value = dict[CURRENT]?.[key] ?? dict.fr?.[key];
    if (value === undefined) return key;
    const p = params ?? {};
    if (typeof value === 'function') return value(p);
    return String(value).replace(/\{(\w+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(p, name) ? String(p[name]) : match,
    );
  };
}

// Number in the current locale, or '—' for null, undefined or a non-finite value.
export function fmtNum(n, opts) {
  if (n === null || n === undefined) return '—';
  const value = Number(n);
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString(locale(), opts);
}
