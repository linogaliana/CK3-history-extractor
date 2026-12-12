// Links and small inline builders for EU4 entities (countries, provinces, wars, battle sides).
import { h } from '../core/ui.js';
import { num } from './format.js';

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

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
