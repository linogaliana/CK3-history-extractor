import './map.css';
import { query } from '../../core/db.js';
import { h, link, article, section, loading, errorBox } from '../../core/ui.js';

// Province ids fit in 16 bits.
const N = 65536;
const TITLE = 'Carte politique';
const LEAD =
  'Carte politique d’Europa Universalis IV : chaque province terrestre est colorée selon son propriétaire à l’année choisie. Le curseur et la lecture automatique parcourent le temps à partir de 1444.';
const CAPTION =
  'Propriétaires des provinces à l’année choisie : les terres sans propriétaire sont grises, les mers et les lacs sont bleus.';
const HINT = 'Molette : zoom. Glisser : déplacement. Clic sur une province terrestre : ouvre sa fiche.';
const MIN_YEAR = 1444;
const YEAR_STEP = 2;
const PLAY_DELAY = 150;
const PLAY_LABEL = '▶ Lecture';
const PAUSE_LABEL = '❚❚ Pause';
const LEGEND_SIZE = 12;
const KMAX = 8;
const ZOOM_STEP = 1.25;
const DRAG_THRESHOLD = 4;
const LAND_NO_OWNER = [0xd6, 0xd6, 0xd6];
const WATER = [0x8f, 0xb8, 0xd8];
const KIND_LABEL = { sea: 'Mer', lake: 'Lac' };
const DATE_RE = /^(-?\d+)\.(\d+)\.(\d+)$/;

function parseHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// "Y.M.D" -> Y*10000 + M*100 + D, so that keys sort by date. A null date (initial owner) is -Infinity; NaN if malformed.
function dateKey(s) {
  if (s === null || s === undefined || s === '') return -Infinity;
  const m = DATE_RE.exec(String(s).trim());
  if (!m) return NaN;
  return Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]);
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Image absente : ${url}`));
    img.src = url;
  });
}

// Province raster (ids decoded from R + 256 G) and the province kinds and centroids.
async function loadAssets() {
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

// Owner changes and metadata. Province names and country colours are loaded once.
async function loadTables() {
  const [ownerRows, countryRows, metaRows, provinceRows] = await Promise.all([
    query('SELECT province_id, date, owner FROM eu4_province_owners'),
    query('SELECT tag, name, map_color FROM eu4_countries'),
    query('SELECT date FROM eu4_meta').catch(() => []),
    query('SELECT id, name FROM eu4_provinces').catch(() => []),
  ]);
  const year = Number(/^(-?\d+)\./.exec(String(metaRows[0]?.date ?? ''))?.[1]);
  return { ownerRows, countryRows, provinceRows, maxYear: Number.isFinite(year) ? year : MIN_YEAR };
}

// Per province: [{ key, owner }] sorted by date, the initial owner first.
function buildHistory(rows) {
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

function buildModel(assets, tables) {
  const countries = new Map(
    tables.countryRows.map((r) => [String(r.tag), { name: r.name || String(r.tag), rgb: parseHex(r.map_color) }]),
  );
  const names = new Map(tables.provinceRows.map((r) => [Number(r.id), r.name ?? '']));
  const landIds = [];
  const provIds = [];
  for (const [id, p] of assets.provinces) {
    provIds.push(id);
    if (p.kind === 'land') landIds.push(id);
  }
  return {
    ...assets,
    countries,
    names,
    history: buildHistory(tables.ownerRows),
    landIds,
    provIds,
    maxYear: tables.maxYear,
  };
}

// Owner of a province: the last change dated on or before `limit`, or null.
function ownerAt(list, limit) {
  if (!list) return null;
  let owner = null;
  for (const entry of list) {
    if (entry.key > limit) break;
    owner = entry.owner;
  }
  return owner;
}

// Owner tag per land province at the given year: the changes up to 31 December of that year count.
function ownersAt(model, year) {
  const limit = year * 10000 + 1231;
  const owners = new Map();
  for (const id of model.landIds) {
    const owner = ownerAt(model.history.get(id), limit);
    if (owner) owners.set(id, owner);
  }
  return owners;
}

// Fills the 65536-entry colour table (RGBA bytes) for one year. Id 0 and unknown ids stay transparent.
function fillLut(lut8, model, owners) {
  lut8.fill(0);
  for (const id of model.provIds) {
    let rgb = WATER;
    if (model.provinces.get(id).kind === 'land') {
      const owner = owners.get(id);
      rgb = (owner && model.countries.get(owner)?.rgb) || LAND_NO_OWNER;
    }
    const o = id * 4;
    lut8[o] = rgb[0];
    lut8[o + 1] = rgb[1];
    lut8[o + 2] = rgb[2];
    lut8[o + 3] = 255;
  }
}

function notice(...children) {
  return h('div', { class: 'eu4-map-notice', role: 'note' }, ...children);
}

function assetsNotice(error) {
  return notice(
    h(
      'p',
      null,
      'La carte ne peut pas être affichée : les fichiers ',
      h('code', null, 'eu4map/provinces.png'),
      ' et ',
      h('code', null, 'eu4map/provinces.json'),
      ' sont introuvables.',
    ),
    h('p', null, 'Générez-les une fois par machine avec :'),
    h('pre', { class: 'eu4-map-command' }, 'python tools/eu4/export_map_assets.py --game-path "<dossier EU4>"'),
    h('p', { class: 'muted' }, `Détail : ${error?.message ?? error}`),
  );
}

// The map canvas, the year controls and the legend of the countries with the most provinces.
function buildPage(model) {
  const { W, H, ids, provinces, countries, names } = model;
  const minYear = Math.min(MIN_YEAR, model.maxYear);
  const state = { year: model.maxYear, owners: new Map(), hoverId: 0 };
  const view = { x: 0, y: 0, k: 1 };
  let kmin = 0;
  let ready = false;
  let drag = null;
  let dragMoved = false;
  let queued = 0;
  let playTimer = 0;

  // One visible canvas: the colours of each year are written as an ImageData, one pass over the pixels.
  const canvas = h('canvas', {
    class: 'eu4-map-canvas',
    width: String(W),
    height: String(H),
    style: `width:${W}px;height:${H}px`,
  });
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(W, H);
  const out32 = new Uint32Array(image.data.buffer);
  const lut8 = new Uint8Array(N * 4);
  const lut32 = new Uint32Array(lut8.buffer);

  const tooltip = h('div', { class: 'eu4-map-tooltip is-hidden', role: 'tooltip' });
  const viewport = h('div', { class: 'eu4-map-viewport' }, canvas, tooltip);
  const yearLabel = h('span', { class: 'eu4-map-year' }, String(model.maxYear));
  const range = h('input', {
    type: 'range',
    class: 'eu4-map-range',
    min: String(minYear),
    max: String(model.maxYear),
    step: '1',
    value: String(model.maxYear),
    'aria-label': 'Année',
    oninput: () => {
      stopPlay();
      setYear(Number(range.value));
    },
  });
  const playBtn = h('button', { type: 'button', class: 'eu4-map-play', onclick: () => togglePlay() }, PLAY_LABEL);
  const controls = h('div', { class: 'eu4-map-controls', role: 'group', 'aria-label': 'Année' }, range, yearLabel, playBtn);
  const caption = h('p', { class: 'eu4-map-caption' }, `${CAPTION} ${HINT}`);
  const legend = h('ul', { class: 'eu4-map-legend' });
  const wrapper = h('div', { class: 'eu4-map-wrap' }, controls, viewport, caption, legend);

  function clampK(k) {
    return Math.min(KMAX, Math.max(kmin, k));
  }

  // Keeps the map covering the viewport, or centred when it is smaller.
  function clamp() {
    const vw = viewport.clientWidth;
    const vh = viewport.clientHeight;
    const sw = W * view.k;
    const sh = H * view.k;
    view.x = sw <= vw ? (vw - sw) / 2 : Math.min(0, Math.max(vw - sw, view.x));
    view.y = sh <= vh ? (vh - sh) / 2 : Math.min(0, Math.max(vh - sh, view.y));
  }

  function apply() {
    canvas.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
  }

  function zoomAt(px, py, factor) {
    const k = clampK(view.k * factor);
    const mx = (px - view.x) / view.k;
    const my = (py - view.y) / view.k;
    view.k = k;
    view.x = px - mx * k;
    view.y = py - my * k;
    clamp();
    apply();
  }

  // Province under the pointer, with the pointer position inside the viewport; null outside the map.
  function pick(clientX, clientY) {
    const rect = viewport.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const x = Math.floor((px - view.x) / view.k);
    const y = Math.floor((py - view.y) / view.k);
    if (x < 0 || y < 0 || x >= W || y >= H) return null;
    return { id: ids[y * W + x], px, py };
  }

  function hideTip() {
    state.hoverId = 0;
    tooltip.classList.add('is-hidden');
  }

  // "Nom — Pays" for land, "Nom — Mer" or "Nom — Lac" for water.
  function tooltipNodes(id) {
    const p = provinces.get(id);
    const name = names.get(id) || `Province ${id}`;
    if (p.kind !== 'land') return [h('strong', null, name), ` — ${KIND_LABEL[p.kind]}`];
    const owner = state.owners.get(id);
    const country = owner ? countries.get(owner)?.name || owner : 'Sans propriétaire';
    return [h('strong', null, name), ` — ${country}`];
  }

  function updateTip(hit) {
    if (!hit || !provinces.has(hit.id)) {
      hideTip();
      return;
    }
    if (hit.id !== state.hoverId) {
      state.hoverId = hit.id;
      tooltip.replaceChildren(...tooltipNodes(hit.id));
    }
    tooltip.classList.remove('is-hidden');
    let left = hit.px + 14;
    if (left + tooltip.offsetWidth > viewport.clientWidth) {
      left = Math.max(0, hit.px - tooltip.offsetWidth - 14);
    }
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${hit.py + 14}px`;
  }

  // Legend: the countries with the most land provinces at the current year.
  function legendItems(owners) {
    const counts = new Map();
    for (const owner of owners.values()) counts.set(owner, (counts.get(owner) ?? 0) + 1);
    return [...counts]
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, LEGEND_SIZE)
      .map(([tag, n]) => {
        const country = countries.get(tag);
        const [r, g, b] = country?.rgb ?? LAND_NO_OWNER;
        return h(
          'li',
          null,
          h('span', { class: 'eu4-map-swatch', style: `background:rgb(${r},${g},${b})` }),
          link('country', { id: tag, name: country?.name || tag }),
          h('span', { class: 'muted' }, ` ${n} provinces`),
        );
      });
  }

  // Repaints the map for state.year. Coalesced: at most one repaint per animation frame.
  function requestPaint() {
    if (!queued) queued = requestAnimationFrame(paint);
  }

  function paint() {
    queued = 0;
    const owners = ownersAt(model, state.year);
    state.owners = owners;
    fillLut(lut8, model, owners);
    for (let i = 0; i < ids.length; i++) out32[i] = lut32[ids[i]];
    ctx.putImageData(image, 0, 0);
    legend.replaceChildren(...legendItems(owners));
  }

  function setYear(year) {
    state.year = year;
    range.value = String(year);
    yearLabel.textContent = String(year);
    hideTip();
    requestPaint();
  }

  function stopPlay() {
    if (playTimer) clearInterval(playTimer);
    playTimer = 0;
    playBtn.textContent = PLAY_LABEL;
  }

  function togglePlay() {
    if (playTimer) {
      stopPlay();
      return;
    }
    if (state.year >= model.maxYear) setYear(minYear);
    playBtn.textContent = PAUSE_LABEL;
    playTimer = setInterval(() => {
      if (!viewport.isConnected) {
        stopPlay();
        return;
      }
      if (state.year + YEAR_STEP >= model.maxYear) {
        setYear(model.maxYear);
        stopPlay();
      } else {
        setYear(state.year + YEAR_STEP);
      }
    }, PLAY_DELAY);
  }

  // Pointer handling: wheel to zoom, drag to pan, click on a land province to open its page.
  viewport.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (e.deltaY === 0) return;
      const r = viewport.getBoundingClientRect();
      zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
    },
    { passive: false },
  );

  viewport.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false };
    dragMoved = false;
    viewport.setPointerCapture(e.pointerId);
  });

  viewport.addEventListener('pointermove', (e) => {
    if (drag) {
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
        drag.moved = true;
        viewport.classList.add('is-dragging');
        hideTip();
      }
      if (drag.moved) {
        view.x = drag.vx + dx;
        view.y = drag.vy + dy;
        clamp();
        apply();
      }
      return;
    }
    updateTip(pick(e.clientX, e.clientY));
  });

  const endDrag = (e) => {
    if (!drag) return;
    dragMoved = drag.moved;
    drag = null;
    viewport.classList.remove('is-dragging');
    if (viewport.hasPointerCapture(e.pointerId)) viewport.releasePointerCapture(e.pointerId);
  };
  viewport.addEventListener('pointerup', endDrag);
  viewport.addEventListener('pointercancel', endDrag);
  viewport.addEventListener('pointerleave', () => {
    if (!drag) hideTip();
  });

  viewport.addEventListener('click', (e) => {
    if (dragMoved) {
      dragMoved = false;
      return;
    }
    const hit = pick(e.clientX, e.clientY);
    if (!hit || provinces.get(hit.id)?.kind !== 'land') return;
    window.location.hash = `#/eu4/province/${hit.id}`;
  });

  // The viewport has no size until it is attached: the view is fitted on the first real size.
  const ro = new ResizeObserver(() => {
    if (!viewport.isConnected) {
      ro.disconnect();
      return;
    }
    const vw = viewport.clientWidth;
    if (vw === 0) return;
    kmin = vw / W;
    view.k = ready ? clampK(view.k) : kmin;
    ready = true;
    clamp();
    apply();
  });
  ro.observe(viewport);

  setYear(model.maxYear);
  return wrapper;
}

export async function render(root, params = {}) {
  void params;
  document.title = `${TITLE} — Chronique`;
  root.replaceChildren(loading());
  const assetsPromise = loadAssets().then(
    (value) => ({ value }),
    (error) => ({ error }),
  );
  const tables = await loadTables().then(
    (value) => ({ value }),
    (error) => ({ error }),
  );
  const assets = await assetsPromise;
  const lead = h('div', null, h('p', null, LEAD));

  if (assets.error) {
    console.error(assets.error);
    root.replaceChildren(article(TITLE, { lead }, section('Carte', assetsNotice(assets.error))));
    return;
  }
  if (tables.error) {
    root.replaceChildren(article(TITLE, { lead }, section('Carte', errorBox(tables.error))));
    return;
  }
  const model = buildModel(assets.value, tables.value);
  root.replaceChildren(article(TITLE, { lead }, section('Carte', buildPage(model))));
}
