import '../eu4.css';
import { query, sqlId } from '../../core/db.js';
import { h, ckDate, article, section, infobox, loading } from '../../core/ui.js';
import { battleMap } from '../../core/battleMap.js';
import { DATE_KEY, columnsOf } from '../sql.js';
import { countryWithFlag } from '../links.js';
import { num, outcomeText, muted, TAGLINE } from '../format.js';
import { loadBattles, battlesTable } from '../shared.js';
import { makeT } from '../../core/i18n.js';

const t = makeT({
  fr: {
    notFound: 'Guerre introuvable',
    warFallback: 'Guerre {id}',
    battleFallback: 'Bataille',
    ongoing: 'en cours',
    ended: 'terminée',
    total: 'Total',
    noParticipant: 'Aucun participant.',
    attackers: 'Attaquants',
    defenders: 'Défenseurs',
    headAttacker: 'Attaquant',
    headDefender: 'Défenseur',
    headDates: 'Dates',
    headLosses: 'Pertes',
    start: 'Début',
    end: 'Fin',
    state: 'État',
    outcome: 'Issue',
    initialAttacker: 'Attaquant initial',
    initialDefender: 'Défenseur initial',
    casusBelli: 'Casus belli',
    warGoal: 'Objectif de guerre',
    noBattle: 'Aucune bataille enregistrée.',
    subtitle: 'Guerre',
    startedOn: ' a débuté le {date}.',
    battleMap: 'Carte des batailles',
    participants: 'Participants',
    battles: 'Batailles',
  },
  en: {
    notFound: 'War not found',
    warFallback: 'War {id}',
    battleFallback: 'Battle',
    ongoing: 'ongoing',
    ended: 'ended',
    total: 'Total',
    noParticipant: 'No participant.',
    attackers: 'Attackers',
    defenders: 'Defenders',
    headAttacker: 'Attacker',
    headDefender: 'Defender',
    headDates: 'Dates',
    headLosses: 'Losses',
    start: 'Start',
    end: 'End',
    state: 'Status',
    outcome: 'Outcome',
    initialAttacker: 'Initial attacker',
    initialDefender: 'Initial defender',
    casusBelli: 'Casus belli',
    warGoal: 'War goal',
    noBattle: 'No battle recorded.',
    subtitle: 'War',
    startedOn: ' began on {date}.',
    battleMap: 'Battle map',
    participants: 'Participants',
    battles: 'Battles',
  },
});

// Optional columns of eu4_wars (added by newer extractions); selected only when present.
const OPTIONAL_WAR_COLUMNS = ['casus_belli_name', 'war_goal_name'];
// Highlight of the battles-table row chosen on the map.
const FLASH_COLOR = '#fef6e7';
const FLASH_MS = 1500;
// Loss bars: the largest value of either side fills BAR_MAX_PX.
const BAR_MAX_PX = 120;
const BAR_CLASS = { attacker: 'eu4-part-bar-attacker', defender: 'eu4-part-bar-defender' };

function participants(id) {
  return query(
    `SELECT p.tag, p.side, p.joined, p."left" AS left_date, p.losses, c.name AS country_name, c.map_color ` +
      `FROM eu4_war_participants p LEFT JOIN eu4_countries c ON c.tag = p.tag ` +
      `WHERE p.war_id = ${id} ` +
      `ORDER BY ${DATE_KEY('p.joined')} NULLS LAST, p.tag`,
  );
}

// Losses as a non-negative number (unknown counts as 0).
function lossesOf(p) {
  const n = Number(p.losses);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// Sorted by losses, descending; the original side leader comes first.
function sortSide(list, originalTag) {
  return [...list].sort(
    (a, b) => Number(b.tag === originalTag) - Number(a.tag === originalTag) || lossesOf(b) - lossesOf(a),
  );
}

// Loss bar of a participant; no node when the losses are zero.
function lossBar(losses, maxLosses, side) {
  if (losses <= 0 || maxLosses <= 0) return null;
  const width = Math.max(1, Math.round((losses / maxLosses) * BAR_MAX_PX));
  return h('div', { class: `eu4-part-bar ${BAR_CLASS[side]}`, style: `width: ${width}px`, title: num(losses) });
}

// The four cells of one participant: country, dates, losses and bar. Empty cells when there is no participant.
function sideCells(p, side, war, maxLosses) {
  if (!p) return [h('td'), h('td'), h('td'), h('td')];
  const end = p.left_date ? ckDate(p.left_date) : war.active ? t('ongoing') : '';
  const losses = lossesOf(p);
  return [
    h('td', null, countryWithFlag(p.tag, p.country_name, p.map_color)),
    h('td', null, h('em', null, end ? `${ckDate(p.joined)} – ${end}` : ckDate(p.joined))),
    h('td', { class: 'eu4-num' }, num(p.losses)),
    h('td', { class: 'eu4-part-bar-cell' }, lossBar(losses, maxLosses, side)),
  ];
}

// Totals row of one side: label and summed losses, no bar.
function totalCells(list) {
  const total = list.reduce((sum, p) => sum + lossesOf(p), 0);
  return [
    h('td', { class: 'eu4-part-total' }, t('total')),
    h('td'),
    h('td', { class: 'eu4-num eu4-part-total' }, num(total)),
    h('td'),
  ];
}

// One table for both sides: row i shows attacker i and defender i.
function participantsTable(war, parts) {
  if (!parts.length) return muted(t('noParticipant'));
  const attackers = sortSide(
    parts.filter((p) => p.side === 'attacker'),
    war.original_attacker,
  );
  const defenders = sortSide(
    parts.filter((p) => p.side === 'defender'),
    war.original_defender,
  );
  // One scale for both sides, so that the bars can be compared.
  const maxLosses = Math.max(0, ...parts.map(lossesOf));

  const rows = [];
  const count = Math.max(attackers.length, defenders.length);
  for (let i = 0; i < count; i++) {
    const attackerCells = sideCells(attackers[i], 'attacker', war, maxLosses);
    const defenderCells = sideCells(defenders[i], 'defender', war, maxLosses);
    defenderCells[0].classList.add('eu4-side-start');
    rows.push(h('tr', null, attackerCells, defenderCells));
  }

  const attackerTotal = totalCells(attackers);
  const defenderTotal = totalCells(defenders);
  defenderTotal[0].classList.add('eu4-side-start');

  return h(
    'div',
    { class: 'eu4-participants' },
    h(
      'table',
      { class: 'wikitable eu4-participants-table' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', { colspan: 4, scope: 'colgroup' }, t('attackers')),
          h('th', { colspan: 4, scope: 'colgroup', class: 'eu4-side-start' }, t('defenders')),
        ),
        h(
          'tr',
          null,
          [t('headAttacker'), t('headDates'), t('headLosses'), ''].map((text, i) => headCell(text, i === 2)),
          [t('headDefender'), t('headDates'), t('headLosses'), ''].map((text, i) => headCell(text, i === 2, i === 0)),
        ),
      ),
      h('tbody', null, rows),
      h('tfoot', null, h('tr', null, attackerTotal, defenderTotal)),
    ),
  );
}

// Column header cell; numeric columns are right-aligned, the first defender column starts the right half.
function headCell(text, numeric = false, start = false) {
  const classes = [numeric ? 'eu4-num' : null, start ? 'eu4-side-start' : null].filter(Boolean).join(' ');
  return h('th', { scope: 'col', class: classes || null }, text);
}

// Sum of the two sides' losses, null when both are unknown.
function totalLosses(attacker, defender) {
  const known = [attacker, defender].filter((v) => v !== null && v !== undefined).map(Number);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
}

// Battle map input: one entry per battle, in the same order as the battles table rows.
function mapBattles(rows) {
  return rows.map((b) => ({
    location: b.location,
    label: b.name || b.province_name || t('battleFallback'),
    date: b.date,
    attackerWon: b.attacker_won === true ? true : b.attacker_won === false ? false : null,
    losses: totalLosses(b.attacker_losses, b.defender_losses),
  }));
}

export async function render(container, params) {
  const sid = sqlId(params.id);
  const warColumns = await columnsOf('eu4_wars');
  const optional = OPTIONAL_WAR_COLUMNS.filter((c) => warColumns.has(c))
    .map((c) => `, w.${c}`)
    .join('');
  const [w] = await query(
    `SELECT w.id, w.name, w.active, w.start_date, w.end_date, w.outcome, w.casus_belli, w.war_goal${optional}, ` +
      `w.original_attacker, w.original_defender, oa.name AS attacker_name, od.name AS defender_name, oa.map_color AS attacker_map_color, od.map_color AS defender_map_color ` +
      `FROM eu4_wars w ` +
      `LEFT JOIN eu4_countries oa ON oa.tag = w.original_attacker ` +
      `LEFT JOIN eu4_countries od ON od.tag = w.original_defender ` +
      `WHERE w.id = ${sid}`,
  );
  if (!w) throw new Error(t('notFound'));

  const [parts, battles] = await Promise.all([participants(sid), loadBattles(`b.war_id = ${sid}`)]);

  const name = w.name || t('warFallback', { id: w.id });
  document.title = `${name} — Chronique`;

  // Casus belli and war goal: localised names when the extractor provides them, else the raw identifiers.
  const casusBelli = w.casus_belli_name || (w.casus_belli ? h('code', null, w.casus_belli) : null);
  const warGoal = w.war_goal_name || (w.war_goal ? h('code', null, w.war_goal) : null);

  const infoRows = [
    [t('start'), ckDate(w.start_date)],
    [t('end'), w.end_date ? ckDate(w.end_date) : null],
    [t('state'), w.active ? t('ongoing') : t('ended')],
    [t('outcome'), outcomeText(w.outcome)],
    [t('initialAttacker'), countryWithFlag(w.original_attacker, w.attacker_name, w.attacker_map_color)],
    [t('initialDefender'), countryWithFlag(w.original_defender, w.defender_name, w.defender_map_color)],
    [t('casusBelli'), casusBelli],
    [t('warGoal'), warGoal],
  ];

  const attackers = parts.filter((p) => p.side === 'attacker');
  const defenders = parts.filter((p) => p.side === 'defender');

  // The battles table; its rows carry data-index (the position of the battle in the list).
  const battlesNode = battles.length ? battlesTable(battles, 'war') : muted(t('noBattle'));
  if (battles.length) {
    battlesNode.querySelectorAll('tbody tr').forEach((tr, i) => {
      tr.dataset.index = String(i);
    });
  }

  // The map loads its assets asynchronously: the slot shows a placeholder until the figure is ready.
  // A click on a battle on the map scrolls to its row and highlights it (the event bubbles to the slot).
  const mapSlot = h('div', { class: 'war-battle-map' }, loading());
  mapSlot.addEventListener('battle-select', (event) => {
    const row = battlesNode.querySelector(`tbody tr[data-index="${Number(event.detail)}"]`);
    if (!row) return;
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    row.style.background = FLASH_COLOR;
    setTimeout(() => {
      row.style.background = '';
    }, FLASH_MS);
  });
  if (battles.length) {
    const sides = {
      attackers: new Set(attackers.map((p) => p.tag)),
      defenders: new Set(defenders.map((p) => p.tag)),
    };
    battleMap('eu4', mapBattles(battles), sides).then((node) => mapSlot.replaceChildren(node));
  }

  container.append(
    article(
      name,
      {
        tagline: TAGLINE,
        infobox: infobox(name, infoRows, { subtitle: t('subtitle') }),
        lead: h('p', null, h('b', null, name), w.start_date ? t('startedOn', { date: ckDate(w.start_date) }) : '.'),
      },
      battles.length ? section(t('battleMap'), mapSlot) : null,
      section(t('participants'), participantsTable(w, parts)),
      section(t('battles'), battlesNode),
    ),
  );
}
