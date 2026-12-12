// Links and small inline builders for EU4 entities (countries, provinces, wars, battle sides).
import { h } from '../core/ui.js';
import { num } from './format.js';

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

// Tags that have a flag, from eu4flags/index.json. Null until the index has loaded.
let flagIndex = null;

// Loaded once when the module starts. A missing index (flags not exported yet) means no flags.
const flagIndexLoaded = fetch(`${import.meta.env.BASE_URL}eu4flags/index.json`)
  .then((response) => (response.ok ? response.json() : []))
  .catch(() => [])
  .then((tags) => {
    flagIndex = new Set(Array.isArray(tags) ? tags : []);
  });

// Resolves once the flag index is known, so that flag() can answer without a fallback.
export function flagsReady() {
  return flagIndexLoaded;
}

function dash() {
  return h('span', { class: 'muted' }, '—');
}

export function countryLink(tag, name) {
  if (!tag) return dash();
  return h('a', { class: 'ref ref-country', href: `#/eu4/country/${encodeURIComponent(tag)}` }, name || tag);
}

export function provinceLink(id, name) {
  if (id === null || id === undefined || id === '') return dash();
  return h(
    'a',
    { class: 'ref ref-province', href: `#/eu4/province/${encodeURIComponent(id)}` },
    name || `Province ${id}`,
  );
}

export function warLink(id, name) {
  if (id === null || id === undefined || id === '') return dash();
  return h('a', { class: 'ref ref-war', href: `#/eu4/war/${encodeURIComponent(id)}` }, name || `Guerre ${id}`);
}

// Colour swatch from a map_color value; returns null when the value is not a #rrggbb colour.
// Large swatches are used as the infobox image (flag-like block).
export function colorSwatch(hex, large = false) {
  if (!HEX_RE.test(String(hex ?? ''))) return null;
  return h('span', {
    class: large ? 'eu4-flag' : 'eu4-swatch',
    style: `background-color: ${hex}`,
    title: hex,
    'aria-hidden': 'true',
  });
}

// Flag icon of a country (eu4flags/<TAG>.png), or null when the index says the country has none.
// Before the index loads, the icon is shown; on error it becomes the colour swatch of mapColor, or disappears.
// Icons of 64 px and more fall back to the large swatch (infobox size).
export function flag(tag, { size = 20, mapColor } = {}) {
  if (!tag) return null;
  if (flagIndex && !flagIndex.has(tag)) return null;
  const img = h('img', {
    class: 'eu4-flag-icon',
    src: `${import.meta.env.BASE_URL}eu4flags/${encodeURIComponent(tag)}.png`,
    alt: '',
    width: size,
    height: size,
    loading: 'lazy',
  });
  img.addEventListener('error', () => {
    const swatch = colorSwatch(mapColor, size >= 64);
    if (swatch) img.replaceWith(swatch);
    else img.remove();
  });
  return img;
}

// Flag (or the colour swatch when there is no flag) followed by the country link.
export function countryWithFlag(tag, name, mapColor) {
  return h(
    'span',
    { class: 'eu4-country-flag' },
    flag(tag, { mapColor }) ?? colorSwatch(mapColor),
    countryLink(tag, name),
  );
}

// One side of a battle: country, commander, total forces and losses.
export function battleSide(tag, name, commander, infantry, cavalry, artillery, losses) {
  const forces = [infantry, cavalry, artillery].reduce((sum, v) => sum + (Number(v) || 0), 0);
  return h(
    'span',
    null,
    countryLink(tag, name),
    h('br'),
    h(
      'span',
      { class: 'muted' },
      `${commander || 'Commandant inconnu'} · ${num(forces)} hommes · ${num(losses)} pertes`,
    ),
  );
}
