import './map.css';
import { query } from '../../core/db.js';
import { h, link, article, section, loading, errorBox } from '../../core/ui.js';
import { countryLink, provinceLink } from '../links.js';
import { diplomaticClasses, opinionsOf, relationsWith, attitudeLabel, MISSING_DIPLOMACY } from '../diplomacy.js';
import { makeT } from '../../core/i18n.js';

const t = makeT({
  fr: {
    title: 'Carte politique',
    lead: 'Carte politique d’Europa Universalis IV : chaque province terrestre est colorée selon son propriétaire à l’année choisie. Le curseur et la lecture automatique parcourent le temps à partir de 1444. Le mode Diplomatie colore les pays selon leurs relations avec un pays sélectionné.',
    caption: 'Propriétaires des provinces à l’année choisie : les terres sans propriétaire sont grises, les mers et les lacs sont bleus.',
    hint: 'Molette : zoom. Glisser : déplacement. Clic sur un pays : affiche ses relations en mode Diplomatie.',
    diploCaption: 'Relations avec le pays sélectionné à l’année choisie. Clic sur une province terrestre : sélectionne son propriétaire. Molette : zoom. Glisser : déplacement.',
    modePolitique: 'Politique',
    modeDiplomatie: 'Diplomatie',
    subRelations: 'Relations',
    subOpinion: 'Opinion',
    selectHint: 'Cliquez sur un pays pour afficher ses relations.',
    guideText: 'Cliquez sur un pays pour voir ses relations',
    playerButton: 'Voir le pays du joueur',
    play: '▶ Lecture',
    pause: '❚❚ Pause',
    seaLabel: 'Mer',
    lakeLabel: 'Lac',
    imageMissing: 'Image absente : {url}',
    assetsA: 'La carte ne peut pas être affichée : les fichiers ',
    assetsAnd: ' et ',
    assetsB: ' sont introuvables.',
    generate: 'Générez-les une fois par machine avec :',
    detail: 'Détail : {message}',
    year: 'Année',
    mapMode: 'Mode de carte',
    subMode: 'Sous-mode diplomatique',
    selectedCountry: 'Pays sélectionné',
    noOpinionData: 'Pas de donnée d’opinion',
    opinionOf: 'Opinion de {sel} : {value}{attitude}',
    noRelationWith: 'Aucune relation avec {sel}',
    allyOf: 'Allié de {sel}',
    subjectOrOverlordOf: 'Vassal ou suzerain de {sel}',
    rivalOf: 'Rival de {sel}',
    provinceFallback: 'Province {id}',
    noOwner: 'Sans propriétaire',
    provinceCount: ' {n} provinces',
    hostile: 'Hostile (-{max})',
    neutral: 'Neutre (0)',
    friendly: 'Amical (+{max})',
    noData: 'Pas de donnée',
    allyMarriages: 'Alliés et mariages royaux',
    overlordSubjects: 'Suzerain et sujets',
    rivals: 'Rivaux',
    otherCountries: 'Autres pays',
    selectedLabel: 'Pays sélectionné',
    countryPage: 'Voir la page du pays',
    provinceLabel: 'Province : ',
    mapSection: 'Carte',
  },
  en: {
    title: 'Political map',
    lead: 'Political map of Europa Universalis IV: each land province is coloured by its owner in the selected year. The slider and autoplay move through time from 1444. Diplomacy mode colours countries by their relations with a selected country.',
    caption: 'Owners of the provinces in the selected year: unowned land is grey, seas and lakes are blue.',
    hint: 'Scroll wheel: zoom. Drag: move. Click on a country: show its relations in Diplomacy mode.',
    diploCaption: 'Relations with the selected country in the selected year. Click on a land province: select its owner. Scroll wheel: zoom. Drag: move.',
    modePolitique: 'Political',
    modeDiplomatie: 'Diplomacy',
    subRelations: 'Relations',
    subOpinion: 'Opinion',
    selectHint: 'Click on a country to show its relations.',
    guideText: 'Click on a country to see its relations',
    playerButton: 'Show the player’s country',
    play: '▶ Play',
    pause: '❚❚ Pause',
    seaLabel: 'Sea',
    lakeLabel: 'Lake',
    imageMissing: 'Image missing: {url}',
    assetsA: 'The map cannot be displayed: the files ',
    assetsAnd: ' and ',
    assetsB: ' could not be found.',
    generate: 'Generate them once per machine with:',
    detail: 'Details: {message}',
    year: 'Year',
    mapMode: 'Map mode',
    subMode: 'Diplomatic sub-mode',
    selectedCountry: 'Selected country',
    noOpinionData: 'No opinion data',
    opinionOf: 'Opinion of {sel}: {value}{attitude}',
    noRelationWith: 'No relation with {sel}',
    allyOf: 'Ally of {sel}',
    subjectOrOverlordOf: 'Vassal or overlord of {sel}',
    rivalOf: 'Rival of {sel}',
    provinceFallback: 'Province {id}',
    noOwner: 'No owner',
    provinceCount: ' {n} provinces',
    hostile: 'Hostile (-{max})',
    neutral: 'Neutral (0)',
    friendly: 'Friendly (+{max})',
    noData: 'No data',
    allyMarriages: 'Allies and royal marriages',
    overlordSubjects: 'Overlord and subjects',
    rivals: 'Rivals',
    otherCountries: 'Other countries',
    selectedLabel: 'Selected country',
    countryPage: 'View country page',
    provinceLabel: 'Province: ',
    mapSection: 'Map',
  },
});

// Province ids fit in 16 bits.
const N = 65536;
const TITLE = t('title');
const LEAD = t('lead');
const CAPTION = t('caption');
const HINT = t('hint');
const DIPLO_CAPTION = t('diploCaption');
const MODE_LABEL = { politique: t('modePolitique'), diplomatie: t('modeDiplomatie') };
const SUB_MODE_LABEL = { relations: t('subRelations'), opinion: t('subOpinion') };
const SELECT_HINT = t('selectHint');
const GUIDE_TEXT = t('guideText');
const PLAYER_BUTTON = t('playerButton');
// Diplomatic palette: at most three colours plus grey. Opinion scale is diverging, clamped to ±OPINION_MAX.
const GREY = [0xc8, 0xcc, 0xd1];
const SELECTED = [0x20, 0x21, 0x22, 153]; // #202122 at ~60% alpha
const ALLY = parseHex('#257de0');
const SUBJECT = parseHex('#00b894');
const RIVAL = parseHex('#f47230');
const OPINION_LOW = parseHex('#ec4647');
const OPINION_MID = parseHex('#e4e6e9');
const OPINION_HIGH = parseHex('#257de0');
const OPINION_MAX = 200;
const MIN_YEAR = 1444;
const YEAR_STEP = 2;
const PLAY_DELAY = 150;
const PLAY_LABEL = t('play');
const PAUSE_LABEL = t('pause');
const LEGEND_SIZE = 12;
const KMAX = 8;
const ZOOM_STEP = 1.25;
const DRAG_THRESHOLD = 4;
const LAND_NO_OWNER = [0xd6, 0xd6, 0xd6];
const WATER = [0x8f, 0xb8, 0xd8];
// Border of the hovered country: #d33 (CSS shorthand for #dd3333).
const OUTLINE = [0xdd, 0x33, 0x33];
const KIND_LABEL = { sea: t('seaLabel'), lake: t('lakeLabel') };
const DATE_RE = /^(-?\d+)\.(\d+)\.(\d+)$/;

function parseHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Signed opinion for display: +45, -12, 0.
function signed(v) {
  const n = Math.round(v);
  return `${n > 0 ? '+' : ''}${n}`;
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
    img.onerror = () => reject(new Error(t('imageMissing', { url })));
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
  const [ownerRows, countryRows, metaRows, provinceRows, playerRows] = await Promise.all([
    query('SELECT province_id, date, owner FROM eu4_province_owners'),
    query('SELECT tag, name, map_color FROM eu4_countries'),
    query('SELECT date FROM eu4_meta').catch(() => []),
    query('SELECT id, name FROM eu4_provinces').catch(() => []),
    query('SELECT player_tag FROM eu4_meta').catch(() => []),
  ]);
  const year = Number(/^(-?\d+)\./.exec(String(metaRows[0]?.date ?? ''))?.[1]);
  // The player's country tag (null when the save does not record it).
  const playerTag = playerRows[0]?.player_tag ? String(playerRows[0].player_tag) : null;
  return { ownerRows, countryRows, provinceRows, playerTag, maxYear: Number.isFinite(year) ? year : MIN_YEAR };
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
    playerTag: tables.playerTag,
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

// Diverging opinion colour: OPINION_LOW at -OPINION_MAX, OPINION_MID at 0, OPINION_HIGH at +OPINION_MAX.
function opinionRgb(value) {
  const v = Math.min(OPINION_MAX, Math.max(-OPINION_MAX, value));
  const [from, to, frac] = v < 0 ? [OPINION_LOW, OPINION_MID, (v + OPINION_MAX) / OPINION_MAX] : [OPINION_MID, OPINION_HIGH, v / OPINION_MAX];
  return from.map((c, i) => Math.round(c + (to[i] - c) * frac));
}

// Fills the 65536-entry colour table for the diplomatic mode. colourOf(owner tag or null) gives [r, g, b, a].
function fillDiploLut(lut8, model, owners, colourOf) {
  lut8.fill(0);
  for (const id of model.provIds) {
    const isLand = model.provinces.get(id).kind === 'land';
    const rgba = isLand ? colourOf(owners.get(id) ?? null) : [...WATER, 255];
    const o = id * 4;
    lut8[o] = rgba[0];
    lut8[o + 1] = rgba[1];
    lut8[o + 2] = rgba[2];
    lut8[o + 3] = rgba[3];
  }
}

// Segmented control: buttons with aria-pressed. Returns the node and a sync(current) function.
function segmentedControl(options, ariaLabel, onPick) {
  const buttons = Object.entries(options).map(([key, text]) =>
    h('button', { type: 'button', 'data-value': key, onclick: () => onPick(key) }, text),
  );
  const node = h('div', { class: 'eu4-map-segmented', role: 'group', 'aria-label': ariaLabel }, buttons);
  const sync = (current) => {
    for (const button of buttons) {
      const on = button.dataset.value === current;
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
      button.classList.toggle('is-active', on);
    }
  };
  return { node, sync };
}

// Legend entry with a colour swatch; the colour is a fixed palette value, never data.
function swatchItem(rgb, alpha, text) {
  const [r, g, b] = rgb;
  return h(
    'li',
    null,
    h('span', { class: 'eu4-map-swatch', style: `background:rgba(${r},${g},${b},${alpha})` }),
    text,
  );
}

function captionFor(mode) {
  return mode === 'diplomatie' ? DIPLO_CAPTION : `${CAPTION} ${HINT}`;
}

// Starting mode: #/eu4/map?mode=diplomatie (or params.mode) opens the diplomatic view.
function initialMode(params) {
  const search = new URLSearchParams(params.search ?? '');
  return params.mode === 'diplomatie' || search.get('mode') === 'diplomatie' ? 'diplomatie' : 'politique';
}

function notice(...children) {
  return h('div', { class: 'eu4-map-notice', role: 'note' }, ...children);
}

function assetsNotice(error) {
  return notice(
    h(
      'p',
      null,
      t('assetsA'),
      h('code', null, 'eu4map/provinces.png'),
      t('assetsAnd'),
      h('code', null, 'eu4map/provinces.json'),
      t('assetsB'),
    ),
    h('p', null, t('generate')),
    h('pre', { class: 'eu4-map-command' }, 'python tools/eu4/export_map_assets.py --game-path "<dossier EU4>"'),
    h('p', { class: 'muted' }, t('detail', { message: error?.message ?? error })),
  );
}

// The map canvas, the year controls and the legend of the countries with the most provinces.
function buildPage(model, startMode) {
  const { W, H, ids, provinces, countries, names, playerTag } = model;
  const minYear = Math.min(MIN_YEAR, model.maxYear);
  // Diplomatic mode: mode 'politique' | 'diplomatie', sub 'relations' | 'opinion', selected = tag or null.
  // classes / opinions are the selected country's data (null when the tables are absent).
  // province = the province clicked to select the country (shown as a link in the panel), or null.
  // outlineTag = the country whose border is drawn on the overlay (the hovered one), or null.
  const state = {
    year: model.maxYear,
    owners: new Map(),
    hoverId: 0,
    outlineTag: null,
    mode: startMode,
    sub: 'relations',
    selected: null,
    province: null,
    classes: null,
    opinions: null,
    relations: null,
    loaded: false,
    token: 0,
  };
  const view = { x: 0, y: 0, k: 1 };
  let kmin = 0;
  let ready = false;
  let drag = null;
  let dragMoved = false;
  let queued = 0;
  let outlineQueued = 0;
  let outlineT = 0; // border thickness (map pixels) used by the last outline drawing
  let yearChanged = false;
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

  // Overlay stacked exactly over the map (same size, same transform in apply()). It only holds the hovered
  // country's border, so the main image is not repainted on hover. Ignores the pointer.
  const overlay = h('canvas', {
    class: 'eu4-map-canvas eu4-map-overlay',
    width: String(W),
    height: String(H),
    style: `width:${W}px;height:${H}px`,
    'aria-hidden': 'true',
  });
  const overlayCtx = overlay.getContext('2d');
  const overlayImage = overlayCtx.createImageData(W, H);
  const over32 = new Uint32Array(overlayImage.data.buffer);
  // Little-endian RGBA packed as a Uint32 (the same layout as out32 and lut32).
  const OUTLINE32 = ((255 << 24) | (OUTLINE[2] << 16) | (OUTLINE[1] << 8) | OUTLINE[0]) >>> 0;
  // Scratch buffers for the outline: member[id] = 1 when the province belongs to the hovered country, edge[i] = 1
  // for a pixel of that country touching another owner (or the map border).
  const member = new Uint8Array(N);
  const edge = new Uint8Array(W * H);
  const ring = new Uint8Array(W * H); // second buffer for the inward dilation passes

  const tooltip = h('div', { class: 'eu4-map-tooltip is-hidden', role: 'tooltip' });
  const viewport = h('div', { class: 'eu4-map-viewport' }, canvas, overlay, tooltip);
  // Guided hint over the map (diplomatic mode, nothing selected). Its box ignores pointers, so clicks reach the canvas;
  // only the shortcut button takes them. It sits beside the viewport, not inside it, so its clicks never reach the map.
  const playerButton = h(
    'button',
    { type: 'button', class: 'eu4-map-guide-button', onclick: () => selectCountry(playerTag) },
    PLAYER_BUTTON,
  );
  playerButton.hidden = !playerTag;
  const guide = h(
    'div',
    { class: 'eu4-map-guide', role: 'note' },
    h('p', { class: 'eu4-map-guide-text' }, GUIDE_TEXT),
    playerButton,
    h('span', { class: 'eu4-map-guide-arrow', 'aria-hidden': 'true' }),
  );
  guide.hidden = true;
  const stage = h('div', { class: 'eu4-map-stage' }, viewport, guide);
  const yearLabel = h('span', { class: 'eu4-map-year' }, String(model.maxYear));
  const range = h('input', {
    type: 'range',
    class: 'eu4-map-range',
    min: String(minYear),
    max: String(model.maxYear),
    step: '1',
    value: String(model.maxYear),
    'aria-label': t('year'),
    oninput: () => {
      stopPlay();
      setYear(Number(range.value));
    },
  });
  const playBtn = h('button', { type: 'button', class: 'eu4-map-play', onclick: () => togglePlay() }, PLAY_LABEL);
  const controls = h('div', { class: 'eu4-map-controls', role: 'group', 'aria-label': t('year') }, range, yearLabel, playBtn);
  const caption = h('p', { class: 'eu4-map-caption' }, captionFor(state.mode));
  const legend = h('ul', { class: 'eu4-map-legend' });
  const panel = h('div', { class: 'eu4-map-panel', role: 'status' });
  const modeSeg = segmentedControl(MODE_LABEL, t('mapMode'), (key) => setMode(key));
  const subSeg = segmentedControl(SUB_MODE_LABEL, t('subMode'), (key) => setSub(key));
  subSeg.node.hidden = state.mode !== 'diplomatie';
  const modes = h('div', { class: 'eu4-map-modes' }, modeSeg.node, subSeg.node);
  modeSeg.sync(state.mode);
  subSeg.sync(state.sub);
  panel.hidden = state.mode !== 'diplomatie';
  const wrapper = h('div', { class: 'eu4-map-wrap' }, modes, controls, stage, panel, caption, legend);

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

  // The overlay gets the same transform as the map canvas, so the two stay aligned.
  function apply() {
    const transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
    canvas.style.transform = transform;
    overlay.style.transform = transform;
    // The border is measured in map pixels, so a change of zoom changes its thickness: redraw it.
    if (state.outlineTag && outlineThickness() !== outlineT) requestOutline();
  }

  // Border thickness in map pixels: about 2 screen pixels at the current zoom, between 2 and 16 map pixels.
  function outlineThickness() {
    return Math.min(16, Math.max(2, Math.ceil(2 / view.k)));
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

  // Hides the tooltip only. The outline is kept: it follows the year (see paint()).
  function hideTip() {
    state.hoverId = 0;
    tooltip.classList.add('is-hidden');
  }

  // Pointer left the map (or started a drag): tooltip and outline go.
  function clearHover() {
    hideTip();
    setOutlineTag(null);
  }

  // Diplomatic mode, a country selected: the relation of a hovered country to the selected one, or null.
  function relationText(tag) {
    if (state.mode !== 'diplomatie' || state.selected === null) return null;
    if (tag === state.selected) return t('selectedCountry');
    const sel = countries.get(state.selected)?.name || state.selected;
    if (state.sub === 'opinion') {
      const entry = state.opinions?.get(tag);
      if (!entry) return t('noOpinionData');
      const attitude = entry.attitude ? ` (${attitudeLabel(entry.attitude)})` : '';
      return t('opinionOf', { sel, value: signed(entry.opinion), attitude });
    }
    if (state.relations) {
      const labels = state.relations.get(tag) ?? [];
      if (labels.length === 0) return t('noRelationWith', { sel });
      return labels.map((label) => `${label} ${sel}`).join(' · ');
    }
    // Fallback when the relation rows are unavailable: the coloured classes only.
    if (!state.classes) return null;
    const cls = state.classes.get(tag);
    if (cls === 'ally') return t('allyOf', { sel });
    if (cls === 'subject') return t('subjectOrOverlordOf', { sel });
    if (cls === 'rival') return t('rivalOf', { sel });
    return t('noRelationWith', { sel });
  }

  // Water: "Nom — Mer" or "Nom — Lac". Land: the country in bold, its relation (diplomatic mode), then the province in muted text.
  function tooltipNodes(id) {
    const p = provinces.get(id);
    const name = names.get(id) || t('provinceFallback', { id });
    if (p.kind !== 'land') return [h('strong', null, name), ` — ${KIND_LABEL[p.kind]}`];
    const owner = state.owners.get(id) ?? null;
    const country = owner ? countries.get(owner)?.name || owner : t('noOwner');
    const nodes = [h('div', { class: 'eu4-map-tip-country' }, h('strong', null, country))];
    const relation = owner ? relationText(owner) : null;
    if (relation) nodes.push(h('div', { class: 'eu4-map-tip-relation' }, relation));
    nodes.push(h('div', { class: 'eu4-map-tip-sub' }, name));
    return nodes;
  }

  // Outline: redraw only when the hovered country changes; null clears it.
  function setOutlineTag(tag) {
    const next = tag ?? null;
    if (next === state.outlineTag) return;
    state.outlineTag = next;
    requestOutline();
  }

  function requestOutline() {
    if (!outlineQueued) outlineQueued = requestAnimationFrame(paintOutline);
  }

  // One inward dilation pass over the bounding box [x0..x1] x [y0..y1]: a country pixel is marked when it is marked
  // in src or 4-adjacent to a marked pixel of src. Every box pixel of dst is written, so no stale data is read.
  function dilate(src, dst, x0, y0, x1, y1) {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x;
        if (!member[ids[i]]) {
          dst[i] = 0;
          continue;
        }
        dst[i] =
          src[i] ||
          (x > x0 && src[i - 1]) ||
          (x < x1 && src[i + 1]) ||
          (y > y0 && src[i - W]) ||
          (y < y1 && src[i + W])
            ? 1
            : 0;
      }
    }
  }

  // Border of the hovered country on the overlay. An edge is a land pixel of the country that touches another owner
  // (or the map border). The edge is then grown inward t - 1 times, so the border is t map pixels thick.
  function paintOutline() {
    outlineQueued = 0;
    const tag = state.outlineTag;
    if (!tag) {
      overlayCtx.clearRect(0, 0, W, H);
      outlineT = 0;
      return;
    }
    const thickness = outlineThickness();
    outlineT = thickness;
    member.fill(0);
    for (const [id, owner] of state.owners) {
      if (owner === tag) member[id] = 1;
    }
    // One full scan: edge flags, and the bounding box of the country (the dilation runs inside it only).
    edge.fill(0);
    let x0 = W;
    let y0 = H;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (!member[ids[i]]) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        if (
          x === 0 ||
          y === 0 ||
          x === W - 1 ||
          y === H - 1 ||
          !member[ids[i - 1]] ||
          !member[ids[i + 1]] ||
          !member[ids[i - W]] ||
          !member[ids[i + W]]
        ) {
          edge[i] = 1;
        }
      }
    }
    over32.fill(0);
    if (x1 < 0) {
      overlayCtx.putImageData(overlayImage, 0, 0);
      return;
    }
    let src = edge;
    let dst = ring;
    for (let k = 1; k < thickness; k++) {
      dilate(src, dst, x0, y0, x1, y1);
      [src, dst] = [dst, src];
    }
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x;
        if (src[i]) over32[i] = OUTLINE32;
      }
    }
    overlayCtx.putImageData(overlayImage, 0, 0);
  }

  function updateTip(hit) {
    if (!hit || !provinces.has(hit.id)) {
      clearHover();
      return;
    }
    // Sea, lake and unowned land have no country to outline.
    const owner = provinces.get(hit.id).kind === 'land' ? (state.owners.get(hit.id) ?? null) : null;
    setOutlineTag(owner);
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
          h('span', { class: 'muted' }, t('provinceCount', { n })),
        );
      });
  }

  // Colour of a country in the diplomatic mode, as [r, g, b, a]. Grey when no country is selected or no data.
  function diploColour(tag) {
    if (state.selected === null || tag === null) return [...GREY, 255];
    if (tag === state.selected) return SELECTED;
    if (state.sub === 'opinion') {
      const entry = state.opinions?.get(tag);
      return entry ? [...opinionRgb(entry.opinion), 255] : [...GREY, 255];
    }
    const cls = state.classes?.get(tag);
    if (cls === 'ally') return [...ALLY, 255];
    if (cls === 'subject') return [...SUBJECT, 255];
    if (cls === 'rival') return [...RIVAL, 255];
    return [...GREY, 255];
  }

  function diploLegendItems() {
    if (state.sub === 'opinion') {
      return [
        swatchItem(OPINION_LOW, 1, t('hostile', { max: OPINION_MAX })),
        swatchItem(OPINION_MID, 1, t('neutral')),
        swatchItem(OPINION_HIGH, 1, t('friendly', { max: OPINION_MAX })),
        swatchItem(GREY, 1, t('noData')),
        swatchItem(SELECTED, 0.6, t('selectedLabel')),
      ];
    }
    return [
      swatchItem(SELECTED, 0.6, t('selectedLabel')),
      swatchItem(ALLY, 1, t('allyMarriages')),
      swatchItem(SUBJECT, 1, t('overlordSubjects')),
      swatchItem(RIVAL, 1, t('rivals')),
      swatchItem(GREY, 1, t('otherCountries')),
    ];
  }

  function refreshLegend() {
    legend.replaceChildren(...(state.mode === 'diplomatie' ? diploLegendItems() : legendItems(state.owners)));
  }

  // Guided hint: shown only in diplomatic mode while no country is selected.
  function refreshGuide() {
    guide.hidden = !(state.mode === 'diplomatie' && state.selected === null);
  }

  // Panel under the map (diplomatic mode): the selected country, or the hint, plus missing-data notes.
  function refreshPanel() {
    const nodes = [];
    if (state.selected === null) {
      nodes.push(h('p', { class: 'eu4-map-select-hint' }, SELECT_HINT));
    } else {
      const name = countries.get(state.selected)?.name || state.selected;
      nodes.push(h('p', null, h('b', null, name), ' — ', countryLink(state.selected, t('countryPage'))));
      if (state.province !== null) {
        const provinceName = names.get(state.province) || t('provinceFallback', { id: state.province });
        nodes.push(h('p', null, t('provinceLabel'), provinceLink(state.province, provinceName)));
      }
      if (state.loaded) {
        const missing = state.sub === 'opinion' ? state.opinions === null : state.classes === null;
        if (missing) nodes.push(h('p', { class: 'muted' }, MISSING_DIPLOMACY));
      }
    }
    panel.replaceChildren(...nodes);
    refreshGuide();
  }

  // Loads the relations of a newly selected country; a stale load (another selection since) is dropped.
  // provinceId is the province clicked on the map (null when the country was picked from the guide or a legend).
  async function selectCountry(tag, provinceId = null) {
    state.selected = tag;
    state.province = provinceId;
    state.loaded = false;
    state.classes = null;
    state.opinions = null;
    state.relations = null;
    const token = ++state.token;
    refreshPanel();
    requestPaint();
    const [classes, opinions, relations] = await Promise.all([
      diplomaticClasses(tag).catch((err) => (console.warn(err), null)),
      opinionsOf(tag).catch((err) => (console.warn(err), null)),
      relationsWith(tag).catch((err) => (console.warn(err), null)),
    ]);
    if (token !== state.token) return;
    state.classes = classes;
    state.opinions = opinions;
    state.relations = relations;
    state.loaded = true;
    refreshPanel();
    requestPaint();
  }

  function setMode(mode) {
    state.mode = mode;
    modeSeg.sync(mode);
    subSeg.node.hidden = mode !== 'diplomatie';
    panel.hidden = mode !== 'diplomatie';
    caption.textContent = captionFor(mode);
    clearHover();
    refreshPanel();
    requestPaint();
  }

  function setSub(sub) {
    state.sub = sub;
    subSeg.sync(sub);
    refreshPanel();
    requestPaint();
  }

  // Repaints the map for state.year. Coalesced: at most one repaint per animation frame.
  function requestPaint() {
    if (!queued) queued = requestAnimationFrame(paint);
  }

  function paint() {
    queued = 0;
    const owners = ownersAt(model, state.year);
    state.owners = owners;
    if (state.mode === 'diplomatie') {
      fillDiploLut(lut8, model, owners, diploColour);
    } else {
      fillLut(lut8, model, owners);
    }
    for (let i = 0; i < ids.length; i++) out32[i] = lut32[ids[i]];
    ctx.putImageData(image, 0, 0);
    refreshLegend();
    // The owners changed with the year: the outline of the hovered country is recomputed from them.
    if (yearChanged) {
      yearChanged = false;
      if (state.outlineTag) requestOutline();
    }
    // The tooltip text depends on the owners and on the selection: rebuilt while it is visible.
    if (state.hoverId) tooltip.replaceChildren(...tooltipNodes(state.hoverId));
  }

  function setYear(year) {
    state.year = year;
    range.value = String(year);
    yearLabel.textContent = String(year);
    hideTip();
    yearChanged = true;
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
        clearHover();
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
    if (!drag) clearHover();
  });

  // A click on an owned land province selects its country in the diplomatic mode. Sea, lake and unowned land do nothing.
  viewport.addEventListener('click', (e) => {
    if (dragMoved) {
      dragMoved = false;
      return;
    }
    const hit = pick(e.clientX, e.clientY);
    if (!hit || provinces.get(hit.id)?.kind !== 'land') return;
    const owner = state.owners.get(hit.id);
    if (!owner) return;
    if (state.mode !== 'diplomatie') setMode('diplomatie');
    selectCountry(owner, hit.id);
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

  refreshPanel();
  setYear(model.maxYear);
  return wrapper;
}

export async function render(root, params = {}) {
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
    root.replaceChildren(article(TITLE, { lead }, section(t('mapSection'), assetsNotice(assets.error))));
    return;
  }
  if (tables.error) {
    root.replaceChildren(article(TITLE, { lead }, section(t('mapSection'), errorBox(tables.error))));
    return;
  }
  const model = buildModel(assets.value, tables.value);
  root.replaceChildren(article(TITLE, { lead }, section(t('mapSection'), buildPage(model, initialMode(params)))));
}
