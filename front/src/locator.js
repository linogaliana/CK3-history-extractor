import { query } from './db.js';
import { h } from './ui.js';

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
  return { W, H, ids, cls, county, barony, provIds, titles };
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

// Provinces to highlight for a title. `controlled` is false when the de jure fallback was used.
function highlight(data, titleId) {
  const t = data.titles.get(titleId);
  if (!t) return null;
  const { provIds, cls, county, barony, titles } = data;
  const hl = new Uint8Array(N);
  const mark = (pred) => {
    let n = 0;
    for (const id of provIds) {
      if (cls[id] === WATER || !pred(id)) continue;
      hl[id] = 1;
      n++;
    }
    return n;
  };

  if (t.tier === 'County') return mark((id) => county[id] === titleId) ? { hl, controlled: true } : null;
  if (t.tier === 'Barony') return mark((id) => barony[id] === titleId) ? { hl, controlled: true } : null;

  // Higher titles: the counties under it in the de facto chain, else in the de jure chain.
  const matcher = (key) => {
    const cache = new Map();
    return (id) => {
      const c = county[id];
      if (c < 0) return false;
      let v = cache.get(c);
      if (v === undefined) {
        v = chainReaches(titles, c, key, titleId);
        cache.set(c, v);
      }
      return v;
    };
  };
  if (mark(matcher('deFacto'))) return { hl, controlled: true };
  hl.fill(0);
  if (mark(matcher('deJure'))) return { hl, controlled: false };
  return null;
}

// 0: no border; 1: border between two counties; 2: border with a highlighted county on one side only.
function edgeKind(county, hl, a, b) {
  const cb = county[b];
  if (cb < 0 || cb === county[a]) return 0;
  return hl[a] !== hl[b] ? 2 : 1;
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

// Returns { image, controlled } with the pixels of the locator, or null when nothing is highlighted.
function draw(data, titleId, width) {
  const sel = highlight(data, titleId);
  if (!sel) return null;
  const { hl, controlled } = sel;
  const { W, H, ids, cls, county } = data;

  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      if (!hl[ids[row + x]]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;

  const rect = cropRect(x0, y0, x1 + 1, y1 + 1, W, H);
  const outW = Math.max(1, Math.round(width));
  const outH = Math.round((outW * 3) / 4);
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
      if (hl[id]) rgb = COL_HIGHLIGHT;
      else if (cls[id] === LAND) rgb = COL_LAND;
      else if (cls[id] === IMPASSABLE) rgb = COL_IMPASSABLE;
      else rgb = COL_WATER;

      let edge = 0;
      if (cls[id] !== WATER && county[id] >= 0) {
        if (x + 1 < outW) edge = Math.max(edge, edgeKind(county, hl, id, sid[i + 1]));
        if (y + 1 < outH) edge = Math.max(edge, edgeKind(county, hl, id, sid[i + outW]));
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
  return { image, controlled };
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
  const caption = h('figcaption', null);
  const figure = h('figure', { class: 'locator' }, canvas, caption);

  loadData()
    .then((data) => {
      const result = data ? draw(data, id, width) : null;
      if (!result) {
        dropFigure(figure, `aucun territoire pour ${id}`);
        return;
      }
      canvas.width = result.image.width;
      canvas.height = result.image.height;
      canvas.getContext('2d').putImageData(result.image, 0, 0);
      caption.textContent = result.controlled ? 'Territoire contrôlé' : 'Territoire de jure';
    })
    .catch((err) => dropFigure(figure, err?.message ?? err));

  return figure;
}
