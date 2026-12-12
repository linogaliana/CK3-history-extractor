import '../eu4.css';
import { query, sqlId } from '../../core/db.js';
import { h, ckDate, article, section, subsection, infobox, wikitable, loading } from '../../core/ui.js';
import { battleMap } from '../../core/battleMap.js';
import { DATE_KEY, columnsOf } from '../sql.js';
import { countryLink } from '../links.js';
import { num, outcomeText, muted, TAGLINE } from '../format.js';
import { loadBattles, battlesTable } from '../shared.js';

// Optional columns of eu4_wars (added by newer extractions); selected only when present.
const OPTIONAL_WAR_COLUMNS = ['casus_belli_name', 'war_goal_name'];
// Highlight of the battles-table row chosen on the map.
const FLASH_COLOR = '#fef6e7';
const FLASH_MS = 1500;

function participants(id) {
  return query(
    `SELECT p.tag, p.side, p.joined, p."left" AS left_date, p.losses, c.name AS country_name ` +
      `FROM eu4_war_participants p LEFT JOIN eu4_countries c ON c.tag = p.tag ` +
      `WHERE p.war_id = ${id} ` +
      `ORDER BY ${DATE_KEY('p.joined')} NULLS LAST, p.tag`,
  );
}

function participantsTable(list) {
  if (!list.length) return muted('Aucun participant.');
  return wikitable(
    ['Pays', 'Entrée', 'Sortie', 'Pertes'],
    list.map((p) => [countryLink(p.tag, p.country_name), ckDate(p.joined), ckDate(p.left_date), num(p.losses)]),
  );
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
    label: b.name || b.province_name || 'Bataille',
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
      `w.original_attacker, w.original_defender, oa.name AS attacker_name, od.name AS defender_name ` +
      `FROM eu4_wars w ` +
      `LEFT JOIN eu4_countries oa ON oa.tag = w.original_attacker ` +
      `LEFT JOIN eu4_countries od ON od.tag = w.original_defender ` +
      `WHERE w.id = ${sid}`,
  );
  if (!w) throw new Error('Guerre introuvable');

  const [parts, battles] = await Promise.all([participants(sid), loadBattles(`b.war_id = ${sid}`)]);

  const name = w.name || `Guerre ${w.id}`;
  document.title = `${name} — Chronique`;

  // Casus belli and war goal: localised names when the extractor provides them, else the raw identifiers.
  const casusBelli = w.casus_belli_name || (w.casus_belli ? h('code', null, w.casus_belli) : null);
  const warGoal = w.war_goal_name || (w.war_goal ? h('code', null, w.war_goal) : null);

  const infoRows = [
    ['Début', ckDate(w.start_date)],
    ['Fin', w.end_date ? ckDate(w.end_date) : null],
    ['État', w.active ? 'en cours' : 'terminée'],
    ['Issue', outcomeText(w.outcome)],
    ['Attaquant initial', countryLink(w.original_attacker, w.attacker_name)],
    ['Défenseur initial', countryLink(w.original_defender, w.defender_name)],
    ['Casus belli', casusBelli],
    ['Objectif de guerre', warGoal],
  ];

  const attackers = parts.filter((p) => p.side === 'attacker');
  const defenders = parts.filter((p) => p.side === 'defender');

  // The battles table; its rows carry data-index (the position of the battle in the list).
  const battlesNode = battles.length ? battlesTable(battles, 'war') : muted('Aucune bataille enregistrée.');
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
        infobox: infobox(name, infoRows, { subtitle: 'Guerre' }),
        lead: h('p', null, h('b', null, name), w.start_date ? ` a débuté le ${ckDate(w.start_date)}.` : '.'),
      },
      section(
        'Participants',
        subsection('Attaquants', participantsTable(attackers)),
        subsection('Défenseurs', participantsTable(defenders)),
      ),
      battles.length ? section('Carte des batailles', mapSlot) : null,
      section('Batailles', battlesNode),
    ),
  );
}
