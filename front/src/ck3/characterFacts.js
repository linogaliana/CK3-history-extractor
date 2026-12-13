// Fact sheet of a CK3 character, sent to the AI biography generator (core/bio.js).
// Built from what the character page already loaded: no CK3 table is queried again.

import { query, sqlString } from '../core/db.js';
import { allDynasties, dynastyForCk3House } from '../core/world.js';
import { hasGame } from '../core/games.js';

const MAX_MEMORIES = 60;
const MAX_RULERS = 30;
const SKILLS = ['diplomacy', 'martial', 'stewardship', 'intrigue', 'learning', 'prowess'];
const RESOURCES = ['gold', 'prestige', 'piety'];

// Drops null, undefined, '' and empty arrays/objects, recursively. Keeps false and 0.
// Returns undefined when nothing is left.
export function compact(value) {
  if (value === null || value === undefined || value === '') return undefined;
  if (Array.isArray(value)) {
    const list = value.map(compact).filter((v) => v !== undefined);
    return list.length ? list : undefined;
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [key, v] of Object.entries(value)) {
      const kept = compact(v);
      if (kept !== undefined) out[key] = kept;
    }
    return Object.keys(out).length ? out : undefined;
  }
  return value;
}

// {id, name} of a reference, or undefined when the ref is missing.
function refOf(r) {
  return r && r.id != null ? { id: r.id, name: r.name } : undefined;
}

// Reference objects of a list, without the missing ones.
function refsOf(list) {
  return (Array.isArray(list) ? list : []).filter((r) => r && r.id != null);
}

// Person entry for parents, spouses and children (birth and death dates as "Y.M.D").
function personOf(r) {
  return { id: r.id, name: r.name, birth: r.birth, death: r.date };
}

function roundOrNull(v) {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}

// Sortable key of a "Y.M.D" date.
function dateOrder(s) {
  const [y, m, d] = String(s ?? '').split('.').map(Number);
  return (y || 0) * 10000 + (m || 0) * 100 + (d || 0);
}

// Lineage fields of the player who plays this character, if any.
function playedBy(lineage) {
  return {
    reign_start: lineage.date,
    score: lineage.score,
    prestige: lineage.prestige,
    piety: lineage.piety,
    dread: lineage.dread,
    lifestyle: lineage.lifestyle,
    perks: lineage.perks,
  };
}

// EU4 rulers of the common dynasty matching the character's house, or undefined.
async function eu4Facts(c) {
  if (!hasGame('eu4') || !c.house || c.house.id == null) return undefined;
  try {
    const dynId = await dynastyForCk3House(c.house.id);
    if (!dynId) return undefined;
    const entry = (await allDynasties()).find((d) => d.id === dynId);
    if (!entry || !entry.eu4Names.length) return undefined;

    const rows = await query(
      `SELECT r.name, r.monarch_name, r."date", r.reign_end, c.name AS country_name ` +
        `FROM eu4_rulers r LEFT JOIN eu4_countries c ON c.tag = r.tag ` +
        `WHERE r.kind = 'monarch' AND r.dynasty IN (${entry.eu4Names.map((n) => sqlString(n)).join(', ')})`,
    );
    const rulers = rows
      .sort((a, b) => dateOrder(a.date) - dateOrder(b.date))
      .slice(0, MAX_RULERS)
      .map((r) => ({
        name: r.monarch_name || r.name,
        country: r.country_name,
        start: r.date,
        end: r.reign_end,
      }));
    return { dynasty: entry.name, rulers };
  } catch (err) {
    console.warn('Dynastie EU4 omise de la fiche :', err?.message ?? err);
    return undefined;
  }
}

// ctx: what the character page already computed:
// { lineage, currentYear, age, dynastyRef, sortedTitles: [{ ref, tier }], memoryList, artifactList, laws, succession }
export async function characterFacts(c, ctx) {
  const alive = !c.dead;
  const skills = Array.isArray(c.skills) ? c.skills : [];

  return compact({
    game: 'ck3',
    subject: { kind: 'character', id: Number(c.id) },
    current_year: ctx.currentYear,
    character: {
      id: Number(c.id),
      name: c.name,
      nickname: c.nick,
      sex: c.female ? 'female' : 'male',
      birth: c.birth,
      death: c.dead ? { date: c.date, cause: c.reason } : undefined,
      alive,
      age: ctx.age,
      house: refOf(c.house),
      dynasty: refOf(ctx.dynastyRef),
      faith: refOf(c.faith),
      culture: refOf(c.culture),
      languages: (c.languages || []).filter(Boolean),
      traits: (c.traits || []).filter(Boolean),
      skills: skills.length
        ? Object.fromEntries(SKILLS.map((k, i) => [k, roundOrNull(skills[i])]))
        : undefined,
      titles: ctx.sortedTitles.map(({ ref, tier }) => ({ id: ref.id, name: ref.name, tier })),
      liege: refOf(c.liege),
      government: c.government,
      succession_law: ctx.laws.find((l) => l.key.endsWith('_succession_law'))?.name,
      heir: refOf(ctx.succession[0]),
      vassal_count: refsOf(c.vassals).length,
      played_by: ctx.lineage ? playedBy(ctx.lineage) : undefined,
      resources: alive
        ? Object.fromEntries(RESOURCES.map((k) => [k, roundOrNull(c[k])]))
        : undefined,
      parents: refsOf(c.parents).map(personOf),
      spouses: refsOf(c.spouses).map(personOf),
      former_spouses: refsOf(c.former).map(personOf),
      children: refsOf(c.children).map(personOf),
      memories: ctx.memoryList.slice(0, MAX_MEMORIES).map((m) => ({
        date: m.date,
        type: m.type,
        participants: (Array.isArray(m.participants) ? m.participants : [])
          .filter(Array.isArray)
          .map((p) => ({ role: p[0], id: p[1]?.id, name: p[1]?.name }))
          .filter((p) => p.id != null),
      })),
      kills: refsOf(c.kills).map((r) => ({ id: r.id, name: r.name })),
      artifacts: ctx.artifactList.map((a) => ({ name: a.name, type: a.type, rarity: a.rarity })),
    },
    eu4: await eu4Facts(c),
  });
}
