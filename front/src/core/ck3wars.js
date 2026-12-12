// CK3 wars, reconstructed from the memories of the characters: the save keeps no war history.
// A war is an offensive (or defensive) start seen by a character; its end is the first later result memory
// between the same two characters; its battles are the battle memories in that window involving either side.
import { query } from './db.js';
import { hasGame } from './games.js';
import { parseJson } from './ui.js';

const DATE_RE = /^(-?\d+)\.(\d+)\.(\d+)$/;
const START_TYPES = new Set(['guerre offensive', 'guerre défensive']);
const RESULT_TYPES = new Set(['guerre remportée', 'guerre perdue']);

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

// Memories of every character, owner included: owner_id is the character who remembers the event.
async function queryWarMemories() {
  return query(`
    WITH m AS (
      SELECT c.id AS owner_id, c.name AS owner_name,
        unnest(from_json(c.memories, '[{"date":"VARCHAR","type":"VARCHAR","participants":"JSON"}]')) AS x
      FROM characters c
      WHERE c.memories LIKE '%guerre%'
    )
    SELECT owner_id, owner_name, x.date, x.type, x.participants
    FROM m
    WHERE x.type IN ('guerre offensive', 'guerre défensive', 'guerre remportée', 'guerre perdue')
  `);
}

// Battle memories. The location column is recent: without it the query runs with NULL in its place.
async function queryBattles() {
  const run = (location) =>
    query(`
      SELECT date, ${location} AS location, participants
      FROM memories
      WHERE type LIKE 'Bataille de %'
    `);
  try {
    return await run('location');
  } catch {
    return await run('NULL');
  }
}

// Battles, one per (date, location); several commanders remember the same battle.
function buildBattles(rows) {
  const battles = new Map();
  for (const row of rows) {
    const key = dateKey(row.date);
    if (key === null) continue;
    const parts = participantsOf(row.participants);
    const winner = parts.find((p) => p.role === 'Winner') ?? null;
    const loser = parts.find((p) => p.role === 'Loser') ?? null;
    const location = row.location === null || row.location === undefined ? null : Number(row.location);
    const id = location !== null
      ? `${row.date}|${location}`
      : `${row.date}|${winner?.id ?? ''}|${loser?.id ?? ''}`;
    const entry = {
      key,
      date: row.date,
      location,
      winner: winner ? { id: winner.id, name: winner.name } : null,
      loser: loser ? { id: loser.id, name: loser.name } : null,
      ids: new Set(parts.map((p) => p.id)),
    };
    const known = battles.get(id);
    if (!known) {
      battles.set(id, entry);
    } else {
      // Keep the first record, but take the winner or loser from a later commander's memory when missing.
      known.winner = known.winner ?? entry.winner;
      known.loser = known.loser ?? entry.loser;
    }
  }
  return [...battles.values()];
}

async function buildWars() {
  const [memRows, battleRows] = await Promise.all([queryWarMemories(), queryBattles()]);

  const names = new Map();
  const rememberName = (id, name) => {
    if (name && !names.has(id)) names.set(id, name);
  };

  // Starts: an offensive memory of A and a defensive memory of B on the same date describe the same war.
  const startsByKey = new Map();
  // Results: any war-end memory, with the id set of its participants and its winner when known.
  const results = [];

  for (const row of memRows) {
    const owner = Number(row.owner_id);
    rememberName(owner, row.owner_name);
    const parts = participantsOf(row.participants);
    for (const p of parts) rememberName(p.id, p.name);
    const key = dateKey(row.date);
    if (key === null) continue;

    if (START_TYPES.has(row.type)) {
      const enemy = parts.find((p) => p.role === 'Other party');
      if (!enemy) continue;
      const offensive = row.type === 'guerre offensive';
      const attackerId = offensive ? owner : enemy.id;
      const defenderId = offensive ? enemy.id : owner;
      const id = `${attackerId}|${defenderId}|${row.date}`;
      if (!startsByKey.has(id)) {
        startsByKey.set(id, { key, date: row.date, attackerId, defenderId });
      }
    } else if (RESULT_TYPES.has(row.type)) {
      const winner = parts.find((p) => p.role === 'Winner');
      let winnerId = winner ? winner.id : null;
      if (winnerId === null && row.type === 'guerre remportée') winnerId = owner;
      results.push({ key, date: row.date, ids: new Set(parts.map((p) => p.id)), winnerId });
    }
  }

  // Group the starts by pair of characters, in date order: a pair's next start closes the previous war.
  const pairs = new Map();
  for (const start of startsByKey.values()) {
    const pairKey = `${start.attackerId}|${start.defenderId}`;
    if (!pairs.has(pairKey)) pairs.set(pairKey, []);
    pairs.get(pairKey).push(start);
  }
  for (const list of pairs.values()) list.sort((a, b) => a.key - b.key);

  const wars = [];
  for (const list of pairs.values()) {
    list.forEach((start, index) => {
      const nextKey = index + 1 < list.length ? list[index + 1].key : Infinity;
      // First result after the start (and before the next start of the same pair) between the two sides.
      let end = null;
      for (const r of results) {
        if (r.key <= start.key || r.key >= nextKey) continue;
        if (!r.ids.has(start.attackerId) || !r.ids.has(start.defenderId)) continue;
        if (end === null || r.key < end.key) end = r;
      }
      const endKey = end ? end.key : nextKey;
      wars.push({
        key: start.key,
        start_date: start.date,
        end_date: end ? end.date : null,
        attackerId: start.attackerId,
        defenderId: start.defenderId,
        outcome:
          end === null || end.winnerId === null
            ? null
            : end.winnerId === start.attackerId
              ? 'attacker'
              : end.winnerId === start.defenderId
                ? 'defender'
                : null,
        windowStart: start.key,
        windowEnd: endKey,
      });
    });
  }

  // Battles are indexed by participant so each war only looks at its two sides.
  const battles = buildBattles(battleRows);
  const battlesById = new Map();
  for (const battle of battles) {
    for (const id of battle.ids) {
      if (!battlesById.has(id)) battlesById.set(id, []);
      battlesById.get(id).push(battle);
    }
  }

  wars.sort(
    (a, b) => a.key - b.key || a.attackerId - b.attackerId || a.defenderId - b.defenderId,
  );

  const nameOf = (id) => names.get(id) ?? `Personnage ${id}`;
  return wars.map((war, index) => {
    const seen = new Set();
    const warBattles = [];
    for (const id of [war.attackerId, war.defenderId]) {
      for (const battle of battlesById.get(id) ?? []) {
        if (seen.has(battle) || battle.key < war.windowStart || battle.key > war.windowEnd) continue;
        seen.add(battle);
        warBattles.push(battle);
      }
    }
    warBattles.sort((a, b) => a.key - b.key);

    const attacker = { id: war.attackerId, name: nameOf(war.attackerId) };
    const defender = { id: war.defenderId, name: nameOf(war.defenderId) };
    return {
      id: `c${index}`,
      name: `Guerre de ${attacker.name} contre ${defender.name}`,
      start_date: war.start_date,
      end_date: war.end_date,
      attacker,
      defender,
      outcome: war.outcome,
      battles: warBattles.map((b) => ({
        date: b.date,
        location: b.location,
        winner: b.winner,
        loser: b.loser,
      })),
    };
  });
}

let winsPromise = null;

// All reconstructed CK3 wars, sorted by start date. Cached for the page session; [] without CK3 data.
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

// One reconstructed war by its id ('c<n>'), or null.
export async function ck3War(id) {
  const wars = await ck3Wars();
  return wars.find((war) => war.id === String(id)) ?? null;
}
