// Territory of one country at a few dates: static province maps for the EU4 country pages.
// Built from the owner history of the political map (mapModel.js), so the map assets are shared with that page.

import './territoryMaps.css';
import { query } from '../core/db.js';
import { h, section } from '../core/ui.js';
import { makeT, fmtNum } from '../core/i18n.js';
import { N, WATER, parseHex, loadAssets, loadOwnerHistory, ownersAt } from './mapModel.js';

const t = makeT({
  fr: {
    title: 'Territoire au fil du temps',
    seeMap: 'Voir sur la carte politique',
    provinces: ({ n }) => `${fmtNum(n)} province${Number(n) > 1 ? 's' : ''}`,
    alt: '{name} : territoire en {year}',
  },
  en: {
    title: 'Territory over time',
    seeMap: 'See on the political map',
    provinces: ({ n }) => `${fmtNum(n)} province${Number(n) === 1 ? '' : 's'}`,
    alt: '{name}: territory in {year}',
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
const CANVAS_CSS_WIDTH = 280;
// Spans shorter than this many years get two maps (first and last year) instead of four.
const SHORT_SPAN = 30;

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
  const { W, H, ids } = assets;
  const member = new Uint8Array(N);
  for (const snapshot of snapshots) {
    for (const [id, owner] of snapshot.owners) {
      if (owner === tag) member[id] = 1;
    }
  }
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!member[ids[y * W + x]]) continue;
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

// Colour table over the province ids (as map.js) for one snapshot, then the pixels of the crop.
// The country's provinces get tagRgb, other countries a grey blended with their colour, unowned land UNOWNED, water WATER.
// Country pixels next to another province are drawn darker.
function renderCrop(assets, crop, owners, tag, tagRgb, colours) {
  const { W, H, ids, provinces } = assets;
  const lut8 = new Uint8Array(N * 4);
  const lut32 = new Uint32Array(lut8.buffer);
  const ownFlag = new Uint8Array(N);
  for (const [id, p] of provinces) {
    let rgb = WATER;
    if (p.kind === 'land') {
      const owner = owners.get(id);
      if (owner === tag) {
        rgb = tagRgb;
        ownFlag[id] = 1;
      } else if (owner) {
        const ownColour = colours.get(owner);
        rgb = ownColour ? mix(OTHER_GREY, ownColour, OTHER_SHARE) : OTHER_GREY;
      } else {
        rgb = UNOWNED;
      }
    }
    const o = id * 4;
    lut8[o] = rgb[0];
    lut8[o + 1] = rgb[1];
    lut8[o + 2] = rgb[2];
    lut8[o + 3] = 255;
  }
  const borderBytes = new Uint8Array([...tagRgb.map((c) => Math.round(c * BORDER_SHADE)), 255]);
  const borderPacked = new Uint32Array(borderBytes.buffer)[0];

  const canvas = document.createElement('canvas');
  canvas.width = crop.w;
  canvas.height = crop.h;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(crop.w, crop.h);
  const out32 = new Uint32Array(image.data.buffer);
  for (let y = 0; y < crop.h; y++) {
    const sy = crop.y0 + y;
    for (let x = 0; x < crop.w; x++) {
      const sx = crop.x0 + x;
      const i = sy * W + sx;
      const id = ids[i];
      let packed = lut32[id];
      if (
        ownFlag[id] &&
        sx > 0 &&
        sx < W - 1 &&
        sy > 0 &&
        sy < H - 1 &&
        (ids[i - 1] !== id || ids[i + 1] !== id || ids[i - W] !== id || ids[i + W] !== id)
      ) {
        packed = borderPacked;
      }
      out32[y * crop.w + x] = packed;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

// Section for the country page: one static map per snapshot year. Null when the country never owned land or the assets are missing.
export async function territorySection(tag, { name, mapColor } = {}) {
  let data;
  try {
    data = await loadTerritory(tag);
  } catch (error) {
    console.error(error);
    return null;
  }
  if (!data) return null;

  const tagRgb = parseHex(mapColor) ?? parseHex(DEFAULT_COLOUR);
  const label = name || tag;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const pixelWidth = Math.round(CANVAS_CSS_WIDTH * dpr);
  const figures = data.snapshots.map((snapshot) => {
    const source = renderCrop(data.assets, data.crop, snapshot.owners, tag, tagRgb, data.colours);
    const pixelHeight = Math.round((source.height * pixelWidth) / source.width);
    const canvas = h('canvas', {
      class: 'eu4-territory-canvas',
      width: String(pixelWidth),
      height: String(pixelHeight),
      role: 'img',
      'aria-label': t('alt', { name: label, year: String(snapshot.year) }),
    });
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, pixelWidth, pixelHeight);
    return h(
      'figure',
      { class: 'eu4-territory-figure' },
      canvas,
      h(
        'figcaption',
        { class: 'eu4-territory-caption' },
        h('strong', null, String(snapshot.year)),
        ' — ',
        t('provinces', { n: snapshot.count }),
      ),
    );
  });

  return section(
    t('title'),
    h('div', { class: 'eu4-territory-grid' }, figures),
    h('p', { class: 'eu4-territory-link' }, h('a', { href: '#/eu4/map' }, t('seeMap'))),
  );
}
