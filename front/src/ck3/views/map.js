import './map.css';
import { query } from '../../core/db.js';
import { h, link, plainLink, article, section, wikitable } from '../../core/ui.js';
import { makeT, lang, fmtNum } from '../../core/i18n.js';
import { toId, parseHistories, loadHouses, holderAt, buildRealmIndex, NO_HOUSE } from '../realm.js';

const t = makeT({
  fr: {
    hint: 'Molette : zoom. Glisser : déplacement. Double-clic : zoom avant. Clic sur une province : ouvre son comté.',
    'mode.politique.title': 'Carte politique',
    'mode.politique.lead': 'Carte politique de la partie, reconstruite à partir de la carte du jeu et de la sauvegarde. Chaque comté est colorié selon le royaume qui le contrôle ; les comtés sans souverain sont gris.',
    'mode.politique.caption': 'Carte politique : chaque comté est coloré selon le royaume qui le contrôle. Les comtés sans souverain sont gris.',
    'mode.duches.title': 'Carte des duchés de droit',
    'mode.duches.lead': 'Carte des duchés de droit de la partie, reconstruite à partir de la carte du jeu et de la sauvegarde. Chaque comté est colorié selon son duché de droit.',
    'mode.duches.caption': 'Duchés de droit : chaque comté est coloré selon son duché de droit.',
    'mode.royaumes.title': 'Carte des royaumes de droit',
    'mode.royaumes.lead': 'Carte des royaumes de droit de la partie, reconstruite à partir de la carte du jeu et de la sauvegarde. Chaque comté est colorié selon son royaume de droit.',
    'mode.royaumes.caption': 'Royaumes de droit : chaque comté est coloré selon son royaume de droit.',
    'mode.empires.title': 'Carte des empires de droit',
    'mode.empires.lead': 'Carte des empires de droit de la partie, reconstruite à partir de la carte du jeu et de la sauvegarde. Chaque comté est colorié selon son empire de droit.',
    'mode.empires.caption': 'Empires de droit : chaque comté est coloré selon son empire de droit.',
    'mode.cultures.title': 'Carte culturelle',
    'mode.cultures.lead': 'Carte culturelle de la partie, reconstruite à partir de la carte du jeu et de la sauvegarde. Chaque comté est colorié selon sa culture.',
    'mode.cultures.caption': 'Carte culturelle : chaque comté est coloré selon sa culture.',
    'mode.fois.title': 'Carte religieuse',
    'mode.fois.lead': 'Carte religieuse de la partie, reconstruite à partir de la carte du jeu et de la sauvegarde. Chaque comté est colorié selon sa foi.',
    'mode.fois.caption': 'Carte religieuse : chaque comté est coloré selon sa foi.',
    'mode.evolution.title': 'Évolution de la carte',
    'mode.evolution.lead': 'Évolution de la carte au fil des années : chaque comté est colorié selon la maison de son titulaire à l’année choisie, ou selon le royaume reconstitué qui le contrôle. Le curseur et la lecture permettent de parcourir le temps ; la maison du joueur est en rouge.',
    'mode.evolution.caption': 'Évolution : chaque comté est coloré selon la maison de son titulaire à l’année choisie ; la maison du joueur est en rouge.',
    'mode.dynastie.title': 'Terres de la dynastie',
    'mode.dynastie.lead': 'Carte des comtés que la dynastie du joueur a tenus au cours de la partie, reconstruite à partir de la carte du jeu et de la sauvegarde. Acquisition : chaque comté est coloré selon le souverain joué pendant lequel il est entré dans la dynastie, les tons clairs étant les plus anciennes acquisitions. Durée : chaque comté est coloré selon le nombre total d’années pendant lesquelles la dynastie l’a tenu.',
    'dynasty.caption.acq': 'Acquisition : chaque comté est coloré selon le souverain joué pendant lequel il est entré dans la dynastie ; les tons clairs sont les plus anciennes acquisitions.',
    'dynasty.caption.dur': 'Durée : chaque comté est coloré selon le nombre total d’années pendant lesquelles la dynastie l’a tenu, en cinq classes.',
    'dynasty.noLineage': 'Aucune lignée de souverains joués dans la sauvegarde : tous les comtés sont gris.',
    'dynasty.sub.acq': 'Acquisition',
    'dynasty.sub.dur': 'Durée',
    'dynasty.before': 'Avant le premier souverain joué',
    'dynasty.reignNo': 'n° {k}',
    'dynasty.counties': '({n} comtés)',
    'dynasty.years': '{lo}–{hi} ans',
    'dynasty.tip.reign': 'Entré dans la dynastie sous n° {k} ({name}) en {year}',
    'dynasty.tip.before': 'Entré dans la dynastie avant le premier souverain joué, en {year}',
    'dynasty.tip.held': 'tenu {n} ans',
    'dynasty.tip.held1': 'tenu 1 an',
    'dynasty.tip.lost': 'perdu en {year}',
    'units.realm': 'Royaume',
    'units.duchy': 'Duché',
    'units.empire': 'Empire',
    'units.culture': 'Culture',
    'units.faith': 'Foi',
    'units.house': 'Maison',
    'realms.caption': 'Évolution, royaumes reconstitués : chaque comté est coloré selon le titre de son souverain à l’année choisie. On part du titulaire du comté, on remonte à chaque titre de suzerain (le titre de son suzerain à l’année choisie) et à son titulaire, jusqu’au souverain indépendant ; la couleur est celle de son plus haut titre. Limite : la sauvegarde ne garde que le suzerain qu’un vassal avait à sa mort ; un vassal qui a changé de suzerain au cours de sa vie est donc rattaché à ce dernier.',
    'kind.land': 'Terre',
    'kind.sea': 'Mer',
    'kind.lake': 'Lac',
    'kind.river': 'Rivière',
    'kind.impassable': 'Infranchissable',
    'asset.missingA': 'La carte ne peut pas être affichée : les fichiers',
    'asset.and': 'et',
    'asset.missingB': 'sont introuvables.',
    'error.imageMissing': 'Image absente : {url}',
    'error.http': 'provinces.json : HTTP {status}',
    'asset.generate': 'Générez-les une fois par machine avec :',
    'error.detail': 'Détail : {detail}',
    'tables.missing': 'Les données de provinces sont absentes de la base. Relancez l’extracteur avec --parquet front/public/data pour régénérer les tables, puis rechargez la page.',
    'play.play': '▶ Lecture',
    'play.pause': '❚❚ Pause',
    'year.label': 'Année',
    'group.label': 'Regroupement',
    'sub.realms': 'Royaumes (reconstitués)',
    'sub.houses': 'Maisons',
    'tip.province': 'Province {id}',
    'tip.county': 'Comté : ',
    'tip.holder': 'Titulaire : ',
    'tip.holderAt': 'Titulaire en {year} : ',
    'tip.none': 'aucun',
    'tip.sovereign': 'Souverain : ',
    'tip.house': 'Maison : ',
    'legend.title': 'Légende',
    'legend.others': 'et {n} autres',
    'legend.colour': 'Couleur',
    'legend.counties': 'Comtés',
    'legend.noSovereign': 'Sans souverain',
    'nav.otherMaps': 'Autres cartes',
    'section.map': 'Carte',
    'page.suffix': 'Chronique',
  },
  en: {
    hint: 'Mouse wheel: zoom. Drag: pan. Double-click: zoom in. Click on a province: opens its county.',
    'mode.politique.title': 'Political map',
    'mode.politique.lead': 'Political map of the game, rebuilt from the game map and the save file. Each county is coloured by the realm that controls it; counties without a sovereign are grey.',
    'mode.politique.caption': 'Political map: each county is coloured by the realm that controls it. Counties without a sovereign are grey.',
    'mode.duches.title': 'Map of de jure duchies',
    'mode.duches.lead': 'Map of the de jure duchies of the game, rebuilt from the game map and the save file. Each county is coloured by its de jure duchy.',
    'mode.duches.caption': 'De jure duchies: each county is coloured by its de jure duchy.',
    'mode.royaumes.title': 'Map of de jure kingdoms',
    'mode.royaumes.lead': 'Map of the de jure kingdoms of the game, rebuilt from the game map and the save file. Each county is coloured by its de jure kingdom.',
    'mode.royaumes.caption': 'De jure kingdoms: each county is coloured by its de jure kingdom.',
    'mode.empires.title': 'Map of de jure empires',
    'mode.empires.lead': 'Map of the de jure empires of the game, rebuilt from the game map and the save file. Each county is coloured by its de jure empire.',
    'mode.empires.caption': 'De jure empires: each county is coloured by its de jure empire.',
    'mode.cultures.title': 'Cultural map',
    'mode.cultures.lead': 'Cultural map of the game, rebuilt from the game map and the save file. Each county is coloured by its culture.',
    'mode.cultures.caption': 'Cultural map: each county is coloured by its culture.',
    'mode.fois.title': 'Religious map',
    'mode.fois.lead': 'Religious map of the game, rebuilt from the game map and the save file. Each county is coloured by its faith.',
    'mode.fois.caption': 'Religious map: each county is coloured by its faith.',
    'mode.evolution.title': 'Map evolution',
    'mode.evolution.lead': 'Evolution of the map over the years: each county is coloured by the house of its holder at the chosen year, or by the reconstructed realm that controls it. The slider and playback move through time; the player’s house is in red.',
    'mode.evolution.caption': 'Evolution: each county is coloured by the house of its holder at the chosen year; the player’s house is in red.',
    'mode.dynastie.title': 'Dynasty lands',
    'mode.dynastie.lead': 'Map of the counties the played dynasty held during the game, rebuilt from the game map and the save file. Acquisition: each county is coloured by the played ruler during whose reign it first entered the dynasty; lighter tones are the oldest acquisitions. Duration: each county is coloured by the total number of years the dynasty held it.',
    'dynasty.caption.acq': 'Acquisition: each county is coloured by the played ruler during whose reign it first entered the dynasty; lighter tones are the oldest acquisitions.',
    'dynasty.caption.dur': 'Duration: each county is coloured by the total number of years the dynasty held it, in five classes.',
    'dynasty.noLineage': 'No played ruler lineage in the save file: every county is grey.',
    'dynasty.sub.acq': 'Acquisition',
    'dynasty.sub.dur': 'Duration',
    'dynasty.before': 'Before the first played ruler',
    'dynasty.reignNo': 'no. {k}',
    'dynasty.counties': '({n} counties)',
    'dynasty.years': '{lo}–{hi} years',
    'dynasty.tip.reign': 'Entered the dynasty under no. {k} ({name}) in {year}',
    'dynasty.tip.before': 'Entered the dynasty before the first played ruler, in {year}',
    'dynasty.tip.held': 'held {n} years',
    'dynasty.tip.held1': 'held 1 year',
    'dynasty.tip.lost': 'lost in {year}',
    'units.realm': 'Realm',
    'units.duchy': 'Duchy',
    'units.empire': 'Empire',
    'units.culture': 'Culture',
    'units.faith': 'Faith',
    'units.house': 'House',
    'realms.caption': 'Evolution, reconstructed realms: each county is coloured by the title of its sovereign at the chosen year. Starting from the holder of the county, we go up to each liege title (the title of his liege at the chosen year) and its holder, until the independent sovereign; the colour is that of his highest title. Limitation: the save file only keeps the liege a vassal had at his death; a vassal who changed liege during his life is therefore attached to the last one.',
    'kind.land': 'Land',
    'kind.sea': 'Sea',
    'kind.lake': 'Lake',
    'kind.river': 'River',
    'kind.impassable': 'Impassable',
    'asset.missingA': 'The map cannot be displayed: the files',
    'asset.and': 'and',
    'asset.missingB': 'are missing.',
    'error.imageMissing': 'Image not found: {url}',
    'error.http': 'provinces.json: HTTP {status}',
    'asset.generate': 'Generate them once per machine with:',
    'error.detail': 'Detail: {detail}',
    'tables.missing': 'The province data is missing from the database. Run the extractor again with --parquet front/public/data to regenerate the tables, then reload the page.',
    'play.play': '▶ Play',
    'play.pause': '❚❚ Pause',
    'year.label': 'Year',
    'group.label': 'Grouping',
    'sub.realms': 'Realms (reconstructed)',
    'sub.houses': 'Houses',
    'tip.province': 'Province {id}',
    'tip.county': 'County: ',
    'tip.holder': 'Holder: ',
    'tip.holderAt': 'Holder in {year}: ',
    'tip.none': 'none',
    'tip.sovereign': 'Sovereign: ',
    'tip.house': 'House: ',
    'legend.title': 'Legend',
    'legend.others': 'and {n} others',
    'legend.colour': 'Colour',
    'legend.counties': 'Counties',
    'legend.noSovereign': 'No sovereign',
    'nav.otherMaps': 'Other maps',
    'section.map': 'Map',
    'page.suffix': 'Chronicle',
  },
});

// Province ids fit in 16 bits.
const N = 65536;
const INVISIBLE = -1;
// Counties without a holder (politique mode): drawn grey.
const NO_SOVEREIGN = -2;
const GREY = [128, 128, 128];
const MAX_DEPTH = 10;
const OVERLAY_ALPHA = 178; // 0.7 * 255
const KMAX = 8;
const ZOOM_STEP = 1.25;
const DRAG_THRESHOLD = 4;
// Delay before a single click navigates, so that a double-click can cancel it.
const CLICK_DELAY = 250;
// Évolution mode: houses of the holders at the chosen year, or realms reconstructed from liege titles.
const EVOLUTION = 'evolution';
const SUB_REALMS = 'realms';
const SUB_HOUSES = 'houses';
const HOUSE_LEGEND_SIZE = 11;
const REALM_LEGEND_SIZE = 12;
const PLAYER_RGB = [0xc1, 0x28, 0x38];
const NO_HOUSE_RGB = [0xcf, 0xca, 0xc0];
const NO_HOUSE_ALPHA = 110;
const YEAR_STEP = 2;
const PLAY_DELAY = 120;
// Terres de la dynastie: layers (acquisition by reign, or total years held) and their sequential ramps.
const DYNASTY = 'dynastie';
const SUB_ACQ = 'acquisition';
const SUB_DURATION = 'duration';
const NOT_DYNASTY = -3;
const DURATION_CLASSES = 5;

// One page per mode. `hash` is the page route, `link` the page kind of its legend entries.
// Titles, leads, captions and unit names are looked up per language through `t` (keys `mode.<key>.*`, `units.*`).
const MODES = [
  { key: 'politique', unit: 'units.realm', link: 'title', hash: '#/map', titleKey: 'mode.politique.title' },
  { key: 'duches', unit: 'units.duchy', link: 'title', hash: '#/map/duches', titleKey: 'mode.duches.title' },
  { key: 'royaumes', unit: 'units.realm', link: 'title', hash: '#/map/royaumes', titleKey: 'mode.royaumes.title' },
  { key: 'empires', unit: 'units.empire', link: 'title', hash: '#/map/empires', titleKey: 'mode.empires.title' },
  { key: 'cultures', unit: 'units.culture', link: 'culture', hash: '#/map/cultures', titleKey: 'mode.cultures.title' },
  { key: 'fois', unit: 'units.faith', link: 'faith', hash: '#/map/religions', titleKey: 'mode.fois.title' },
  { key: EVOLUTION, unit: 'units.house', link: 'house', hash: '#/map/evolution', titleKey: 'mode.evolution.title' },
  { key: DYNASTY, unit: 'units.house', link: 'house', hash: '#/map/dynastie', titleKey: 'mode.dynastie.title' },
];
// Number of groups listed in the Légende section of the non-Évolution pages.
const LEGEND_GROUPS = 20;
const MODE_BY_KEY = Object.fromEntries(MODES.map((m) => [m.key, m]));

// Mode accessors: the title, lead and caption of a mode in the current language.
function modeTitle(mode) {
  return t(mode.titleKey);
}

function modeLead(mode) {
  return t(mode.titleKey.replace(/\.title$/, '.lead'));
}

function modeCaption(mode) {
  return t(mode.titleKey.replace(/\.title$/, '.caption'));
}

const KIND_KEYS = { land: 'kind.land', sea: 'kind.sea', lake: 'kind.lake', river: 'kind.river', impassable: 'kind.impassable' };

function parseHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// DuckDB id columns come back as numbers or null; -1 stands for "none".
const idOf = (v) => (v === null || v === undefined ? INVISIBLE : Number(v));

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(t('error.imageMissing', { url })));
    img.src = url;
  });
}

// Province raster (ids decoded from R + 256 G) and the province metadata.
async function loadAssets() {
  const base = import.meta.env.BASE_URL;
  const [json, img] = await Promise.all([
    fetch(`${base}map/provinces.json`).then((r) => {
      if (!r.ok) throw new Error(t('error.http', { status: r.status }));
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

// Houses and realms are only used by the Évolution page: the other map pages skip those queries.
function noHouses() {
  return {
    houseOf: new Map(),
    houseNames: new Map(),
    playerHouse: NO_HOUSE,
    liegeOf: new Map(),
    aliveSet: new Set(),
    primaryOf: new Map(),
    realmsAvailable: false,
  };
}

// Played lineage (rulers in position order, with their house) and the dynasty of each house. Empty without lineage.
async function loadDynastyRows() {
  const lineageRows = await query(
    `SELECT l.character_id AS id, c.name AS name, l.date AS date, c.house.id AS house
     FROM lineage l JOIN characters c ON c.id = l.character_id
     WHERE l.player_id = (SELECT p.id FROM players p WHERE p.id IN (SELECT player_id FROM lineage) ORDER BY p.id LIMIT 1)
     ORDER BY l.position`,
  ).catch(() => []);
  const houseRows = await query('SELECT id, parent.id AS dynasty FROM houses').catch(() => []);
  return { lineageRows, houseRows };
}

// Missing provinces table is reported as `missing`; other query errors propagate to the router.
async function loadTables(modeKey) {
  const evolution = modeKey === EVOLUTION;
  const dynasty = modeKey === DYNASTY;
  let provinceRows;
  try {
    provinceRows = await query('SELECT id, barony_id FROM provinces');
  } catch (err) {
    return { missing: true, detail: err?.message ?? String(err) };
  }
  const [titleRows, cultureRows, faithRows, playerRows, historyRows, metaRows, startRows] = await Promise.all([
    query(
      'SELECT id, key, name, tier, color, de_jure.id AS de_jure, de_facto.id AS de_facto, holder.id AS holder_id, holder.name AS holder_name, culture.id AS culture, faith.id AS faith FROM titles',
    ),
    query('SELECT id, name, color FROM cultures'),
    query('SELECT id, name, color FROM faiths'),
    query('SELECT character_id FROM players').catch(() => []),
    // Holder history is kept for counties and the titles above them; absent in older saves, so failures are tolerated.
    evolution || dynasty
      ? query("SELECT id, tier, history FROM titles WHERE tier IN ('County', 'Duchy', 'Kingdom', 'Empire')").catch(() => [])
      : Promise.resolve([]),
    query('SELECT current_year FROM meta').catch(() => []),
    // Separate from current_year so older exports without start_year still load the current year.
    query('SELECT start_year FROM meta').catch(() => []),
  ]);
  const histories = parseHistories(historyRows);
  const houses = evolution || dynasty ? await loadHouses(histories.titles, toId(playerRows[0]?.character_id)) : noHouses();
  const { lineageRows, houseRows } = dynasty ? await loadDynastyRows() : { lineageRows: [], houseRows: [] };
  const currentYear = Math.floor(Number(metaRows[0]?.current_year));
  const startYear = Math.floor(Number(startRows[0]?.start_year));
  return { provinceRows, titleRows, cultureRows, faithRows, playerRows, histories, houses, lineageRows, houseRows, currentYear, startYear };
}

// Everything derived from the rows, as typed arrays indexed by province id.
function buildModel({ json, W, H, ids }, tables) {
  const titles = new Map();
  for (const r of tables.titleRows) {
    const id = Number(r.id);
    titles.set(id, {
      id,
      name: r.name ?? '',
      tier: r.tier ?? '',
      color: parseHex(r.color),
      deJure: idOf(r.de_jure),
      deFacto: idOf(r.de_facto),
      holderId: idOf(r.holder_id),
      holderName: r.holder_name ?? '',
      culture: idOf(r.culture),
      faith: idOf(r.faith),
    });
  }
  const cultures = new Map(
    tables.cultureRows.map((r) => [Number(r.id), { name: r.name ?? '', color: parseHex(r.color) }]),
  );
  const faiths = new Map(
    tables.faithRows.map((r) => [Number(r.id), { name: r.name ?? '', color: parseHex(r.color) }]),
  );
  const sources = { title: titles, culture: cultures, faith: faiths };

  // Top of the de facto chain (the realm). Depth-limited against cycles.
  function topRealm(countyId) {
    let cur = countyId;
    for (let depth = 0; depth < MAX_DEPTH; depth++) {
      const t = titles.get(cur);
      if (!t || t.deFacto < 0 || !titles.has(t.deFacto)) break;
      cur = t.deFacto;
    }
    return cur;
  }

  // First title of the given tier on the de jure chain of a county, or -1.
  function ancestorOfTier(countyId, tier) {
    let cur = countyId;
    for (let depth = 0; depth < MAX_DEPTH; depth++) {
      const t = titles.get(cur);
      if (!t) return INVISIBLE;
      if (t.tier === tier) return cur;
      if (t.deJure < 0) return INVISIBLE;
      cur = t.deJure;
    }
    return INVISIBLE;
  }

  const baronyOf = new Map();
  for (const r of tables.provinceRows) baronyOf.set(Number(r.id), idOf(r.barony_id));

  const county = new Int32Array(N).fill(INVISIBLE);
  const realm = new Int32Array(N).fill(INVISIBLE);
  const land = new Uint8Array(N);
  const provinces = new Map();
  const provIds = [];
  for (const [key, p] of Object.entries(json.provinces)) {
    const id = Number(key);
    if (!(id > 0 && id < N)) continue;
    provinces.set(id, p);
    provIds.push(id);
    if (p.kind === 'land') land[id] = 1;
    const barony = titles.get(baronyOf.get(id) ?? INVISIBLE);
    const c = barony ? barony.deJure : INVISIBLE;
    if (c < 0 || !titles.has(c)) continue;
    county[id] = c;
    realm[id] = topRealm(c);
  }

  function groupOf(key, id) {
    const c = county[id];
    const ct = titles.get(c);
    switch (key) {
      case 'politique':
        return ct.holderId < 0 ? NO_SOVEREIGN : realm[id];
      case 'duches':
        return ancestorOfTier(c, 'Duchy');
      case 'royaumes':
        return ancestorOfTier(c, 'Kingdom');
      case 'empires':
        return ancestorOfTier(c, 'Empire');
      case 'cultures':
        return ct.culture;
      case 'fois':
        return ct.faith;
      default:
        return INVISIBLE;
    }
  }

  function groupName(key, g) {
    if (g === NO_SOVEREIGN) return t('legend.noSovereign');
    const mode = MODE_BY_KEY[key];
    return sources[mode.link].get(g)?.name || String(g);
  }

  function groupColor(mode, g) {
    if (g === NO_SOVEREIGN) return GREY;
    return sources[mode.link].get(g)?.color ?? GREY;
  }

  // Per mode: group per province, RGB per group, and the RGBA colour table (alpha 0 when hidden).
  // counties: per group, the number of distinct counties it covers (Légende section).
  const modes = {};
  for (const mode of MODES) {
    const grp = new Int32Array(N).fill(INVISIBLE);
    const rgb = new Map();
    const colors = new Uint8ClampedArray(N * 4);
    const countySets = new Map();
    for (const id of provIds) {
      if (!land[id] || county[id] < 0) continue;
      const g = groupOf(mode.key, id);
      if (g < 0 && g !== NO_SOVEREIGN) continue;
      grp[id] = g;
      let color = rgb.get(g);
      if (!color) {
        color = groupColor(mode, g);
        rgb.set(g, color);
      }
      let set = countySets.get(g);
      if (!set) {
        set = new Set();
        countySets.set(g, set);
      }
      set.add(county[id]);
      const o = id * 4;
      colors[o] = color[0];
      colors[o + 1] = color[1];
      colors[o + 2] = color[2];
      colors[o + 3] = OVERLAY_ALPHA;
    }
    const counties = new Map([...countySets].map(([g, set]) => [g, set.size]));
    modes[mode.key] = { grp, rgb, colors, counties };
  }

  const pixelCount = new Uint32Array(N);
  for (let i = 0; i < ids.length; i++) pixelCount[ids[i]]++;

  // Initial view: centroid of the player's realm, when it can be found.
  let focus = null;
  const charId = tables.playerRows[0]?.character_id;
  if (charId !== null && charId !== undefined) {
    const target = [...titles.values()].find((t) => t.tier === 'County' && t.holderId === Number(charId));
    if (target) {
      const r = topRealm(target.id);
      let sx = 0;
      let sy = 0;
      let n = 0;
      for (const id of provIds) {
        if (!land[id] || realm[id] !== r) continue;
        const p = provinces.get(id);
        sx += p.x;
        sy += p.y;
        n++;
      }
      if (n > 0) focus = { x: sx / n, y: sy / n };
    }
  }

  return {
    W,
    H,
    ids,
    provinces,
    provIds,
    land,
    county,
    pixelCount,
    titles,
    modes,
    focus,
    groupName,
    dynasty: buildDynasty(tables),
    timeline: {
      counties: new Map([...tables.histories.titles].filter(([, hist]) => hist.tier === 'County')),
      holderNames: tables.histories.holderNames,
      minYear: tables.histories.minYear,
      startYear: tables.startYear,
      houseOf: tables.houses.houseOf,
      houseNames: tables.houses.houseNames,
      playerHouse: tables.houses.playerHouse,
      playerChar: toId(tables.playerRows[0]?.character_id),
      realmsAvailable: tables.houses.realmsAvailable,
      realms: buildRealmIndex(
        titles,
        tables.histories.titles,
        tables.houses.liegeOf,
        tables.houses.aliveSet,
        tables.currentYear,
        tables.houses.primaryOf,
      ),
      currentYear: tables.currentYear,
    },
  };
}

// Full-size overlay canvas for the raster.
function createOverlayCanvas(data) {
  const canvas = document.createElement('canvas');
  canvas.width = data.W;
  canvas.height = data.H;
  canvas.className = 'map-overlay';
  canvas.style.width = `${data.W}px`;
  canvas.style.height = `${data.H}px`;
  return canvas;
}

// Writes the RGBA pixels of one overlay into `out` from a per-province group and colour table.
// Borders are drawn where the group or the county changes. Hidden pixels get alpha 0, so `out` may be reused.
function paintOverlay(out, data, grp, colors) {
  const { W, H, ids, county } = data;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const id = ids[i];
      const g = grp[id];
      const k = i * 4;
      if (g === INVISIBLE) {
        out[k + 3] = 0;
        continue;
      }

      // 2 = group border, 1 = county border, 0 = none (right and bottom neighbours only).
      let level = 0;
      if (x + 1 < W) {
        const j = ids[i + 1];
        const gj = grp[j];
        if (gj !== INVISIBLE) {
          if (gj !== g) level = 2;
          else if (county[j] !== county[id]) level = 1;
        }
      }
      if (level < 2 && y + 1 < H) {
        const j = ids[i + W];
        const gj = grp[j];
        if (gj !== INVISIBLE) {
          if (gj !== g) level = 2;
          else if (county[j] !== county[id] && level < 1) level = 1;
        }
      }

      if (level === 2) {
        out[k] = 30;
        out[k + 1] = 30;
        out[k + 2] = 30;
        out[k + 3] = 217; // rgba(30,30,30,0.85)
      } else if (level === 1) {
        // County border: the fill colour, slightly darker, so it stays discreet when zoomed out.
        const o = id * 4;
        out[k] = colors[o] * 0.8;
        out[k + 1] = colors[o + 1] * 0.8;
        out[k + 2] = colors[o + 2] * 0.8;
        out[k + 3] = colors[o + 3];
      } else {
        const o = id * 4;
        out[k] = colors[o];
        out[k + 1] = colors[o + 1];
        out[k + 2] = colors[o + 2];
        out[k + 3] = colors[o + 3];
      }
    }
  }
}

// Colours every pixel of the raster for one mode.
function buildOverlay(data, key) {
  const { W, H } = data;
  const canvas = createOverlayCanvas(data);
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(W, H);
  const { grp, colors } = data.modes[key];
  paintOverlay(image.data, data, grp, colors);
  ctx.putImageData(image, 0, 0);
  return canvas;
}

// Hash of a house id to a stable colour: hue from the hash, hue 40-320, saturation 25-40%, lightness 62-73%.
function houseRgb(id) {
  let x = Math.imul(id ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x = (x ^ (x >>> 16)) >>> 0;
  // Hues avoid reds (kept for the player's house), muted so the player's house stands out.
  const hue = 40 + (x % 280);
  const sat = 25 + ((x >>> 9) % 16);
  const light = 62 + ((x >>> 18) % 12);
  return hslToRgb(hue, sat / 100, light / 100);
}

function hslToRgb(hue, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = hue / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(hp) % 6];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

// Colour of a house for Évolution mode: the player's house in red.
const houseColors = new Map();
function groupRgb(house, playerHouse) {
  if (house === NO_HOUSE) return NO_HOUSE_RGB;
  if (house === playerHouse) return PLAYER_RGB;
  let rgb = houseColors.get(house);
  if (!rgb) {
    rgb = houseRgb(house);
    houseColors.set(house, rgb);
  }
  return rgb;
}

// Terres de la dynastie: colours of the two ramps (acquisition: light to dark; duration: light to dark blue).
const ACQ_FROM = parseHex('#f6e7c1');
const ACQ_TO = parseHex('#7a3b0c');
const DUR_FROM = parseHex('#e3eef9');
const DUR_TO = parseHex('#08306b');

// Linear mix of two RGB colours, t from 0 to 1.
function mixRgb(from, to, t) {
  return from.map((v, i) => Math.round(v + (to[i] - v) * t));
}

// Colour of an acquisition reign on the ramp: reign 0 (before the first played ruler) is the lightest.
function reignRgb(reign, reigns) {
  return mixRgb(ACQ_FROM, ACQ_TO, reigns ? reign / reigns : 0);
}

// Colour of a duration class on the ramp (class 0 is the lightest).
function classRgb(c) {
  return mixRgb(DUR_FROM, DUR_TO, c / (DURATION_CLASSES - 1));
}

// Periods (start and end years) during which a member of the dynasty holds the county, up to the horizon.
function dynastyPeriods(hist, memberOf, horizon) {
  const periods = [];
  hist.years.forEach((start, i) => {
    if (start >= horizon || !memberOf(hist.holders[i])) return;
    const next = i + 1 < hist.years.length ? hist.years[i + 1] : horizon;
    const end = Math.min(next, horizon);
    if (end > start) periods.push({ start, end });
  });
  return periods;
}

// Dynasty record of a county from its periods: reign of the first entry (0 before the first played ruler),
// entry year, whole years held, and the year it was lost (null while still held at the horizon).
function countyRecord(periods, reigns, horizon) {
  if (periods.length === 0) return null;
  const first = periods[0].start;
  const last = periods[periods.length - 1];
  const total = periods.reduce((sum, p) => sum + p.end - p.start, 0);
  return {
    reign: reigns.filter((r) => r.start <= first).length,
    entry: Math.floor(first),
    years: Math.round(total),
    lost: last.end >= horizon ? null : Math.floor(last.end),
  };
}

// Quantile breaks of the duration classes (whole years, 5 classes), with the minimum and maximum.
function durationClasses(counties) {
  const values = [...counties.values()].map((rec) => rec.years).sort((a, b) => a - b);
  if (values.length === 0) return { breaks: [0, 0, 0, 0], min: 0, max: 0 };
  const at = (i) => values[Math.floor((i * (values.length - 1)) / DURATION_CLASSES)];
  return { breaks: [1, 2, 3, 4].map(at), min: values[0], max: values[values.length - 1] };
}

// Duration class of a county: the number of breaks at or below its years (0 to 4).
function classOf(classes, years) {
  return classes.breaks.filter((b) => years >= b).length;
}

// Dynasty lands: the played lineage (rulers in order), the dynasty of the first ruler's house, and for each
// county ever held by a member of that dynasty its record. `played` is false when the save has no lineage.
function buildDynasty(tables) {
  const reigns = tables.lineageRows
    .map((r) => ({ id: toId(r.id), name: r.name || `#${toId(r.id)}`, start: parseDate(r.date), house: toId(r.house) }))
    .filter((r) => r.id && Number.isFinite(r.start));
  const dynastyOfHouse = new Map(tables.houseRows.map((r) => [Number(r.id), toId(r.dynasty)]));
  const played = reigns.length > 0 ? dynastyOfHouse.get(reigns[0].house) ?? 0 : 0;
  if (!played) return { played: false, reigns: [], counties: new Map(), classes: durationClasses(new Map()) };

  const memberOf = (holder) => dynastyOfHouse.get(tables.houses.houseOf.get(holder)) === played;
  const horizon = Number.isFinite(tables.currentYear) ? tables.currentYear + 1 : 0;
  const counties = new Map();
  for (const [county, hist] of tables.histories.titles) {
    if (hist.tier !== 'County') continue;
    const rec = countyRecord(dynastyPeriods(hist, memberOf, horizon), reigns, horizon);
    if (rec) counties.set(county, rec);
  }
  return { played: true, reigns, counties, classes: durationClasses(counties) };
}

// Group and RGB of a county on the dynasty page; counties never held by the dynasty are grey (group NOT_DYNASTY).
function dynastyStyle(dyn, layer, county) {
  const rec = dyn.counties.get(county);
  if (!rec) return [NOT_DYNASTY, GREY];
  if (layer === SUB_DURATION) {
    const c = classOf(dyn.classes, rec.years);
    return [c, classRgb(c)];
  }
  return [rec.reign, reignRgb(rec.reign, dyn.reigns.length)];
}

// Overlay of one dynasty layer: counties coloured by their style, the other counties grey.
function buildDynastyOverlay(data, dyn, layer) {
  const { W, H, provIds, land, county } = data;
  const canvas = createOverlayCanvas(data);
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(W, H);
  const grp = new Int32Array(N).fill(INVISIBLE);
  const colors = new Uint8ClampedArray(N * 4);
  for (const id of provIds) {
    if (!land[id] || county[id] < 0) continue;
    const [g, [r, gg, b]] = dynastyStyle(dyn, layer, county[id]);
    grp[id] = g;
    const o = id * 4;
    colors[o] = r;
    colors[o + 1] = gg;
    colors[o + 2] = b;
    colors[o + 3] = OVERLAY_ALPHA;
  }
  paintOverlay(image.data, data, grp, colors);
  ctx.putImageData(image, 0, 0);
  return canvas;
}

// Tooltip sentence of a county held by the dynasty: entry reign and year, years held, year lost (omitted while held).
function dynastyTipText(rec, reigns) {
  const entry =
    rec.reign > 0
      ? t('dynasty.tip.reign', { k: rec.reign, name: reigns[rec.reign - 1].name, year: rec.entry })
      : t('dynasty.tip.before', { year: rec.entry });
  const parts = [entry, rec.years === 1 ? t('dynasty.tip.held1') : t('dynasty.tip.held', { n: rec.years })];
  if (rec.lost !== null) parts.push(t('dynasty.tip.lost', { year: rec.lost }));
  return parts.join(' · ');
}

// Legend of the acquisition layer: one entry per reign with counties (0 = before the first played ruler).
function reignLegendItems(dyn) {
  const counts = new Map();
  for (const rec of dyn.counties.values()) counts.set(rec.reign, (counts.get(rec.reign) ?? 0) + 1);
  return [...counts.keys()].sort((a, b) => a - b).map((k) => {
    const [r, g, b] = reignRgb(k, dyn.reigns.length);
    const ruler = dyn.reigns[k - 1];
    const label =
      k === 0
        ? h('span', null, t('dynasty.before'))
        : h('span', null, `${t('dynasty.reignNo', { k })} — `, plainLink('character', { id: ruler.id, name: ruler.name }));
    return h(
      'li',
      null,
      h('span', { class: 'map-swatch', style: `background:rgb(${r},${g},${b})` }),
      label,
      ` ${t('dynasty.counties', { n: counts.get(k) })}`,
    );
  });
}

// Legend of the duration layer: the five classes with their year ranges and county counts.
function durationLegendItems(dyn) {
  const { breaks, min, max } = dyn.classes;
  const counts = Array(DURATION_CLASSES).fill(0);
  for (const rec of dyn.counties.values()) counts[classOf(dyn.classes, rec.years)]++;
  return counts.map((n, c) => {
    const lo = c === 0 ? min : breaks[c - 1];
    const hi = c === DURATION_CLASSES - 1 ? max : Math.max(lo, breaks[c] - 1);
    const [r, g, b] = classRgb(c);
    return h(
      'li',
      null,
      h('span', { class: 'map-swatch', style: `background:rgb(${r},${g},${b})` }),
      t('dynasty.years', { lo, hi }),
      ` ${t('dynasty.counties', { n })}`,
    );
  });
}

// Legend of the dynasty page for its layer; empty without a played lineage.
function dynastyLegendItems(dyn, layer) {
  if (!dyn.played) return [];
  return layer === SUB_DURATION ? durationLegendItems(dyn) : reignLegendItems(dyn);
}

function notice(...children) {
  return h('div', { class: 'map-notice', role: 'note' }, ...children);
}

function assetsNotice(error) {
  return notice(
    h(
      'p',
      null,
      `${t('asset.missingA')} `,
      h('code', null, 'map/provinces.png'),
      ` ${t('asset.and')} `,
      h('code', null, 'map/provinces.json'),
      ` ${t('asset.missingB')}`,
    ),
    h('p', null, t('asset.generate')),
    h('pre', { class: 'map-command' }, 'python tools/ck3/export_map_assets.py --game-path "<dossier game de CK3>"'),
    h('p', { class: 'muted' }, t('error.detail', { detail: error?.message ?? error })),
  );
}

function tablesNotice(detail) {
  return notice(
    h('p', null, t('tables.missing')),
    h('p', { class: 'muted' }, t('error.detail', { detail })),
  );
}

function buildMap(data, modeKey) {
  const { W, H, ids, provinces, land, county, titles, modes } = data;
  const base = import.meta.env.BASE_URL;
  const view = { x: 0, y: 0, k: 1 };
  const tl = data.timeline;
  const dyn = data.dynasty;
  const evolution = modeKey === EVOLUTION;
  const dynastyMode = modeKey === DYNASTY;
  const maxYear = Number.isFinite(tl.currentYear) ? tl.currentYear : 0;
  // The slider starts at the game start: holders before it are only setup history, not played history.
  let minYear = maxYear;
  if (Number.isFinite(tl.startYear)) {
    const start = Number.isFinite(tl.minYear) ? Math.max(Math.floor(tl.minYear), tl.startYear) : tl.startYear;
    minYear = Math.min(start, maxYear);
  } else if (Number.isFinite(tl.minYear)) {
    minYear = Math.min(Math.floor(tl.minYear), maxYear);
  }
  // state.mode stays null until setMode() runs at the end, so setSub() does not repaint twice.
  const state = { mode: null, year: maxYear, sub: tl.realmsAvailable ? SUB_REALMS : SUB_HOUSES, layer: SUB_ACQ };
  const overlays = new Map();
  let overlayEl = null;
  let kmin = 0;
  let ready = false;
  let drag = null;
  let dragMoved = false;
  let clickTimer = 0;
  let hoverId = INVISIBLE;

  const terrain = h('img', {
    class: 'map-terrain',
    src: `${base}map/terrain.jpg`,
    alt: '',
    draggable: 'false',
    style: `width:${W}px;height:${H}px`,
  });
  const stage = h('div', { class: 'map-stage', style: `width:${W}px;height:${H}px` }, terrain);
  const tooltip = h('div', { class: 'map-tooltip is-hidden', role: 'tooltip' });
  const viewport = h('div', { class: 'map-viewport' }, stage, tooltip);
  const caption = h('p', { class: 'thumbcaption' });
  const figure = h('figure', { class: 'map-thumb' }, viewport, caption);
  // Évolution only: the legend sits under the map. Other pages have a Légende section instead.
  const legend = h('ul', { class: 'map-legend' });

  // Évolution control row: year slider, year, play/pause. Hidden in the other modes.
  const yearLabel = h('span', { class: 'map-year' }, String(maxYear));
  const playBtn = h('button', { type: 'button', class: 'map-play', onclick: () => togglePlay() }, t('play.play'));
  const yearInput = h('input', {
    type: 'range',
    class: 'map-year-range',
    min: String(minYear),
    max: String(maxYear),
    step: '1',
    value: String(maxYear),
    'aria-label': t('year.label'),
    oninput: () => {
      stopPlay();
      setYear(Number(yearInput.value));
    },
  });
  // Realms (reconstructed) or houses: the grouping of the Évolution overlay.
  const subButtons = new Map();
  const subButton = (key, label) => {
    const button = h('button', { type: 'button', class: 'map-sub-btn', 'aria-pressed': 'false', onclick: () => setSub(key) }, label);
    subButtons.set(key, button);
    return button;
  };
  const subBar = h(
    'div',
    { class: 'map-sub', role: 'group', 'aria-label': t('group.label') },
    subButton(SUB_REALMS, t('sub.realms')),
    subButton(SUB_HOUSES, t('sub.houses')),
  );
  subBar.hidden = !tl.realmsAvailable;
  const timelineBar = h(
    'div',
    { class: 'map-timeline', role: 'group', 'aria-label': t('year.label') },
    yearInput,
    yearLabel,
    playBtn,
    subBar,
  );
  // Always visible on the Évolution page; hidden on the other map pages.
  timelineBar.hidden = !evolution;

  // Terres de la dynastie: the two layers (acquisition by reign, duration). Hidden on the other map pages.
  const layerButtons = new Map();
  const layerButton = (key, label) => {
    const button = h('button', { type: 'button', class: 'map-sub-btn', 'aria-pressed': 'false', onclick: () => setLayer(key) }, label);
    layerButtons.set(key, button);
    return button;
  };
  const dynastyBar = h(
    'div',
    { class: 'map-timeline', role: 'group', 'aria-label': t('group.label') },
    h(
      'div',
      { class: 'map-sub', role: 'group', 'aria-label': t('group.label') },
      layerButton(SUB_ACQ, t('dynasty.sub.acq')),
      layerButton(SUB_DURATION, t('dynasty.sub.dur')),
    ),
  );
  dynastyBar.hidden = !dynastyMode;
  // One reusable overlay canvas per dynasty layer, built on first use.
  const dynastyCanvases = new Map();
  const getDynastyOverlay = (layer) => {
    let el = dynastyCanvases.get(layer);
    if (!el) {
      el = buildDynastyOverlay(data, dyn, layer);
      dynastyCanvases.set(layer, el);
    }
    return el;
  };

  // Évolution overlay: one reusable canvas and buffer, repainted for the current year only.
  const timelineCanvas = createOverlayCanvas(data);
  const timelineCtx = timelineCanvas.getContext('2d');
  const timelineImage = timelineCtx.createImageData(W, H);
  const frameGrp = new Int32Array(N).fill(INVISIBLE);
  const frameColors = new Uint8ClampedArray(N * 4);
  const realmColors = new Map();
  // Per county at state.year: { holder, group, ruler } (group = house, or realm title in realm mode); playerRealm.
  let frame = null;

  const wrapper = h('div', { class: 'map-wrap' }, timelineBar, dynastyBar, figure, ...(evolution || dynastyMode ? [legend] : []));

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
    stage.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
    if (overlayEl) overlayEl.style.imageRendering = view.k > 2 ? 'pixelated' : '';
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

  // Raster pixel under the pointer, or null outside the map.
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
    hoverId = INVISIBLE;
    tooltip.classList.add('is-hidden');
  }

  function tooltipLines(id) {
    const p = provinces.get(id);
    const lines = [h('strong', null, p.name || t('tip.province', { id }))];
    if (!land[id]) {
      lines.push(h('div', { class: 'muted' }, KIND_KEYS[p.kind] ? t(KIND_KEYS[p.kind]) : p.kind));
      return lines;
    }
    const c = titles.get(county[id]);
    // Dynasty counties get the dynasty sentence; the other counties keep the generic tooltip below.
    const rec = state.mode === DYNASTY ? dyn.counties.get(county[id]) : undefined;
    if (rec) {
      lines.push(h('div', null, t('tip.county'), c.name));
      lines.push(h('div', null, dynastyTipText(rec, dyn.reigns)));
      return lines;
    }
    if (state.mode === EVOLUTION) {
      if (c) lines.push(h('div', null, t('tip.county'), c.name));
      const info = frame?.info.get(county[id]);
      const holder = info?.holder ?? 0;
      lines.push(
        h('div', null, t('tip.holderAt', { year: state.year }), holder ? (tl.holderNames.get(holder) || `#${holder}`) : t('tip.none')),
      );
      if (state.sub === SUB_REALMS) {
        if (info && info.ruler) {
          const ruler = tl.holderNames.get(info.ruler) || `#${info.ruler}`;
          const realm = titles.get(info.group)?.name || String(info.group);
          lines.push(h('div', null, t('tip.sovereign'), `${ruler} (${realm})`));
        }
      } else if (info && info.group > 0) {
        lines.push(h('div', null, t('tip.house'), tl.houseNames.get(info.group) || String(info.group)));
      }
      return lines;
    }
    if (c) {
      lines.push(h('div', null, t('tip.county'), c.name));
      if (c.holderName) lines.push(h('div', null, t('tip.holder'), c.holderName));
    }
    const g = modes[state.mode].grp[id];
    if (g !== INVISIBLE) {
      lines.push(h('div', null, `${t(MODE_BY_KEY[state.mode].unit)} : `, data.groupName(state.mode, g)));
    }
    return lines;
  }

  function updateTip(hit) {
    if (!hit || hit.id === 0 || !provinces.has(hit.id)) {
      hideTip();
      return;
    }
    if (hit.id !== hoverId) {
      hoverId = hit.id;
      tooltip.replaceChildren(...tooltipLines(hit.id));
    }
    tooltip.classList.remove('is-hidden');
    let left = hit.px + 14;
    if (left + tooltip.offsetWidth > viewport.clientWidth) {
      left = Math.max(0, hit.px - tooltip.offsetWidth - 14);
    }
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${hit.py + 14}px`;
  }

  function getOverlay(key) {
    let el = overlays.get(key);
    if (!el) {
      el = buildOverlay(data, key);
      // Each overlay is a full-size canvas (~42 MB): keep only the two most recent ones.
      if (overlays.size >= 2) overlays.delete(overlays.keys().next().value);
      overlays.set(key, el);
    }
    return el;
  }

  function showOverlay(el) {
    if (overlayEl !== el) {
      if (overlayEl) stage.replaceChild(el, overlayEl);
      else stage.append(el);
      overlayEl = el;
    }
    apply();
  }

  // Colour of a group in the Évolution overlay: a realm's title colour (hash when missing), or a house colour.
  function frameRgb(group, realmMode) {
    if (group === NO_HOUSE) return NO_HOUSE_RGB;
    if (!realmMode) return groupRgb(group, tl.playerHouse);
    let rgb = realmColors.get(group);
    if (!rgb) {
      rgb = titles.get(group)?.color ?? houseRgb(group);
      realmColors.set(group, rgb);
    }
    return rgb;
  }

  // Évolution: colours each county by the house of its holder, or in realm mode by the realm of its
  // holder (reconstructed through liege titles), at state.year.
  function computeFrame() {
    const year = state.year;
    const realmMode = state.sub === SUB_REALMS;
    const index = tl.realms;
    // Realm title per top ruler, memoized for this frame.
    const realmOfRuler = new Map();
    const realmOf = (ruler) => {
      let t = realmOfRuler.get(ruler);
      if (t === undefined) {
        t = index.topTitleOf(ruler, year);
        realmOfRuler.set(ruler, t);
      }
      return t;
    };
    const info = new Map();
    for (const [county, hist] of tl.counties) {
      const holder = holderAt(hist, year);
      if (!realmMode) {
        info.set(county, { holder, group: tl.houseOf.get(holder) ?? NO_HOUSE, ruler: 0 });
      } else if (!holder) {
        info.set(county, { holder, group: NO_HOUSE, ruler: 0 });
      } else {
        const ruler = index.topRuler(holder, year);
        info.set(county, { holder, group: realmOf(ruler) || county, ruler });
      }
    }
    const playerRealm = realmMode && tl.playerChar ? realmOf(index.topRuler(tl.playerChar, year)) : 0;
    const sums = new Map();
    for (const id of data.provIds) {
      if (!land[id] || county[id] < 0) continue;
      const group = info.get(county[id])?.group ?? NO_HOUSE;
      frameGrp[id] = group;
      const [r, g, b] = frameRgb(group, realmMode);
      const o = id * 4;
      frameColors[o] = r;
      frameColors[o + 1] = g;
      frameColors[o + 2] = b;
      frameColors[o + 3] = group === NO_HOUSE ? NO_HOUSE_ALPHA : OVERLAY_ALPHA;
      sums.set(group, (sums.get(group) ?? 0) + data.pixelCount[id]);
    }
    frame = { info, sums, playerRealm };
    paintOverlay(timelineImage.data, data, frameGrp, frameColors);
    timelineCtx.putImageData(timelineImage, 0, 0);
  }

  // Realm legend: the 12 largest realms by pixel count; the player's realm first when present.
  function realmLegendItems() {
    const { sums, playerRealm } = frame;
    let top = [...sums.entries()]
      .filter(([group]) => group > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, REALM_LEGEND_SIZE)
      .map(([group]) => group);
    if (playerRealm > 0 && sums.has(playerRealm)) {
      top = [playerRealm, ...top.filter((g) => g !== playerRealm)].slice(0, REALM_LEGEND_SIZE);
    }
    return top.map((realm) => {
      const [r, g, b] = frameRgb(realm, true);
      const name = titles.get(realm)?.name || String(realm);
      return h(
        'li',
        null,
        h('span', { class: 'map-swatch', style: `background:rgb(${r},${g},${b})` }),
        plainLink('title', { id: realm, name }),
      );
    });
  }

  // House legend: player's house first (when present at the year), then the largest other houses by pixel count.
  function houseLegendItems() {
    const { sums } = frame;
    const ph = tl.playerHouse;
    const others = [...sums.entries()]
      .filter(([house]) => house > 0 && house !== ph)
      .sort((a, b) => b[1] - a[1])
      .slice(0, HOUSE_LEGEND_SIZE)
      .map(([house]) => house);
    const houses = ph > 0 && sums.has(ph) ? [ph, ...others] : others;
    return houses.map((house) => {
      const [r, g, b] = groupRgb(house, ph);
      const name = tl.houseNames.get(house) || String(house);
      return h(
        'li',
        null,
        h('span', { class: 'map-swatch', style: `background:rgb(${r},${g},${b})` }),
        plainLink('house', { id: house, name }),
      );
    });
  }

  function timelineLegendItems() {
    return state.sub === SUB_REALMS ? realmLegendItems() : houseLegendItems();
  }

  function captionOf(key) {
    if (key === EVOLUTION && state.sub === SUB_REALMS) return t('realms.caption');
    if (key === DYNASTY) return dyn.played ? t(state.layer === SUB_DURATION ? 'dynasty.caption.dur' : 'dynasty.caption.acq') : t('dynasty.noLineage');
    return modeCaption(MODE_BY_KEY[key]);
  }

  // Slider and playback repaints are coalesced: one per animation frame, always for the latest year.
  let frameQueued = 0;
  function requestPaint() {
    if (frameQueued) return;
    frameQueued = requestAnimationFrame(() => {
      frameQueued = 0;
      if (state.mode !== EVOLUTION) return;
      computeFrame();
      legend.replaceChildren(...timelineLegendItems());
    });
  }

  function setYear(year) {
    state.year = year;
    yearInput.value = String(year);
    yearLabel.textContent = String(year);
    hideTip();
    requestPaint();
  }

  let playTimer = 0;
  function stopPlay() {
    if (playTimer) clearInterval(playTimer);
    playTimer = 0;
    playBtn.textContent = t('play.play');
  }

  function togglePlay() {
    if (playTimer) {
      stopPlay();
      return;
    }
    if (state.year >= maxYear) setYear(minYear);
    playBtn.textContent = t('play.pause');
    playTimer = setInterval(() => {
      if (!wrapper.isConnected) {
        stopPlay();
        return;
      }
      if (state.year + YEAR_STEP >= maxYear) {
        setYear(maxYear);
        stopPlay();
      } else {
        setYear(state.year + YEAR_STEP);
      }
    }, PLAY_DELAY);
  }

  // The page shows one fixed mode: this runs once, at the end of buildMap().
  function setMode(key) {
    state.mode = key;
    hideTip();
    stopPlay();
    timelineBar.hidden = key !== EVOLUTION;
    dynastyBar.hidden = key !== DYNASTY;
    if (key === EVOLUTION) {
      computeFrame();
      showOverlay(timelineCanvas);
      legend.replaceChildren(...timelineLegendItems());
    } else if (key === DYNASTY) {
      showOverlay(getDynastyOverlay(state.layer));
      legend.replaceChildren(...dynastyLegendItems(dyn, state.layer));
    } else {
      showOverlay(getOverlay(key));
    }
    caption.textContent = `${captionOf(key)} ${t('hint')}`;
  }

  // Terres de la dynastie layer (acquisition or duration): highlights its button and repaints when shown.
  function setLayer(key) {
    state.layer = key;
    hideTip();
    for (const [k, b] of layerButtons) {
      const on = k === key;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    if (state.mode === DYNASTY) {
      showOverlay(getDynastyOverlay(key));
      legend.replaceChildren(...dynastyLegendItems(dyn, key));
      caption.textContent = `${captionOf(DYNASTY)} ${t('hint')}`;
    }
  }

  // Évolution grouping: realms (reconstructed) or houses. Repaints at once when Évolution is shown.
  function setSub(key) {
    state.sub = key;
    hideTip();
    for (const [k, b] of subButtons) {
      const on = k === key;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    if (state.mode === EVOLUTION) {
      computeFrame();
      legend.replaceChildren(...timelineLegendItems());
      caption.textContent = `${captionOf(state.mode)} ${t('hint')}`;
    }
  }

  // Pointer handling: drag to pan, wheel to zoom, double-click to zoom in, click to open a county.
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
    if (e.detail > 1) return;
    const hit = pick(e.clientX, e.clientY);
    if (!hit || !land[hit.id] || county[hit.id] < 0) return;
    const target = `#/title/${county[hit.id]}`;
    clearTimeout(clickTimer);
    clickTimer = setTimeout(() => {
      window.location.hash = target;
    }, CLICK_DELAY);
  });

  viewport.addEventListener('dblclick', (e) => {
    clearTimeout(clickTimer);
    const r = viewport.getBoundingClientRect();
    zoomAt(e.clientX - r.left, e.clientY - r.top, ZOOM_STEP * ZOOM_STEP);
  });

  // The viewport has no size until it is attached: the initial view is set on the first real size.
  const ro = new ResizeObserver(() => {
    if (!viewport.isConnected) {
      ro.disconnect();
      return;
    }
    const vw = viewport.clientWidth;
    if (vw === 0) return;
    kmin = vw / W;
    if (!ready) {
      ready = true;
      const f = data.focus;
      if (f) {
        view.k = clampK(2);
        view.x = vw / 2 - f.x * view.k;
        view.y = viewport.clientHeight / 2 - f.y * view.k;
      } else {
        view.k = kmin;
        view.x = 0;
        view.y = 0;
      }
    } else {
      view.k = clampK(view.k);
    }
    clamp();
    apply();
  });
  ro.observe(viewport);

  setSub(state.sub);
  setLayer(state.layer);
  setMode(modeKey);
  return wrapper;
}

// Légende of a non-Évolution page: the LEGEND_GROUPS groups covering the most counties.
function legendSection(data, key) {
  const mode = MODE_BY_KEY[key];
  const { counties, rgb } = data.modes[key];
  const ranked = [...counties.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  if (ranked.length === 0) return null;
  const rows = ranked.slice(0, LEGEND_GROUPS).map(([g, count]) => {
    const [r, gg, b] = rgb.get(g) ?? GREY;
    const name = data.groupName(key, g);
    // Only titles have a page here; cultures, faiths and the "no sovereign" group are plain text.
    const label = mode.link === 'title' && g !== NO_SOVEREIGN ? link('title', { id: g, name }) : h('span', null, name);
    return [h('span', { class: 'map-swatch', style: `background:rgb(${r},${gg},${b})` }), label, String(count)];
  });
  const rest = ranked.length - rows.length;
  return section(
    t('legend.title'),
    wikitable([t('legend.colour'), t(mode.unit), t('legend.counties')], rows, { className: 'map-legend-table' }),
    rest > 0 ? h('p', { class: 'muted' }, t('legend.others', { n: rest })) : null,
  );
}

// Links to every map page except the current one.
function otherMapsSection(current) {
  const items = MODES.filter((mode) => mode.key !== current.key).map((mode) =>
    h('li', null, h('a', { href: mode.hash }, modeTitle(mode))),
  );
  return section(t('nav.otherMaps'), h('ul', null, items));
}

export async function render(root, params = {}) {
  const mode = MODE_BY_KEY[params.mode] ?? MODES[0];
  document.title = `${modeTitle(mode)} — ${t('page.suffix')}`;
  const assetsPromise = loadAssets().then(
    (value) => ({ value }),
    (error) => ({ error }),
  );
  const tables = await loadTables(mode.key);
  const assets = await assetsPromise;
  const lead = h('div', null, h('p', null, modeLead(mode)));
  const others = otherMapsSection(mode);

  if (assets.error) {
    console.error(assets.error);
    root.append(article(modeTitle(mode), { lead }, section(t('section.map'), assetsNotice(assets.error)), others));
    return;
  }
  if (tables.missing) {
    root.append(article(modeTitle(mode), { lead }, section(t('section.map'), tablesNotice(tables.detail)), others));
    return;
  }

  const data = buildModel(assets.value, tables);
  const legend = mode.key === EVOLUTION || mode.key === DYNASTY ? null : legendSection(data, mode.key);
  root.append(article(modeTitle(mode), { lead }, section(t('section.map'), buildMap(data, mode.key)), legend, others));
}
