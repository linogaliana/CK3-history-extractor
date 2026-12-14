import './locator.css';
import { query } from '../core/db.js';
import { h } from '../core/ui.js';
import { makeT } from '../core/i18n.js';

const t = makeT({
  fr: {
    'caption.controlled': 'Territoire contrôlé',
    'caption.jure': 'Territoire de jure',
    'control.zoomIn': 'Zoom avant',
    'control.zoomOut': 'Zoom arrière',
    'control.reset': 'Vue initiale',
    'control.enlarge': 'Agrandir la carte',
    'hint': 'Ctrl + molette pour zoomer',
    'modal.close': 'Fermer',
    'modal.label': 'Carte agrandie',
  },
  en: {
    'caption.controlled': 'Controlled territory',
    'caption.jure': 'De jure territory',
    'control.zoomIn': 'Zoom in',
    'control.zoomOut': 'Zoom out',
    'control.reset': 'Initial view',
    'control.enlarge': 'Enlarge the map',
    'hint': 'Ctrl + scroll to zoom',
    'modal.close': 'Close',
    'modal.label': 'Enlarged map',
  },
});

// Locator maps ("carte de localisation") for infoboxes, in Wikipedia's style.
// Reads the same province raster as the world map (ids: R + 256 G) and the
// province -> barony -> county chain, once per session.

const N = 65536;
const INVISIBLE = -1;
const MAX_DEPTH = 10;
const DEFAULT_WIDTH = 260;
// Padding on each side of the highlighted box, as a fraction of its size.
const PAD = 0.6;
// Smallest crop, in raster pixels, before the 4:3 adjustment.
const MIN_W = 320;
const MIN_H = 240;

const WATER = 0;
const LAND = 1;
const IMPASSABLE = 2;

const COL_HIGHLIGHT = [0xc1, 0x28, 0x38];
const COL_LAND = [0xf5, 0xf2, 0xe3];
const COL_IMPASSABLE = [0xdc, 0xd8, 0xc8];
const COL_WATER = [0xc6, 0xdd, 0xf0];
const COL_EDGE = [0xb9, 0xb3, 0xa0];
const COL_EDGE_HIGHLIGHT = [0x7a, 0x10, 0x20];

// Cached once per session; resolves to null when the assets or tables are missing.
let dataPromise = null;

const idOf = (v) => (v === null || v === undefined ? INVISIBLE : Number(v));

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Image absente : ${url}`));
    img.src = url;
  });
}

async function loadAssets() {
  const base = import.meta.env.BASE_URL;
  const [json, img] = await Promise.all([
    fetch(`${base}map/provinces.json`).then((r) => {
      if (!r.ok) throw new Error(`provinces.json : HTTP ${r.status}`);
      return r.json();
    }),
    loadImage(`${base}map/provinces.png`),
  ]);
  const W = Number(json.width) || img.naturalWidth;
  const H = Number(json.height) || img.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, W, H);
  const px = ctx.getImageData(0, 0, W, H).data;
  const ids = new Uint16Array(W * H);
  for (let i = 0, k = 0; i < ids.length; i++, k += 4) {
    ids[i] = px[k] | (px[k + 1] << 8);
  }
  return { json, W, H, ids };
}

async function loadTables() {
  const [provinceRows, titleRows] = await Promise.all([
    query('SELECT id, barony_id FROM provinces'),
    query('SELECT id, tier, de_jure.id AS de_jure, de_facto.id AS de_facto FROM titles'),
  ]);
  return { provinceRows, titleRows };
}

function buildData({ json, W, H, ids }, { provinceRows, titleRows }) {
  const titles = new Map();
  for (const r of titleRows) {
    titles.set(Number(r.id), {
      tier: r.tier ?? '',
      deJure: idOf(r.de_jure),
      deFacto: idOf(r.de_facto),
    });
  }
  const baronyOf = new Map();
  for (const r of provinceRows) baronyOf.set(Number(r.id), idOf(r.barony_id));

  const cls = new Uint8Array(N); // WATER unless land or impassable
  const county = new Int32Array(N).fill(INVISIBLE);
  const barony = new Int32Array(N).fill(INVISIBLE);
  const provIds = [];
  for (const [key, p] of Object.entries(json.provinces)) {
    const id = Number(key);
    if (!(id > 0 && id < N)) continue;
    provIds.push(id);
    if (p.kind === 'land') cls[id] = LAND;
    else if (p.kind === 'impassable') cls[id] = IMPASSABLE;
    const b = baronyOf.get(id) ?? INVISIBLE;
    barony[id] = b;
    const c = titles.get(b)?.deJure ?? INVISIBLE;
    if (c >= 0 && titles.has(c)) county[id] = c;
  }
  // Province centroids, computed on first use by realmMap().
  return { W, H, ids, cls, county, barony, provIds, titles, centroids: null };
}

async function load() {
  try {
    const [assets, tables] = await Promise.all([loadAssets(), loadTables()]);
    return buildData(assets, tables);
  } catch (err) {
    console.warn('Données de carte de localisation indisponibles :', err?.message ?? err);
    return null;
  }
}

function loadData() {
  if (!dataPromise) dataPromise = load();
  return dataPromise;
}

// Whether the chain from `start` through `key` ('deFacto' or 'deJure') reaches `target`.
function chainReaches(titles, start, key, target) {
  let cur = start;
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    const t = titles.get(cur);
    if (!t) return false;
    const next = t[key];
    if (next < 0) return false;
    if (next === target) return true;
    cur = next;
  }
  return false;
}

// Land provinces whose county's chain through `key` ('deFacto' or 'deJure') reaches the title. Null when none.
function markChain(data, titleId, key) {
  const { provIds, cls, county, titles } = data;
  const hl = new Uint8Array(N);
  const cache = new Map();
  let n = 0;
  for (const id of provIds) {
    if (cls[id] === WATER) continue;
    const c = county[id];
    if (c < 0) continue;
    let v = cache.get(c);
    if (v === undefined) {
      v = chainReaches(titles, c, key, titleId);
      cache.set(c, v);
    }
    if (!v) continue;
    hl[id] = 1;
    n++;
  }
  return n ? hl : null;
}

// Provinces to highlight for a title. `controlled` is false when the de jure fallback was used.
function highlight(data, titleId) {
  const t = data.titles.get(titleId);
  if (!t) return null;
  const { provIds, cls, county, barony } = data;

  if (t.tier === 'County' || t.tier === 'Barony') {
    const owner = t.tier === 'County' ? county : barony;
    const hl = new Uint8Array(N);
    let n = 0;
    for (const id of provIds) {
      if (cls[id] === WATER || owner[id] !== titleId) continue;
      hl[id] = 1;
      n++;
    }
    return n ? { hl, controlled: true } : null;
  }

  // Higher titles: the counties under it in the de facto chain, else in the de jure chain.
  const facto = markChain(data, titleId, 'deFacto');
  if (facto) return { hl: facto, controlled: true };
  const jure = markChain(data, titleId, 'deJure');
  if (jure) return { hl: jure, controlled: false };
  return null;
}

// 0: no border; 1: border between two counties; 2: border between two colour groups (a highlighted county on one side only).
// `soft` marks the palette groups of province fills (heatmaps): between two of them the border stays a county border.
function edgeKind(county, grp, a, b, soft) {
  const cb = county[b];
  if (cb < 0 || cb === county[a]) return 0;
  if (grp[a] === grp[b]) return 1;
  return soft && soft.has(grp[a]) && soft.has(grp[b]) ? 1 : 2;
}

// Source rectangle in raster pixels: the box padded on each side, at least MIN_W x MIN_H, 4:3, inside the raster.
function cropRect(x0, y0, x1, y1, W, H) {
  let w = Math.max((x1 - x0) * (1 + 2 * PAD), MIN_W);
  let h = Math.max((y1 - y0) * (1 + 2 * PAD), MIN_H);
  if (w / h < 4 / 3) w = (h * 4) / 3;
  else h = (w * 3) / 4;
  if (w > W || h > H) {
    const s = Math.min(W / w, H / h);
    w *= s;
    h *= s;
  }
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const x = Math.min(W - w, Math.max(0, cx - w / 2));
  const y = Math.min(H - h, Math.max(0, cy - h / 2));
  return { x, y, w, h };
}

// Palette of the locator: group 0 is not coloured, group 1 is the highlight.
const LOCATOR_PALETTE = [null, COL_HIGHLIGHT];

// Bounding box of the provinces whose group is set in `grp`, extended by the raster `points` ({ x, y }, 1 px each).
// Returns { x0, y0, x1, y1 } with x1 and y1 exclusive, or null when nothing is set.
function regionBounds(data, grp, points) {
  const { W, H, ids } = data;
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      if (!grp[ids[row + x]]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  for (const p of points) {
    const px = Math.floor(p.x);
    const py = Math.floor(p.y);
    if (px < x0) x0 = px;
    if (px > x1) x1 = px;
    if (py < y0) y0 = py;
    if (py > y1) y1 = py;
  }
  if (x1 < 0) return null;
  return { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

// Samples the raster inside `rect` into an outW x outH image. A province with a group takes palette[group];
// the others get the land, impassable or water colour. Borders as in edgeKind().
function renderCrop(data, grp, palette, rect, outW, outH) {
  const { W, H, ids, cls, county } = data;
  const scaleX = rect.w / outW;
  const scaleY = rect.h / outH;

  // Nearest-neighbour sampling of the province ids.
  const sid = new Uint16Array(outW * outH);
  for (let oy = 0; oy < outH; oy++) {
    const sy = Math.min(H - 1, Math.floor(rect.y + (oy + 0.5) * scaleY));
    for (let ox = 0; ox < outW; ox++) {
      const sx = Math.min(W - 1, Math.floor(rect.x + (ox + 0.5) * scaleX));
      sid[oy * outW + ox] = ids[sy * W + sx];
    }
  }

  const countyEdges = scaleX < 3;
  const image = new ImageData(outW, outH);
  const out = image.data;
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const i = y * outW + x;
      const id = sid[i];
      const k = i * 4;
      let rgb;
      const fill = palette[grp[id]];
      if (fill) rgb = fill;
      else if (cls[id] === LAND) rgb = COL_LAND;
      else if (cls[id] === IMPASSABLE) rgb = COL_IMPASSABLE;
      else rgb = COL_WATER;

      let edge = 0;
      if (cls[id] !== WATER && county[id] >= 0) {
        if (x + 1 < outW) edge = Math.max(edge, edgeKind(county, grp, id, sid[i + 1], palette.soft));
        if (y + 1 < outH) edge = Math.max(edge, edgeKind(county, grp, id, sid[i + outW], palette.soft));
      }
      // County outlines only when zoomed in enough; otherwise they turn the map into noise.
      if (edge === 1 && countyEdges) rgb = COL_EDGE;
      else if (edge === 2) rgb = COL_EDGE_HIGHLIGHT;

      out[k] = rgb[0];
      out[k + 1] = rgb[1];
      out[k + 2] = rgb[2];
      out[k + 3] = 255;
    }
  }
  return image;
}

// Returns the initial view of the locator { grp, rect, outW, outH, controlled }, or null when nothing is highlighted.
function draw(data, titleId, width) {
  const sel = highlight(data, titleId);
  if (!sel) return null;
  const { hl, controlled } = sel;
  const box = regionBounds(data, hl, []);
  if (!box) return null;

  const rect = cropRect(box.x0, box.y0, box.x1, box.y1, data.W, data.H);
  const outW = Math.max(1, Math.round(width));
  const outH = Math.round((outW * 3) / 4);
  return { grp: hl, rect, outW, outH, controlled };
}

// The figure is returned at once and filled when the data is ready.
// On failure or an empty selection, its infobox row (or the figure) is removed.
function dropFigure(figure, reason) {
  console.warn('Carte de localisation omise :', reason);
  const row = figure.closest('tr');
  (row ?? figure).remove();
}

export function locatorMap(titleId, opts) {
  if (titleId === null || titleId === undefined) return null;
  const id = Number(titleId);
  if (!Number.isFinite(id)) return null;
  const width = opts?.width ?? DEFAULT_WIDTH;

  const canvas = h('canvas', null);
  const wrap = h('div', { class: 'locator-map' }, canvas);
  const caption = h('figcaption', null);
  const figure = h('figure', { class: 'locator' }, wrap, caption);

  loadData()
    .then((data) => {
      const view = data ? draw(data, id, width) : null;
      if (!view) {
        dropFigure(figure, `aucun territoire pour ${id}`);
        return;
      }
      makeInteractive(canvas, wrap, {
        data,
        grp: view.grp,
        palette: LOCATOR_PALETTE,
        rect: view.rect,
        outW: view.outW,
        outH: view.outH,
        points: [],
        expandable: true,
      });
      caption.textContent = view.controlled ? t('caption.controlled') : t('caption.jure');
    })
    .catch((err) => dropFigure(figure, err?.message ?? err));

  return figure;
}

// '#rrggbb' to [r, g, b], null when malformed.
function parseHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Palette index per province for realmMap: `counties` in the highlight colour, `extra` (county id to '#rrggbb')
// in their own colour. A county listed in both keeps the highlight. `provinces` ([province id, '#rrggbb'] pairs or
// a Map) colours single provinces and overrides the county fills; water and out-of-range ids are ignored.
function countyGroups(data, counties, extra, provinces) {
  const palette = [null, COL_HIGHLIGHT];
  const index = new Map(); // county id to palette index
  const paletteOf = new Map(); // hex to palette index
  for (const c of counties ?? []) index.set(Number(c), 1);
  for (const [c, hex] of extra ?? []) {
    const county = Number(c);
    if (index.has(county)) continue;
    const rgb = parseHex(hex);
    if (!rgb) continue;
    if (!paletteOf.has(hex)) {
      palette.push(rgb);
      paletteOf.set(hex, palette.length - 1);
    }
    index.set(county, paletteOf.get(hex));
  }
  const grp = new Uint16Array(N);
  for (const id of data.provIds) {
    if (data.cls[id] === WATER) continue;
    const k = index.get(data.county[id]);
    if (k) grp[id] = k;
  }
  const soft = new Set();
  for (const [p, hex] of provinces ?? []) {
    const id = Number(p);
    const rgb = parseHex(hex);
    if (!(id > 0 && id < N) || data.cls[id] === WATER || !rgb) continue;
    if (!paletteOf.has(hex)) {
      palette.push(rgb);
      paletteOf.set(hex, palette.length - 1);
    }
    grp[id] = paletteOf.get(hex);
    soft.add(grp[id]);
  }
  // Read by renderCrop through edgeKind: no dark border between two province fills.
  palette.soft = soft;
  return { grp, palette };
}

// Mean pixel position of a province, from the raster. All centroids are computed in one pass, on first use.
function provinceCentroid(data, province) {
  if (!data.centroids) {
    const { W, H, ids } = data;
    const sx = new Float64Array(N);
    const sy = new Float64Array(N);
    const n = new Uint32Array(N);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const id = ids[y * W + x];
        sx[id] += x;
        sy[id] += y;
        n[id]++;
      }
    }
    data.centroids = { sx, sy, n };
  }
  const { sx, sy, n } = data.centroids;
  const id = Number(province);
  if (!(id > 0 && id < N) || n[id] === 0) return null;
  return { x: sx[id] / n[id] + 0.5, y: sy[id] / n[id] + 0.5 };
}

const POINT_RADIUS = 3.5;

// Palette groups, placed points and bounding box (null when nothing is to be drawn) of a realm map.
function prepareRealm(data, { counties, extra, points, provinces }) {
  const { grp, palette } = countyGroups(data, counties, extra, provinces);
  const placed = [];
  for (const p of points ?? []) {
    const c = provinceCentroid(data, p.province);
    if (c) placed.push({ x: c.x, y: c.y, color: p.color, title: p.title ?? '' });
  }
  const box = regionBounds(data, grp, placed);
  return { grp, palette, placed, box };
}

// Figure of a prepared realm map, showing the source rectangle `rect`.
function realmFigure(data, prepared, rect, { outW, outH, caption, sync }) {
  const canvas = h('canvas', { style: 'display:block;max-width:100%;height:auto' });
  const wrap = h('div', { class: 'locator-map' }, canvas);
  makeInteractive(canvas, wrap, {
    data,
    grp: prepared.grp,
    palette: prepared.palette,
    rect,
    outW,
    outH,
    points: prepared.placed,
    expandable: true,
    sync,
  });
  return h('figure', { class: 'locator' }, wrap, caption ? h('figcaption', null, caption) : null);
}

// Locator map of several counties (`counties`, highlighted in red) and of other counties (`extra`, county id to
// '#rrggbb'), with optional points ({ province, color, title }) drawn at the centroid of a province, each with a
// hover tooltip. `provinces` fills individual provinces: a Map or an array of [provinceId, '#rrggbb'] pairs; the
// fill covers the province area (water ignored) and overrides the county colours.
// Resolves to a <figure class="locator">, or to null when the assets or tables are missing or
// nothing is to be drawn (the caller skips the map).
export async function realmMap({ counties, extra, points, provinces, width, caption } = {}) {
  const data = await loadData();
  if (!data) return null;
  const prepared = prepareRealm(data, { counties, extra, points, provinces });
  if (!prepared.box) return null;

  const { x0, y0, x1, y1 } = prepared.box;
  const rect = cropRect(x0, y0, x1, y1, data.W, data.H);
  const outW = Math.max(1, Math.round(width ?? DEFAULT_WIDTH));
  const outH = Math.round((outW * 3) / 4);
  return realmFigure(data, prepared, rect, { outW, outH, caption });
}

// Realm maps of several specs ({ counties, extra, points, provinces, caption }) sharing one crop (the union of
// their boxes), so they have the same framing. Their views are synchronised through a common `sync` group.
// Resolves to an array with a figure, or null for a spec with nothing to draw, per spec.
export async function linkedRealmMaps(specs, { width } = {}) {
  const data = await loadData();
  if (!data) return specs.map(() => null);
  const prepared = specs.map((spec) => prepareRealm(data, spec));
  const boxes = prepared.map((p) => p.box).filter(Boolean);
  if (boxes.length === 0) return specs.map(() => null);

  const union = {
    x0: Math.min(...boxes.map((b) => b.x0)),
    y0: Math.min(...boxes.map((b) => b.y0)),
    x1: Math.max(...boxes.map((b) => b.x1)),
    y1: Math.max(...boxes.map((b) => b.y1)),
  };
  const rect = cropRect(union.x0, union.y0, union.x1, union.y1, data.W, data.H);
  const outW = Math.max(1, Math.round(width ?? DEFAULT_WIDTH));
  const outH = Math.round((outW * 3) / 4);
  const sync = { members: [] };
  return prepared.map((p, i) =>
    p.box ? realmFigure(data, p, rect, { outW, outH, caption: specs[i].caption, sync }) : null,
  );
}

// Fill colour of each title tier on the titles map.
export const TITLE_TIER_COLORS = {
  Barony: '#7a1020',
  County: '#c12838',
  Duchy: '#e0707a',
  Kingdom: '#efa9ae',
  Empire: '#f6d3d5',
};
// Most local first: where titles overlap, the earlier tier is drawn.
const TITLE_TIER_ORDER = ['Barony', 'County', 'Duchy', 'Kingdom', 'Empire'];

// Map of the territories of several titles held by one character, one colour per rank (the most local rank wins
// where they overlap). `titles` is [{ id, tier }]; `deJure` forces the de jure chain for titles above county
// (used for dead characters, whose de facto realm today is not theirs). Resolves to { figure, tiers } where
// tiers lists the ranks actually drawn (most local first), or to null when nothing can be drawn.
export async function titlesMap(titles, { width, deJure = false } = {}) {
  const data = await loadData();
  if (!data) return null;

  // Palette index 0 is uncoloured; tier i of TITLE_TIER_ORDER is index i + 1.
  const palette = [null, ...TITLE_TIER_ORDER.map((tier) => parseHex(TITLE_TIER_COLORS[tier]))];
  const index = new Map(TITLE_TIER_ORDER.map((tier, i) => [tier, i + 1]));
  const drawn = new Set();
  const grp = new Uint16Array(N);

  // Least local tier first, so that the more local tiers overwrite.
  const ordered = (titles ?? [])
    .filter((t) => index.has(t?.tier))
    .sort((a, b) => index.get(b.tier) - index.get(a.tier));
  for (const { id, tier } of ordered) {
    const titleId = Number(id);
    const hl =
      deJure && tier !== 'County' && tier !== 'Barony'
        ? markChain(data, titleId, 'deJure')
        : highlight(data, titleId)?.hl ?? null;
    if (!hl) continue;
    const k = index.get(tier);
    for (const province of data.provIds) {
      if (hl[province]) grp[province] = k;
    }
    drawn.add(tier);
  }
  if (!drawn.size) return null;

  const box = regionBounds(data, grp, []);
  if (!box) return null;
  const rect = cropRect(box.x0, box.y0, box.x1, box.y1, data.W, data.H);
  const outW = Math.max(1, Math.round(width ?? DEFAULT_WIDTH));
  const outH = Math.round((outW * 3) / 4);
  const figure = realmFigure(data, { grp, palette, placed: [] }, rect, { outW, outH, caption: null });
  return { figure, tiers: TITLE_TIER_ORDER.filter((tier) => drawn.has(tier)) };
}

// Interactive maps: zoom (buttons, double-click, Ctrl + wheel), pan (drag), and an enlarged view in a modal.
const ZOOM_STEP = 1.5;
const DBLCLICK_ZOOM = 2;
const HINT_MS = 1200;
// Modal panel, as shares of the viewport, and its padding and header height in CSS pixels.
const MODAL_WIDTH = 0.9;
const MODAL_HEIGHT = 0.85;
const MODAL_PAD = 12;
const MODAL_HEAD = 32;
// Device pixel ratio cap for the modal canvas, to keep redraws cheap.
const MAX_DPR = 2;

const clamp01 = (v) => Math.min(1, Math.max(0, v));

// Raster-width limits for a view of the given aspect: the whole raster at most, and each raster pixel
// drawn at least 3 canvas pixels wide (no giant pixels).
function widthLimits(data, outW, aspect) {
  const maxW = Math.min(data.W, data.H * aspect);
  return { minW: Math.min(outW / 3, maxW), maxW };
}

// Makes `canvas` (a child of `wrap`) pannable and zoomable, and renders the view `rect` of the raster.
// opts: { data, grp, palette, rect, outW, outH, points, wheelZoom, expandable }.
// `points` are { x, y, color, title } in raster coordinates; their hit areas are rebuilt on each render.
// `wheelZoom`: a plain wheel zooms (modal); otherwise only Ctrl or Meta + wheel does, with a hint.
// `expandable`: adds the button opening the modal. The canvas keeps the outW x outH pixel size.
// `sync`: `{ members }` shared by the maps of a linked group (see linkedRealmMaps), or null. Zoom, pan and the
// initial view are copied to the other members; all members must have the same outW x outH.
function makeInteractive(canvas, wrap, opts) {
  const {
    data,
    grp,
    palette,
    rect,
    outW,
    outH,
    points = [],
    wheelZoom = false,
    expandable = false,
    sync = null,
  } = opts;
  const aspect = outW / outH;
  const { minW, maxW } = widthLimits(data, outW, aspect);
  const initial = { ...rect };
  let view = { ...rect };
  let frame = 0;
  let marks = [];
  let drag = null;
  let hintTimer = 0;

  // Linked maps: this one can be told another view, which it shows without passing it on.
  const member = {
    setView(v) {
      view = { ...v };
      schedule();
    },
  };
  if (sync) sync.members.push(member);

  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');

  // Keeps the view inside the raster, at the fixed aspect.
  function clampView(v) {
    v.w = Math.min(maxW, Math.max(minW, v.w));
    v.h = v.w / aspect;
    v.x = Math.min(data.W - v.w, Math.max(0, v.x));
    v.y = Math.min(data.H - v.h, Math.max(0, v.y));
  }

  // Renders the view, then the points inside it.
  function paint() {
    frame = 0;
    ctx.putImageData(renderCrop(data, grp, palette, view, outW, outH), 0, 0);
    const scaleX = view.w / outW;
    const scaleY = view.h / outH;
    for (const m of marks) m.remove();
    marks = [];
    for (const p of points) {
      const ox = (p.x - view.x) / scaleX;
      const oy = (p.y - view.y) / scaleY;
      if (ox < 0 || oy < 0 || ox >= outW || oy >= outH) continue;
      ctx.beginPath();
      ctx.arc(ox, oy, POINT_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      // Invisible hit area over the point: the native title attribute gives the tooltip.
      const mark = h('span', {
        class: 'locator-point',
        title: p.title,
        style: `position:absolute;left:${(ox / outW) * 100}%;top:${(oy / outH) * 100}%;width:9px;height:9px;margin:-4.5px 0 0 -4.5px;`,
      });
      wrap.append(mark);
      marks.push(mark);
    }
  }

  // At most one repaint per animation frame.
  function schedule() {
    if (!frame) frame = requestAnimationFrame(paint);
  }

  // Passes the view the user just set on to the other maps of the group.
  function changed() {
    if (!sync) return;
    for (const m of sync.members) {
      if (m !== member) m.setView(view);
    }
  }

  // Displayed size of the canvas in CSS pixels (the canvas size when it is not laid out).
  function cssSize() {
    return { w: canvas.clientWidth || outW, h: canvas.clientHeight || outH };
  }

  // Pointer position over the canvas, as fractions of its displayed size.
  function fractionOf(e) {
    const r = canvas.getBoundingClientRect();
    const size = cssSize();
    return {
      fx: clamp01((e.clientX - r.left - canvas.clientLeft) / size.w),
      fy: clamp01((e.clientY - r.top - canvas.clientTop) / size.h),
    };
  }

  // Zooms by `factor` (above 1 zooms in), keeping the raster point under (fx, fy) in place.
  function zoomAt(fx, fy, factor) {
    const rx = view.x + fx * view.w;
    const ry = view.y + fy * view.h;
    const w = Math.min(maxW, Math.max(minW, view.w / factor));
    const nh = w / aspect;
    view = { x: rx - fx * w, y: ry - fy * nh, w, h: nh };
    clampView(view);
    schedule();
    changed();
  }

  function showHint() {
    hint.classList.add('is-visible');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => hint.classList.remove('is-visible'), HINT_MS);
  }

  // Drag to pan. A press without a move changes nothing.
  wrap.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.locator-controls')) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, view: { ...view } };
    wrap.setPointerCapture(e.pointerId);
    wrap.classList.add('is-dragging');
  });
  wrap.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const size = cssSize();
    view = { ...drag.view };
    view.x -= ((e.clientX - drag.x) * drag.view.w) / size.w;
    view.y -= ((e.clientY - drag.y) * drag.view.h) / size.h;
    clampView(view);
    schedule();
    changed();
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    if (wrap.hasPointerCapture(e.pointerId)) wrap.releasePointerCapture(e.pointerId);
    wrap.classList.remove('is-dragging');
  };
  wrap.addEventListener('pointerup', endDrag);
  wrap.addEventListener('pointercancel', endDrag);

  // Wheel: zooms around the pointer with Ctrl or Meta held. Without it, the page scrolls and a hint shows.
  wrap.addEventListener(
    'wheel',
    (e) => {
      if (e.deltaY === 0 || e.target.closest('.locator-controls')) return;
      if (!wheelZoom && !(e.ctrlKey || e.metaKey)) {
        showHint();
        return;
      }
      e.preventDefault();
      const { fx, fy } = fractionOf(e);
      zoomAt(fx, fy, e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
    },
    { passive: false },
  );

  wrap.addEventListener('dblclick', (e) => {
    if (e.target.closest('.locator-controls')) return;
    const { fx, fy } = fractionOf(e);
    zoomAt(fx, fy, DBLCLICK_ZOOM);
  });

  const button = (label, aria, onClick) =>
    h('button', { type: 'button', class: 'locator-btn', 'aria-label': aria, title: aria, onclick: onClick }, label);
  const controls = h(
    'div',
    { class: 'locator-controls' },
    button('+', t('control.zoomIn'), () => zoomAt(0.5, 0.5, ZOOM_STEP)),
    button('−', t('control.zoomOut'), () => zoomAt(0.5, 0.5, 1 / ZOOM_STEP)),
    button('⟲', t('control.reset'), () => {
      view = { ...initial };
      schedule();
      changed();
    }),
    ...(expandable ? [button('⛶', t('control.enlarge'), () => openModal(opts, view))] : []),
  );
  const hint = h('div', { class: 'locator-hint', role: 'status' }, t('hint'));
  wrap.append(controls);
  if (!wheelZoom) wrap.append(hint);

  paint();
}

// Shows the map, at the size of the panel, in a modal around the current view. Escape, "×" or a click
// on the backdrop closes it; the small map is left as it was.
function openModal(opts, view) {
  const { data } = opts;
  const previous = document.activeElement;
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  const availW = window.innerWidth * MODAL_WIDTH - 2 * MODAL_PAD;
  const availH = window.innerHeight * MODAL_HEIGHT - 2 * MODAL_PAD - MODAL_HEAD;
  // The enlarged map fills the whole panel, whatever its aspect.
  const cssW = Math.max(1, Math.floor(availW));
  const cssH = Math.max(1, Math.floor(availH));
  const outW = Math.max(1, Math.round(cssW * dpr));
  const outH = Math.max(1, Math.round(cssH * dpr));

  // Same centre as the small map, at least the same extent, at the modal's aspect.
  const aspect = outW / outH;
  const { maxW } = widthLimits(data, outW, aspect);
  const w = Math.min(maxW, Math.max(view.w, view.h * aspect));
  const nh = w / aspect;
  const cx = view.x + view.w / 2;
  const cy = view.y + view.h / 2;
  const rect = {
    x: Math.min(data.W - w, Math.max(0, cx - w / 2)),
    y: Math.min(data.H - nh, Math.max(0, cy - nh / 2)),
    w,
    h: nh,
  };

  const canvas = h('canvas', { style: `display:block;width:${cssW}px;height:${cssH}px` });
  const wrap = h('div', { class: 'locator-map' }, canvas);
  const closeBtn = h(
    'button',
    { type: 'button', class: 'locator-btn', 'aria-label': t('modal.close'), title: t('modal.close'), onclick: () => close() },
    '×',
  );
  const panel = h(
    'div',
    { class: 'locator-modal-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('modal.label') },
    h('div', { class: 'locator-modal-head' }, closeBtn),
    wrap,
  );
  const overlay = h('div', { class: 'locator-modal' }, panel);

  function close() {
    document.removeEventListener('keydown', onKey);
    overlay.remove();
    if (previous && previous.focus) previous.focus();
  }
  function onKey(e) {
    if (e.key === 'Escape') close();
  }
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);

  makeInteractive(canvas, wrap, { ...opts, rect, outW, outH, wheelZoom: true, expandable: false, sync: null });
  closeBtn.focus();
}
