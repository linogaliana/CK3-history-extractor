// Matching between the CK3 and EU4 data for the common pages.
// A state is a CK3 realm (Empire, Kingdom, Duchy title) paired with the EU4 country of the same name.
// A dynasty is a CK3 house (preferred) or CK3 dynasty paired with the EU4 dynasty of the same name.
// Matching is computed once in SQL (through query()) and cached; manual overrides come from
// data/correspondances.json and win over the automatic matches.
import { query, sqlString } from './db.js';
import { hasGame } from './games.js';
import { h } from './ui.js';

// Leading particles removed before comparing names. Must stay in sync with PARTICLE_RE_SQL below.
const PARTICLE_RE = /^(de la |de |d'|d’|du |des |von |van |of |af |av |al-|el-)/;

// SQL expression normalising the text of `column`: same rule as normalizeName().
export function normSql(column) {
  return (
    `regexp_replace(lower(strip_accents(trim(${column}))), ` +
    `'^(de la |de |d''|d’|du |des |von |van |of |af |av |al-|el-)', '')`
  );
}

// Lower-case, accents stripped, leading particle removed (de la, de, d', du, des, von, van, of, af, av, al-, el-).
export function normalizeName(s) {
  if (s === null || s === undefined) return '';
  return String(s)
    .trim()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(PARTICLE_RE, '');
}

const TIER_RANK = { Empire: 0, Kingdom: 1, Duchy: 2 };

function bothGames() {
  return hasGame('ck3') && hasGame('eu4');
}

// ---- Manual overrides -------------------------------------------------------------------------

const NO_OVERRIDES = { etats: new Map(), dynasties: new Map() };

// Keeps string and null values only. Dynasty keys are normalised so that "de Valois" and "Valois" match.
function readOverrideMap(obj, keyFn) {
  const out = new Map();
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    for (const [key, value] of Object.entries(obj)) {
      if (value === null || typeof value === 'string') out.set(keyFn(key), value);
    }
  }
  return out;
}

// Missing file, non-OK status (Vite answers index.html for unknown paths) or invalid JSON: no overrides.
async function loadOverrides() {
  try {
    const res = await fetch('data/correspondances.json');
    if (!res.ok) return NO_OVERRIDES;
    const data = await res.json();
    return {
      etats: readOverrideMap(data?.etats, (k) => String(k).trim()),
      dynasties: readOverrideMap(data?.dynasties, (k) => normalizeName(k)),
    };
  } catch {
    return NO_OVERRIDES;
  }
}

let overridesPromise = null;

function overrides() {
  if (!overridesPromise) overridesPromise = loadOverrides();
  return overridesPromise;
}

// ---- States -----------------------------------------------------------------------------------

async function computeStates() {
  if (!bothGames()) return [];
  const ov = await overrides();

  // Every EU4 country paired with each CK3 realm of the same normalised name; best title first.
  const rows = await query(
    `SELECT c.tag, c.name AS eu4_name, t.id AS ck3_title_id, t.key AS ck3_key, ` +
      `t.name AS ck3_name, t.tier AS ck3_tier ` +
      `FROM eu4_countries c ` +
      `JOIN titles t ON ${normSql('t.name')} = ${normSql('c.name')} ` +
      `WHERE t.tier IN ('Empire', 'Kingdom', 'Duchy') AND ${normSql('c.name')} <> '' ` +
      `ORDER BY c.tag, CASE t.tier WHEN 'Empire' THEN 0 WHEN 'Kingdom' THEN 1 ELSE 2 END, t.id`,
  );

  const byTag = new Map();
  for (const r of rows) {
    if (byTag.has(r.tag)) continue;
    byTag.set(r.tag, {
      tag: r.tag,
      eu4Name: r.eu4_name,
      ck3TitleId: r.ck3_title_id,
      ck3Key: r.ck3_key,
      ck3Name: r.ck3_name,
      ck3Tier: r.ck3_tier,
    });
  }

  // Overrides: null removes the tag, a title key forces the match.
  const forced = [...ov.etats.entries()].filter(([, value]) => value !== null);
  for (const [tag, value] of ov.etats) {
    if (value === null) byTag.delete(tag);
  }
  if (forced.length) {
    const tags = forced.map(([tag]) => sqlString(tag)).join(', ');
    const keys = forced.map(([, key]) => sqlString(key)).join(', ');
    const [countries, titles] = await Promise.all([
      query(`SELECT tag, name FROM eu4_countries WHERE tag IN (${tags})`),
      query(`SELECT id, key, name, tier FROM titles WHERE key IN (${keys})`),
    ]);
    const countryByTag = new Map(countries.map((c) => [c.tag, c]));
    const titleByKey = new Map(titles.map((t) => [t.key, t]));
    for (const [tag, key] of forced) {
      const country = countryByTag.get(tag);
      const title = titleByKey.get(key);
      // Unknown tag or key: the automatic match (if any) is kept.
      if (!country || !title) continue;
      byTag.set(tag, {
        tag,
        eu4Name: country.name,
        ck3TitleId: title.id,
        ck3Key: title.key,
        ck3Name: title.name,
        ck3Tier: title.tier,
      });
    }
  }

  return [...byTag.values()].sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
}

let statesPromise = null;

// [{ tag, eu4Name, ck3TitleId, ck3Key, ck3Name, ck3Tier }], [] unless both games are present.
export function allStates() {
  if (!statesPromise) {
    statesPromise = computeStates().catch((err) => {
      statesPromise = null;
      throw err;
    });
  }
  return statesPromise;
}

// ---- Dynasties --------------------------------------------------------------------------------

// Houses before dynasties, then most members, then lowest id.
function bestOf(rows) {
  const sorted = [...rows].sort(
    (a, b) =>
      (a.ck3_kind === 'house' ? 0 : 1) - (b.ck3_kind === 'house' ? 0 : 1) ||
      Number(b.members) - Number(a.members) ||
      Number(a.ck3_id) - Number(b.ck3_id),
  );
  return sorted[0] ?? null;
}

async function computeDynasties() {
  if (!bothGames()) return [];
  const ov = await overrides();

  const eu4Rows = await query(
    `SELECT DISTINCT dynasty AS name FROM eu4_rulers ` +
      `WHERE kind = 'monarch' AND dynasty IS NOT NULL AND ${normSql('dynasty')} <> ''`,
  );
  const eu4Names = eu4Rows.map((r) => r.name);

  // Automatic candidates: CK3 houses and dynasties with the same normalised name as an EU4 dynasty.
  const autoRows = await query(
    `WITH eu4 AS (SELECT DISTINCT dynasty AS name FROM eu4_rulers ` +
      `WHERE kind = 'monarch' AND dynasty IS NOT NULL AND ${normSql('dynasty')} <> '') ` +
      `SELECT e.name AS eu4_name, 'house' AS ck3_kind, h.id AS ck3_id, h.name AS ck3_name, ` +
      `COALESCE(h.members, 0) AS members ` +
      `FROM eu4 e JOIN houses h ON ${normSql('h.name')} = ${normSql('e.name')} ` +
      `UNION ALL ` +
      `SELECT e.name, 'dynasty', d.id, d.name, COALESCE(d.members, 0) ` +
      `FROM eu4 e JOIN dynasties d ON ${normSql('d.name')} = ${normSql('e.name')}`,
  );

  // Override targets: CK3 names given as values in correspondances.json.
  const targetNames = [...new Set([...ov.dynasties.values()].filter((v) => v !== null && normalizeName(v) !== ''))];
  let targetRows = [];
  if (targetNames.length) {
    const list = targetNames.map((n) => sqlString(normalizeName(n))).join(', ');
    targetRows = await query(
      `SELECT 'house' AS ck3_kind, id AS ck3_id, name AS ck3_name, COALESCE(members, 0) AS members ` +
        `FROM houses WHERE ${normSql('name')} IN (${list}) ` +
        `UNION ALL ` +
        `SELECT 'dynasty', id, name, COALESCE(members, 0) FROM dynasties WHERE ${normSql('name')} IN (${list})`,
    );
  }

  const merged = new Map();
  for (const eu4Name of eu4Names) {
    const override = ov.dynasties.get(normalizeName(eu4Name));
    if (override === null) continue;

    let pick = null;
    if (override !== undefined) {
      const wanted = normalizeName(override);
      pick = bestOf(targetRows.filter((r) => normalizeName(r.ck3_name) === wanted));
    }
    if (!pick) pick = bestOf(autoRows.filter((r) => r.eu4_name === eu4Name));
    if (!pick) continue;

    const id = (pick.ck3_kind === 'house' ? 'h' : 'd') + pick.ck3_id;
    if (!merged.has(id)) {
      merged.set(id, {
        id,
        name: pick.ck3_name,
        ck3Kind: pick.ck3_kind,
        ck3Id: Number(pick.ck3_id),
        eu4Names: [],
      });
    }
    merged.get(id).eu4Names.push(eu4Name);
  }

  const list = [...merged.values()];
  for (const entry of list) entry.eu4Names.sort((a, b) => a.localeCompare(b, 'fr'));
  return list.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

let dynastiesPromise = null;

// [{ id: 'h12'|'d34', name, ck3Kind: 'house'|'dynasty', ck3Id, eu4Names: ['de Valois'] }]
export function allDynasties() {
  if (!dynastiesPromise) {
    dynastiesPromise = computeDynasties().catch((err) => {
      dynastiesPromise = null;
      throw err;
    });
  }
  return dynastiesPromise;
}

// ---- Lookups ----------------------------------------------------------------------------------

// The EU4 tag when that country is a state of a common page, else null.
export async function stateForEu4Tag(tag) {
  const state = (await allStates()).find((s) => s.tag === tag);
  return state ? state.tag : null;
}

// The EU4 tag of the first state matching a CK3 title id, else null.
export async function stateForCk3Title(titleId) {
  const id = Number(titleId);
  const state = (await allStates()).find((s) => s.ck3TitleId === id);
  return state ? state.tag : null;
}

export async function dynastyForCk3House(houseId) {
  const id = Number(houseId);
  const entry = (await allDynasties()).find((d) => d.ck3Kind === 'house' && d.ck3Id === id);
  return entry ? entry.id : null;
}

export async function dynastyForCk3Dynasty(dynastyId) {
  const id = Number(dynastyId);
  const entry = (await allDynasties()).find((d) => d.ck3Kind === 'dynasty' && d.ck3Id === id);
  return entry ? entry.id : null;
}

export async function dynastyForEu4Name(name) {
  if (!name) return null;
  const wanted = normalizeName(name);
  const entry = (await allDynasties()).find((d) => d.eu4Names.some((n) => normalizeName(n) === wanted));
  return entry ? entry.id : null;
}

// ---- Links ------------------------------------------------------------------------------------

export function stateLink(tag, label) {
  return h('a', { class: 'ref ref-common', href: `#/etat/${encodeURIComponent(tag)}` }, label ?? tag);
}

export function dynastyLink(id, label) {
  return h('a', { class: 'ref ref-common', href: `#/dynastie/${encodeURIComponent(id)}` }, label ?? id);
}
