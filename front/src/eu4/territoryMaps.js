// Territory of one country at a few dates: province maps (pannable, linked) for the EU4 country pages.
// Built from the owner history of the political map (mapModel.js), so the map assets are shared with that page.

import './territoryMaps.css';
import { query } from '../core/db.js';
import { h, section } from '../core/ui.js';
import { makeT, fmtNum } from '../core/i18n.js';
import { createSyncGroup, panZoomCanvas } from '../core/panZoom.js';
import { N, WATER, parseHex, dateKey, loadAssets, loadOwnerHistory, ownersAt } from './mapModel.js';

const t = makeT({
  fr: {
    title: 'Territoire au fil du temps',
    seeMap: 'Voir sur la carte politique',
    provinces: ({ n }) => `${fmtNum(n)} province${Number(n) > 1 ? 's' : ''}`,
    alt: '{name} : territoire en {year}',
    hreTitle: 'L’Empire au fil du temps',
    hreAlt: 'Le Saint-Empire en {year}',
    emperor: 'empereur : {name}',
    hreLegend: 'Les provinces de l’Empire sont colorées selon leur propriétaire ; liseré doré : frontière de l’Empire.',
    panHint: 'Glisser pour se déplacer, Ctrl + molette ou double-clic pour zoomer ; les cartes bougent ensemble.',
  },
  en: {
    title: 'Territory over time',
    seeMap: 'See on the political map',
    provinces: ({ n }) => `${fmtNum(n)} province${Number(n) === 1 ? '' : 's'}`,
    alt: '{name}: territory in {year}',
    hreTitle: 'The Empire over time',
    hreAlt: 'The Holy Roman Empire in {year}',
    emperor: 'emperor: {name}',
    hreLegend: 'Imperial provinces are coloured by owner; gold edge: border of the Empire.',
    panHint: 'Drag to move, Ctrl + scroll or double-click to zoom; the maps move together.',
  },
});

const MIN_YEAR = 1444;
const DEFAULT_COLOUR = '#8b1a1a';
// Other countries: light grey, blended with their own map colour so that neighbours stay distinguishable.
const OTHER_GREY = [0xd9, 0xd9, 0xd9];
const OTHER_SHARE = 0.25;
const UNOWNED = [0xec, 0xec, 0xec];
// Province borders of the country: its map colour darkened by this factor.
const BORDER_SHADE = 0.6;
// Crop margin on each side, as a share of the bounding box.
const CROP_MARGIN = 0.15;
// Rendered area around the crop, as a share of the crop size on each side, so that users can pan around.
const AREA_MARGIN = 0.75;
const MAX_AREA_PIXELS = 8_000_000;
const CANVAS_CSS_WIDTH = 280;
// Spans shorter than this many years get two maps (first and last year) instead of four.
const SHORT_SPAN = 30;
// Holy Roman Empire: outline of the imperial provinces next to non-imperial land or water, and the colour of
// imperial provinces whose owner has no map colour.
const HRE_OUTLINE = [0x5c, 0x4a, 0x00];
const HRE_FALLBACK = parseHex('#c8a400');

// Computation per country tag, shared by territorySection and territoryStats. A failed computation is dropped.
const cache = new Map();

async function loadData() {
  const [assets, history, metaRows, countryRows] = await Promise.all([
    loadAssets(),
    loadOwnerHistory(),
    query('SELECT "date" FROM eu4_meta').catch(() => []),
    query('SELECT tag, map_color FROM eu4_countries'),
  ]);
  const year = Number(/^(-?\d+)\./.exec(String(metaRows[0]?.date ?? ''))?.[1]);
  return {
    assets,
    history,
    maxYear: Number.isFinite(year) ? year : MIN_YEAR,
    colours: new Map(countryRows.map((r) => [String(r.tag), parseHex(r.map_color)])),
  };
}

function mix(a, b, share) {
  return a.map((c, i) => Math.round(c * (1 - share) + b[i] * share));
}

function shade(rgb) {
  return rgb.map((c) => Math.round(c * BORDER_SHADE));
}

// Colour of a land province by its owner: another country's province is grey blended with the owner's colour,
// unowned land is UNOWNED.
function otherColour(owner, colours) {
  if (!owner) return UNOWNED;
  const own = colours.get(owner);
  return own ? mix(OTHER_GREY, own, OTHER_SHARE) : OTHER_GREY;
}

// Crop of the raster around the provinces flagged in `flags` (by id), with CROP_MARGIN on each side. Null when none is flagged.
function boundingCrop(assets, flags) {
  const { W, H, ids } = assets;
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!flags[ids[y * W + x]]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;
  const marginX = Math.round((x1 - x0 + 1) * CROP_MARGIN);
  const marginY = Math.round((y1 - y0 + 1) * CROP_MARGIN);
  const crop = {
    x0: Math.max(0, x0 - marginX),
    y0: Math.max(0, y0 - marginY),
    x1: Math.min(W - 1, x1 + marginX),
    y1: Math.min(H - 1, y1 + marginY),
  };
  crop.w = crop.x1 - crop.x0 + 1;
  crop.h = crop.y1 - crop.y0 + 1;
  return crop;
}

// Crop of `crop` expanded by `margin` (a share of its size) on each side, clamped to the raster.
function expandedBy(crop, assets, margin) {
  const mx = Math.round(crop.w * margin);
  const my = Math.round(crop.h * margin);
  const area = {
    x0: Math.max(0, crop.x0 - mx),
    y0: Math.max(0, crop.y0 - my),
    x1: Math.min(assets.W - 1, crop.x1 + mx),
    y1: Math.min(assets.H - 1, crop.y1 + my),
  };
  area.w = area.x1 - area.x0 + 1;
  area.h = area.y1 - area.y0 + 1;
  return area;
}

// Larger area around the crop, to render once and pan in. The margin is halved while the area exceeds
// MAX_AREA_PIXELS, down to none (the crop itself). Returns { area, initial }, where initial is the crop in area coordinates.
function expandCrop(crop, assets) {
  let margin = AREA_MARGIN;
  let area = expandedBy(crop, assets, margin);
  while (area.w * area.h > MAX_AREA_PIXELS && margin > 0) {
    margin = margin > 1 / 64 ? margin / 2 : 0;
    area = expandedBy(crop, assets, margin);
  }
  const initial = { x: crop.x0 - area.x0, y: crop.y0 - area.y0, w: crop.w, h: crop.h };
  return { area, initial };
}

// Owned years and the snapshot maps of one country. Returns null when it never owned a land province.
function computeCountry(tag, { assets, history, maxYear, colours }) {
  // Per province, the owner changes give intervals [start, end) of keys. The owner is the change dated on or before
  // 31 December of a year (see ownersAt), so year Y is owned when start <= Y*10000+1231 < end.
  const countByYear = new Map();
  for (const [id, list] of history) {
    if (assets.provinces.get(id)?.kind !== 'land') continue;
    for (let i = 0; i < list.length; i++) {
      if (list[i].owner !== tag) continue;
      const start = list[i].key;
      const end = i + 1 < list.length ? list[i + 1].key : Infinity;
      if (!(start < end)) continue;
      const first = Number.isFinite(start) ? Math.ceil((start - 1231) / 10000) : -Infinity;
      const last = Number.isFinite(end) ? Math.ceil((end - 1231) / 10000) - 1 : Infinity;
      for (let y = Math.max(MIN_YEAR, first); y <= Math.min(maxYear, last); y++) {
        countByYear.set(y, (countByYear.get(y) ?? 0) + 1);
      }
    }
  }
  if (countByYear.size === 0) return null;

  const years = [...countByYear.keys()];
  const firstYear = Math.min(...years);
  const lastYear = Math.max(...years);
  let peakYear = firstYear;
  let peakCount = 0;
  for (const [year, count] of countByYear) {
    if (count > peakCount || (count === peakCount && year < peakYear)) {
      peakYear = year;
      peakCount = count;
    }
  }
  const stats = { firstYear, lastYear, peakYear, peakCount, countByYear };

  // Snapshot years: first and last year, plus two evenly spaced years in between for a long enough span.
  const span = lastYear - firstYear;
  const picks =
    span < SHORT_SPAN
      ? [firstYear, lastYear]
      : [firstYear, Math.round(firstYear + span / 3), Math.round(firstYear + (2 * span) / 3), lastYear];
  const model = {
    landIds: [...assets.provinces].filter(([, p]) => p.kind === 'land').map(([id]) => id),
    history,
  };
  const snapshots = [...new Set(picks)].map((year) => {
    const owners = ownersAt(model, year);
    return { year, owners, count: [...owners.values()].filter((owner) => owner === tag).length };
  });

  // Bounding box of every province the country owned in any snapshot, then the crop with its margin.
  const member = new Uint8Array(N);
  for (const snapshot of snapshots) {
    for (const [id, owner] of snapshot.owners) {
      if (owner === tag) member[id] = 1;
    }
  }
  const crop = boundingCrop(assets, member);
  if (!crop) return null;

  return { stats, snapshots, crop, assets, colours };
}

function loadTerritory(tag) {
  if (!cache.has(tag)) {
    const promise = loadData().then((data) => computeCountry(tag, data));
    promise.catch(() => cache.delete(tag));
    cache.set(tag, promise);
  }
  return cache.get(tag);
}

// Statistics of a country's land territory over time, or null when it never owned a province (or the assets are missing).
// Resolves to { firstYear, lastYear, peakYear, peakCount, countByYear: Map(year -> provinces) }.
export async function territoryStats(tag) {
  try {
    const data = await loadTerritory(tag);
    return data ? data.stats : null;
  } catch (error) {
    console.error(error);
    return null;
  }
}

// Packs an [r, g, b] colour into the Uint32 layout of ImageData (opaque).
function pack(rgb) {
  return new Uint32Array(new Uint8Array([rgb[0], rgb[1], rgb[2], 255]).buffer)[0];
}

// Paints the crop of the province raster. rgbOf(id) is the colour of a province (null: transparent). For a pixel of
// province id whose four neighbours (left, right, up, down province ids) are known, edgeOf(id, l, r, u, d) returns a
// packed colour (see pack) to draw instead, or 0 for none. Nothing is allocated per pixel: crops can be millions of pixels.
function renderMap(assets, crop, rgbOf, edgeOf) {
  const { W, H, ids, provinces } = assets;
  const lut = new Uint32Array(N);
  for (const id of provinces.keys()) {
    const rgb = rgbOf(id);
    if (rgb) lut[id] = pack(rgb);
  }

  const canvas = document.createElement('canvas');
  canvas.width = crop.w;
  canvas.height = crop.h;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(crop.w, crop.h);
  const out32 = new Uint32Array(image.data.buffer);
  for (let y = 0; y < crop.h; y++) {
    const sy = crop.y0 + y;
    const inner = sy > 0 && sy < H - 1;
    for (let x = 0; x < crop.w; x++) {
      const sx = crop.x0 + x;
      const i = sy * W + sx;
      const id = ids[i];
      const edge = inner && sx > 0 && sx < W - 1 ? edgeOf(id, ids[i - 1], ids[i + 1], ids[i - W], ids[i + W]) : 0;
      out32[y * crop.w + x] = edge || lut[id];
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

// One map as a pannable figure at the grid's CSS width, with its caption nodes. `initial` is the first view and
// `sync` the group shared by the maps of the section (see panZoomCanvas).
function mapFigure(source, alt, caption, { initial, sync }) {
  const map = panZoomCanvas(source, { initial, width: CANVAS_CSS_WIDTH, alt, sync });
  return h('figure', { class: 'eu4-territory-figure' }, map, h('figcaption', { class: 'eu4-territory-caption' }, ...caption));
}

// Section for the country page: one map per snapshot year, linked. Null when the country never owned land or the assets are missing.
export async function territorySection(tag, { name, mapColor } = {}) {
  let data;
  try {
    data = await loadTerritory(tag);
  } catch (error) {
    console.error(error);
    return null;
  }
  if (!data) return null;

  const { assets, colours, crop } = data;
  const { area, initial } = expandCrop(crop, assets);
  const sync = createSyncGroup();
  const tagRgb = parseHex(mapColor) ?? parseHex(DEFAULT_COLOUR);
  const borderPacked = pack(shade(tagRgb));
  const label = name || tag;
  const figures = data.snapshots.map((snapshot) => {
    const { owners } = snapshot;
    const own = new Uint8Array(N);
    for (const [id, owner] of owners) if (owner === tag) own[id] = 1;
    const source = renderMap(
      assets,
      area,
      (id) => {
        if (assets.provinces.get(id).kind !== 'land') return WATER;
        const owner = owners.get(id);
        return owner === tag ? tagRgb : otherColour(owner, colours);
      },
      (id, l, r, u, d) => (own[id] && (l !== id || r !== id || u !== id || d !== id) ? borderPacked : 0),
    );
    return mapFigure(
      source,
      t('alt', { name: label, year: String(snapshot.year) }),
      [h('strong', null, String(snapshot.year)), ' — ', t('provinces', { n: snapshot.count })],
      { initial, sync },
    );
  });

  return section(
    t('title'),
    h('div', { class: 'eu4-territory-grid' }, figures),
    h('p', { class: 'muted eu4-territory-hint' }, t('panHint')),
    h('p', { class: 'eu4-territory-link' }, h('a', { href: '#/eu4/map' }, t('seeMap'))),
  );
}

// Year of a "Y.M.D" game date, or null.
function yearOf(date) {
  const m = /^(-?\d+)\./.exec(String(date ?? ''));
  return m ? Number(m[1]) : null;
}

// Value of the last change dated on or before `limit` (undated changes first); false before the first change.
function valueAt(list, limit) {
  let value = false;
  for (const entry of list) {
    if (entry.key > limit) break;
    value = entry.yes;
  }
  return value;
}

// Land provinces that belong to the Holy Roman Empire at a year (the hre rows, see valueAt).
function hreMembersAt(hre, assets, year) {
  const limit = year * 10000 + 1231;
  const ids = [];
  for (const [id, list] of hre) {
    if (assets.provinces.get(id)?.kind === 'land' && valueAt(list, limit)) ids.push(id);
  }
  return ids;
}

// Country of the last emperor elected on or before a year, or null.
function emperorAt(emperors, year) {
  const limit = year * 10000 + 1231;
  let country = null;
  for (const e of emperors) {
    if (e.key > limit) break;
    country = e.country;
  }
  return country;
}

// Data of the HRE maps, or null when no province was ever in the Empire (or a table is missing).
async function loadHreData() {
  const [assets, history, hreRows, metaRows, countryRows, emperorRows] = await Promise.all([
    loadAssets(),
    loadOwnerHistory(),
    query(`SELECT province_id, "date", value FROM eu4_province_history WHERE kind = 'hre'`),
    query('SELECT "date", start_date FROM eu4_meta'),
    query('SELECT tag, name, map_color FROM eu4_countries'),
    query('SELECT "date", country FROM eu4_hre_emperors'),
  ]);

  // Per province, the hre rows sorted by date (undated first).
  const hre = new Map();
  for (const r of hreRows) {
    const id = Number(r.province_id);
    const key = dateKey(r.date);
    if (!(id > 0 && id < N) || Number.isNaN(key)) continue;
    let list = hre.get(id);
    if (!list) {
      list = [];
      hre.set(id, list);
    }
    list.push({ key, yes: String(r.value).trim().toLowerCase() === 'yes' });
  }
  for (const list of hre.values()) {
    list.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }
  if (![...hre.values()].some((list) => list.some((e) => e.yes))) return null;

  const meta = metaRows[0] ?? {};
  const gameYear = yearOf(meta.date);
  if (gameYear === null) return null;
  let firstYear = yearOf(meta.start_date);
  if (firstYear === null) {
    for (let year = MIN_YEAR; year <= gameYear && firstYear === null; year++) {
      if (hreMembersAt(hre, assets, year).length) firstYear = year;
    }
  }
  if (firstYear === null) return null;

  // Snapshot years: campaign start and game year, plus two evenly spaced years in between for a long enough span.
  const span = Math.max(0, gameYear - firstYear);
  const picks =
    span < SHORT_SPAN
      ? [firstYear, gameYear]
      : [firstYear, Math.round(firstYear + span / 3), Math.round(firstYear + (2 * span) / 3), gameYear];

  const names = new Map(countryRows.map((r) => [String(r.tag), r.name]));
  const colours = new Map(countryRows.map((r) => [String(r.tag), parseHex(r.map_color)]));
  const emperors = emperorRows
    .map((r) => ({ key: dateKey(r.date), country: r.country ? String(r.country) : null }))
    .filter((e) => !Number.isNaN(e.key))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const model = {
    landIds: [...assets.provinces].filter(([, p]) => p.kind === 'land').map(([id]) => id),
    history,
  };

  const snapshots = [];
  for (const year of new Set(picks)) {
    const ids = hreMembersAt(hre, assets, year);
    if (!ids.length) continue;
    const flags = new Uint8Array(N);
    for (const id of ids) flags[id] = 1;
    snapshots.push({ year, ids, flags, count: ids.length, owners: ownersAt(model, year) });
  }
  if (!snapshots.length) return null;

  // Crop around every province that belonged to the Empire in any snapshot.
  const union = new Uint8Array(N);
  for (const snapshot of snapshots) {
    for (const id of snapshot.ids) union[id] = 1;
  }
  const crop = boundingCrop(assets, union);
  if (!crop) return null;

  return { assets, crop, snapshots, colours, names, emperors };
}

// Section for the HRE page: one map per snapshot year of the Empire's extent. Null when the data is missing.
export async function hreMapsSection() {
  let data;
  try {
    data = await loadHreData();
  } catch (error) {
    console.error(error);
    return null;
  }
  if (!data) return null;

  const { assets, crop, colours, names, emperors } = data;
  const { area, initial } = expandCrop(crop, assets);
  const sync = createSyncGroup();
  const figures = data.snapshots.map(({ year, flags, count, owners }) => {
    const rgbOf = (id) => {
      if (assets.provinces.get(id).kind !== 'land') return WATER;
      const owner = owners.get(id);
      if (!flags[id]) return otherColour(owner, colours);
      return (owner && colours.get(owner)) || HRE_FALLBACK;
    };
    // Per province: an owner code (0 = none) and the packed darker colour of its owner's border.
    const ownerCode = new Int32Array(N);
    const codes = new Map();
    for (const [id, owner] of owners) {
      if (!codes.has(owner)) codes.set(owner, codes.size + 1);
      ownerCode[id] = codes.get(owner);
    }
    const shadeLut = new Uint32Array(N);
    for (const id of assets.provinces.keys()) {
      if (flags[id]) shadeLut[id] = pack(shade(rgbOf(id)));
    }
    const outline = pack(HRE_OUTLINE);
    // Gold where the Empire meets land outside it or water; darker where two imperial owners meet.
    const edgeOf = (id, l, r, u, d) => {
      if (!flags[id]) return 0;
      if (!flags[l] || !flags[r] || !flags[u] || !flags[d]) return outline;
      const c = ownerCode[id];
      if (ownerCode[l] !== c || ownerCode[r] !== c || ownerCode[u] !== c || ownerCode[d] !== c) return shadeLut[id];
      return 0;
    };
    const source = renderMap(assets, area, rgbOf, edgeOf);
    const emperor = emperorAt(emperors, year);
    const caption = [h('strong', null, String(year)), ' — ', t('provinces', { n: count })];
    if (emperor) caption.push(' — ', t('emperor', { name: names.get(emperor) || emperor }));
    return mapFigure(source, t('hreAlt', { year: String(year) }), caption, { initial, sync });
  });

  return section(
    t('hreTitle'),
    h('div', { class: 'eu4-territory-grid' }, figures),
    h('p', { class: 'muted eu4-territory-hint' }, t('panHint')),
    h('p', { class: 'muted' }, t('hreLegend')),
  );
}
