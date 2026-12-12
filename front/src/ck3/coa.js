import { query, sqlId } from '../core/db.js';
import { h } from '../core/ui.js';

// Working resolution of the textures (the pattern grid is WORK x WORK too).
const WORK = 256;
// Nesting limit for sub coats.
const MAX_DEPTH = 3;
const GREY = [128 / 255, 128 / 255, 128 / 255];
const OUTLINE = '#a2a9b1';

// Module-level caches: named colors (one query for the whole session) and textures per URL.
let colorsPromise = null;
const textureCache = new Map();

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const overlay = (base, s) => (base < 0.5 ? 2 * base * s : 1 - 2 * (1 - base) * (1 - s));

function stripDds(name) {
  return String(name ?? '').replace(/\.dds$/i, '');
}

// The save gives an object for a key that appears once and an array when it repeats.
function toList(v) {
  if (v === null || v === undefined) return [];
  return (Array.isArray(v) ? v : [v]).filter((x) => x && typeof x === 'object');
}

// "#rrggbb" -> [r, g, b] in 0..1, or null.
function parseHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function loadColors() {
  if (!colorsPromise) {
    colorsPromise = query('SELECT name, hex FROM colors')
      .then((rows) => {
        const map = new Map();
        for (const row of rows) {
          const rgb = parseHex(row.hex);
          if (rgb) map.set(String(row.name), rgb);
        }
        return map;
      })
      .catch((err) => {
        console.warn('Couleurs des blasons indisponibles :', err?.message ?? err);
        return new Map();
      });
  }
  return colorsPromise;
}

// Colour value of a layer: a named colour, or ["r", "g", "b"] (0..255). Null when absent.
function colorOf(value, colors) {
  if (value === null || value === undefined || value === '') return null;
  if (Array.isArray(value)) {
    const c = value.slice(0, 3).map((x) => parseFloat(x));
    if (c.length === 3 && c.every(Number.isFinite)) return c.map((x) => clamp01(x / 255));
    return GREY;
  }
  return colors.get(String(value)) ?? GREY;
}

function readPixels(img) {
  const canvas = document.createElement('canvas');
  canvas.width = WORK;
  canvas.height = WORK;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, WORK, WORK);
  return ctx.getImageData(0, 0, WORK, WORK).data;
}

// key is "patterns/<name>" or "emblems/<name>"; resolves to RGBA bytes, or null when the texture is missing.
function loadTexture(key) {
  const url = `${import.meta.env.BASE_URL}coa/${key.split('/').map(encodeURIComponent).join('/')}.png`;
  if (!textureCache.has(url)) {
    textureCache.set(
      url,
      new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          try {
            resolve(readPixels(img));
          } catch (err) {
            console.warn('Texture de blason illisible :', url, err?.message ?? err);
            resolve(null);
          }
        };
        img.onerror = () => {
          console.warn('Texture de blason absente :', url);
          resolve(null);
        };
        img.src = url;
      }),
    );
  }
  return textureCache.get(url);
}

function collectTextureKeys(coa, keys = new Set(), depth = 0) {
  if (coa.pattern) keys.add(`patterns/${stripDds(coa.pattern)}`);
  for (const layer of toList(coa.colored_emblem)) {
    if (layer.texture) keys.add(`emblems/${stripDds(layer.texture)}`);
  }
  if (depth < MAX_DEPTH) {
    for (const sub of toList(coa.sub)) collectTextureKeys(sub, keys, depth + 1);
  }
  return keys;
}

async function loadTextures(coa) {
  const keys = [...collectTextureKeys(coa)];
  const entries = await Promise.all(keys.map(async (key) => [key, await loadTexture(key)]));
  return new Map(entries);
}

function toCanvas(image) {
  const canvas = document.createElement('canvas');
  canvas.width = WORK;
  canvas.height = WORK;
  canvas.getContext('2d').putImageData(image, 0, 0);
  return canvas;
}

// Field pattern: canvas plus the per-texel area weights (color1, color2, color3) used by masks.
function buildPattern(layer, env) {
  const tex = layer.pattern ? env.textures.get(`patterns/${stripDds(layer.pattern)}`) : null;
  if (!tex) return null;
  const c1 = colorOf(layer.color1, env.colors);
  const c2 = colorOf(layer.color2, env.colors);
  const c3 = colorOf(layer.color3, env.colors);
  const image = new ImageData(WORK, WORK);
  const out = image.data;
  const weights = new Float32Array(WORK * WORK * 3);
  for (let i = 0; i < WORK * WORK; i++) {
    const k = 4 * i;
    const g = tex[k + 1] / 255;
    const b = tex[k + 2] / 255;
    let col = c1 ?? c2 ?? c3 ?? GREY;
    if (c2) col = mix(col, c2, g);
    if (c3) col = mix(col, c3, b);
    out[k] = col[0] * 255;
    out[k + 1] = col[1] * 255;
    out[k + 2] = col[2] * 255;
    out[k + 3] = 255;
    weights[3 * i] = Math.max(0, 1 - g - b);
    weights[3 * i + 1] = g;
    weights[3 * i + 2] = b;
  }
  return { canvas: toCanvas(image), weights };
}

// Non-zero entries of mask={ a b c }, or null when there is no usable mask.
function parseMask(v) {
  if (!Array.isArray(v)) return null;
  const mask = v.slice(0, 3).map((x) => parseFloat(x) || 0);
  return mask.some((x) => x !== 0) ? mask : null;
}

// Share of the pattern covered by the listed areas at coat point (x, y), in 0..1.
function maskVisibility(mask, weights, x, y) {
  const gx = Math.floor(x * WORK);
  const gy = Math.floor(y * WORK);
  if (gx < 0 || gy < 0 || gx >= WORK || gy >= WORK) return 0;
  const idx = (gy * WORK + gx) * 3;
  let vis = 0;
  for (let k = 0; k < 3; k++) {
    if (mask[k]) vis = Math.max(vis, weights[idx + k]);
  }
  return vis;
}

function pair(v, fallback) {
  if (!Array.isArray(v)) return fallback;
  const x = parseFloat(v[0]);
  const y = parseFloat(v[1]);
  return [Number.isFinite(x) ? x : fallback[0], Number.isFinite(y) ? y : fallback[1]];
}

function parseInstance(raw) {
  const o = raw ?? {};
  const rotation = parseFloat(o.rotation);
  return {
    position: pair(o.position, [0.5, 0.5]),
    scale: pair(o.scale, [1, 1]),
    rotation: Number.isFinite(rotation) ? rotation : 0,
    offset: pair(o.offset, [0, 0]),
  };
}

// Instances of a layer, or one default instance when there is none.
function instancesOf(layer) {
  const list = toList(layer.instance);
  return list.length ? list.map(parseInstance) : [parseInstance(null)];
}

// Emblem recoloured per texel for one instance, with the mask applied at the destination.
function emblemCanvas(tex, layer, pattern, mask, inst, colors) {
  const c1 = colorOf(layer.color1, colors);
  const c2 = colorOf(layer.color2, colors);
  const c3 = colorOf(layer.color3, colors);
  const base = c1 ?? c2 ?? c3 ?? GREY;
  const [px, py] = inst.position;
  const [sx, sy] = inst.scale;
  const theta = (inst.rotation * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const image = new ImageData(WORK, WORK);
  const out = image.data;
  for (let i = 0; i < WORK * WORK; i++) {
    const k = 4 * i;
    const shape = tex[k + 3] / 255;
    if (shape === 0) continue;
    let alpha = shape;
    if (mask) {
      // Texel centre in emblem space, then the same transform as the canvas drawing.
      const u = ((i % WORK) + 0.5) / WORK;
      const v = (Math.floor(i / WORK) + 0.5) / WORK;
      const lx = (u - 0.5) * sx;
      const ly = (v - 0.5) * sy;
      alpha *= maskVisibility(mask, pattern.weights, px + lx * cos - ly * sin, py + lx * sin + ly * cos);
      if (alpha === 0) continue;
    }
    const r = tex[k] / 255;
    const g = tex[k + 1] / 255;
    const b = tex[k + 2] / 255;
    let col = base;
    if (c2) col = mix(col, c2, g);
    if (c3) col = mix(col, c3, r);
    out[k] = overlay(col[0], b) * 255;
    out[k + 1] = overlay(col[1], b) * 255;
    out[k + 2] = overlay(col[2], b) * 255;
    out[k + 3] = alpha * 255;
  }
  return toCanvas(image);
}

// Draws an emblem image in unit-square coordinates (the caller has scaled the context to the coat size).
function drawInstance(ctx, canvas, inst) {
  const [px, py] = inst.position;
  const [sx, sy] = inst.scale;
  const w = Math.abs(sx);
  const h = Math.abs(sy);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate((inst.rotation * Math.PI) / 180);
  ctx.scale(Math.sign(sx) || 1, Math.sign(sy) || 1);
  ctx.drawImage(canvas, -w / 2, -h / 2, w, h);
  ctx.restore();
}

// Draws a coat in unit-square coordinates. Sub coats recurse into their own sub-rectangle.
function drawCoat(ctx, coa, env, depth) {
  const pattern = buildPattern(coa, env);
  if (pattern) ctx.drawImage(pattern.canvas, 0, 0, 1, 1);

  for (const layer of toList(coa.colored_emblem)) {
    const tex = layer.texture ? env.textures.get(`emblems/${stripDds(layer.texture)}`) : null;
    if (!tex) continue;
    const mask = parseMask(layer.mask);
    if (mask && !pattern) continue;
    for (const inst of instancesOf(layer)) {
      const canvas = emblemCanvas(tex, layer, pattern, mask, inst, env.colors);
      drawInstance(ctx, canvas, inst);
    }
  }

  if (depth < MAX_DEPTH) {
    for (const sub of toList(coa.sub)) {
      for (const inst of instancesOf(sub)) {
        ctx.save();
        ctx.translate(inst.offset[0], inst.offset[1]);
        ctx.scale(inst.scale[0], inst.scale[1]);
        drawCoat(ctx, sub, env, depth + 1);
        ctx.restore();
      }
    }
  }
}

// Heater shield, inset by half a pixel so the 1px outline is not clipped.
function shieldPath(size) {
  const m = 0.5;
  const r = size - 0.5;
  const s = size;
  const p = new Path2D();
  p.moveTo(m, m);
  p.lineTo(r, m);
  p.lineTo(r, 0.55 * s);
  p.bezierCurveTo(r, 0.8 * s, 0.7 * s, 0.93 * s, s / 2, r);
  p.bezierCurveTo(0.3 * s, 0.93 * s, m, 0.8 * s, m, 0.55 * s);
  p.closePath();
  return p;
}

// Batched loader: the keys asked for in the same microtask go to one fetchMany(keys) call, whose
// Map gives the value per key (missing keys resolve to null). Values are cached forever; a failed
// batch is forgotten so that a later request retries it.
function batchedLoader(fetchMany) {
  const cache = new Map();
  let batch = null;
  const flush = (current) => {
    fetchMany([...current.keys()]).then(
      (values) => {
        for (const [key, waiter] of current) waiter.resolve(values.get(key) ?? null);
      },
      (err) => {
        for (const [key, waiter] of current) {
          cache.delete(key);
          waiter.reject(err);
        }
      },
    );
  };
  return (key) => {
    if (!cache.has(key)) {
      cache.set(
        key,
        new Promise((resolve, reject) => {
          if (!batch) {
            const current = new Map();
            batch = current;
            queueMicrotask(() => {
              batch = null;
              flush(current);
            });
          }
          batch.set(key, { resolve, reject });
        }),
      );
    }
    return cache.get(key);
  };
}

// Database id as a canonical string key, or null when it is not a usable id.
function idKey(id) {
  if (id === null || id === undefined || id === '') return null;
  const n = Number(id);
  return Number.isSafeInteger(n) ? String(n) : null;
}

const inList = (keys) => keys.map((k) => sqlId(k)).join(', ');

// Raw coa JSON per coats_of_arms id, one IN query per batch.
const loadCoaRow = batchedLoader(async (keys) => {
  const rows = await query(`SELECT id, coa FROM coats_of_arms WHERE id IN (${inList(keys)})`);
  return new Map(rows.map((row) => [String(row.id), row.coa ?? null]));
});

// Parsed coat of arms of a coats_of_arms id, or null when there is none.
async function coaData(coaId) {
  const key = idKey(coaId);
  if (key === null) return null;
  const raw = await loadCoaRow(key);
  if (!raw) return null;
  const coa = JSON.parse(raw);
  return coa && typeof coa === 'object' ? coa : null;
}

// Coat of arms id (coats_of_arms.id) of a title, a house or a dynasty, by one IN query per batch.
function coaIdLoader(table) {
  return batchedLoader(async (keys) => {
    const rows = await query(`SELECT id, coat_of_arms_id FROM ${table} WHERE id IN (${inList(keys)})`);
    return new Map(rows.map((row) => [String(row.id), row.coat_of_arms_id ?? null]));
  });
}

const loadTitleCoaId = coaIdLoader('titles');
const loadHouseCoaId = coaIdLoader('houses');
const loadDynastyCoaId = coaIdLoader('dynasties');

// A character's arms are those of its house: characters.house is a struct, so its id is read in SQL.
const loadCharacterHouseId = batchedLoader(async (keys) => {
  const rows = await query(`SELECT id, house.id AS house_id FROM characters WHERE id IN (${inList(keys)})`);
  return new Map(rows.map((row) => [String(row.id), row.house_id ?? null]));
});

// Coat of arms id of a (kind, id) pair, or null. Each kind has its own batched loader.
const COA_SOURCES = {
  title: (key) => loadTitleCoaId(key),
  house: (key) => loadHouseCoaId(key),
  dynasty: (key) => loadDynastyCoaId(key),
  character: async (key) => {
    const houseKey = idKey(await loadCharacterHouseId(key));
    return houseKey === null ? null : loadHouseCoaId(houseKey);
  },
};

// Draws the shield of a parsed coat into the canvas (size px square, 1px outline).
async function drawShield(canvas, coa, size) {
  const [colors, textures] = await Promise.all([loadColors(), loadTextures(coa)]);
  const ctx = canvas.getContext('2d');
  const shield = shieldPath(size);
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.clip(shield);
  ctx.scale(size, size);
  drawCoat(ctx, coa, { colors, textures }, 0);
  ctx.restore();
  ctx.lineWidth = 1;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke(shield);
  return true;
}

async function paint(canvas, coaId, size) {
  const coa = await coaData(coaId);
  if (!coa) return false;
  return drawShield(canvas, coa, size);
}

/**
 * Coat of arms of a database id as a DOM node. Returns null for a null id; otherwise the node is
 * returned at once and drawn when its data is loaded. If nothing can be drawn, the node is removed.
 */
export function coatOfArms(coaId, { size = 160 } = {}) {
  if (coaId === null || coaId === undefined || coaId === '') return null;
  const canvas = h('canvas', { class: 'coa', width: size, height: size, 'aria-hidden': 'true' });
  const wrap = h('span', { class: 'coa-wrap' }, canvas);
  const drop = () => {
    const row = wrap.closest('tr');
    (row ?? wrap).remove();
  };
  paint(canvas, coaId, size)
    .then((ok) => {
      if (!ok) drop();
    })
    .catch((err) => {
      console.warn('Blason non affiché :', err?.message ?? err);
      drop();
    });
  return wrap;
}

// Shared observer for the small icons: each one is painted once, when it comes near the viewport.
const startWhenVisible = new WeakMap();
const iconObserver =
  typeof IntersectionObserver === 'function'
    ? new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const start = startWhenVisible.get(entry.target);
            iconObserver.unobserve(entry.target);
            startWhenVisible.delete(entry.target);
            start?.();
          }
        },
        { rootMargin: '200px' },
      )
    : null;

/**
 * Small coat of arms of a (kind, id) pair: kind is 'title', 'house', 'dynasty' or 'character' (a character
 * shows its house's arms). Returns the inline span at once and paints it later. Returns null for a null id
 * or an unknown kind. If nothing can be drawn, the span is removed; the surrounding row is left alone.
 */
export function coaIcon(kind, id, { size = 18 } = {}) {
  const resolve = COA_SOURCES[kind];
  const key = idKey(id);
  if (!resolve || key === null) return null;
  const canvas = h('canvas', {
    width: size,
    height: size,
    style: `width: ${size}px; height: ${size}px`,
    'aria-hidden': 'true',
  });
  const icon = h('span', { class: 'coa-icon' }, canvas);
  const start = () => {
    resolve(key)
      .then((coaId) => coaData(coaId))
      .then((coa) => {
        if (!coa) icon.remove();
        else return drawShield(canvas, coa, size);
      })
      .catch((err) => {
        console.warn('Blason non affiché :', err?.message ?? err);
        icon.remove();
      });
  };
  if (iconObserver) {
    startWhenVisible.set(icon, start);
    iconObserver.observe(icon);
  } else {
    start();
  }
  return icon;
}
