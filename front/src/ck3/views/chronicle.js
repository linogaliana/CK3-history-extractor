import './chronicle.css';
import { query, sqlId } from '../../core/db.js';
import { h, link, ckDate, ckYear, article, section, subsection, parseJson } from '../../core/ui.js';
import { filterTable } from '../../core/filterTable.js';
import { makeT, lang } from '../../core/i18n.js';
import { loadRealmData } from '../realm.js';
import { linkedRealmMaps } from '../locator.js';
import { frise } from './chronicleFrise.js';
import { memoryKind, memoryTypeSql } from '../../core/ck3wars.js';
import { columnsOf } from '../../eu4/sql.js';

const t = makeT({
  fr: {
    'doc.title': 'Chronique de la dynastie — Chronique',
    title: 'Chronique de la dynastie',
    'no.lineage': 'Aucune lignée trouvée dans les données.',
    lead: (p) =>
      `La dynastie jouée compte ${p.count} ${p.count > 1 ? 'règnes successifs' : 'règne'}, de ${p.from} à ${p.to}. ` +
      'Cette chronique retrace les guerres menées, les titres gagnés ou perdus, les captivités et les rivalités de chaque souverain de la dynastie.',
    years: (p) => (p.n === 1 ? '1 an' : `${p.n} ans`),
    'reign.length': 'Règne de {duration}',
    'reign.age': (p) => `accède au pouvoir à ${p.age} ${p.age === 1 ? 'an' : 'ans'}`,
    since: 'depuis {year}',
    house: 'Maison',
    'section.frise': 'Frise',
    'section.reigns': 'Règnes',
    'section.titles': 'Titres',
    'section.wars': 'Guerres',
    'section.battles': 'Batailles',
    'section.battlesCount': 'Batailles ({n})',
    'section.captivities': 'Captivités',
    'section.rivalries': 'Rivalités et querelles',
    'prison.imprisoned': (p) => (p.female ? 'Emprisonnée par' : 'Emprisonné par'),
    'prison.date': ' le {date}',
    'prison.released': (p) => `, ${p.female ? 'libérée' : 'libéré'} le ${p.date}`,
    'prison.escaped': (p) => `, ${p.female ? 'évadée' : 'évadé'} le ${p.date}`,
    'prison.releasedFrom': (p) => `${p.female ? 'Libérée' : 'Libéré'} de la prison de`,
    'prison.escapedFrom': (p) => `${p.female ? 'Évadée' : 'Évadé'} de la prison de`,
    'prison.prisonersBy': 'Prisonniers faits par',
    'prison.prisonersCount': (p) => ` (${p.n}) : `,
    'prison.more': (p) => `et ${p.n} autres`,
    'rival.start': (p) => `${p.female ? 'Rivale' : 'Rival'} de`,
    'rival.since': (p) => ` depuis le ${p.date}`,
    'rival.nemesis': (p) => `, ennemi juré à partir du ${p.date}`,
    'rival.died': (p) => ` meurt le ${p.date}`,
    'rival.dropped': (p) => `; rivalité abandonnée le ${p.date}`,
    'rivalry.more': (p) => `et ${p.n} autres`,
    'feud.with': 'Querelle de maison avec',
    'feud.launchedBy': 'lancée par',
    'feud.suffered': 'subie',
    'feud.range': (p) => `du ${p.start} au ${p.end}`,
    'feud.since': (p) => `depuis le ${p.start}`,
    'empty.titles': 'Aucun titre acquis ou perdu pendant ce règne.',
    'empty.titlesFilter': 'Aucun titre ne correspond à ces filtres.',
    'empty.wars': 'Aucune guerre recensée pendant ce règne.',
    'empty.warsFilter': 'Aucune guerre ne correspond à ces filtres.',
    'empty.battles': 'Aucune bataille recensée pendant ce règne.',
    'empty.battlesFilter': 'Aucune bataille ne correspond à ces filtres.',
    'th.date': 'Date',
    'th.title': 'Titre',
    'th.rank': 'Rang',
    'th.event': 'Évènement',
    'th.start': 'Début',
    'th.end': 'Fin',
    'th.role': 'Rôle',
    'th.opponent': 'Adversaire',
    'th.outcome': 'Issue',
    'th.place': 'Lieu',
    'th.commander': 'Commandant',
    'filter.rank': 'Rang',
    'filter.event': 'Évènement',
    'filter.outcome': 'Issue',
    'filter.role': 'Rôle',
    'event.gain': 'Acquis',
    'event.loss': 'Perdu',
    'event.acquired': 'Acquis — {how}',
    'event.destroyed': 'Détruit',
    'acq.conquest': 'conquête',
    'role.attacker': 'Attaquant',
    'role.defender': 'Défenseur',
    'role.unknown': 'Inconnu',
    'outcome.won': 'Victoire',
    'outcome.lost': 'Défaite',
    'outcome.whitePeace': 'Paix blanche',
    'outcome.ongoing': 'En cours',
    'outcome.unknown': 'Inconnue',
    'common.unknown': 'inconnu',
    'battle.placeVowel': 'Bataille d’{place}',
    'battle.placeConsonant': 'Bataille de {place}',
    'battle.commander': 'Bataille (commandant : {name})',
    'battle.unknownOutcome': 'issue inconnue',
    'map.start': 'Au début du règne ({year})',
    'map.end': 'À la fin du règne ({year})',
    'map.current': 'En {year}',
    'legend.kept': 'possessions conservées',
    'legend.gained': 'acquises pendant le règne',
    'legend.lost': 'perdues pendant le règne',
    'legend.won': 'bataille gagnée',
    'legend.lostBattle': 'bataille perdue',
    'frise.war': '{date} : guerre contre {enemy}',
    'frise.unknownEnemy': 'adversaire inconnu',
  },
  en: {
    'doc.title': 'Dynasty chronicle — Chronique',
    title: 'Dynasty chronicle',
    'no.lineage': 'No lineage found in the data.',
    lead: (p) =>
      `The played dynasty spans ${p.count} ${p.count > 1 ? 'successive reigns' : 'reign'}, from ${p.from} to ${p.to}. ` +
      'This chronicle traces the wars fought, the titles gained or lost, the imprisonments and the rivalries of each ruler of the dynasty.',
    years: (p) => (p.n === 1 ? '1 year' : `${p.n} years`),
    'reign.length': 'Reign of {duration}',
    'reign.age': (p) => `came to power at age ${p.age}`,
    since: 'since {year}',
    house: 'House',
    'section.frise': 'Timeline',
    'section.reigns': 'Reigns',
    'section.titles': 'Titles',
    'section.wars': 'Wars',
    'section.battles': 'Battles',
    'section.battlesCount': 'Battles ({n})',
    'section.captivities': 'Imprisonments',
    'section.rivalries': 'Rivalries and feuds',
    'prison.imprisoned': 'Imprisoned by',
    'prison.date': ' on {date}',
    'prison.released': (p) => `, released on ${p.date}`,
    'prison.escaped': (p) => `, escaped on ${p.date}`,
    'prison.releasedFrom': 'Released from the prison of',
    'prison.escapedFrom': 'Escaped from the prison of',
    'prison.prisonersBy': 'Prisoners taken by',
    'prison.prisonersCount': (p) => ` (${p.n}): `,
    'prison.more': (p) => `and ${p.n} more`,
    'rival.start': (p) => 'Rival of',
    'rival.since': (p) => ` since ${p.date}`,
    'rival.nemesis': (p) => `, nemesis from ${p.date}`,
    'rival.died': (p) => ` died on ${p.date}`,
    'rival.dropped': (p) => `; rivalry dropped on ${p.date}`,
    'rivalry.more': (p) => `and ${p.n} more`,
    'feud.with': 'House feud with',
    'feud.launchedBy': 'launched by',
    'feud.suffered': 'suffered',
    'feud.range': (p) => `from ${p.start} to ${p.end}`,
    'feud.since': (p) => `since ${p.start}`,
    'empty.titles': 'No title gained or lost during this reign.',
    'empty.titlesFilter': 'No title matches these filters.',
    'empty.wars': 'No war recorded during this reign.',
    'empty.warsFilter': 'No war matches these filters.',
    'empty.battles': 'No battle recorded during this reign.',
    'empty.battlesFilter': 'No battle matches these filters.',
    'th.date': 'Date',
    'th.title': 'Title',
    'th.rank': 'Rank',
    'th.event': 'Event',
    'th.start': 'Start',
    'th.end': 'End',
    'th.role': 'Role',
    'th.opponent': 'Opponent',
    'th.outcome': 'Outcome',
    'th.place': 'Place',
    'th.commander': 'Commander',
    'filter.rank': 'Rank',
    'filter.event': 'Event',
    'filter.outcome': 'Outcome',
    'filter.role': 'Role',
    'event.gain': 'Acquired',
    'event.loss': 'Lost',
    'event.acquired': 'Acquired — {how}',
    'event.destroyed': 'Destroyed',
    'acq.conquest': 'conquest',
    'role.attacker': 'Attacker',
    'role.defender': 'Defender',
    'role.unknown': 'Unknown',
    'outcome.won': 'Victory',
    'outcome.lost': 'Defeat',
    'outcome.whitePeace': 'White peace',
    'outcome.ongoing': 'Ongoing',
    'outcome.unknown': 'Unknown',
    'common.unknown': 'unknown',
    'battle.placeVowel': 'Battle of {place}',
    'battle.placeConsonant': 'Battle of {place}',
    'battle.commander': 'Battle (commander: {name})',
    'battle.unknownOutcome': 'unknown outcome',
    'map.start': 'At the start of the reign ({year})',
    'map.end': 'At the end of the reign ({year})',
    'map.current': 'In {year}',
    'legend.kept': 'possessions kept',
    'legend.gained': 'gained during the reign',
    'legend.lost': 'lost during the reign',
    'legend.won': 'battle won',
    'legend.lostBattle': 'battle lost',
    'frise.war': '{date}: war against {enemy}',
    'frise.unknownEnemy': 'unknown opponent',
  },
});

const DATE_RE = /^(-?\d+)\.(\d+)\.(\d+)$/;
const FRISE_TIERS = ['Empire', 'Kingdom'];
// Outcome written for each result memory kind (see memoryKind in ck3wars.js).
const RESULT_OUTCOMES = { won: 'Victoire', lost: 'Défaite' };
// Internal outcome values (kept in French as they come from the extraction) and their label keys.
const OUTCOME_KEYS = {
  Victoire: 'outcome.won',
  Défaite: 'outcome.lost',
  'Paix blanche': 'outcome.whitePeace',
  'En cours': 'outcome.ongoing',
  Inconnue: 'outcome.unknown',
};
// Title tiers with their labels per language, in the order of the tier filter.
const TIER_LABELS = {
  fr: {
    Hegemony: 'Hégémonie',
    Empire: 'Empire',
    Kingdom: 'Royaume',
    Duchy: 'Duché',
    County: 'Comté',
    Barony: 'Baronnie',
  },
  en: {
    Hegemony: 'Hegemony',
    Empire: 'Empire',
    Kingdom: 'Kingdom',
    Duchy: 'Duchy',
    County: 'County',
    Barony: 'Barony',
  },
};
// Tiers shown by default in the titles table.
const TIER_DEFAULT = ['Hegemony', 'Empire', 'Kingdom', 'Duchy'];
// Title acquisition modes with their labels per language.
const ACQUISITION = {
  fr: {
    Inherited: 'héritage',
    created: 'création',
    usurped: 'usurpation',
    abdication: 'abdication',
    election: 'élection',
    destroyed: 'destruction',
    revoked: 'révocation',
    granted: 'concession',
    faction_demand: 'exigence d’une faction',
    independency: 'indépendance',
    leased_out: 'mise en bail',
    lease_revoked: 'fin de bail',
    appointment_succession: 'nomination',
    returned: 'restitution',
  },
  en: {
    Inherited: 'inheritance',
    created: 'creation',
    usurped: 'usurpation',
    abdication: 'abdication',
    election: 'election',
    destroyed: 'destruction',
    revoked: 'revocation',
    granted: 'grant',
    faction_demand: 'faction demand',
    independency: 'independence',
    leased_out: 'leased out',
    lease_revoked: 'end of lease',
    appointment_succession: 'appointment',
    returned: 'restitution',
  },
};
// Years between two samples of the realm size on the timeline.
const REALM_SAMPLE_STEP = 5;
const MAP_WIDTH = 300;
// Realm map colours: counties kept during the reign (the locator's highlight red), gained, lost, battles.
const COL_KEPT = '#c12838';
const COL_GAINED = '#e8a33d';
const COL_LOST = '#c9a3a8';
const COL_WON = '#14866d';
const COL_BATTLE_LOST = '#d33';
// Prison memory keys (type_key) read from the rulers' own memories.
const PRISON_KEYS = ['imprisoned', 'imprisoned_other', 'released_from_prison_memory', 'escaped_from_prison_memory'];
// Captivities listed per reign before the prisoners line is cut.
const PRISONERS_CAP = 30;
// Rivalry memory keys (type_key) read from the rulers' own memories, and the roles that name the rival.
const RIVAL_KEYS = ['became_rivals', 'became_nemesis', 'let_go_of_rivalry', 'stopped_being_rivals', 'rival_died', 'nemesis_died'];
const RIVAL_ROLES = ['rival', 'nemesis', 'old_rival', 'dead_relation', 'new_relation', 'new_nemesis'];
const RIVAL_LET_GO_KEYS = ['let_go_of_rivalry', 'stopped_being_rivals'];
const FEUD_START = 'house_feud_started_memory';
const FEUD_END = 'house_feud_ended_memory';
const FEUD_ROLES = ['attacker', 'victim', 'target', 'defender'];
// Rivalries listed per reign before the list is cut.
const RIVALRIES_CAP = 15;

// Sortable integer key for a "Y.M.D" date (null when unparseable).
function dateKey(s) {
  const m = DATE_RE.exec(String(s ?? '').trim());
  if (!m) return null;
  return Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]);
}

// Fractional year for placing marks on the timeline (null when unparseable).
function yearPosition(s) {
  const m = DATE_RE.exec(String(s ?? '').trim());
  if (!m) return null;
  return Number(m[1]) + (Number(m[2]) - 1) / 12;
}

// Reign covers [start, end): end is the next ruler's start, or the current date for the last ruler.
function inReign(reign, key) {
  if (key === null || reign.startKey === null) return false;
  return key >= reign.startKey && key < reign.endKey;
}

function holderId(holder) {
  return holder && holder.id !== null && holder.id !== undefined ? Number(holder.id) : null;
}

function years(n) {
  return t('years', { n });
}

function tierLabel(tier) {
  const labels = TIER_LABELS[lang()];
  if (Object.prototype.hasOwnProperty.call(labels, tier)) return labels[tier];
  return tier ? String(tier) : '—';
}

function acquisitionLabel(action) {
  if (action === null || action === undefined) return '—';
  const labels = ACQUISITION[lang()];
  if (Object.prototype.hasOwnProperty.call(labels, action)) return labels[action];
  if (String(action).startsWith('conq')) return t('acq.conquest');
  return String(action);
}

function outcomeLabel(outcome) {
  return t(OUTCOME_KEYS[outcome]);
}

function roleLabel(role) {
  if (role === 'Attaquant') return t('role.attacker');
  if (role === 'Défenseur') return t('role.defender');
  return t('role.unknown');
}

function outcomeNode(outcome) {
  if (outcome === null) return h('span', { class: 'outcome-ongoing' }, t('outcome.ongoing'));
  if (outcome === 'Paix blanche') return h('span', { class: 'muted' }, outcomeLabel(outcome));
  return h('span', { class: outcome === 'Victoire' ? 'outcome-won' : 'outcome-lost' }, outcomeLabel(outcome));
}

// Per-ruler reign data. The last reign ends at the current game year.
function buildReigns(rulers, currentYear) {
  return rulers.map((ruler, index) => {
    const next = rulers[index + 1] ?? null;
    const isLast = next === null;
    return {
      ruler,
      index,
      isLast,
      nextId: next ? next.id : null,
      startKey: dateKey(ruler.reign_start),
      startYear: ckYear(ruler.reign_start),
      endKey: isLast ? Infinity : dateKey(next.reign_start),
      endYear: isLast ? currentYear : ckYear(next.reign_start),
    };
  });
}

// Titles gained and lost (every tier) and wars of one reign.
function analyseReign(reign, titles, memories) {
  const rid = reign.ruler.id;

  const acquired = [];
  for (const title of titles) {
    for (const entry of title.history) {
      const [date, holder, action] = Array.isArray(entry) ? entry : [];
      if (holderId(holder) !== rid) continue;
      if (!inReign(reign, dateKey(date))) continue;
      acquired.push({ title, date, action });
    }
  }
  acquired.sort((a, b) => dateKey(a.date) - dateKey(b.date));

  // Lost: the ruler held the title, and the next recorded change in the reign went to someone
  // other than the ruler and the next ruler of the lineage, or destroyed the title.
  const lost = [];
  for (const title of titles) {
    const hist = title.history;
    for (let j = 0; j + 1 < hist.length; j++) {
      const [, holder] = Array.isArray(hist[j]) ? hist[j] : [];
      if (holderId(holder) !== rid) continue;
      const [nextDate, newHolder, nextAction] = Array.isArray(hist[j + 1]) ? hist[j + 1] : [];
      if (!inReign(reign, dateKey(nextDate))) continue;
      const newId = holderId(newHolder);
      const isLoss =
        nextAction === 'destroyed' || (newId !== null && newId !== rid && newId !== reign.nextId);
      if (isLoss && !lost.some((item) => item.title === title)) {
        lost.push({ title, date: nextDate, destroyed: nextAction === 'destroyed' });
      }
    }
  }
  lost.sort((a, b) => dateKey(a.date) - dateKey(b.date));

  // Wars: result memories (won/lost) and war starts, each deduplicated by (date, enemy).
  const results = new Map();
  const starts = new Map();
  for (const mem of memories) {
    const kind = memoryKind(mem);
    if (kind === null || !inReign(reign, dateKey(mem.date))) continue;
    const parts = (parseJson(mem.participants) ?? []).filter(Array.isArray);
    // war_attacker: the character who declared the war (null when absent from the extraction).
    const attackerId = holderId(mem.attacker);

    if (kind === 'offensive' || kind === 'defensive') {
      // A start memory names only the "Other party". Selected memories are either the ruler's own offensive
      // war (war_attacker is the ruler, the other party the defender) or an enemy's memory whose other party is
      // the ruler: an enemy's offensive war (he attacked the ruler) or defensive war (the ruler attacked him;
      // the enemy, owner of the memory, is not recorded).
      const other = parts.find(([r]) => r === 'Other party');
      const otherId = holderId(other ? other[1] : null);
      let enemy = null;
      let role;
      if (otherId === rid) {
        if (kind === 'offensive') {
          enemy = mem.attacker;
          role = 'Défenseur';
        } else {
          role = 'Attaquant';
        }
      } else if (attackerId === rid && kind === 'offensive') {
        enemy = other ? other[1] : null;
        role = 'Attaquant';
      } else {
        continue;
      }
      const key = `${mem.date}|${role}|${holderId(enemy)}`;
      if (!starts.has(key)) starts.set(key, { key: dateKey(mem.date), date: mem.date, enemy, role });
      continue;
    }

    const mine = parts.find(([, who]) => holderId(who) === rid);
    if (!mine) continue;
    const role = mine[0];
    // Side of the ruler in a finished war, from its declarer.
    const sideOf = (enemy) =>
      attackerId === null ? null : attackerId === rid ? 'Attaquant' : attackerId === holderId(enemy) ? 'Défenseur' : null;

    if (kind === 'white_peace') {
      // White peace: the participants are the Attacker and the Defender; the enemy is the other one.
      if (role !== 'Attacker' && role !== 'Defender') continue;
      const opp = parts.find(([r, who]) => r !== role && (r === 'Attacker' || r === 'Defender') && who);
      const enemy = opp ? opp[1] : null;
      const key = `${mem.date}|${holderId(enemy)}`;
      if (!results.has(key)) {
        results.set(key, { key: dateKey(mem.date), date: mem.date, enemy, outcome: 'Paix blanche', role: sideOf(enemy) });
      }
    } else if (kind === 'won' || kind === 'lost') {
      const won = role === 'Winner';
      if (!won && role !== 'Loser') continue;
      const opposite = won ? 'Loser' : 'Winner';
      const opp = parts.find(([r, who]) => r === opposite && who);
      const enemy = opp ? opp[1] : null;
      const key = `${mem.date}|${holderId(enemy)}`;
      if (!results.has(key)) {
        results.set(key, {
          key: dateKey(mem.date),
          date: mem.date,
          enemy,
          outcome: RESULT_OUTCOMES[kind],
          role: sideOf(enemy),
        });
      }
    }
  }
  const resultList = [...results.values()].sort((a, b) => a.key - b.key);
  // The enemy's defensive memory duplicates the ruler's own offensive one without naming the enemy: drop it
  // when a start of the same date and side names one.
  const named = new Set([...starts.values()].filter((st) => st.enemy).map((st) => `${st.date}|${st.role}`));
  const startList = [...starts.values()]
    .filter((st) => st.enemy || !named.has(`${st.date}|${st.role}`))
    .sort((a, b) => a.key - b.key);

  // Each result is paired with the latest unpaired start against the same enemy that precedes it.
  const paired = new Set();
  const wars = [];
  for (const result of resultList) {
    const enemyId = holderId(result.enemy);
    let index = -1;
    for (let i = startList.length - 1; i >= 0; i--) {
      const start = startList[i];
      if (paired.has(i) || holderId(start.enemy) !== enemyId || start.key > result.key) continue;
      index = i;
      break;
    }
    const start = index >= 0 ? startList[index] : null;
    if (start) paired.add(index);
    wars.push({
      key: start ? start.key : result.key,
      startDate: start ? start.date : null,
      endDate: result.date,
      enemy: result.enemy,
      outcome: result.outcome,
      role: start?.role ?? result.role,
    });
  }
  // A start without a result is a war still ongoing (or whose result is not recorded).
  startList.forEach((start, i) => {
    if (paired.has(i)) return;
    wars.push({
      key: start.key,
      startDate: start.date,
      endDate: null,
      enemy: start.enemy,
      outcome: null,
      role: start.role,
    });
  });
  wars.sort((a, b) => a.key - b.key);

  return { acquired, lost, wars };
}

// Battles of every reign. A battle belongs to the reign whose ruler is its "Ruler" participant and whose date is
// in the reign. Several commanders remember the same battle: one entry per (date, location or opponent).
// Outcome as recorded: a "Loser" participant means our side won, a "Winner" participant means it lost.
function battlesOfReigns(reigns, rows) {
  const perReign = reigns.map(() => new Map());
  for (const row of rows) {
    const parts = (parseJson(row.participants) ?? []).filter(Array.isArray);
    const mine = parts.find(([role]) => role === 'Ruler');
    const rid = mine ? holderId(mine[1]) : null;
    if (rid === null) continue;
    const index = reigns.findIndex((reign) => reign.ruler.id === rid && inReign(reign, dateKey(row.date)));
    if (index < 0) continue;

    const location = row.location === null || row.location === undefined ? null : Number(row.location);
    // "Ruler" is the ruler of the side the memory owner fought against: these memories belong to enemy
    // commanders. The other participant is the commander on our side (often the ruler himself), and the
    // outcome is read from the enemy's point of view: a "Loser" means the enemy won.
    const opp = parts.find(([role, who]) => role !== 'Ruler' && holderId(who) !== null);
    const opponent = opp ? opp[1] : null;
    const outcome = parts.some(([role]) => role === 'Loser')
      ? 'Défaite'
      : parts.some(([role]) => role === 'Winner')
        ? 'Victoire'
        : null;
    const key = `${row.date}|${location ?? holderId(opponent)}`;
    if (!perReign[index].has(key)) {
      perReign[index].set(key, { date: row.date, location, opponent, outcome });
    }
  }
  return perReign.map((m) => [...m.values()].sort((a, b) => dateKey(a.date) - dateKey(b.date)));
}

// War memories of the lineage: starts, results and white peaces naming a ruler, plus the rulers' own offensive
// wars (they name only the defender; war_attacker is the ruler). war_attacker is recent: without it the
// query is repeated with NULL in its place. type_key is recent too: without it only the French labels are matched.
// Each row gets `attacker`, the declarer as { id, name } or null.
async function queryWarMemories(ids, participantsClause) {
  const keyColumn = (await columnsOf('memories')).has('type_key') ? 'type_key' : null;
  const warTypeSql = memoryTypeSql(
    ['offensive', 'defensive', 'won', 'lost', 'white_peace'],
    "(type IN ('guerre offensive', 'guerre défensive', 'guerre remportée', 'guerre perdue') OR type LIKE '%paix blanche%')",
    { keyColumn },
  );
  const offensiveSql = memoryTypeSql(['offensive'], "type = 'guerre offensive'", { keyColumn });
  const idList = ids.map(sqlId).join(', ');
  const run = (attacker, ownClause) =>
    query(`
      SELECT id, date, type, ${keyColumn ?? 'NULL'} AS type_key, participants, ${attacker} AS war_attacker
      FROM memories
      WHERE ${warTypeSql}
        AND (${participantsClause}${ownClause})
    `);
  let rows;
  try {
    rows = await run('war_attacker', ` OR (${offensiveSql} AND war_attacker IN (${idList}))`);
  } catch {
    rows = await run('NULL', '');
  }
  const attackerIds = [...new Set(rows.map((r) => r.war_attacker).filter((v) => v !== null && v !== undefined).map(Number))];
  const names = new Map();
  if (attackerIds.length > 0) {
    const people = await query(`SELECT id, name FROM characters WHERE id IN (${attackerIds.map(sqlId).join(', ')})`);
    for (const p of people) names.set(Number(p.id), p.name);
  }
  return rows.map((r) => {
    const id = r.war_attacker === null || r.war_attacker === undefined ? null : Number(r.war_attacker);
    return { ...r, attacker: id === null ? null : { id, name: names.get(id) ?? String(id) } };
  });
}

// Battle memories of the lineage (Ruler side), one query: the location column is recent, so without it the query
// is repeated with NULL in its place.
async function queryBattles(ids) {
  const keyColumn = (await columnsOf('memories')).has('type_key') ? 'type_key' : null;
  const typeSql = memoryTypeSql(['battle'], "type LIKE 'Bataille%'", { keyColumn });
  const rulerClause = ids.map((id) => `participants LIKE '%"Ruler",{"id":${id},%'`).join(' OR ');
  const run = (location) =>
    query(`
      SELECT date, type, ${keyColumn ?? 'NULL'} AS type_key, participants, ${location} AS location
      FROM memories
      WHERE ${typeSql} AND (${rulerClause})
    `);
  try {
    return await run('location');
  } catch {
    return await run('NULL');
  }
}

// Memories of the rulers (their own prison events live there), one query. Empty when the column is missing.
async function queryRulerMemories(ids) {
  try {
    return await query(`SELECT id, memories FROM characters WHERE id IN (${ids.map(sqlId).join(', ')})`);
  } catch {
    return [];
  }
}

// Barony name of each battle province (provinces.barony_id, then titles.name). Empty when the tables are missing.
async function queryLocations(provinceIds) {
  if (provinceIds.length === 0) return new Map();
  try {
    const rows = await query(`
      SELECT p.id AS province, t.name AS name
      FROM provinces p
      JOIN titles t ON t.id = p.barony_id
      WHERE p.id IN (${provinceIds.map(sqlId).join(', ')})
    `);
    return new Map(rows.map((r) => [Number(r.province), r.name ?? '']));
  } catch {
    return new Map();
  }
}

// Name of the battle place, or null when unknown.
function placeName(battle, names) {
  return battle.location === null ? null : names.get(battle.location) || null;
}

function battleLabel(battle, names) {
  const place = placeName(battle, names);
  if (place) {
    return /^[aeiouyàâéèêîôûœAEIOUYÀÂÉÈÊÎÔÛŒ]/.test(place)
      ? t('battle.placeVowel', { place })
      : t('battle.placeConsonant', { place });
  }
  return t('battle.commander', { name: battle.opponent?.name ?? t('common.unknown') });
}

// Realm at the end of a reign. Titles often pass to the heir (or are handed out) shortly before the recorded
// end, so step back by quarters of a year, up to two years, until the ruler still holds a realm.
function lastRealm(realm, rid, reign) {
  if (reign.isLast) return realm.realmAt(rid, reign.endYear);
  for (let back = 0.25; back <= 2; back += 0.25) {
    const year = reign.endYear - back;
    if (year < reign.startYear) break;
    const set = realm.realmAt(rid, year);
    if (set.size > 0) return set;
  }
  return new Set();
}

// Realm maps of one reign: the realm at its start, and at its end with the changes and battles of the reign.
// Null when the realm data is unavailable.
async function reignMaps(reign, realm, battles, names) {
  if (realm === null || reign.startYear === null || reign.endYear === null) return null;
  const rid = reign.ruler.id;
  const start = realm.realmAt(rid, reign.startYear);
  const end = lastRealm(realm, rid, reign);

  const kept = new Set([...start].filter((c) => end.has(c)));
  const extra = new Map();
  for (const c of end) if (!start.has(c)) extra.set(c, COL_GAINED);
  for (const c of start) if (!end.has(c)) extra.set(c, COL_LOST);

  const points = battles
    .filter((b) => b.location !== null)
    .map((b) => ({
      province: b.location,
      color: b.outcome === 'Victoire' ? COL_WON : COL_BATTLE_LOST,
      title: `${battleLabel(b, names)} (${ckDate(b.date)}) — ${b.outcome ? outcomeLabel(b.outcome) : t('battle.unknownOutcome')}`,
    }));

  const [startMap, endMap] = await linkedRealmMaps(
    [
      { counties: start, caption: t('map.start', { year: reign.startYear }) },
      {
        counties: kept,
        extra,
        points,
        caption: reign.isLast
          ? t('map.current', { year: reign.endYear })
          : t('map.end', { year: reign.endYear }),
      },
    ],
    { width: MAP_WIDTH },
  );
  if (!startMap && !endMap) return null;

  return h(
    'div',
    { class: 'chronicle-maps' },
    startMap ? h('div', { class: 'chronicle-map' }, startMap) : null,
    endMap ? h('div', { class: 'chronicle-map' }, endMap, mapLegend()) : null,
  );
}

function legendItem(color, text) {
  return h('li', null, h('span', { class: 'chronicle-swatch', style: `background:${color}` }), text);
}

function mapLegend() {
  return h(
    'ul',
    { class: 'chronicle-map-legend' },
    legendItem(COL_KEPT, t('legend.kept')),
    legendItem(COL_GAINED, t('legend.gained')),
    legendItem(COL_LOST, t('legend.lost')),
    legendItem(COL_WON, t('legend.won')),
    legendItem(COL_BATTLE_LOST, t('legend.lostBattle')),
  );
}

function labelled(label, content) {
  return h('div', { class: 'chronicle-block' }, h('div', { class: 'chronicle-label' }, label), content);
}

// Tier filter: the known tiers in order, then any other tier value present in the rows as its raw value.
function tierFilter(rows) {
  const known = Object.keys(TIER_LABELS.fr);
  const extra = [...new Set(rows.map((r) => r.values.tier))].filter((v) => !known.includes(v));
  return {
    key: 'tier',
    label: t('filter.rank'),
    options: [...known, ...extra].map((v) => ({ value: v, label: tierLabel(v) })),
    selected: TIER_DEFAULT,
  };
}

// Titles gained and lost of one reign, one row per event, sorted by date.
function titlesBlock(acquired, lost) {
  const events = [
    ...acquired.map((a) => ({
      date: a.date,
      title: a.title,
      kind: 'gain',
      event: t('event.acquired', { how: acquisitionLabel(a.action) }),
    })),
    ...lost.map((item) => ({
      date: item.date,
      title: item.title,
      kind: 'loss',
      event: item.destroyed ? t('event.destroyed') : t('event.loss'),
    })),
  ].sort((a, b) => dateKey(a.date) - dateKey(b.date));

  if (events.length === 0) {
    return labelled(t('section.titles'), h('p', { class: 'muted' }, t('empty.titles')));
  }

  const rows = events.map((e) => ({
    cells: [ckDate(e.date), link('title', e.title), tierLabel(e.title.tier), e.event],
    values: { tier: String(e.title.tier ?? ''), kind: e.kind },
  }));
  const filters = [
    tierFilter(rows),
    {
      key: 'kind',
      label: t('filter.event'),
      options: [
        { value: 'gain', label: t('event.gain') },
        { value: 'loss', label: t('event.loss') },
      ],
    },
  ];
  return labelled(
    t('section.titles'),
    h(
      'div',
      { class: 'chronicle-table' },
      filterTable({
        headers: [t('th.date'), t('th.title'), t('th.rank'), t('th.event')],
        rows,
        filters,
        cap: 10,
        empty: t('empty.titlesFilter'),
      }),
    ),
  );
}

// Wars of one reign. A war without a recorded end is ongoing when the reign is the current one, unknown otherwise.
function warsBlock(wars, isLast) {
  if (wars.length === 0) {
    return labelled(t('section.wars'), h('p', { class: 'muted' }, t('empty.wars')));
  }
  const rows = wars.map((war) => {
    const outcome = war.outcome ?? (isLast ? 'En cours' : 'Inconnue');
    return {
      cells: [
        ckDate(war.startDate),
        ckDate(war.endDate),
        roleLabel(war.role),
        link('character', war.enemy),
        war.outcome !== null
          ? outcomeNode(war.outcome)
          : isLast
            ? outcomeNode(null)
            : h('span', { class: 'muted' }, outcomeLabel('Inconnue')),
      ],
      values: { outcome, role: war.role ?? '?' },
    };
  });
  const filters = [
    {
      key: 'outcome',
      label: t('filter.outcome'),
      options: ['Victoire', 'Défaite', 'Paix blanche', 'En cours', 'Inconnue'].map((v) => ({ value: v, label: outcomeLabel(v) })),
    },
    {
      key: 'role',
      label: t('filter.role'),
      options: [
        { value: 'Attaquant', label: t('role.attacker') },
        { value: 'Défenseur', label: t('role.defender') },
        { value: '?', label: t('role.unknown') },
      ],
    },
  ];
  return labelled(
    t('section.wars'),
    h(
      'div',
      { class: 'chronicle-table' },
      filterTable({
        headers: [t('th.start'), t('th.end'), t('th.role'), t('th.opponent'), t('th.outcome')],
        rows,
        filters,
        cap: 10,
        empty: t('empty.warsFilter'),
      }),
    ),
  );
}

function battlesBlock(battles, names) {
  if (battles.length === 0) {
    return labelled(t('section.battles'), h('p', { class: 'muted' }, t('empty.battles')));
  }
  const rows = battles.map((b) => ({
    cells: [
      ckDate(b.date),
      placeName(b, names) ?? '—',
      link('character', b.opponent),
      b.outcome !== null ? outcomeNode(b.outcome) : h('span', { class: 'muted' }, outcomeLabel('Inconnue')),
    ],
    values: { outcome: b.outcome ?? 'Inconnue' },
  }));
  const filters = [
    {
      key: 'outcome',
      label: t('filter.outcome'),
      options: ['Victoire', 'Défaite', 'Inconnue'].map((v) => ({ value: v, label: outcomeLabel(v) })),
    },
  ];
  return labelled(
    t('section.battlesCount', { n: battles.length }),
    h(
      'div',
      { class: 'chronicle-table' },
      filterTable({
        headers: [t('th.date'), t('th.place'), t('th.commander'), t('th.outcome')],
        rows,
        filters,
        cap: 10,
        empty: t('empty.battlesFilter'),
      }),
    ),
  );
}

function partsOf(mem) {
  return (parseJson(mem.participants) ?? []).filter(Array.isArray);
}

// Raw role key of each participant (same order as partsOf), null for each when the extraction predates role_keys.
function rolesOf(mem) {
  const keys = Array.isArray(mem.role_keys) ? mem.role_keys : [];
  return partsOf(mem).map((_, i) => keys[i] ?? null);
}

// The character with a raw role among a memory's participants (null when absent). With fallbackFirst, a memory
// without that role (old extractions) gives its first participant instead.
function participantRef(mem, role, fallbackFirst = false) {
  const parts = partsOf(mem);
  const roles = rolesOf(mem);
  const found =
    parts.find(([, who], i) => roles[i] === role && holderId(who) !== null) ??
    (fallbackFirst ? parts.find(([, who]) => holderId(who) !== null) : undefined);
  return found ? found[1] : null;
}

// One captivity: its start and end dates (either may be null), the end kind and the jailer.
function captivity(start, end) {
  return {
    startKey: start ? start.key : null,
    startDate: start ? start.date : null,
    endKey: end ? end.key : null,
    endDate: end ? end.date : null,
    endKind: end ? (end.type_key === 'escaped_from_prison_memory' ? 'escaped' : 'released') : null,
    jailer: (start ?? end).jailer,
  };
}

// Captivities and prisoners taken, from the memories of one ruler. Each imprisonment is paired with the first later
// release or escape by the same jailer; an unpaired release or escape still gives a captivity without start.
function prisonEvents(memories) {
  const dated = memories
    .filter((m) => m && PRISON_KEYS.includes(m.type_key) && dateKey(m.date) !== null)
    .map((m) => ({ ...m, key: dateKey(m.date), jailer: participantRef(m, 'imprisoner', true) }))
    .sort((a, b) => a.key - b.key);
  const imprisonments = dated.filter((m) => m.type_key === 'imprisoned');
  const ends = dated.filter((m) => m.type_key === 'released_from_prison_memory' || m.type_key === 'escaped_from_prison_memory');

  const used = new Set();
  const captivities = [];
  for (const imp of imprisonments) {
    const jailerId = holderId(imp.jailer);
    const i = ends.findIndex((e, j) => !used.has(j) && e.key >= imp.key && jailerId !== null && holderId(e.jailer) === jailerId);
    if (i >= 0) used.add(i);
    captivities.push(captivity(imp, i >= 0 ? ends[i] : null));
  }
  ends.forEach((e, j) => {
    if (!used.has(j)) captivities.push(captivity(null, e));
  });
  captivities.sort((a, b) => (a.startKey ?? a.endKey) - (b.startKey ?? b.endKey));

  const taken = dated
    .filter((m) => m.type_key === 'imprisoned_other')
    .map((m) => ({ key: m.key, date: m.date, prisoner: participantRef(m, 'imprisoned', true) }))
    .filter((p) => p.prisoner !== null);
  return { captivities, taken };
}

// Captivities and prisoners taken of one reign: a captivity belongs to the reign where its start falls, else where
// its end falls; prisoners are deduplicated by (prisoner, date).
function reignPrisons(reign, prison) {
  const captivities = prison.captivities.filter((c) => inReign(reign, c.startKey) || inReign(reign, c.endKey));
  const taken = new Map();
  for (const p of prison.taken) {
    if (!inReign(reign, p.key)) continue;
    const key = `${holderId(p.prisoner)}|${p.date}`;
    if (!taken.has(key)) taken.set(key, p);
  }
  return { captivities, taken: [...taken.values()] };
}

// Gender of the ruler, for the French agreement of the captivity sentences.
function isFemale(ruler) {
  return ruler.female === true || Number(ruler.female) === 1;
}

// One captivity as a sentence: imprisoned by X on ..., released or escaped on ...
function captivityItem(ruler, c) {
  const female = isFemale(ruler);
  const jailer = c.jailer ? link('character', c.jailer) : t('common.unknown');
  if (c.startDate === null) {
    const key = c.endKind === 'escaped' ? 'prison.escapedFrom' : 'prison.releasedFrom';
    return h('li', null, t(key, { female }), ' ', jailer, t('prison.date', { date: ckDate(c.endDate) }), '.');
  }
  const end = c.endDate === null
    ? ''
    : t(c.endKind === 'escaped' ? 'prison.escaped' : 'prison.released', { female, date: ckDate(c.endDate) });
  return h(
    'li',
    null,
    t('prison.imprisoned', { female }),
    ' ',
    jailer,
    t('prison.date', { date: ckDate(c.startDate) }),
    end,
    '.',
  );
}

// Prisoners taken by the ruler, as a comma-separated list of links with the year, capped at PRISONERS_CAP.
function prisonersLine(ruler, taken) {
  const shown = taken.slice(0, PRISONERS_CAP);
  const nodes = [];
  shown.forEach((p, i) => {
    if (i > 0) nodes.push(', ');
    nodes.push(link('character', p.prisoner), ` (${ckYear(p.date) ?? '?'})`);
  });
  if (taken.length > PRISONERS_CAP) nodes.push(`, ${t('prison.more', { n: taken.length - PRISONERS_CAP })}`);
  return h(
    'p',
    null,
    t('prison.prisonersBy'),
    ' ',
    link('character', ruler),
    t('prison.prisonersCount', { n: taken.length }),
    ...nodes,
  );
}

// Captivities of the ruler and prisoners taken during one reign; null when there is nothing to show.
function captivitiesBlock(ruler, prison) {
  if (prison.captivities.length === 0 && prison.taken.length === 0) return null;
  const content = [];
  if (prison.captivities.length > 0) {
    content.push(h('ul', null, ...prison.captivities.map((c) => captivityItem(ruler, c))));
  }
  if (prison.taken.length > 0) content.push(prisonersLine(ruler, prison.taken));
  return labelled(t('section.captivities'), h('div', null, ...content));
}

// The character of a memory other than the ruler: the first non-ruler participant with one of the raw roles, else the
// first non-ruler participant (null when there is none).
function otherRef(mem, rulerId, roles) {
  const keys = rolesOf(mem);
  const others = partsOf(mem)
    .map(([, who], i) => ({ who, key: keys[i] }))
    .filter(({ who }) => holderId(who) !== null && holderId(who) !== rulerId);
  const found = others.find(({ key }) => roles.includes(key)) ?? others[0];
  return found ? found.who : null;
}

// The other house head of a feud memory (null when there is none). With raw roles: the non-ruler participant among
// FEUD_ROLES. Without them (old extractions): with three participants, index 0 is the house head, so the first
// non-ruler participant after it; else the first non-ruler participant.
function feudOther(mem, rulerId) {
  const parts = partsOf(mem);
  const keys = rolesOf(mem);
  const others = parts
    .map(([, who], i) => ({ who, key: keys[i], index: i }))
    .filter(({ who }) => holderId(who) !== null && holderId(who) !== rulerId);
  const found = Array.isArray(mem.role_keys)
    ? others.find(({ key }) => FEUD_ROLES.includes(key))
    : (parts.length === 3 ? others.find(({ index }) => index !== 0) : undefined) ?? others[0];
  return found ? found.who : null;
}

// Whether the ruler declared the feud, from the raw roles; null when the extraction has no raw roles.
function rulerIsAttacker(mem, rulerId) {
  if (!Array.isArray(mem.role_keys)) return null;
  const keys = rolesOf(mem);
  return partsOf(mem).some(([, who], i) => keys[i] === 'attacker' && holderId(who) === rulerId);
}

// Rivalries and house feuds of one ruler, from the ruler's own memories (rulerId is their owner). A rivalry runs from
// became_rivals (or became_nemesis when no rivalry is open) to a death of the rival or a let go (let_go_of_rivalry or
// stopped_being_rivals). A feud pairs each start with the first later end against the same character.
function rivalryEvents(memories, rulerId) {
  const dated = memories
    .filter((m) => m && (RIVAL_KEYS.includes(m.type_key) || m.type_key === FEUD_START || m.type_key === FEUD_END))
    .filter((m) => dateKey(m.date) !== null)
    .map((m) => ({ ...m, key: dateKey(m.date) }))
    .sort((a, b) => a.key - b.key);

  const rivalries = [];
  const open = new Map();
  for (const m of dated) {
    if (!RIVAL_KEYS.includes(m.type_key)) continue;
    const rival = otherRef(m, rulerId, RIVAL_ROLES);
    const id = holderId(rival);
    if (id === null) continue;

    if (m.type_key === 'became_rivals' || m.type_key === 'became_nemesis') {
      let entry = open.get(id);
      if (!entry) {
        entry = { rival, sinceKey: m.key, since: m.date, nemesisSince: null, endKey: null, endDate: null, endKind: null };
        rivalries.push(entry);
        open.set(id, entry);
      }
      if (m.type_key === 'became_nemesis' && entry.nemesisSince === null) entry.nemesisSince = m.date;
      continue;
    }

    const entry = open.get(id);
    if (!entry) continue;
    entry.endKey = m.key;
    entry.endDate = m.date;
    entry.endKind = RIVAL_LET_GO_KEYS.includes(m.type_key) ? 'letGo' : 'died';
    open.delete(id);
  }

  const ends = dated
    .filter((m) => m.type_key === FEUD_END)
    .map((m) => ({ ...m, other: holderId(feudOther(m, rulerId)) }));
  const used = new Set();
  const feuds = [];
  for (const start of dated.filter((m) => m.type_key === FEUD_START)) {
    const other = feudOther(start, rulerId);
    const otherId = holderId(other);
    if (otherId === null) continue;
    // The end memory names only the current head of the other house, who may have succeeded the one named at the
    // start: prefer an end naming the same character, else take the first later unused end.
    const later = (e, j) => !used.has(j) && e.key >= start.key;
    let i = ends.findIndex((e, j) => later(e, j) && e.other === otherId);
    if (i < 0) i = ends.findIndex(later);
    if (i >= 0) used.add(i);
    feuds.push({
      other,
      rulerIsAttacker: rulerIsAttacker(start, rulerId),
      startKey: start.key,
      start: start.date,
      endKey: i >= 0 ? ends[i].key : null,
      end: i >= 0 ? ends[i].date : null,
    });
  }
  return { rivalries, feuds };
}

// Rivalries and feuds of one reign: kept when their start or their end falls in the reign.
function reignRivalries(reign, events) {
  return {
    rivalries: events.rivalries.filter((r) => inReign(reign, r.sinceKey) || inReign(reign, r.endKey)),
    feuds: events.feuds.filter((f) => inReign(reign, f.startKey) || inReign(reign, f.endKey)),
  };
}

// One rivalry as a sentence: rival of X since ..., nemesis from ..., then X died on ... or rivalry dropped on ...
function rivalryItem(ruler, r) {
  const nodes = [t('rival.start', { female: isFemale(ruler) }), ' ', link('character', r.rival), t('rival.since', { date: ckDate(r.since) })];
  if (r.nemesisSince !== null) nodes.push(t('rival.nemesis', { date: ckDate(r.nemesisSince) }));
  if (r.endKind === 'died') nodes.push('; ', link('character', r.rival), t('rival.died', { date: ckDate(r.endDate) }));
  else if (r.endKind === 'letGo') nodes.push(t('rival.dropped', { date: ckDate(r.endDate) }));
  return h('li', null, ...nodes, '.');
}

// One house feud as a sentence, launched by the ruler or suffered by him (no parenthesis when unknown), with its dates.
function feudItem(ruler, f) {
  const nodes = [t('feud.with'), ' ', link('character', f.other)];
  if (f.rulerIsAttacker === null) {
    nodes.push(', ');
  } else {
    nodes.push(' (');
    if (f.rulerIsAttacker) nodes.push(t('feud.launchedBy'), ' ', link('character', ruler));
    else nodes.push(t('feud.suffered'));
    nodes.push('), ');
  }
  nodes.push(
    f.end === null
      ? t('feud.since', { start: ckDate(f.start) })
      : t('feud.range', { start: ckDate(f.start), end: ckDate(f.end) }),
  );
  return h('li', null, ...nodes, '.');
}

// Rivalries and feuds of the ruler during one reign, sorted by start date; null when there is nothing to show.
function rivalriesBlock(ruler, rivalry) {
  const shown = rivalry.rivalries.slice(0, RIVALRIES_CAP);
  const hidden = rivalry.rivalries.length - shown.length;
  if (shown.length === 0 && rivalry.feuds.length === 0) return null;
  const items = [
    ...shown.map((r) => ({ key: r.sinceKey, node: rivalryItem(ruler, r) })),
    ...rivalry.feuds.map((f) => ({ key: f.startKey, node: feudItem(ruler, f) })),
  ]
    .sort((a, b) => a.key - b.key)
    .map((item) => item.node);
  if (hidden > 0) items.push(h('li', null, t('rivalry.more', { n: hidden })));
  return labelled(t('section.rivalries'), h('ul', null, ...items));
}

function reignSubsection(reign, analysis, battles, names, maps, prison, rivalry) {
  const { ruler } = reign;
  const dates = reign.isLast
    ? t('since', { year: reign.startYear ?? '?' })
    : `${reign.startYear ?? '?'} – ${reign.endYear ?? '?'}`;
  const title = h('span', null, link('character', { id: ruler.id, name: ruler.name }), ` (${dates})`);

  const facts = [];
  if (reign.startYear !== null && reign.endYear !== null) {
    facts.push(t('reign.length', { duration: years(reign.endYear - reign.startYear) }));
  }
  const birth = ckYear(ruler.birth);
  if (birth !== null && reign.startYear !== null) {
    facts.push(t('reign.age', { age: reign.startYear - birth }));
  }

  return subsection(
    title,
    h(
      'p',
      null,
      facts.join(' · ') + (facts.length ? ' · ' : ''),
      t('house') + ' ',
      link('house', ruler.house),
    ),
    maps,
    titlesBlock(analysis.acquired, analysis.lost),
    warsBlock(analysis.wars, reign.isLast),
    battlesBlock(battles, names),
    captivitiesBlock(ruler, prison),
    rivalriesBlock(ruler, rivalry),
  );
}

function emptyArticle() {
  return article(t('title'), {
    lead: h('p', { class: 'muted' }, t('no.lineage')),
  });
}

// Realm size every REALM_SAMPLE_STEP years, from the ruler reigning that year. Empty without realm data.
function realmSizeSeries(reigns, realm, firstYear, lastYear) {
  if (realm === null) return [];
  const series = [];
  for (let year = firstYear; year <= lastYear; year += REALM_SAMPLE_STEP) {
    const reign = reigns.find((r) => r.startYear !== null && year >= r.startYear && (r.isLast || year < r.endYear));
    if (!reign) continue;
    series.push({ year, counties: realm.realmAt(reign.ruler.id, year).size });
  }
  return series;
}

export async function render(root) {
  document.title = t('doc.title');

  const [meta, players] = await Promise.all([
    query('SELECT current_year FROM meta LIMIT 1'),
    query('SELECT id FROM players ORDER BY id'),
  ]);
  const metaYear = meta.length > 0 && meta[0].current_year != null ? Number(meta[0].current_year) : null;

  // The first player with a recorded lineage is the dynasty shown on this page.
  let player = null;
  let rulerRows = [];
  for (const candidate of players) {
    const rows = await query(`
      SELECT character_id AS id, date AS reign_start
      FROM lineage
      WHERE player_id = ${sqlId(candidate.id)}
      ORDER BY position
    `);
    if (rows.length > 0) {
      player = candidate;
      rulerRows = rows;
      break;
    }
  }

  if (player === null) {
    root.append(h('div', { class: 'chronicle-view' }, emptyArticle()));
    return;
  }

  const ids = rulerRows.map((r) => Number(r.id));
  const people = await query(`
    SELECT id, name, nick, birth, date, dead, female, house
    FROM characters
    WHERE id IN (${ids.map(sqlId).join(', ')})
  `);
  const byId = new Map(people.map((p) => [Number(p.id), p]));
  const rulers = rulerRows.map((r) => {
    const id = Number(r.id);
    return { ...(byId.get(id) ?? { name: String(id) }), id, reign_start: r.reign_start };
  });

  const idClause = (column) => ids.map((id) => `${column} LIKE '%"id":${id},%'`).join(' OR ');

  const titleRows = await query(`SELECT id, name, tier, history FROM titles WHERE ${idClause('history')}`);
  const titles = titleRows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    tier: row.tier,
    history: (parseJson(row.history) ?? []).filter(Array.isArray),
  }));

  const memories = await queryWarMemories(ids, idClause('participants'));
  const battleRows = await queryBattles(ids);
  const memoryRows = await queryRulerMemories(ids);
  const memoryLists = new Map(
    memoryRows.map((row) => [Number(row.id), (parseJson(row.memories) ?? []).filter((m) => m && typeof m === 'object')]),
  );
  const prisonByRuler = new Map([...memoryLists].map(([id, list]) => [id, prisonEvents(list)]));
  const rivalryByRuler = new Map([...memoryLists].map(([id, list]) => [id, rivalryEvents(list, id)]));

  const lastStartYear = ckYear(rulers[rulers.length - 1].reign_start);
  const currentYear = metaYear ?? lastStartYear;
  const reigns = buildReigns(rulers, currentYear);
  const analyses = reigns.map((reign) => analyseReign(reign, titles, memories));
  const battlesPerReign = battlesOfReigns(reigns, battleRows);
  const placeIds = [...new Set(battlesPerReign.flat().map((b) => b.location).filter((l) => l !== null))];
  const names = await queryLocations(placeIds);

  // Realm data is loaded once for the page; without it the maps and the realm sizes are skipped.
  const realm = await loadRealmData().catch(() => null);
  const maps = await Promise.all(
    reigns.map((reign, i) => reignMaps(reign, realm, battlesPerReign[i], names)),
  );

  const firstYear = reigns[0].startYear ?? currentYear ?? 0;
  const maxYear = Math.max(currentYear ?? firstYear, firstYear + 1);

  const titleEvents = [];
  const wars = [];
  // A major title is shown when the dynasty first gains it (or regains it after losing it): titles passed on
  // from one ruler to the next are not new events.
  const held = new Set();
  analyses.forEach((analysis) => {
    for (const item of analysis.acquired) {
      if (!FRISE_TIERS.includes(item.title.tier)) continue;
      if (held.has(item.title.id)) continue;
      held.add(item.title.id);
      titleEvents.push({ year: yearPosition(item.date), name: item.title.name, tier: item.title.tier, kind: 'gain', href: `#/title/${item.title.id}` });
    }
    for (const item of analysis.lost) {
      if (!FRISE_TIERS.includes(item.title.tier)) continue;
      held.delete(item.title.id);
      titleEvents.push({ year: yearPosition(item.date), name: item.title.name, tier: item.title.tier, kind: 'loss', href: `#/title/${item.title.id}` });
    }
    for (const war of analysis.wars) {
      // A war is placed on the timeline at its start, or at its end when the start is unknown.
      const date = war.startDate ?? war.endDate;
      wars.push({
        year: yearPosition(date),
        outcome: war.outcome === 'Victoire' ? 'win' : war.outcome === 'Défaite' ? 'loss' : null,
        label: t('frise.war', { date: ckDate(date), enemy: war.enemy?.name ?? t('frise.unknownEnemy') }),
        href: holderId(war.enemy) !== null ? `#/character/${holderId(war.enemy)}` : null,
      });
    }
  });
  const battles = battlesPerReign
    .flat()
    .filter((b) => b.outcome !== null)
    .map((b) => ({
      year: yearPosition(b.date),
      won: b.outcome === 'Victoire',
      label: `${battleLabel(b, names)} (${ckDate(b.date)}) — ${outcomeLabel(b.outcome)}`,
    }));

  const count = reigns.length;
  const lead = h(
    'p',
    null,
    t('lead', { count, from: firstYear, to: currentYear ?? '?' }),
  );

  const body = article(
    t('title'),
    { lead },
    section(
      t('section.frise'),
      frise({
        firstYear,
        lastYear: maxYear,
        reigns: reigns.map((reign, i) => ({
          ordinal: i + 1,
          name: reign.ruler.name ?? String(reign.ruler.id),
          startYear: reign.startYear,
          endYear: reign.endYear,
          href: `#/character/${reign.ruler.id}`,
        })),
        realmSize: realmSizeSeries(reigns, realm, firstYear, maxYear),
        titles: titleEvents.filter((e) => e.year !== null),
        wars: wars.filter((w) => w.year !== null),
        battles: battles.filter((b) => b.year !== null),
      }),
    ),
    section(
      t('section.reigns'),
      reigns.map((reign, i) =>
        reignSubsection(
          reign,
          analyses[i],
          battlesPerReign[i],
          names,
          maps[i],
          reignPrisons(reign, prisonByRuler.get(reign.ruler.id) ?? { captivities: [], taken: [] }),
          reignRivalries(reign, rivalryByRuler.get(reign.ruler.id) ?? { rivalries: [], feuds: [] }),
        ),
      ),
    ),
  );

  root.append(h('div', { class: 'chronicle-view' }, body));
}
