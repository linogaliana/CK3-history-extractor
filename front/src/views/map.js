import './map.css';
import { query } from '../db.js';
import { h, link, article, section, wikitable } from '../ui.js';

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
const REALM_DEPTH = 8;
const TIER_RANK = { Empire: 4, Kingdom: 3, Duchy: 2, County: 1 };
const PLAYER_RGB = [0xc1, 0x28, 0x38];
const NO_HOUSE = -2;
const NO_HOUSE_RGB = [0xcf, 0xca, 0xc0];
const NO_HOUSE_ALPHA = 110;
const YEAR_STEP = 2;
const PLAY_DELAY = 120;
const HOUSE_CHUNK = 5000;
const HINT =
  'Molette : zoom. Glisser : déplacement. Double-clic : zoom avant. Clic sur une province : ouvre son comté.';

// One page per mode. `hash` is the page route, `title` and `lead` head the page, `caption` sits under the map.
const MODES = [
  {
    key: 'politique',
    unit: 'Royaume',
    link: 'title',
    hash: '#/map',
    title: 'Carte politique',
    lead: 'Carte politique de la partie, reconstruite à partir de la carte du jeu et de la sauvegarde. Chaque comté est colorié selon le royaume qui le contrôle ; les comtés sans souverain sont gris.',
    caption: 'Carte politique : chaque comté est coloré selon le royaume qui le contrôle. Les comtés sans souverain sont gris.',
  },
  {
    key: 'duches',
    unit: 'Duché',
    link: 'title',
    hash: '#/map/duches',
    title: 'Carte des duchés de droit',
    lead: 'Carte des duchés de droit de la partie, reconstruite à partir de la carte du jeu et de la sauvegarde. Chaque comté est colorié selon son duché de droit.',
    caption: 'Duchés de droit : chaque comté est coloré selon son duché de droit.',
  },
  {
    key: 'royaumes',
    unit: 'Royaume',
    link: 'title',
    hash: '#/map/royaumes',
    title: 'Carte des royaumes de droit',
    lead: 'Carte des royaumes de droit de la partie, reconstruite à partir de la carte du jeu et de la sauvegarde. Chaque comté est colorié selon son royaume de droit.',
    caption: 'Royaumes de droit : chaque comté est coloré selon son royaume de droit.',
  },
  {
    key: 'empires',
    unit: 'Empire',
    link: 'title',
    hash: '#/map/empires',
    title: 'Carte des empires de droit',
    lead: 'Carte des empires de droit de la partie, reconstruite à partir de la carte du jeu et de la sauvegarde. Chaque comté est colorié selon son empire de droit.',
    caption: 'Empires de droit : chaque comté est coloré selon son empire de droit.',
  },
  {
    key: 'cultures',
    unit: 'Culture',
    link: 'culture',
    hash: '#/map/cultures',
    title: 'Carte culturelle',
    lead: 'Carte culturelle de la partie, reconstruite à partir de la carte du jeu et de la sauvegarde. Chaque comté est colorié selon sa culture.',
    caption: 'Carte culturelle : chaque comté est coloré selon sa culture.',
  },
  {
    key: 'fois',
    unit: 'Foi',
    link: 'faith',
    hash: '#/map/religions',
    title: 'Carte religieuse',
    lead: 'Carte religieuse de la partie, reconstruite à partir de la carte du jeu et de la sauvegarde. Chaque comté est colorié selon sa foi.',
    caption: 'Carte religieuse : chaque comté est coloré selon sa foi.',
  },
  {
    key: EVOLUTION,
    unit: 'Maison',
    link: 'house',
    hash: '#/map/evolution',
    title: 'Évolution de la carte',
    lead: 'Évolution de la carte au fil des années : chaque comté est colorié selon la maison de son titulaire à l’année choisie, ou selon le royaume reconstitué qui le contrôle. Le curseur et la lecture permettent de parcourir le temps ; la maison du joueur est en rouge.',
    caption:
      'Évolution : chaque comté est coloré selon la maison de son titulaire à l’année choisie ; la maison du joueur est en rouge.',
  },
];
// Number of groups listed in the Légende section of the non-Évolution pages.
const LEGEND_GROUPS = 20;
const REALMS_CAPTION =
  'Évolution, royaumes reconstitués : chaque comté est coloré selon le titre de son souverain à l’année choisie. On part du titulaire du comté, on remonte à chaque titre de suzerain (le titre de son suzerain à l’année choisie) et à son titulaire, jusqu’au souverain indépendant ; la couleur est celle de son plus haut titre. Limite : la sauvegarde ne garde que le suzerain qu’un vassal avait à sa mort ; un vassal qui a changé de suzerain au cours de sa vie est donc rattaché à ce dernier.';
const MODE_BY_KEY = Object.fromEntries(MODES.map((m) => [m.key, m]));

const KIND_LABEL = { land: 'Terre', sea: 'Mer', lake: 'Lac', river: 'Rivière', impassable: 'Infranchissable' };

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
    img.onerror = () => reject(new Error(`Image absente : ${url}`));
    img.src = url;
  });
}

// Province raster (ids decoded from R + 256 G) and the province metadata.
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

// Positive integer id from DuckDB or JSON, 0 when unusable (ids are interpolated in SQL).
const toId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : 0;
};

// "Y.M.D" to a float year (Y + (M-1)/12 + (D-1)/365), NaN when malformed.
function parseDate(s) {
  const parts = String(s ?? '').split('.').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return NaN;
  const [y, m, d] = parts;
  return y + (m - 1) / 12 + (d - 1) / 365;
}

// Per title: holder history as sorted typed arrays (years, holder ids, 0 = none), with its tier.
function parseHistories(rows) {
  const titles = new Map();
  const holderNames = new Map();
  let minYear = Infinity;
  for (const r of rows) {
    let entries;
    try {
      entries = JSON.parse(r.history ?? '[]');
    } catch {
      continue;
    }
    if (!Array.isArray(entries)) continue;
    const items = [];
    for (const e of entries) {
      const year = parseDate(e?.[0]);
      if (!Number.isFinite(year)) continue;
      const holder = e[1];
      const hid = toId(holder?.id);
      if (hid && holder.name) holderNames.set(hid, String(holder.name));
      items.push([year, hid]);
    }
    if (items.length === 0) continue;
    items.sort((a, b) => a[0] - b[0]);
    titles.set(Number(r.id), {
      tier: r.tier ?? '',
      years: Float64Array.from(items, (it) => it[0]),
      holders: Int32Array.from(items, (it) => it[1]),
    });
    // The slider starts at the first county entry (higher titles may begin earlier).
    if (r.tier === 'County') minYear = Math.min(minYear, items[0][0]);
  }
  return { titles, holderNames, minYear };
}

// House of each holder (character id to house id) and house names, plus the player's house.
// Liege title (for dead holders) and living flags feed the realm reconstruction; without the
// liege_title / dead columns (older extractor output) realms are unavailable.
async function loadHouses(titleHists, playerCharId) {
  const holderSet = new Set();
  for (const hist of titleHists.values()) {
    for (const hid of hist.holders) if (hid) holderSet.add(hid);
  }
  const holderIds = [...holderSet];
  const houseOf = new Map();
  const houseNames = new Map();
  const liegeOf = new Map();
  const aliveSet = new Set();
  const primaryOf = new Map(); // first title of the domain = primary title
  const fetchChars = async (ids, extra) => {
    const cols = `id, house.id AS house, house.name AS house_name${extra ? ', liege_title, dead, titles[1].id AS primary_title' : ''}`;
    const rows = [];
    for (let i = 0; i < ids.length; i += HOUSE_CHUNK) {
      const list = ids.slice(i, i + HOUSE_CHUNK).join(',');
      rows.push(...(await query(`SELECT ${cols} FROM characters WHERE id IN (${list})`)));
    }
    return rows;
  };
  let holderRows;
  let realmsAvailable = true;
  try {
    holderRows = await fetchChars(holderIds, true);
  } catch {
    realmsAvailable = false;
    holderRows = await fetchChars(holderIds, false);
  }
  const addRows = (rows) => {
    for (const r of rows) {
      const house = Number(r.house); // null or missing gives 0 or NaN: no house
      if (!(house > 0)) continue;
      houseOf.set(Number(r.id), house);
      houseNames.set(house, r.house_name ?? '');
    }
  };
  addRows(holderRows);
  if (realmsAvailable) {
    for (const r of holderRows) {
      const id = Number(r.id);
      const liege = toId(r.liege_title);
      if (liege) liegeOf.set(id, liege);
      if (!r.dead) aliveSet.add(id);
      const primary = toId(r.primary_title);
      if (primary) primaryOf.set(id, primary);
    }
  }
  let playerHouse = NO_HOUSE;
  if (playerCharId) {
    const rows = await query(
      `SELECT id, house.id AS house, house.name AS house_name FROM characters WHERE id = ${playerCharId}`,
    );
    addRows(rows);
    playerHouse = houseOf.get(playerCharId) ?? NO_HOUSE;
  }
  return { houseOf, houseNames, playerHouse, liegeOf, aliveSet, primaryOf, realmsAvailable };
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

// Missing provinces table is reported as `missing`; other query errors propagate to the router.
async function loadTables(modeKey) {
  const evolution = modeKey === EVOLUTION;
  let provinceRows;
  try {
    provinceRows = await query('SELECT id, barony_id FROM provinces');
  } catch (err) {
    return { missing: true, detail: err?.message ?? String(err) };
  }
  const [titleRows, cultureRows, faithRows, playerRows, historyRows, metaRows] = await Promise.all([
    query(
      'SELECT id, key, name, tier, color, de_jure.id AS de_jure, de_facto.id AS de_facto, holder.id AS holder_id, holder.name AS holder_name, culture.id AS culture, faith.id AS faith FROM titles',
    ),
    query('SELECT id, name, color FROM cultures'),
    query('SELECT id, name, color FROM faiths'),
    query('SELECT character_id FROM players').catch(() => []),
    // Holder history is kept for counties and the titles above them; absent in older saves, so failures are tolerated.
    evolution
      ? query("SELECT id, tier, history FROM titles WHERE tier IN ('County', 'Duchy', 'Kingdom', 'Empire')").catch(() => [])
      : Promise.resolve([]),
    query('SELECT current_year FROM meta').catch(() => []),
  ]);
  const histories = parseHistories(historyRows);
  const houses = evolution ? await loadHouses(histories.titles, toId(playerRows[0]?.character_id)) : noHouses();
  const currentYear = Math.floor(Number(metaRows[0]?.current_year));
  return { provinceRows, titleRows, cultureRows, faithRows, playerRows, histories, houses, currentYear };
}

// Holder index over the titles above barony, and the realm reconstruction. The liege of a holder is the
// holder of its liege title: liege_title for dead holders; for living ones, the de facto liege of their
// primary title (their highest-tier title at the current year), or none when independent.
function buildRealmIndex(titles, titleHists, liegeOf, aliveSet, currentYear, primaryOf = new Map()) {
  const holderTitles = new Map();
  for (const [tid, hist] of titleHists) {
    for (const hid of hist.holders) {
      if (!hid) continue;
      let set = holderTitles.get(hid);
      if (!set) holderTitles.set(hid, (set = new Set()));
      set.add(tid);
    }
  }
  const holderOfTitle = (tid, year) => {
    const hist = titleHists.get(tid);
    return hist ? holderAt(hist, year) : 0;
  };
  // Highest-tier title the ruler holds at the year (lowest id on ties), 0 when none.
  const topTitleOf = (ruler, year) => {
    let best = 0;
    let bestRank = 0;
    const own = liegeOf.get(ruler) ?? 0; // a dead independent ruler's own primary title
    const main = primaryOf.get(ruler) ?? 0; // first title of the domain
    for (const tid of holderTitles.get(ruler) ?? []) {
      const hist = titleHists.get(tid);
      const tier = TIER_RANK[hist.tier] ?? 0;
      if (tier === 0) continue;
      // Among titles of the same tier, prefer the primary one (e.g. Eire over a held HRE).
      const primary = tid === main || tid === own;
      const rank = tier * 2 + (primary ? 1 : 0);
      if (!(rank > bestRank || (rank === bestRank && tid < best))) continue;
      if (holderAt(hist, year) !== ruler) continue;
      best = tid;
      bestRank = rank;
    }
    return best;
  };
  // Liege title of a holder, 0 when independent. Living holders: de facto liege of their primary title.
  const liegeCache = new Map();
  const liegeTitleOf = (holder) => {
    let liege = liegeCache.get(holder);
    if (liege !== undefined) return liege;
    liege = liegeOf.get(holder) ?? 0;
    if (!liege && aliveSet.has(holder)) {
      const primary = topTitleOf(holder, currentYear);
      const de = primary ? titles.get(primary)?.deFacto : 0;
      liege = de > 0 ? de : 0;
    }
    liegeCache.set(holder, liege);
    return liege;
  };
  // Independent ruler above a holder: follow liege titles up, depth-limited and cycle-safe.
  const topRuler = (holder, year) => {
    let cur = holder;
    const seen = new Set([cur]);
    for (let depth = 0; depth < REALM_DEPTH; depth++) {
      const liege = liegeTitleOf(cur);
      if (!liege) break;
      const next = holderOfTitle(liege, year);
      if (!next || next === cur || seen.has(next)) break;
      seen.add(next);
      cur = next;
    }
    return cur;
  };
  return { topRuler, topTitleOf };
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
    if (g === NO_SOVEREIGN) return 'Sans souverain';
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
    timeline: {
      counties: new Map([...tables.histories.titles].filter(([, hist]) => hist.tier === 'County')),
      holderNames: tables.histories.holderNames,
      minYear: tables.histories.minYear,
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

// Holder of a county at a year: the last history entry dated on or before the end of that year, 0 when none.
function holderAt(hist, year) {
  const limit = year + 0.999;
  let lo = 0;
  let hi = hist.years.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (hist.years[mid] <= limit) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found < 0 ? 0 : hist.holders[found];
}

function notice(...children) {
  return h('div', { class: 'map-notice', role: 'note' }, ...children);
}

function assetsNotice(error) {
  return notice(
    h('p', null, 'La carte ne peut pas être affichée : les fichiers ', h('code', null, 'map/provinces.png'), ' et ', h('code', null, 'map/provinces.json'), ' sont introuvables.'),
    h('p', null, 'Générez-les une fois par machine avec :'),
    h('pre', { class: 'map-command' }, 'python tools/export_map_assets.py --game-path "<dossier game de CK3>"'),
    h('p', { class: 'muted' }, `Détail : ${error?.message ?? error}`),
  );
}

function tablesNotice(detail) {
  return notice(
    h('p', null, 'Les données de provinces sont absentes de la base. Relancez l’extracteur avec --parquet front/public/data pour régénérer les tables, puis rechargez la page.'),
    h('p', { class: 'muted' }, `Détail : ${detail}`),
  );
}

function buildMap(data, modeKey) {
  const { W, H, ids, provinces, land, county, titles, modes } = data;
  const base = import.meta.env.BASE_URL;
  const view = { x: 0, y: 0, k: 1 };
  const tl = data.timeline;
  const evolution = modeKey === EVOLUTION;
  const maxYear = Number.isFinite(tl.currentYear) ? tl.currentYear : 0;
  const minYear = Number.isFinite(tl.minYear) ? Math.min(Math.floor(tl.minYear), maxYear) : maxYear;
  // state.mode stays null until setMode() runs at the end, so setSub() does not repaint twice.
  const state = { mode: null, year: maxYear, sub: tl.realmsAvailable ? SUB_REALMS : SUB_HOUSES };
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
  const playBtn = h('button', { type: 'button', class: 'map-play', onclick: () => togglePlay() }, '▶ Lecture');
  const yearInput = h('input', {
    type: 'range',
    class: 'map-year-range',
    min: String(minYear),
    max: String(maxYear),
    step: '1',
    value: String(maxYear),
    'aria-label': 'Année',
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
    { class: 'map-sub', role: 'group', 'aria-label': 'Regroupement' },
    subButton(SUB_REALMS, 'Royaumes (reconstitués)'),
    subButton(SUB_HOUSES, 'Maisons'),
  );
  subBar.hidden = !tl.realmsAvailable;
  const timelineBar = h(
    'div',
    { class: 'map-timeline', role: 'group', 'aria-label': 'Année' },
    yearInput,
    yearLabel,
    playBtn,
    subBar,
  );
  // Always visible on the Évolution page; hidden on the other map pages.
  timelineBar.hidden = !evolution;

  // Évolution overlay: one reusable canvas and buffer, repainted for the current year only.
  const timelineCanvas = createOverlayCanvas(data);
  const timelineCtx = timelineCanvas.getContext('2d');
  const timelineImage = timelineCtx.createImageData(W, H);
  const frameGrp = new Int32Array(N).fill(INVISIBLE);
  const frameColors = new Uint8ClampedArray(N * 4);
  const realmColors = new Map();
  // Per county at state.year: { holder, group, ruler } (group = house, or realm title in realm mode); playerRealm.
  let frame = null;

  const wrapper = h('div', { class: 'map-wrap' }, timelineBar, figure, ...(evolution ? [legend] : []));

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
    const lines = [h('strong', null, p.name || `Province ${id}`)];
    if (!land[id]) {
      lines.push(h('div', { class: 'muted' }, KIND_LABEL[p.kind] ?? p.kind));
      return lines;
    }
    const c = titles.get(county[id]);
    if (state.mode === EVOLUTION) {
      if (c) lines.push(h('div', null, 'Comté : ', c.name));
      const info = frame?.info.get(county[id]);
      const holder = info?.holder ?? 0;
      lines.push(
        h('div', null, `Titulaire en ${state.year} : `, holder ? (tl.holderNames.get(holder) || `#${holder}`) : 'aucun'),
      );
      if (state.sub === SUB_REALMS) {
        if (info && info.ruler) {
          const ruler = tl.holderNames.get(info.ruler) || `#${info.ruler}`;
          const realm = titles.get(info.group)?.name || String(info.group);
          lines.push(h('div', null, 'Souverain : ', `${ruler} (${realm})`));
        }
      } else if (info && info.group > 0) {
        lines.push(h('div', null, 'Maison : ', tl.houseNames.get(info.group) || String(info.group)));
      }
      return lines;
    }
    if (c) {
      lines.push(h('div', null, 'Comté : ', c.name));
      if (c.holderName) lines.push(h('div', null, 'Titulaire : ', c.holderName));
    }
    const g = modes[state.mode].grp[id];
    if (g !== INVISIBLE) {
      lines.push(h('div', null, `${MODE_BY_KEY[state.mode].unit} : `, data.groupName(state.mode, g)));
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
        link('title', { id: realm, name }),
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
        link('house', { id: house, name }),
      );
    });
  }

  function timelineLegendItems() {
    return state.sub === SUB_REALMS ? realmLegendItems() : houseLegendItems();
  }

  function captionOf(key) {
    if (key === EVOLUTION && state.sub === SUB_REALMS) return REALMS_CAPTION;
    return MODE_BY_KEY[key].caption;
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
    playBtn.textContent = '▶ Lecture';
  }

  function togglePlay() {
    if (playTimer) {
      stopPlay();
      return;
    }
    if (state.year >= maxYear) setYear(minYear);
    playBtn.textContent = '❚❚ Pause';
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
    if (key === EVOLUTION) {
      computeFrame();
      showOverlay(timelineCanvas);
      legend.replaceChildren(...timelineLegendItems());
    } else {
      showOverlay(getOverlay(key));
    }
    caption.textContent = `${captionOf(key)} ${HINT}`;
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
      caption.textContent = `${captionOf(state.mode)} ${HINT}`;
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
    'Légende',
    wikitable(['Couleur', mode.unit, 'Comtés'], rows, { className: 'map-legend-table' }),
    rest > 0 ? h('p', { class: 'muted' }, `et ${rest} autres`) : null,
  );
}

// Links to every map page except the current one.
function otherMapsSection(current) {
  const items = MODES.filter((mode) => mode.key !== current.key).map((mode) =>
    h('li', null, h('a', { href: mode.hash }, mode.title)),
  );
  return section('Autres cartes', h('ul', null, items));
}

export async function render(root, params = {}) {
  const mode = MODE_BY_KEY[params.mode] ?? MODES[0];
  document.title = `${mode.title} — Chronique`;
  const assetsPromise = loadAssets().then(
    (value) => ({ value }),
    (error) => ({ error }),
  );
  const tables = await loadTables(mode.key);
  const assets = await assetsPromise;
  const lead = h('div', null, h('p', null, mode.lead));
  const others = otherMapsSection(mode);

  if (assets.error) {
    console.error(assets.error);
    root.append(article(mode.title, { lead }, section('Carte', assetsNotice(assets.error)), others));
    return;
  }
  if (tables.missing) {
    root.append(article(mode.title, { lead }, section('Carte', tablesNotice(tables.detail)), others));
    return;
  }

  const data = buildModel(assets.value, tables);
  const legend = mode.key === EVOLUTION ? null : legendSection(data, mode.key);
  root.append(article(mode.title, { lead }, section('Carte', buildMap(data, mode.key)), legend, others));
}
