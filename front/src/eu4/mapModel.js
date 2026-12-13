// Shared model of the EU4 province map: raster and province metadata, owner history and colours.
// Used by the political map page (views/map.js) and by the territory maps of the country pages.

import { query } from '../core/db.js';
import { makeT } from '../core/i18n.js';

const t = makeT({
  fr: {
    imageMissing: 'Image absente : {url}',
  },
  en: {
    imageMissing: 'Image missing: {url}',
  },
});

// Province ids fit in 16 bits.
export const N = 65536;
export const LAND_NO_OWNER = [0xd6, 0xd6, 0xd6];
export const WATER = [0x8f, 0xb8, 0xd8];
const DATE_RE = /^(-?\d+)\.(\d+)\.(\d+)$/;

export function parseHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// "Y.M.D" -> Y*10000 + M*100 + D, so that keys sort by date. A null date (initial owner) is -Infinity; NaN if malformed.
export function dateKey(s) {
  if (s === null || s === undefined || s === '') return -Infinity;
  const m = DATE_RE.exec(String(s).trim());
  if (!m) return NaN;
  return Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]);
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(t('imageMissing', { url })));
    img.src = url;
  });
}

// Province raster (ids decoded from R + 256 G) and the province kinds and centroids.
async function loadAssetsOnce() {
  const base = import.meta.env.BASE_URL;
  const [json, img] = await Promise.all([
    fetch(`${base}eu4map/provinces.json`).then((r) => {
      if (!r.ok) throw new Error(`provinces.json : HTTP ${r.status}`);
      return r.json();
    }),
    loadImage(`${base}eu4map/provinces.png`),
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
  const provinces = new Map();
  for (const [key, p] of Object.entries(json.provinces ?? {})) {
    const id = Number(key);
    if (!(id > 0 && id < N) || !p) continue;
    if (p.kind === 'land' || p.kind === 'sea' || p.kind === 'lake') provinces.set(id, p);
  }
  return { W, H, ids, provinces };
}

// Decoding the raster is expensive: the result is kept for the page session. A failure is not kept, so a retry can succeed.
let assetsPromise = null;

export function loadAssets() {
  if (!assetsPromise) {
    assetsPromise = loadAssetsOnce().catch((error) => {
      assetsPromise = null;
      throw error;
    });
  }
  return assetsPromise;
}

// Per province: [{ key, owner }] sorted by date, the initial owner first.
export function buildHistory(rows) {
  const history = new Map();
  for (const r of rows) {
    const id = Number(r.province_id);
    const key = dateKey(r.date);
    if (!(id > 0 && id < N) || Number.isNaN(key)) continue;
    let list = history.get(id);
    if (!list) {
      list = [];
      history.set(id, list);
    }
    list.push({ key, owner: r.owner ? String(r.owner) : null });
  }
  for (const list of history.values()) {
    list.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }
  return history;
}

// Owner changes of every province, loaded once per page session (see buildHistory).
let historyPromise = null;

export function loadOwnerHistory() {
  if (!historyPromise) {
    historyPromise = query('SELECT province_id, date, owner FROM eu4_province_owners')
      .then((rows) => buildHistory(rows))
      .catch((error) => {
        historyPromise = null;
        throw error;
      });
  }
  return historyPromise;
}

// Owner of a province: the last change dated on or before `limit`, or null.
export function ownerAt(list, limit) {
  if (!list) return null;
  let owner = null;
  for (const entry of list) {
    if (entry.key > limit) break;
    owner = entry.owner;
  }
  return owner;
}

// Owner tag per land province at the given year: the changes up to 31 December of that year count.
// model needs landIds (land province ids) and history (see buildHistory).
export function ownersAt(model, year) {
  const limit = year * 10000 + 1231;
  const owners = new Map();
  for (const id of model.landIds) {
    const owner = ownerAt(model.history.get(id), limit);
    if (owner) owners.set(id, owner);
  }
  return owners;
}
