// CK3 wars, from two sources:
// - the wars reconstructed from the memories of the characters, since the save keeps no war history. A war starts
//   with an offensive or defensive memory, ends with the first later result memory, and its battles are the battle
//   memories in that window. When the memories carry their war fields (war_*), the identity of a war (attacker,
//   target title, casus belli) tells its memories apart; otherwise the pair of characters does.
// - the wars in progress, read from the save (active_wars tables, optional).
import { query, sqlId, sqlString } from './db.js';
import { hasGame } from './games.js';
import { parseJson } from './ui.js';
import { lang, makeT } from './i18n.js';
import { columnsOf } from '../eu4/sql.js';

const t = makeT({
  fr: {
    character_fallback: 'Personnage {id}',
    title_fallback: 'Titre {id}',
    war_default_name: 'Guerre de {attacker} contre {defender}',
  },
  en: {
    character_fallback: 'Character {id}',
    title_fallback: 'Title {id}',
    war_default_name: 'War of {attacker} against {defender}',
  },
});

const DATE_RE = /^(-?\d+)\.(\d+)\.(\d+)$/;

// Raw game keys of the memory kinds (the `type_key` field, written by extractions from the version that has it).
export const MEMORY_KEYS = {
  offensive: ['offensive_war'],
  defensive: ['defensive_war'],
  won: ['war_won'],
  lost: ['war_lost'],
  white_peace: ['war_white_peace_attacker', 'war_white_peace_defender'],
  joined: ['joined_allys_war'],
  battle: ['battle_won_memory', 'battle_lost_memory'],
};
// French labels of the memory types, for extractions without `type_key` (exact labels, except the fragments below).
const FRENCH_TYPES = {
  'guerre offensive': 'offensive',
  'guerre défensive': 'defensive',
  'guerre remportée': 'won',
  'guerre perdue': 'lost',
};
const START_KINDS = new Set(['offensive', 'defensive']);
const RESULT_KINDS = new Set(['won', 'lost']);

// Canonical kind of a memory row ({ type, type_key }): 'offensive', 'defensive', 'won', 'lost', 'white_peace',
// 'joined', 'battle', or null. The raw key wins when present; the French label is the fallback.
export function memoryKind(mem) {
  if (mem.type_key) {
    for (const [kind, keys] of Object.entries(MEMORY_KEYS)) {
      if (keys.includes(mem.type_key)) return kind;
    }
    return null;
  }
  const type = String(mem.type ?? '');
  if (Object.prototype.hasOwnProperty.call(FRENCH_TYPES, type)) return FRENCH_TYPES[type];
  if (type.includes('paix blanche')) return 'white_peace';
  if (type.includes('participation à la guerre')) return 'joined';
  if (type.startsWith('Bataille')) return 'battle';
  return null;
}

// SQL condition on memories of the given kinds: the raw keys OR the French condition (frenchSql). Without a key
// column (keyColumn null: extractions from before type_key) only the French condition is used.
export function memoryTypeSql(kinds, frenchSql, { keyColumn = null } = {}) {
  if (!keyColumn) return `(${frenchSql})`;
  const keys = kinds.flatMap((kind) => MEMORY_KEYS[kind]).map(sqlString).join(', ');
  return `(${keyColumn} IN (${keys}) OR ${frenchSql})`;
}
// The save writes "no character" and "no title" as this id.
const NONE_ID = 4294967295;
const NO_ALLIES = { attacker: [], defender: [] };
// A war without an end memory is only attributed battles for this many years after its start: otherwise an
// unfinished war (an independence war of 1419, say) would collect the battles of much later wars between its sides.
const MAX_UNENDED_YEARS = 10;

// Labels of the casus belli keys, per language: war memories (war_memory_cb_*) and wars in progress (cb_type).
const CB_LABELS = {
  fr: {
    war_memory_cb_conquest: 'Conquête',
    war_memory_cb_tyranny: 'Tyrannie',
    war_memory_cb_holy_war: 'Guerre sainte',
    war_memory_cb_claim: 'Revendication',
    war_memory_cb_peasant: 'Révolte paysanne',
    war_memory_cb_liberty: 'Faction pour la liberté',
    war_memory_cb_fallback: 'Autre',
    war_memory_cb_populist: 'Révolte populiste',
    war_memory_cb_artifact: 'Artefact',
    war_memory_cb_invasion: 'Invasion',
    war_memory_cb_vassalization: 'Vassalisation',
    war_memory_cb_ghw: 'Grande guerre sainte',
    war_memory_cb_independence: 'Indépendance',
    war_memory_cb_fracture: 'Fracture du royaume',
    war_memory_cb_de_jure: 'Revendication de jure',
    war_memory_cb_expel: 'Expulsion',
    war_memory_cb_regent: 'Régence',
    war_memory_cb_border: 'Conflit frontalier',
    county_conquest_cb: 'Conquête comtale',
    county_struggle_cb: 'Lutte comtale',
    minor_religious_war: 'Guerre sainte (comté)',
    religious_war: 'Guerre sainte (duché)',
    major_religious_war: 'Guerre sainte (royaume)',
    refused_liege_demand_war: 'Refus d’une exigence du suzerain',
    peasant_war: 'Révolte paysanne',
    artifact_war: 'Artefact',
    claimant_faction_war: 'Faction de prétendant',
    reclaim_relic_artifact_war: 'Reconquête d’une relique',
    populist_war: 'Révolte populiste',
    war_memory_cb_county_struggle: 'Lutte comtale',
    liberty_faction_war: 'Faction pour la liberté',
    independence_faction_war: 'Faction pour l’indépendance',
  },
  en: {
    war_memory_cb_conquest: 'Conquest',
    war_memory_cb_tyranny: 'Tyranny',
    war_memory_cb_holy_war: 'Holy war',
    war_memory_cb_claim: 'Claim',
    war_memory_cb_peasant: 'Peasant revolt',
    war_memory_cb_liberty: 'Liberty faction',
    war_memory_cb_fallback: 'Other',
    war_memory_cb_populist: 'Populist revolt',
    war_memory_cb_artifact: 'Artifact',
    war_memory_cb_invasion: 'Invasion',
    war_memory_cb_vassalization: 'Vassalization',
    war_memory_cb_ghw: 'Great Holy War',
    war_memory_cb_independence: 'Independence',
    war_memory_cb_fracture: 'Fracture of the kingdom',
    war_memory_cb_de_jure: 'De jure claim',
    war_memory_cb_expel: 'Expulsion',
    war_memory_cb_regent: 'Regency',
    war_memory_cb_border: 'Border conflict',
    county_conquest_cb: 'County conquest',
    county_struggle_cb: 'County struggle',
    minor_religious_war: 'Holy war (county)',
    religious_war: 'Holy war (duchy)',
    major_religious_war: 'Holy war (kingdom)',
    refused_liege_demand_war: 'Refusal of a liege demand',
    peasant_war: 'Peasant revolt',
    artifact_war: 'Artifact',
    claimant_faction_war: 'Claimant faction',
    reclaim_relic_artifact_war: 'Reclaiming a relic',
    populist_war: 'Populist revolt',
    war_memory_cb_county_struggle: 'County struggle',
    liberty_faction_war: 'Liberty faction',
    independence_faction_war: 'Independence faction',
  },
};

// Label of a casus belli key in the current language; unknown keys are read from their name.
function cbLabel(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const labels = CB_LABELS[lang()] ?? CB_LABELS.fr;
  if (Object.prototype.hasOwnProperty.call(labels, raw)) return labels[raw];
  const text = String(raw)
    .replace(/^war_memory_cb_/, '')
    .replace(/(_cb|_war)$/, '')
    .replace(/_/g, ' ')
    .trim();
  if (!text) return null;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Sortable integer key for a "Y.M.D" date (null when unparseable).
function dateKey(s) {
  const m = DATE_RE.exec(String(s ?? '').trim());
  if (!m) return null;
  return Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]);
}

// Participants of a memory as { role, id, name } entries; entries without a character id are dropped.
function participantsOf(text) {
  const list = parseJson(text);
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const entry of list) {
    if (!Array.isArray(entry) || !entry[1] || entry[1].id === null || entry[1].id === undefined) continue;
    out.push({ role: entry[0], id: Number(entry[1].id), name: entry[1].name ?? null });
  }
  return out;
}

// Integer id from a save value; null for missing values and for the "none" id.
function idOf(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 && n !== NONE_ID ? n : null;
}

function numOrNull(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

// Identity of a war memory: attacker, target title and casus belli. Null for memories without war fields.
function identityOf(row) {
  const attacker = idOf(row.war_attacker);
  const title = idOf(row.war_title);
  const cb = row.war_cb ? String(row.war_cb) : null;
  if (attacker === null && title === null && cb === null) return null;
  return { key: `${attacker ?? ''}|${title ?? ''}|${cb ?? ''}`, attacker, title, cb };
}

// Peace memories: the kind comes from the type; the participant roles (Attacker, Defender) also tell them apart.
function isWhitePeace(kind, parts) {
  return (
    kind === 'white_peace' ||
    (parts.some((p) => p.role === 'Attacker') && parts.some((p) => p.role === 'Defender'))
  );
}

// Adds an item to the list of its key in a Map.
function pushTo(map, key, item) {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(item);
}

// Memories of every character, owner included: owner_id is the character who remembers the event.
// The war_* fields are optional (older extractions): from_json gives NULL for them, and so does type_key.
// The LIKE pre-filter matches the French labels (older extractions) and the raw keys (newer ones) in the JSON text.
async function queryWarMemories() {
  const warKinds = ['offensive', 'defensive', 'won', 'lost', 'white_peace', 'joined'];
  const typeSql = memoryTypeSql(
    warKinds,
    "(x.type IN ('guerre offensive', 'guerre défensive', 'guerre remportée', 'guerre perdue') " +
      "OR x.type LIKE '%paix blanche%' OR x.type LIKE '%participation à la guerre%')",
    { keyColumn: 'x.type_key' },
  );
  return query(`
    WITH m AS (
      SELECT c.id AS owner_id, c.name AS owner_name,
        unnest(from_json(c.memories, '[{"date":"VARCHAR","type":"VARCHAR","type_key":"VARCHAR","participants":"JSON",' ||
          '"war_cb":"VARCHAR","war_attacker":"BIGINT","war_title":"BIGINT","war_claimant":"BIGINT","war_ally":"BIGINT"}]')) AS x
      FROM characters c
      WHERE c.memories LIKE '%guerre%' OR c.memories LIKE '%paix blanche%'
        OR c.memories LIKE '%offensive_war%' OR c.memories LIKE '%defensive_war%' OR c.memories LIKE '%war_won%'
        OR c.memories LIKE '%war_lost%' OR c.memories LIKE '%war_white_peace%' OR c.memories LIKE '%joined_allys_war%'
    )
    SELECT owner_id, owner_name, x.date, x.type, x.type_key, x.participants,
      x.war_cb, x.war_attacker, x.war_title, x.war_claimant, x.war_ally
    FROM m
    WHERE ${typeSql}
      OR x.war_cb IS NOT NULL OR x.war_attacker IS NOT NULL OR x.war_title IS NOT NULL
  `);
}

// Battle memories. The location column is recent: without it the query runs with NULL in its place.
// type_key is recent too: without it the query matches the French label only.
async function queryBattles() {
  const keyColumn = (await columnsOf('memories')).has('type_key') ? 'type_key' : null;
  const typeSql = memoryTypeSql(['battle'], "type LIKE 'Bataille de %'", { keyColumn });
  const run = (location) =>
    query(`
      SELECT date, type, ${keyColumn ?? 'NULL'} AS type_key, ${location} AS location, participants
      FROM memories
      WHERE ${typeSql}
    `);
  try {
    return await run('location');
  } catch {
    return await run('NULL');
  }
}

// Wars in progress from the save. Null when the tables are missing (older extractions).
async function queryActiveWars() {
  try {
    const [wars, participants, battles] = await Promise.all([
      // SELECT *: the Parquet writer drops the columns that are empty in a save, so every column is optional.
      query(`SELECT * FROM active_wars`),
      query(`SELECT * FROM active_war_participants`),
      query(`SELECT * FROM active_war_battles`),
    ]);
    return { wars, participants, battles };
  } catch (err) {
    console.warn('Guerres en cours indisponibles :', err?.message ?? err);
    return null;
  }
}

// Names known from the memories: owners and participants of the war and battle memories.
function namesOf(memRows, battleRows) {
  const names = new Map();
  const remember = (id, name) => {
    if (name && !names.has(id)) names.set(id, name);
  };
  for (const row of memRows) {
    remember(Number(row.owner_id), row.owner_name);
    for (const p of participantsOf(row.participants)) remember(p.id, p.name);
  }
  for (const row of battleRows) {
    for (const p of participantsOf(row.participants)) remember(p.id, p.name);
  }
  return names;
}

// Battles, one per (date, location); several commanders remember the same battle.
function buildBattles(rows) {
  const battles = new Map();
  for (const row of rows) {
    const key = dateKey(row.date);
    if (key === null) continue;
    const parts = participantsOf(row.participants);
    const winnerId = parts.find((p) => p.role === 'Winner')?.id ?? null;
    const loserId = parts.find((p) => p.role === 'Loser')?.id ?? null;
    const location = idOf(row.location);
    const id = location !== null ? `${row.date}|${location}` : `${row.date}|${winnerId ?? ''}|${loserId ?? ''}`;
    const known = battles.get(id);
    if (!known) {
      battles.set(id, {
        key,
        date: row.date,
        location,
        winnerId,
        loserId,
        ids: new Set(parts.map((p) => p.id)),
      });
    } else {
      // Keep the first record, but take the winner or loser from a later commander's memory when missing.
      known.winnerId = known.winnerId ?? winnerId;
      known.loserId = known.loserId ?? loserId;
      for (const p of parts) known.ids.add(p.id);
    }
  }
  return [...battles.values()];
}

// The first result memory strictly inside (start, nextKey), or null.
function firstResultAfter(results, startKey, nextKey) {
  let best = null;
  for (const r of results) {
    if (r.key <= startKey || r.key >= nextKey) continue;
    if (best === null || r.key < best.key) best = r;
  }
  return best;
}

// Outcome of a war from its end memory: 'white_peace', 'attacker', 'defender', or null when unknown.
function outcomeOf(end, attackerId, defenderId) {
  if (end.white) return 'white_peace';
  if (end.winnerId === null || end.winnerId === undefined) return null;
  if (end.winnerId === attackerId) return 'attacker';
  if (end.winnerId === defenderId) return 'defender';
  return null;
}

// Allies of a war: the owners of the joined-ally memories inside the window, deduplicated. An owner joins the side
// of its ally (attacker side when the ally is the attacker or already on that side, defender side otherwise).
function alliesOf(joins, war) {
  const attackers = new Set([war.attackerId]);
  const defenders = new Set([war.defenderId]);
  const sides = { attacker: [], defender: [] };
  const inWindow = joins
    .filter((j) => j.key >= war.windowStart && j.key < war.windowEnd)
    .sort((a, b) => a.key - b.key);
  for (const j of inWindow) {
    if (attackers.has(j.ownerId) || defenders.has(j.ownerId)) continue;
    if (j.allyId === war.attackerId || attackers.has(j.allyId)) {
      attackers.add(j.ownerId);
      sides.attacker.push({ id: j.ownerId, date: j.date });
    } else {
      defenders.add(j.ownerId);
      sides.defender.push({ id: j.ownerId, date: j.date });
    }
  }
  return sides;
}

// Common shape of a reconstructed war (names are resolved later). The leader of each side joins at the start.
function warRecord(start, end, nextKey, extra) {
  const { cbKey = null, claimantId = null, titleId = null, joins = null } = extra;
  const war = {
    key: start.key,
    start_date: start.date,
    end_date: end ? end.date : null,
    attackerId: start.attackerId,
    defenderId: start.defenderId,
    outcome: end ? outcomeOf(end, start.attackerId, start.defenderId) : null,
    windowStart: start.key,
    // Key arithmetic: a year is 10000 in dateKey, so the cap is start + MAX_UNENDED_YEARS years.
    windowEnd: end ? end.key : Math.min(nextKey, start.key + MAX_UNENDED_YEARS * 10000),
    cbKey,
    claimantId,
    titleIds: titleId === null ? [] : [titleId],
  };
  const allies = joins ? alliesOf(joins, war) : NO_ALLIES;
  war.attackerSide = [{ id: start.attackerId, date: start.date }, ...allies.attacker];
  war.defenderSide = [{ id: start.defenderId, date: start.date }, ...allies.defender];
  return war;
}

// Wars of the memories that carry war fields: the identity separates the wars.
function buildIdentityWars(rows) {
  const starts = new Map();
  const resultsByIdentity = new Map();
  const joinsByIdentity = new Map();

  for (const row of rows) {
    const key = dateKey(row.date);
    const identity = identityOf(row);
    if (key === null || identity === null) continue;
    const owner = Number(row.owner_id);
    const parts = participantsOf(row.participants);
    const kind = memoryKind(row);

    if (START_KINDS.has(kind)) {
      const enemy = parts.find((p) => p.role === 'Other party') ?? null;
      let attackerId = identity.attacker;
      if (attackerId === null) {
        attackerId = kind === 'offensive' ? owner : (enemy?.id ?? null);
      }
      if (attackerId === null) continue;
      const otherId = enemy && enemy.id !== attackerId ? enemy.id : null;
      const defenderId = otherId ?? (owner !== attackerId ? owner : null);
      if (defenderId === null) continue;
      const startKey = `${identity.key}|${row.date}`;
      const claimantId = idOf(row.war_claimant);
      const known = starts.get(startKey);
      if (known) {
        known.claimantId = known.claimantId ?? claimantId;
      } else {
        starts.set(startKey, {
          identity,
          key,
          date: row.date,
          attackerId,
          defenderId,
          claimantId,
        });
      }
    } else if (RESULT_KINDS.has(kind) || isWhitePeace(kind, parts)) {
      const white = !RESULT_KINDS.has(kind);
      let winnerId = parts.find((p) => p.role === 'Winner')?.id ?? null;
      if (!white && winnerId === null && kind === 'won') winnerId = owner;
      pushTo(resultsByIdentity, identity.key, { key, date: row.date, winnerId, white });
    } else {
      // Joined ally: the owner joined the war of its ally.
      const ally = parts.find((p) => p.role === 'Ally') ?? null;
      const allyId = ally ? ally.id : idOf(row.war_ally);
      if (allyId !== null && allyId !== owner) {
        pushTo(joinsByIdentity, identity.key, { key, date: row.date, ownerId: owner, allyId });
      }
    }
  }

  // Starts grouped by identity, in date order: the next start of the same identity closes the previous war.
  const byIdentity = new Map();
  for (const start of starts.values()) pushTo(byIdentity, start.identity.key, start);

  const wars = [];
  for (const [identityKey, list] of byIdentity) {
    list.sort((a, b) => a.key - b.key);
    list.forEach((start, index) => {
      const nextKey = index + 1 < list.length ? list[index + 1].key : Infinity;
      const end = firstResultAfter(resultsByIdentity.get(identityKey) ?? [], start.key, nextKey);
      wars.push(
        warRecord(start, end, nextKey, {
          cbKey: start.identity.cb,
          claimantId: start.claimantId,
          titleId: start.identity.title,
          joins: joinsByIdentity.get(identityKey) ?? [],
        }),
      );
    });
  }
  return wars;
}

// Wars of the memories without war fields: the pair of characters tells them apart (first reconstruction).
function buildPairWars(rows) {
  const startsByKey = new Map();
  const results = [];

  // Starts: an offensive memory of A and a defensive memory of B on the same date describe the same war.
  for (const row of rows) {
    const key = dateKey(row.date);
    if (key === null) continue;
    const owner = Number(row.owner_id);
    const parts = participantsOf(row.participants);
    const kind = memoryKind(row);
    if (START_KINDS.has(kind)) {
      const enemy = parts.find((p) => p.role === 'Other party');
      if (!enemy) continue;
      const offensive = kind === 'offensive';
      const attackerId = offensive ? owner : enemy.id;
      const defenderId = offensive ? enemy.id : owner;
      const id = `${attackerId}|${defenderId}|${row.date}`;
      if (!startsByKey.has(id)) startsByKey.set(id, { key, date: row.date, attackerId, defenderId });
    } else if (RESULT_KINDS.has(kind)) {
      const winner = parts.find((p) => p.role === 'Winner');
      let winnerId = winner ? winner.id : null;
      if (winnerId === null && kind === 'won') winnerId = owner;
      results.push({ key, date: row.date, ids: new Set(parts.map((p) => p.id)), winnerId, white: false });
    }
  }

  // Group the starts by pair of characters, in date order: a pair's next start closes the previous war.
  const pairs = new Map();
  for (const start of startsByKey.values()) pushTo(pairs, `${start.attackerId}|${start.defenderId}`, start);

  const wars = [];
  for (const list of pairs.values()) {
    list.sort((a, b) => a.key - b.key);
    list.forEach((start, index) => {
      const nextKey = index + 1 < list.length ? list[index + 1].key : Infinity;
      // First result after the start (and before the next start of the same pair) between the two sides.
      let end = null;
      for (const r of results) {
        if (r.key <= start.key || r.key >= nextKey) continue;
        if (!r.ids.has(start.attackerId) || !r.ids.has(start.defenderId)) continue;
        if (end === null || r.key < end.key) end = r;
      }
      wars.push(warRecord(start, end, nextKey, {}));
    });
  }
  return wars;
}

// Battle memories of a reconstructed war: those in its window involving one of its sides.
function battlesOfWar(war, battlesById) {
  const attackers = new Set(war.attackerSide.map((p) => p.id));
  const defenders = new Set(war.defenderSide.map((p) => p.id));
  const seen = new Set();
  const found = [];
  for (const id of [...attackers, ...defenders]) {
    for (const battle of battlesById.get(id) ?? []) {
      if (seen.has(battle) || battle.key < war.windowStart || battle.key > war.windowEnd) continue;
      seen.add(battle);
      found.push(battle);
    }
  }
  found.sort((a, b) => a.key - b.key);
  return found.map((b) => ({
    date: b.date,
    location: b.location,
    winnerId: b.winnerId,
    loserId: b.loserId,
    attackerWon: sideWon(b.winnerId, attackers, defenders),
    warScore: null,
  }));
}

// True when the winner is on the attacker side, false on the defender side, null when unknown.
function sideWon(winnerId, attackers, defenders) {
  if (winnerId === null || winnerId === undefined) return null;
  if (attackers.has(winnerId)) return true;
  if (defenders.has(winnerId)) return false;
  return null;
}

// Wars in progress, from the save's tables: ids only (names are resolved later).
function parseActive(data) {
  const partsByWar = new Map();
  for (const p of data.participants) pushTo(partsByWar, Number(p.war_id), p);
  const battlesByWar = new Map();
  for (const b of data.battles) pushTo(battlesByWar, Number(b.war_id), b);
  const list = (v) => (Array.isArray(v) ? v : []);
  // Missing columns and values read as null (or 0 for the position, which only orders the battles).
  const positionOf = (b) => Number(b.position ?? 0);
  const uniqueById = (items) => {
    const seen = new Set();
    return items.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  };

  const wars = [];
  for (const w of data.wars) {
    const id = Number(w.id);
    const attackerId = idOf(w.attacker);
    const defenderId = idOf(w.defender);
    if (attackerId === null || defenderId === null) continue;
    const parts = partsByWar.get(id) ?? [];
    const sideEntries = (side) =>
      parts
        .filter((p) => p.side === side)
        .map((p) => ({ id: idOf(p.character), date: null }))
        .filter((p) => p.id !== null);

    wars.push({
      id: `a${id}`,
      name: w.name || null,
      active: true,
      start_date: w.start_date ?? null,
      end_date: null,
      outcome: null,
      cbKey: w.cb_type ?? null,
      attackerId,
      defenderId,
      claimantId: idOf(w.claimant),
      titleIds: list(w.targeted_titles).map(idOf).filter((v) => v !== null),
      attackerSide: uniqueById([{ id: attackerId, date: null }, ...sideEntries('attacker')]),
      defenderSide: uniqueById([{ id: defenderId, date: null }, ...sideEntries('defender')]),
      // Battles in position order; their dates come later (dateActiveBattles).
      battles: (battlesByWar.get(id) ?? [])
        .slice()
        .sort((a, b) => positionOf(a) - positionOf(b))
        .map((b) => {
          const attackerWon = typeof b.attacker_won === 'boolean' ? b.attacker_won : null;
          const attackerCommander = idOf(b.attacker_commander);
          const defenderCommander = idOf(b.defender_commander);
          return {
            date: null,
            location: idOf(b.province),
            position: positionOf(b),
            attackerCommander,
            defenderCommander,
            winnerId: attackerWon === null ? null : attackerWon ? attackerCommander : defenderCommander,
            loserId: attackerWon === null ? null : attackerWon ? defenderCommander : attackerCommander,
            attackerWon,
            warScore: numOrNull(b.war_score),
          };
        }),
      attacker_war_score: numOrNull(w.attacker_war_score),
      defender_war_score: numOrNull(w.defender_war_score),
    });
  }
  return wars;
}

// Fills the names still missing from a table (characters or titles). A failure keeps the fallback names.
async function loadNames(table, ids, known) {
  const missing = [...new Set(ids)].filter((id) => id !== null && id !== undefined && !known.has(id));
  if (missing.length === 0) return;
  try {
    const rows = await query(`SELECT id, name FROM ${table} WHERE id IN (${missing.map(sqlId).join(', ')})`);
    for (const row of rows) {
      if (row.name) known.set(Number(row.id), row.name);
    }
  } catch (err) {
    console.warn(`Noms de la table « ${table} » indisponibles :`, err?.message ?? err);
  }
}

// Battles of a war in progress: date first, nulls last, then position.
function compareBattles(a, b) {
  const ka = dateKey(a.date);
  const kb = dateKey(b.date);
  if (ka !== kb) {
    if (ka === null) return 1;
    if (kb === null) return -1;
    return ka - kb;
  }
  return a.position - b.position;
}

// Dates the battles of the wars in progress, which the save does not date. Per province, the k-th battle of a war
// takes the k-th battle memory there (dated on or after the war start) that involves one of the war's commanders
// at that province; the candidates are in date order. Battles without a match keep a null date.
function dateActiveBattles(wars, battles) {
  for (const war of wars) {
    const startKey = dateKey(war.start_date);
    const byProvince = new Map();
    for (const b of war.battles) {
      if (b.location !== null) pushTo(byProvince, b.location, b);
    }
    for (const [province, list] of byProvince) {
      const commanders = new Set();
      for (const b of list) {
        if (b.attackerCommander !== null) commanders.add(b.attackerCommander);
        if (b.defenderCommander !== null) commanders.add(b.defenderCommander);
      }
      const candidates = battles
        .filter(
          (m) =>
            m.location === province &&
            (startKey === null || m.key >= startKey) &&
            [...commanders].some((c) => m.ids.has(c)),
        )
        .sort((a, b) => a.key - b.key);
      list.forEach((b, k) => {
        if (k < candidates.length) b.date = candidates[k].date;
      });
    }
    war.battles.sort(compareBattles);
  }
}

async function buildWars() {
  const [memRows, battleRows, activeData] = await Promise.all([
    queryWarMemories(),
    queryBattles(),
    queryActiveWars(),
  ]);
  const names = namesOf(memRows, battleRows);
  const identityRows = memRows.filter((row) => identityOf(row) !== null);
  const pairRows = memRows.filter((row) => identityOf(row) === null);
  const active = activeData ? parseActive(activeData) : [];

  // A reconstructed war with the sides and start of a war in progress is that war: the save's entry is kept.
  const reconstructed = [...buildIdentityWars(identityRows), ...buildPairWars(pairRows)]
    .filter(
      (war) =>
        !active.some(
          (a) => a.attackerId === war.attackerId && a.defenderId === war.defenderId && a.start_date === war.start_date,
        ),
    )
    .sort((a, b) => a.key - b.key || a.attackerId - b.attackerId || a.defenderId - b.defenderId);

  // Battles are indexed by participant so each war only looks at its own sides.
  const battles = buildBattles(battleRows);
  const battlesById = new Map();
  for (const battle of battles) {
    for (const id of battle.ids) pushTo(battlesById, id, battle);
  }
  dateActiveBattles(active, battles);

  const reconstructedRaw = reconstructed.map((war, index) => ({
    ...war,
    id: `c${index}`,
    active: false,
    battles: battlesOfWar(war, battlesById),
    attacker_war_score: null,
    defender_war_score: null,
  }));
  const all = [...reconstructedRaw, ...active];

  // Names: the memories first, then the characters and titles tables.
  const characterIds = [];
  const titleIds = [];
  for (const war of all) {
    characterIds.push(war.attackerId, war.defenderId, war.claimantId);
    for (const p of [...war.attackerSide, ...war.defenderSide]) characterIds.push(p.id);
    for (const b of war.battles) characterIds.push(b.winnerId, b.loserId);
    titleIds.push(...war.titleIds);
  }
  const titleNames = new Map();
  await loadNames('characters', characterIds, names);
  await loadNames('titles', titleIds, titleNames);

  const nameOf = (id) => names.get(id) ?? t('character_fallback', { id });
  const person = (id) => ({ id, name: nameOf(id) });
  const titleOf = (id) => ({ id, name: titleNames.get(id) ?? t('title_fallback', { id }) });
  const sideOf = (list) => list.map((p) => ({ ...person(p.id), date: p.date ?? null }));
  const battleOf = (b) => ({
    date: b.date,
    location: b.location,
    winner: b.winnerId === null ? null : person(b.winnerId),
    loser: b.loserId === null ? null : person(b.loserId),
    attackerWon: b.attackerWon,
    warScore: b.warScore,
  });

  const wars = all.map((war) => {
    const attacker = person(war.attackerId);
    const defender = person(war.defenderId);
    const participants = {
      attacker: sideOf(war.attackerSide),
      defender: sideOf(war.defenderSide),
    };
    return {
      id: war.id,
      name: war.name || t('war_default_name', { attacker: attacker.name, defender: defender.name }),
      active: war.active,
      start_date: war.start_date,
      end_date: war.end_date,
      attacker,
      defender,
      outcome: war.outcome,
      casus_belli: cbLabel(war.cbKey),
      cb_key: war.cbKey,
      claimant: war.claimantId === null ? null : person(war.claimantId),
      targets: war.titleIds.map(titleOf),
      participants,
      sides: {
        attackers: participants.attacker.map((p) => p.id),
        defenders: participants.defender.map((p) => p.id),
      },
      battles: war.battles.map(battleOf),
      attacker_war_score: war.attacker_war_score,
      defender_war_score: war.defender_war_score,
    };
  });
  return wars.sort((a, b) => (dateKey(a.start_date) ?? 0) - (dateKey(b.start_date) ?? 0));
}

let winsPromise = null;

// All CK3 wars (reconstructed and in progress), sorted by start date. Cached for the page session; [] without CK3 data.
export async function ck3Wars() {
  if (!hasGame('ck3')) return [];
  if (!winsPromise) {
    winsPromise = buildWars().catch((err) => {
      winsPromise = null;
      throw err;
    });
  }
  return winsPromise;
}

// One CK3 war by its id ('c<n>' reconstructed, 'a<id>' in progress), or null.
export async function ck3War(id) {
  const wars = await ck3Wars();
  return wars.find((war) => war.id === String(id)) ?? null;
}
