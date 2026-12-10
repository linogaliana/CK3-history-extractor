import './chronicle.css';
import { query, sqlId, sqlString } from '../db.js';
import { h, link, ckDate, ckYear, article, section, subsection, wikitable, parseJson } from '../ui.js';
import { avatar } from '../avatar.js';

const DATE_RE = /^(-?\d+)\.(\d+)\.(\d+)$/;
const BIG_TIERS = ['Empire', 'Kingdom', 'Duchy'];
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
const BAND_COLORS = ['#c8d8ea', '#d6e8c4', '#f0dfb6'];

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
  if (typeof type === 'string' && type.startsWith('Bataille de')) return 'battle';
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
  const battles = new Map();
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
    } else if (kind === 'start') {
      const other = parts.find(([r, who]) => r === 'Other party' && holderId(who) !== rid);
      const enemy = other ? other[1] : null;
      const key = `${mem.date}|${holderId(enemy)}`;
      if (!starts.has(key)) {
        starts.set(key, { key: dateKey(mem.date), date: mem.date, enemy, outcome: null });
      }
    } else {
      const outcome = role === 'Winner' ? 'gagnée' : role === 'Loser' ? 'perdue' : null;
      const key = `${mem.date}|${mem.type}`;
      if (!battles.has(key)) battles.set(key, { date: mem.date, type: mem.type, outcome });
    }
  }

  const wars = [...results.values()];
  const resultKeys = (enemy) => wars.filter((r) => holderId(r.enemy) === holderId(enemy));
  for (const start of starts.values()) {
    const covered = resultKeys(start.enemy).some((r) => r.key >= start.key);
    if (!covered) wars.push(start);
  }
  wars.sort((a, b) => a.key - b.key);

  return {
    acquired,
    lost,
    wars,
    battles: [...battles.values()].sort((a, b) => dateKey(a.date) - dateKey(b.date)),
  };
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    el.setAttribute(key, String(value));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

// Horizontal timeline: one band per reign, tick marks for wars won (green) and lost (red).
function frise(reigns, minYear, maxYear, marks) {
  const X0 = 10;
  const X1 = 990;
  const BAND_Y = 8;
  const BAND_H = 56;
  const MARK_Y = 80;
  const AXIS_Y = 92;
  const span = Math.max(maxYear - minYear, 1);
  const xOf = (year) => X0 + ((year - minYear) / span) * (X1 - X0);

  const bands = reigns.map((reign) => {
    const x1 = xOf(reign.startYear ?? minYear);
    const x2 = xOf(reign.endYear ?? maxYear);
    const width = Math.max(x2 - x1, 2);
    const name = reign.ruler.name ?? String(reign.ruler.id);
    const range = reign.isLast ? `depuis ${reign.startYear ?? '?'}` : `${reign.startYear ?? '?'} – ${reign.endYear ?? '?'}`;
    const fits = name.length * 7 + 6 < width;
    return svgEl(
      'a',
      { href: `#/character/${reign.ruler.id}`, class: 'chronicle-band' },
      svgEl('title', null, `${name} (${range})`),
      svgEl('rect', {
        x: x1,
        y: BAND_Y,
        width,
        height: BAND_H,
        fill: BAND_COLORS[reign.index % BAND_COLORS.length],
        stroke: '#ffffff',
        'stroke-width': 1,
      }),
      fits
        ? svgEl(
            'text',
            { x: x1 + width / 2, y: BAND_Y + BAND_H / 2 + 5, 'text-anchor': 'middle', 'font-size': 15 },
            name,
          )
        : null,
    );
  });

  const axis = svgEl('line', { x1: X0, x2: X1, y1: AXIS_Y, y2: AXIS_Y, class: 'axis' });

  const step = span > 200 ? 50 : 25;
  const ticks = [];
  for (let year = Math.ceil(minYear / step) * step; year <= maxYear; year += step) {
    ticks.push(svgEl('line', { x1: xOf(year), x2: xOf(year), y1: AXIS_Y, y2: AXIS_Y + 4, class: 'axis' }));
    ticks.push(
      svgEl('text', { x: xOf(year), y: AXIS_Y + 18, 'text-anchor': 'middle', 'font-size': 13, class: 'tick-label' }, year),
    );
  }

  const markers = marks
    .filter((m) => m.year !== null)
    .map((m) =>
      svgEl(
        'circle',
        { cx: xOf(m.year), cy: MARK_Y, r: 4.5, class: m.won ? 'mark-won' : 'mark-lost' },
        svgEl('title', null, m.label),
      ),
    );

  const svg = svgEl(
    'svg',
    {
      viewBox: '0 0 1000 116',
      class: 'chronicle-frise',
      role: 'img',
      'aria-label': `Frise chronologique de ${minYear} à ${maxYear}`,
      preserveAspectRatio: 'xMidYMid meet',
    },
    bands,
    axis,
    ticks,
    markers,
  );

  return h(
    'div',
    { class: 'chronicle-frise-wrap' },
    svg,
    h(
      'p',
      { class: 'chronicle-legend' },
      h('span', { class: 'legend-won' }, 'Guerre remportée'),
      ' ',
      h('span', { class: 'legend-lost' }, 'Guerre perdue'),
      ' — les bandes représentent les règnes ; cliquez sur une bande pour ouvrir le souverain.',
    ),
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

function battlesBlock(battles) {
  if (battles.length === 0) {
    return labelled('Batailles', h('p', { class: 'muted' }, 'Aucune bataille recensée pendant ce règne.'));
  }
  return labelled(
    `Batailles (${battles.length})`,
    h(
      'ul',
      null,
      battles.map((b) => h('li', null, `${ckDate(b.date)} — ${b.type}${b.outcome ? ` (${b.outcome})` : ''}`)),
    ),
  );
}

function reignSubsection(reign, analysis, currentYear) {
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
      avatar(ruler, { size: 64, currentYear }),
      facts.join(' · ') + (facts.length ? ' · ' : ''),
      'Maison ',
      link('house', ruler.house),
    ),
    acquiredBlock(analysis.acquired),
    lostBlock(analysis.lost),
    warsBlock(analysis.wars),
    battlesBlock(analysis.battles),
  );
}

function emptyArticle() {
  return article('Chronique de la dynastie', {
    lead: h('p', { class: 'muted' }, 'Aucune lignée trouvée dans les données.'),
  });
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
    SELECT id, name, nick, birth, date, dead, female, dna, house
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
    WHERE (type IN (${typeList}) OR type LIKE 'Bataille de%')
      AND (${idClause('participants')})
  `);

  const lastStartYear = ckYear(rulers[rulers.length - 1].reign_start);
  const currentYear = metaYear ?? lastStartYear;
  const reigns = buildReigns(rulers, currentYear);
  const analyses = reigns.map((reign) => analyseReign(reign, titles, memories));

  const firstYear = reigns[0].startYear ?? currentYear ?? 0;
  const maxYear = Math.max(currentYear ?? firstYear, firstYear + 1);

  const marks = [];
  analyses.forEach((analysis) => {
    for (const war of analysis.wars) {
      if (war.outcome === null) continue;
      const won = war.outcome === 'Victoire';
      const enemy = war.enemy?.name ?? 'adversaire inconnu';
      marks.push({
        year: yearPosition(war.date),
        won,
        label: `${ckDate(war.date)} : guerre ${won ? 'remportée' : 'perdue'} contre ${enemy}`,
      });
    }
  });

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
    section('Frise', frise(reigns, firstYear, maxYear, marks)),
    section(
      'Règnes',
      reigns.map((reign, i) => reignSubsection(reign, analyses[i], currentYear)),
    ),
  );

  root.append(h('div', { class: 'chronicle-view' }, body));
}
