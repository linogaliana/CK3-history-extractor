import './battleMap.css';
import { query } from './db.js';
import { h, ckDate } from './ui.js';
import { makeT, fmtNum } from './i18n.js';

const t = makeT({
  fr: {
    hint: 'Molette : zoom. Glisser : déplacement. Flèches : déplacement, + et − : zoom. Survol : détail. Clic sur un repère : sélectionne la bataille.',
    canvas_label: 'Carte des batailles. Flèches : déplacement ; plus et moins : zoom.',
    zoom_out: 'Zoom arrière',
    zoom_in: 'Zoom avant',
    zoom_group: 'Zoom',
    reset: 'Réinitialiser',
    battle_default: 'Bataille',
    tip_losses: 'Pertes : {losses}',
    tip_winner: 'Vainqueur : {winner}',
    winner_attackers: 'attaquants',
    winner_defenders: 'défenseurs',
    winner_unknown: 'inconnu',
    losses_unknown: 'inconnues',
    unavailable: 'Carte indisponible (lancez {script})',
    legend_attackers: 'Attaquants',
    legend_defenders: 'Défenseurs',
    legend_attacker_win: 'Victoire attaquante',
    legend_defender_win: 'Victoire défensive',
    legend_unknown: 'Issue inconnue',
    legend_size: 'Taille : pertes',
    peace_hint: 'Molette : zoom. Glisser : déplacement. Flèches : déplacement, + et − : zoom.',
    peace_label: 'Carte du traité de paix. Flèches : déplacement ; plus et moins : zoom.',
    peace_line: '{name} : {count}',
    peace_count_one: '1 province',
    peace_count_many: '{count} provinces',
  },
  en: {
    hint: 'Mouse wheel: zoom. Drag: pan. Arrow keys: pan; + and −: zoom. Hover: details. Click a marker: select the battle.',
    canvas_label: 'Battle map. Arrow keys: pan; plus and minus: zoom.',
    zoom_out: 'Zoom out',
    zoom_in: 'Zoom in',
    zoom_group: 'Zoom',
    reset: 'Reset',
    battle_default: 'Battle',
    tip_losses: 'Losses: {losses}',
    tip_winner: 'Winner: {winner}',
    winner_attackers: 'attackers',
    winner_defenders: 'defenders',
    winner_unknown: 'unknown',
    losses_unknown: 'unknown',
    unavailable: 'Map unavailable (run {script})',
    legend_attackers: 'Attackers',
    legend_defenders: 'Defenders',
    legend_attacker_win: 'Attacker victory',
    legend_defender_win: 'Defender victory',
    legend_unknown: 'Unknown outcome',
    legend_size: 'Size: losses',
    peace_hint: 'Mouse wheel: zoom. Drag: pan. Arrow keys: pan; + and −: zoom.',
    peace_label: 'Peace treaty map. Arrow keys: pan; plus and minus: zoom.',
    peace_line: '{name}: {count}',
    peace_count_one: '1 province',
    peace_count_many: '{count} provinces',
  },
});

// Province ids fit in 16 bits.
const N = 65536;
// Per game: folder of the exported raster and json under front/public, and the export script named in the notice.
const GAMES = {
  eu4: { dir: 'eu4map', script: 'tools/eu4/export_map_assets.py' },
  ck3: { dir: 'map', script: 'tools/ck3/export_map_assets.py' },
};
const ATTACKER = '#257de0';
const DEFENDER = '#f47230';
const UNKNOWN = '#72777d';
const LAND = '#e4e6e9';
const WATER = '#f4f6f8';
const BORDER = '#a2a9b1';
const TINT_ALPHA = 0.45;
const MARKER_MIN = 5;
const MARKER_MAX = 18;
const MARKER_DEFAULT = 7;
const MARKER_RING = 2;
const HIT_PAD = 4;
const BADGE_R = 7;
const HEIGHT_RATIO = 0.6;
const HEIGHT_MIN = 200;
const HEIGHT_MAX = 520;
// Map pixels: the bounding box of the battles is at least this wide and high before the margin is added.
const MIN_BOX = 300;
const MARGIN = 0.15;
// Display pixels per map pixel: upper bound of the zoom (the lower bound fits the whole map).
const KMAX = 12;
const ZOOM_STEP = 1.25;
const PAN_STEP = 40;
const DRAG_THRESHOLD = 4;

// ---------- Helpers ----------

function parseHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbOf(hex) {
  return parseHex(hex);
}

// '#rrggbb' (or 'rrggbb') as a CSS colour, null when not a valid colour.
function cssHex(hex) {
  return parseHex(hex) ? `#${String(hex).trim().replace(/^#/, '')}` : null;
}

// Colour `tint` laid over `base` with the given alpha.
function mix(base, tint, alpha) {
  return base.map((c, i) => Math.round(c * (1 - alpha) + tint[i] * alpha));
}

function writeRgb(lut8, id, rgb) {
  const o = id * 4;
  lut8[o] = rgb[0];
  lut8[o + 1] = rgb[1];
  lut8[o + 2] = rgb[2];
  lut8[o + 3] = 255;
}

function numberOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function outcomeOf(battle) {
  return battle.attackerWon === true ? true : battle.attackerWon === false ? false : null;
}

function keySet(iterable) {
  return new Set([...(iterable ?? [])].map((key) => String(key)));
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Image absente : ${url}`));
    img.src = url;
  });
}

// ---------- Assets (loaded once per game) ----------

// Province raster (ids decoded from R + 256 G), and per province its kind and centroid (x, y) in map pixels.
async function loadAssetFiles(game) {
  const base = import.meta.env.BASE_URL;
  const { dir } = GAMES[game];
  const [json, img] = await Promise.all([
    fetch(`${base}${dir}/provinces.json`).then((r) => {
      if (!r.ok) throw new Error(`provinces.json : HTTP ${r.status}`);
      return r.json();
    }),
    loadImage(`${base}${dir}/provinces.png`),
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
    provinces.set(id, { kind: String(p.kind ?? 'land'), x: Number(p.x), y: Number(p.y) });
  }
  return { W, H, ids, provinces };
}

// Cache per game: the files are fetched and decoded once; a failure is not cached so that a retry is possible.
const assetCache = new Map();

function loadAssets(game) {
  if (!assetCache.has(game)) {
    const pending = loadAssetFiles(game).catch((error) => {
      assetCache.delete(game);
      throw error;
    });
    assetCache.set(game, pending);
  }
  return assetCache.get(game);
}

// ---------- Ownership ----------

// Side of each province: 0 none, 1 attackers, 2 defenders.
// EU4: current owner tag from eu4_provinces. CK3: holder of the county of the province's barony (current holder,
// not the holder at a given year), reached through provinces.barony_id and titles.de_jure.
async function sideOfProvinces(game, sets) {
  const sideOf = new Uint8Array(N);
  const sideOfKey = (key) => {
    if (key === null || key === undefined) return 0;
    const k = String(key);
    if (sets.attackers.has(k)) return 1;
    if (sets.defenders.has(k)) return 2;
    return 0;
  };
  try {
    if (game === 'eu4') {
      const rows = await query('SELECT id, owner FROM eu4_provinces');
      for (const r of rows) {
        const id = Number(r.id);
        if (id > 0 && id < N) sideOf[id] = sideOfKey(r.owner);
      }
    } else {
      const [provRows, titleRows] = await Promise.all([
        query('SELECT id, barony_id FROM provinces'),
        query('SELECT id, holder.id AS holder_id, de_jure.id AS de_jure FROM titles'),
      ]);
      const titles = new Map(titleRows.map((r) => [String(r.id), r]));
      for (const r of provRows) {
        const id = Number(r.id);
        if (!(id > 0 && id < N) || r.barony_id === null || r.barony_id === undefined) continue;
        const barony = titles.get(String(r.barony_id));
        if (!barony || barony.de_jure === null || barony.de_jure === undefined) continue;
        const county = titles.get(String(barony.de_jure));
        sideOf[id] = sideOfKey(county?.holder_id);
      }
    }
  } catch (error) {
    // Without ownership the map is drawn grey; the battle markers still show.
    console.warn('Propriétaires des provinces indisponibles :', error?.message ?? error);
  }
  return sideOf;
}

// ---------- Base layer ----------

// Full-size raster of the provinces: land coloured by colorOf(id) (an [r, g, b] per land province, called once per
// province, not per pixel), water very light, province borders.
function composeBase(model, colorOf) {
  const { W, H, ids, provinces } = model;
  const lut8 = new Uint8Array(N * 4);
  const lut32 = new Uint32Array(lut8.buffer);
  const water = rgbOf(WATER);
  const isLand = new Uint8Array(N);
  for (let id = 0; id < N; id++) writeRgb(lut8, id, water);
  for (const [id, p] of provinces) {
    if (p.kind === 'land') {
      isLand[id] = 1;
      writeRgb(lut8, id, colorOf(id));
    } else {
      writeRgb(lut8, id, water);
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(W, H);
  const out32 = new Uint32Array(image.data.buffer);
  for (let i = 0; i < ids.length; i++) out32[i] = lut32[ids[i]];

  // Thin border on the pixels where a province meets another one and one of the two is land.
  const border32 = new Uint32Array(Uint8Array.from([...rgbOf(BORDER), 255]).buffer)[0];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const id = ids[i];
      if (id === 0) continue;
      const right = x + 1 < W ? ids[i + 1] : id;
      const below = y + 1 < H ? ids[i + W] : id;
      if ((right !== id && (isLand[id] || isLand[right])) || (below !== id && (isLand[id] || isLand[below]))) {
        out32[i] = border32;
      }
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

// ---------- Markers ----------

// One marker per battle province. Battles in the same province share a marker (count badge).
function buildMarkers(battles, provinces) {
  const byLocation = new Map();
  battles.forEach((battle, index) => {
    if (!battle || battle.location === null || battle.location === undefined) return;
    const id = Number(battle.location);
    const p = provinces.get(id);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    let marker = byLocation.get(id);
    if (!marker) {
      marker = { x: p.x, y: p.y, items: [] };
      byLocation.set(id, marker);
    }
    marker.items.push({ battle, index });
  });
  const markers = [...byLocation.values()];
  let maxLosses = 0;
  for (const m of markers) {
    // Single outcome: its colour; mixed or unknown: grey.
    const outcomes = new Set(m.items.map(({ battle }) => outcomeOf(battle)));
    m.outcome = outcomes.size === 1 ? [...outcomes][0] : 'mixed';
    const known = m.items.map(({ battle }) => numberOrNull(battle.losses)).filter((v) => v !== null);
    m.losses = known.length ? known.reduce((a, b) => a + b, 0) : null;
    if (m.losses !== null) maxLosses = Math.max(maxLosses, m.losses);
  }
  for (const m of markers) {
    if (m.losses === null) m.r = MARKER_DEFAULT;
    else if (maxLosses > 0) m.r = MARKER_MIN + (MARKER_MAX - MARKER_MIN) * Math.sqrt(m.losses / maxLosses);
    else m.r = MARKER_MIN;
    m.fill = m.outcome === true ? ATTACKER : m.outcome === false ? DEFENDER : UNKNOWN;
  }
  // Large markers first, so that small ones stay visible on top.
  markers.sort((a, b) => b.r - a.r);
  return markers;
}

function winnerLabel(attackerWon) {
  if (attackerWon === true) return t('winner_attackers');
  if (attackerWon === false) return t('winner_defenders');
  return t('winner_unknown');
}

function lossesLabel(losses) {
  const n = numberOrNull(losses);
  return n === null ? t('losses_unknown') : fmtNum(n);
}

function tooltipNodes(marker) {
  const nodes = [];
  marker.items.forEach(({ battle }, i) => {
    if (i > 0) nodes.push(h('div', { class: 'battle-map-tip-sep' }));
    nodes.push(h('strong', null, battle.label || t('battle_default')));
    nodes.push(h('div', null, ckDate(battle.date)));
    nodes.push(h('div', null, t('tip_losses', { losses: lossesLabel(battle.losses) })));
    nodes.push(h('div', null, t('tip_winner', { winner: winnerLabel(outcomeOf(battle)) })));
  });
  return nodes;
}

function unavailable(game) {
  const script = (GAMES[game] ?? GAMES.eu4).script;
  return h('p', { class: 'muted battle-map-unavailable' }, t('unavailable', { script }));
}

// Legend of the peace map: one swatch per receiving country, with its number of provinces.
function buildPeaceLegend(groups) {
  const swatch = (color) => h('span', { class: 'battle-map-swatch', style: `background:${color}` });
  return h(
    'ul',
    { class: 'battle-map-legend' },
    groups.map((g) => {
      const count = g.count === 1 ? t('peace_count_one') : t('peace_count_many', { count: fmtNum(g.count) });
      return h('li', null, swatch(g.color), t('peace_line', { name: g.name, count }));
    }),
  );
}

function buildLegend() {
  const swatch = (color) => h('span', { class: 'battle-map-swatch', style: `background:${color}` });
  const dot = (color) => h('span', { class: 'battle-map-dot', style: `background:${color}` });
  return h(
    'ul',
    { class: 'battle-map-legend' },
    h('li', null, swatch(ATTACKER), t('legend_attackers')),
    h('li', null, swatch(DEFENDER), t('legend_defenders')),
    h('li', null, dot(ATTACKER), t('legend_attacker_win')),
    h('li', null, dot(DEFENDER), t('legend_defender_win')),
    h('li', null, dot(UNKNOWN), t('legend_unknown')),
    h('li', null, t('legend_size')),
  );
}

// ---------- Figure ----------

// Corners of the box around a list of { x, y } points.
function boundingBox(points) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x0, y0, x1, y1 };
}

// Optional: focus (province ids) frames the initial view when there are no markers; provinces is the id -> centroid map.
// legend, hint and label replace the battle texts (the peace map).
function buildFigure({
  base,
  W,
  H,
  markers,
  focus = [],
  provinces = null,
  legend = null,
  hint = null,
  label = null,
}) {
  const focusPoints = (provinces ? focus : [])
    .map((id) => provinces.get(Number(id)))
    .filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
  const state = {
    cw: 0,
    ch: 0,
    kmin: 1,
    scale: 1,
    cx: W / 2,
    cy: H / 2,
    fitted: false,
    hover: null,
    drag: null,
  };
  const dpr = window.devicePixelRatio || 1;

  const canvas = h('canvas', {
    class: 'battle-map-canvas',
    tabindex: '0',
    'aria-label': label ?? t('canvas_label'),
  });
  const ctx = canvas.getContext('2d');
  const tooltip = h('div', { class: 'battle-map-tooltip is-hidden', role: 'tooltip' });
  const viewport = h('div', { class: 'battle-map-viewport' }, canvas, tooltip);
  const zoomOut = h(
    'button',
    { type: 'button', class: 'battle-map-btn', 'aria-label': t('zoom_out'), onclick: () => zoomCentre(1 / ZOOM_STEP) },
    '−',
  );
  const zoomIn = h(
    'button',
    { type: 'button', class: 'battle-map-btn', 'aria-label': t('zoom_in'), onclick: () => zoomCentre(ZOOM_STEP) },
    '+',
  );
  const reset = h(
    'button',
    { type: 'button', class: 'battle-map-btn', onclick: () => fitView() },
    t('reset'),
  );
  const toolbar = h(
    'div',
    { class: 'battle-map-toolbar', role: 'group', 'aria-label': t('zoom_group') },
    zoomOut,
    zoomIn,
    reset,
  );
  const figure = h(
    'figure',
    { class: 'battle-map' },
    toolbar,
    viewport,
    legend ?? buildLegend(),
    h('p', { class: 'battle-map-hint muted' }, hint ?? t('hint')),
  );

  // Map pixel -> canvas CSS pixel, and back.
  function toScreen(mx, my) {
    return [(mx - state.cx) * state.scale + state.cw / 2, (my - state.cy) * state.scale + state.ch / 2];
  }

  function localPoint(event) {
    const r = canvas.getBoundingClientRect();
    return { x: event.clientX - r.left, y: event.clientY - r.top };
  }

  function clampView() {
    state.scale = Math.min(KMAX, Math.max(state.kmin, state.scale));
    state.cx = Math.min(W, Math.max(0, state.cx));
    state.cy = Math.min(H, Math.max(0, state.cy));
  }

  // Keeps the point under (px, py) fixed while the scale changes.
  function zoomAt(px, py, factor) {
    const mx = state.cx + (px - state.cw / 2) / state.scale;
    const my = state.cy + (py - state.ch / 2) / state.scale;
    state.scale = Math.min(KMAX, Math.max(state.kmin, state.scale * factor));
    state.cx = mx - (px - state.cw / 2) / state.scale;
    state.cy = my - (py - state.ch / 2) / state.scale;
    clampView();
    draw();
  }

  function zoomCentre(factor) {
    zoomAt(state.cw / 2, state.ch / 2, factor);
  }

  // Initial view: the bounding box of the markers (or of the focus provinces), with a margin, fitted in the canvas.
  function fitView() {
    state.fitted = true;
    const points = markers.length ? markers : focusPoints;
    if (points.length === 0) {
      state.scale = state.kmin;
      state.cx = W / 2;
      state.cy = H / 2;
    } else {
      const { x0, y0, x1, y1 } = boundingBox(points);
      const bw = Math.max(x1 - x0, MIN_BOX) * (1 + 2 * MARGIN);
      const bh = Math.max(y1 - y0, MIN_BOX) * (1 + 2 * MARGIN);
      state.scale = Math.min(state.cw / bw, state.ch / bh);
      state.cx = (x0 + x1) / 2;
      state.cy = (y0 + y1) / 2;
    }
    clampView();
    draw();
  }

  function draw() {
    if (state.cw === 0) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = WATER;
    ctx.fillRect(0, 0, state.cw, state.ch);
    const { scale, cx, cy, cw, ch } = state;
    // Visible part of the base raster, drawn at its screen place.
    const left = cx - cw / 2 / scale;
    const top = cy - ch / 2 / scale;
    const sx0 = Math.max(0, left);
    const sy0 = Math.max(0, top);
    const sx1 = Math.min(W, left + cw / scale);
    const sy1 = Math.min(H, top + ch / scale);
    if (sx1 > sx0 && sy1 > sy0) {
      ctx.drawImage(
        base,
        sx0,
        sy0,
        sx1 - sx0,
        sy1 - sy0,
        (sx0 - left) * scale,
        (sy0 - top) * scale,
        (sx1 - sx0) * scale,
        (sy1 - sy0) * scale,
      );
    }
    for (const m of markers) {
      const [sx, sy] = toScreen(m.x, m.y);
      ctx.beginPath();
      ctx.arc(sx, sy, m.r, 0, Math.PI * 2);
      ctx.fillStyle = m.fill;
      ctx.fill();
      ctx.lineWidth = MARKER_RING;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      if (m.items.length > 1) {
        const bx = sx + m.r * 0.7;
        const by = sy - m.r * 0.7;
        ctx.beginPath();
        ctx.arc(bx, by, BADGE_R, 0, Math.PI * 2);
        ctx.fillStyle = '#202122';
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = '11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(m.items.length), bx, by);
      }
    }
  }

  // Marker under a canvas point (hit area: radius + HIT_PAD); the nearest one wins.
  function markerAt(px, py) {
    let best = null;
    let bestDistance = Infinity;
    for (const m of markers) {
      const [sx, sy] = toScreen(m.x, m.y);
      const d = Math.hypot(px - sx, py - sy);
      if (d <= m.r + HIT_PAD && d < bestDistance) {
        best = m;
        bestDistance = d;
      }
    }
    return best;
  }

  function hideTip() {
    state.hover = null;
    tooltip.classList.add('is-hidden');
    canvas.style.cursor = '';
  }

  function showTip(marker, px, py) {
    if (marker !== state.hover) {
      state.hover = marker;
      tooltip.replaceChildren(...tooltipNodes(marker));
    }
    canvas.style.cursor = 'pointer';
    tooltip.classList.remove('is-hidden');
    let left = px + 14;
    if (left + tooltip.offsetWidth > state.cw) {
      left = Math.max(0, px - tooltip.offsetWidth - 14);
    }
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${py + 14}px`;
  }

  // Click on a marker: follows its href when given, and tells the page which battle (index in the input list).
  function select(marker) {
    const first = marker.items[0];
    figure.dispatchEvent(new CustomEvent('battle-select', { detail: first.index, bubbles: true }));
    if (first.battle.href) window.location.hash = first.battle.href;
  }

  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      if (event.deltaY === 0) return;
      const p = localPoint(event);
      zoomAt(p.x, p.y, event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
    },
    { passive: false },
  );

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    state.drag = { x: event.clientX, y: event.clientY, cx: state.cx, cy: state.cy, moved: false };
    canvas.setPointerCapture(event.pointerId);
  });

  canvas.addEventListener('pointermove', (event) => {
    const drag = state.drag;
    if (drag) {
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
        drag.moved = true;
        viewport.classList.add('is-dragging');
        hideTip();
      }
      if (drag.moved) {
        state.cx = drag.cx - dx / state.scale;
        state.cy = drag.cy - dy / state.scale;
        clampView();
        draw();
      }
      return;
    }
    const p = localPoint(event);
    const marker = markerAt(p.x, p.y);
    if (marker) showTip(marker, p.x, p.y);
    else hideTip();
  });

  const endDrag = (event) => {
    const drag = state.drag;
    if (!drag) return;
    state.drag = null;
    viewport.classList.remove('is-dragging');
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if (drag.moved || event.type !== 'pointerup') return;
    const p = localPoint(event);
    const marker = markerAt(p.x, p.y);
    if (marker) select(marker);
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('pointerleave', () => {
    if (!state.drag) hideTip();
  });

  canvas.addEventListener('keydown', (event) => {
    const pan = PAN_STEP / state.scale;
    switch (event.key) {
      case 'ArrowLeft':
        state.cx -= pan;
        break;
      case 'ArrowRight':
        state.cx += pan;
        break;
      case 'ArrowUp':
        state.cy -= pan;
        break;
      case 'ArrowDown':
        state.cy += pan;
        break;
      case '+':
      case '=':
        event.preventDefault();
        zoomCentre(ZOOM_STEP);
        return;
      case '-':
      case '_':
        event.preventDefault();
        zoomCentre(1 / ZOOM_STEP);
        return;
      default:
        return;
    }
    event.preventDefault();
    clampView();
    draw();
  });

  // Canvas size: the container width, height 60 % of it (200 to 520 px). The view is fitted on the first real size.
  function layout() {
    const width = Math.round(viewport.clientWidth);
    if (width <= 0) return;
    const height = Math.round(Math.min(HEIGHT_MAX, Math.max(HEIGHT_MIN, width * HEIGHT_RATIO)));
    state.cw = width;
    state.ch = height;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    state.kmin = Math.min(width / W, height / H);
    if (state.fitted) {
      clampView();
      draw();
    } else {
      fitView();
    }
  }

  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => layout()).observe(viewport);
  } else {
    window.addEventListener('resize', layout);
  }

  return figure;
}

// ---------- Public API ----------

/**
 * Battle map: provinces coloured by side, one marker per battle location.
 * game: 'eu4' | 'ck3'. battles: [{ location, label, date, attackerWon, losses, href? }] (the index of a battle in this
 * array is the detail of the 'battle-select' event fired on the returned figure). sides: { attackers, defenders },
 * Sets of owner keys (EU4 tags, CK3 character ids) used to colour provinces by current owner or holder.
 * Returns a <figure>, or a muted <p> when the map assets are missing.
 */
export async function battleMap(game, battles, sides) {
  let model;
  try {
    model = await loadAssets(game);
  } catch (error) {
    console.error(error);
    return unavailable(game);
  }
  const sets = { attackers: keySet(sides?.attackers), defenders: keySet(sides?.defenders) };
  const sideOf = await sideOfProvinces(game, sets);
  const bySide = [
    rgbOf(LAND),
    mix(rgbOf(LAND), rgbOf(ATTACKER), TINT_ALPHA),
    mix(rgbOf(LAND), rgbOf(DEFENDER), TINT_ALPHA),
  ];
  const base = composeBase(model, (id) => bySide[sideOf[id]]);
  const markers = buildMarkers(Array.isArray(battles) ? battles : [], model.provinces);
  return buildFigure({ base, W: model.W, H: model.H, markers });
}

/**
 * Peace map: the provinces that changed hands at the peace, filled with the colour of the receiving country (attacker
 * colour when unknown), the other land in grey. transfers: [{ province, toTag, toName, toColor ('#rrggbb' or null),
 * fromName, date }]. No markers: the view is framed on the transferred provinces. Returns a <figure>, null when there
 * is no transfer, or a muted <p> when the map assets are missing.
 */
export async function peaceMap(game, transfers) {
  const list = Array.isArray(transfers) ? transfers : [];
  if (list.length === 0) return null;
  let model;
  try {
    model = await loadAssets(game);
  } catch (error) {
    console.error(error);
    return unavailable(game);
  }
  const attacker = rgbOf(ATTACKER);
  const colourOf = new Map();
  const groups = new Map();
  for (const tr of list) {
    const id = Number(tr?.province);
    if (!(id > 0 && id < N)) continue;
    const key = String(tr.toTag ?? tr.toName ?? '');
    colourOf.set(id, parseHex(tr.toColor) ?? attacker);
    if (!groups.has(key)) {
      groups.set(key, { name: tr.toName || tr.toTag || '', color: cssHex(tr.toColor) ?? ATTACKER, count: 0 });
    }
    groups.get(key).count += 1;
  }
  const land = rgbOf(LAND);
  const base = composeBase(model, (id) => colourOf.get(id) ?? land);
  const legend = buildPeaceLegend([...groups.values()].sort((a, b) => b.count - a.count));
  return buildFigure({
    base,
    W: model.W,
    H: model.H,
    markers: [],
    focus: [...colourOf.keys()],
    provinces: model.provinces,
    legend,
    hint: t('peace_hint'),
    label: t('peace_label'),
  });
}
