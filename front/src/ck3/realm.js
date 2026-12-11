import { query } from '../core/db.js';

// Realm reconstruction, shared by the Évolution map page and the chronicle.
// The functions below are moved unchanged from ck3/views/map.js; loadRealmData() wraps the queries for other pages.

// Rank of each tier in the realm index (higher is more important).
export const TIER_RANK = { Empire: 4, Kingdom: 3, Duchy: 2, County: 1 };
// Depth limit when following liege titles up to the independent ruler.
export const REALM_DEPTH = 8;
// House id of holders without a house (also used for counties without a holder).
export const NO_HOUSE = -2;
// Character ids per query, to keep the SQL lists short.
const HOUSE_CHUNK = 5000;

// Id column of a query row: null or missing gives -1 ("none").
const idOrNone = (v) => (v === null || v === undefined ? -1 : Number(v));

// Positive integer id from DuckDB or JSON, 0 when unusable (ids are interpolated in SQL).
export const toId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : 0;
};

// "Y.M.D" to a float year (Y + (M-1)/12 + (D-1)/365), NaN when malformed.
export function parseDate(s) {
  const parts = String(s ?? '').split('.').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return NaN;
  const [y, m, d] = parts;
  return y + (m - 1) / 12 + (d - 1) / 365;
}

// Per title: holder history as sorted typed arrays (years, holder ids, 0 = none), with its tier.
export function parseHistories(rows) {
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
export async function loadHouses(titleHists, playerCharId) {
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
// Holder index over the titles above barony, and the realm reconstruction. The liege of a holder is the
// holder of its liege title: liege_title for dead holders; for living ones, the de facto liege of their
// primary title (their highest-tier title at the current year), or none when independent.
export function buildRealmIndex(titles, titleHists, liegeOf, aliveSet, currentYear, primaryOf = new Map()) {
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
// Holder of a county at a year: the last history entry dated on or before the end of that year, 0 when none.
export function holderAt(hist, year) {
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

// Everything the realm reconstruction needs, for pages other than the map: title histories (County to Empire),
// titles with their de facto liege, the current year and the houses / liege data. Resolves to null when the
// history or liege data is unavailable (older extractor output).
// `realmAt(rulerId, year)` returns the Set of county ids whose top independent ruler is `rulerId` at `year`.
// The county to ruler table is computed once per year and cached.
export async function loadRealmData() {
  let historyRows;
  try {
    historyRows = await query(
      "SELECT id, tier, history FROM titles WHERE tier IN ('County', 'Duchy', 'Kingdom', 'Empire')",
    );
  } catch {
    return null;
  }
  const [titleRows, metaRows] = await Promise.all([
    query('SELECT id, name, tier, de_facto.id AS de_facto FROM titles'),
    query('SELECT current_year FROM meta').catch(() => []),
  ]);
  const histories = parseHistories(historyRows);
  // Player character 0: the house of the player is not needed here.
  const houses = await loadHouses(histories.titles, 0);
  if (!houses.realmsAvailable) return null;

  // Subset of the fields of map.js buildModel: the realm index only reads the de facto liege.
  const titles = new Map(
    titleRows.map((r) => {
      const id = Number(r.id);
      return [id, { id, name: r.name ?? '', tier: r.tier ?? '', deFacto: idOrNone(r.de_facto) }];
    }),
  );
  const currentYear = Math.floor(Number(metaRows[0]?.current_year));
  const index = buildRealmIndex(
    titles,
    histories.titles,
    houses.liegeOf,
    houses.aliveSet,
    currentYear,
    houses.primaryOf,
  );

  // County to top ruler, per year (filled on first use).
  const rulersByYear = new Map();
  const countyRulersAt = (year) => {
    let rulers = rulersByYear.get(year);
    if (rulers) return rulers;
    rulers = new Map();
    for (const [county, hist] of histories.titles) {
      if (hist.tier !== 'County') continue;
      const holder = holderAt(hist, year);
      if (holder) rulers.set(county, index.topRuler(holder, year));
    }
    rulersByYear.set(year, rulers);
    return rulers;
  };
  const realmAt = (rulerId, year) => {
    const counties = new Set();
    for (const [county, ruler] of countyRulersAt(year)) {
      if (ruler === rulerId) counties.add(county);
    }
    return counties;
  };

  return { titles, histories: histories.titles, houses, currentYear, realmAt };
}
