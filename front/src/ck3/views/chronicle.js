import './chronicle.css';
import { query, sqlId, sqlString } from '../../core/db.js';
import { h, link, ckDate, ckYear, article, section, subsection, wikitable, parseJson } from '../../core/ui.js';
import { loadRealmData } from '../realm.js';
import { linkedRealmMaps } from '../locator.js';
import { frise } from './chronicleFrise.js';

const DATE_RE = /^(-?\d+)\.(\d+)\.(\d+)$/;
const BIG_TIERS = ['Empire', 'Kingdom', 'Duchy'];
const FRISE_TIERS = ['Empire', 'Kingdom'];
const RESULT_TYPES = { 'guerre remportée': 'Victoire', 'guerre perdue': 'Défaite' };
const START_TYPES = ['guerre offensive', 'guerre défensive'];
const ACQUISITION = {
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

function countOf(n, singular, plural) {
  return n === 1 ? `1 ${singular}` : `${n} ${plural}`;
}

function years(n) {
  return n === 1 ? '1 an' : `${n} ans`;
}

function acquisitionLabel(action) {
  if (action === null || action === undefined) return '—';
  if (Object.prototype.hasOwnProperty.call(ACQUISITION, action)) return ACQUISITION[action];
  if (String(action).startsWith('conq')) return 'conquête';
  return String(action);
}

function outcomeNode(outcome) {
  if (outcome === null) return h('span', { class: 'outcome-ongoing' }, 'En cours');
  return h('span', { class: outcome === 'Victoire' ? 'outcome-won' : 'outcome-lost' }, outcome);
}

function memoryKind(type) {
  if (Object.prototype.hasOwnProperty.call(RESULT_TYPES, type)) return 'result';
  if (START_TYPES.includes(type)) return 'start';
  return null;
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

// Titles gained, titles lost (Duchy and above) and wars of one reign.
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
    if (!BIG_TIERS.includes(title.tier)) continue;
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

  // Wars: result memories (won/lost) and war starts; a start without a later result is ongoing.
  const results = new Map();
  const starts = new Map();
  for (const mem of memories) {
    const kind = memoryKind(mem.type);
    if (kind === null || !inReign(reign, dateKey(mem.date))) continue;
    const parts = (parseJson(mem.participants) ?? []).filter(Array.isArray);
    const mine = parts.find(([, who]) => holderId(who) === rid);
    if (!mine) continue;
    const role = mine[0];

    if (kind === 'result') {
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
          outcome: RESULT_TYPES[mem.type],
        });
      }
    } else {
      const other = parts.find(([r, who]) => r === 'Other party' && holderId(who) !== rid);
      const enemy = other ? other[1] : null;
      const key = `${mem.date}|${holderId(enemy)}`;
      if (!starts.has(key)) {
        starts.set(key, { key: dateKey(mem.date), date: mem.date, enemy, outcome: null });
      }
    }
  }

  const wars = [...results.values()];
  const resultKeys = (enemy) => wars.filter((r) => holderId(r.enemy) === holderId(enemy));
  for (const start of starts.values()) {
    const covered = resultKeys(start.enemy).some((r) => r.key >= start.key);
    if (!covered) wars.push(start);
  }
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

// Battle memories of the lineage (Ruler side), one query: the location column is recent, so without it the query
// is repeated with NULL in its place.
async function queryBattles(ids) {
  const rulerClause = ids.map((id) => `participants LIKE '%"Ruler",{"id":${id},%'`).join(' OR ');
  const run = (location) =>
    query(`
      SELECT date, type, participants, ${location} AS location
      FROM memories
      WHERE type LIKE 'Bataille%' AND (${rulerClause})
    `);
  try {
    return await run('location');
  } catch {
    return await run('NULL');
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
  if (place) return /^[aeiouyàâéèêîôûœAEIOUYÀÂÉÈÊÎÔÛŒ]/.test(place) ? `Bataille d’${place}` : `Bataille de ${place}`;
  return `Bataille (commandant : ${battle.opponent?.name ?? 'inconnu'})`;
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
      title: `${battleLabel(b, names)} (${ckDate(b.date)}) — ${b.outcome ?? 'issue inconnue'}`,
    }));

  const [startMap, endMap] = await linkedRealmMaps(
    [
      { counties: start, caption: `Au début du règne (${reign.startYear})` },
      {
        counties: kept,
        extra,
        points,
        caption: reign.isLast ? `En ${reign.endYear}` : `À la fin du règne (${reign.endYear})`,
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
    legendItem(COL_KEPT, 'possessions conservées'),
    legendItem(COL_GAINED, 'acquises pendant le règne'),
    legendItem(COL_LOST, 'perdues pendant le règne'),
    legendItem(COL_WON, 'bataille gagnée'),
    legendItem(COL_BATTLE_LOST, 'bataille perdue'),
  );
}

function labelled(label, content) {
  return h('div', { class: 'chronicle-block' }, h('div', { class: 'chronicle-label' }, label), content);
}

function acquiredBlock(acquired) {
  if (acquired.length === 0) {
    return labelled('Titres acquis', h('p', { class: 'muted' }, 'Aucun titre acquis pendant ce règne.'));
  }
  const big = acquired.filter((a) => BIG_TIERS.includes(a.title.tier));
  const counties = acquired.filter((a) => a.title.tier === 'County').length;
  const baronies = acquired.filter((a) => a.title.tier === 'Barony').length;
  const items = big.map((a) =>
    h('li', null, link('title', a.title), ` — ${acquisitionLabel(a.action)} (${ckDate(a.date)})`),
  );
  const small = [];
  if (counties > 0) small.push(countOf(counties, 'comté', 'comtés'));
  if (baronies > 0) small.push(countOf(baronies, 'baronnie', 'baronnies'));
  if (small.length > 0) items.push(h('li', null, `et ${small.join(' et ')}`));
  return labelled('Titres acquis', items.length > 0 ? h('ul', null, items) : h('p', { class: 'muted' }, 'Aucun duché ou titre supérieur acquis.'));
}

function lostBlock(lost) {
  if (lost.length === 0) {
    return labelled('Titres cédés ou perdus', h('p', { class: 'muted' }, 'Aucun titre cédé ou perdu pendant ce règne.'));
  }
  return labelled(
    'Titres cédés ou perdus',
    h(
      'ul',
      null,
      lost.map((item) =>
        h('li', null, link('title', item.title), ` — ${ckDate(item.date)}${item.destroyed ? ' (détruit)' : ''}`),
      ),
    ),
  );
}

function warsBlock(wars) {
  if (wars.length === 0) {
    return labelled('Guerres', h('p', { class: 'muted' }, 'Aucune guerre recensée pendant ce règne.'));
  }
  const rows = wars.map((war) => [ckDate(war.date), link('character', war.enemy), outcomeNode(war.outcome)]);
  return labelled('Guerres', h('div', { class: 'chronicle-table' }, wikitable(['Date', 'Adversaire', 'Issue'], rows)));
}

function battlesBlock(battles, names) {
  if (battles.length === 0) {
    return labelled('Batailles', h('p', { class: 'muted' }, 'Aucune bataille recensée pendant ce règne.'));
  }
  const rows = battles.map((b) => [
    ckDate(b.date),
    placeName(b, names) ?? '—',
    link('character', b.opponent),
    outcomeNode(b.outcome),
  ]);
  return labelled(
    `Batailles (${battles.length})`,
    h('div', { class: 'chronicle-table' }, wikitable(['Date', 'Lieu', 'Commandant', 'Issue'], rows)),
  );
}

function reignSubsection(reign, analysis, battles, names, maps) {
  const { ruler } = reign;
  const title = reign.isLast
    ? `${ruler.name} (depuis ${reign.startYear ?? '?'})`
    : `${ruler.name} (${reign.startYear ?? '?'} – ${reign.endYear ?? '?'})`;

  const facts = [];
  if (reign.startYear !== null && reign.endYear !== null) {
    facts.push(`Règne de ${years(reign.endYear - reign.startYear)}`);
  }
  const birth = ckYear(ruler.birth);
  if (birth !== null && reign.startYear !== null) {
    facts.push(`accède au pouvoir à ${reign.startYear - birth} ${reign.startYear - birth === 1 ? 'an' : 'ans'}`);
  }

  return subsection(
    title,
    h(
      'p',
      null,
      facts.join(' · ') + (facts.length ? ' · ' : ''),
      'Maison ',
      link('house', ruler.house),
    ),
    maps,
    acquiredBlock(analysis.acquired),
    lostBlock(analysis.lost),
    warsBlock(analysis.wars),
    battlesBlock(battles, names),
  );
}

function emptyArticle() {
  return article('Chronique de la dynastie', {
    lead: h('p', { class: 'muted' }, 'Aucune lignée trouvée dans les données.'),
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
  document.title = 'Chronique de la dynastie — Chronique';

  const [meta, players] = await Promise.all([
    query('SELECT current_year FROM meta LIMIT 1'),
    query('SELECT id, name FROM players ORDER BY id'),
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

  const typeList = [...Object.keys(RESULT_TYPES), ...START_TYPES].map(sqlString).join(', ');
  const memories = await query(`
    SELECT id, date, type, participants
    FROM memories
    WHERE type IN (${typeList})
      AND (${idClause('participants')})
  `);
  const battleRows = await queryBattles(ids);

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
      wars.push({
        year: yearPosition(war.date),
        outcome: war.outcome === 'Victoire' ? 'win' : war.outcome === 'Défaite' ? 'loss' : null,
        label: `${ckDate(war.date)} : guerre contre ${war.enemy?.name ?? 'adversaire inconnu'}`,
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
      label: `${battleLabel(b, names)} (${ckDate(b.date)}) — ${b.outcome}`,
    }));

  const count = reigns.length;
  const lead = h(
    'p',
    null,
    `La dynastie jouée par ${player.name} compte ${count} ${count > 1 ? 'règnes successifs' : 'règne'}, de ${firstYear} à ${currentYear ?? '?'}. ` +
      'Cette chronique retrace les guerres menées et les titres gagnés ou perdus par chaque souverain de la dynastie.',
  );

  const body = article(
    'Chronique de la dynastie',
    { lead },
    section(
      'Frise',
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
      'Règnes',
      reigns.map((reign, i) => reignSubsection(reign, analyses[i], battlesPerReign[i], names, maps[i])),
    ),
  );

  root.append(h('div', { class: 'chronicle-view' }, body));
}
