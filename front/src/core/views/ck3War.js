import './ck3War.css';
import { query, sqlId } from '../db.js';
import { h, link, ckDate, article, section, infobox, wikitable } from '../ui.js';
import { ck3War } from '../ck3wars.js';
import { battleMap } from '../battleMap.js';

const OUTCOME = {
  attacker: 'Victoire des attaquants',
  defender: 'Victoire des défenseurs',
  white_peace: 'Paix blanche',
};
const DURING_START = 'dès le début';

// Name of each battle province: the title of its barony (provinces.barony_id, then titles.name).
// Empty when the tables are missing: the places then show as "Province <id>".
async function locationNames(ids) {
  const unique = [...new Set(ids.filter((v) => v !== null && v !== undefined))];
  if (unique.length === 0) return new Map();
  try {
    const rows = await query(`
      SELECT p.id AS province, t.name AS name
      FROM provinces p
      JOIN titles t ON t.id = p.barony_id
      WHERE p.id IN (${unique.map(sqlId).join(', ')})
    `);
    return new Map(rows.map((r) => [Number(r.province), r.name ?? '']));
  } catch {
    return new Map();
  }
}

function placeOf(location, names) {
  if (location === null || location === undefined) return '—';
  return names.get(location) || `Province ${location}`;
}

// Number with one decimal, fr-FR (war scores); a missing value shows a dash.
function score(value) {
  if (value === null || value === undefined) return '—';
  const n = Number(value);
  return Number.isFinite(n)
    ? n.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    : '—';
}

function stateText(war) {
  if (war.active) return 'en cours';
  return war.end_date ? 'terminée' : 'inconnue';
}

function issueText(war) {
  if (war.active) return 'en cours';
  return OUTCOME[war.outcome] ?? 'inconnue';
}

// Scores of a war in progress, only those the save gives; null otherwise.
function scoreText(war) {
  if (!war.active) return null;
  const parts = [];
  if (war.attacker_war_score !== null && war.attacker_war_score !== undefined) {
    parts.push(`Attaquants : ${score(war.attacker_war_score)}`);
  }
  if (war.defender_war_score !== null && war.defender_war_score !== undefined) {
    parts.push(`Défenseurs : ${score(war.defender_war_score)}`);
  }
  return parts.length ? parts.join(' · ') : null;
}

// Nodes joined by a separator.
function joined(nodes, separator = ' · ') {
  const out = [];
  nodes.forEach((node, i) => {
    if (i > 0) out.push(separator);
    out.push(node);
  });
  return out;
}

// Date shown for a participant: the start of the war when it joined then, nothing for a war in progress
// whose join dates the save does not give.
function joinText(p, war) {
  if (!p.date) return war.active ? null : DURING_START;
  return p.date === war.start_date ? DURING_START : ckDate(p.date);
}

// The two cells of one participant (name and join date). The first cell of the defenders starts the right half.
function sideCells(p, war, start) {
  return [
    h('td', { class: start ? 'ck3-side-start' : null }, p ? link('character', p) : null),
    joinCell(p, war),
  ];
}

function joinCell(p, war) {
  const text = p ? joinText(p, war) : null;
  return h('td', null, text === null ? null : h('em', null, text));
}

// One table for both sides: row i shows attacker i and defender i; the leader is first on each side.
function participantsTable(war) {
  const attackers = war.participants.attacker;
  const defenders = war.participants.defender;
  if (attackers.length === 0 && defenders.length === 0) {
    return h('p', { class: 'muted' }, 'Aucun participant.');
  }
  const rows = [];
  const count = Math.max(attackers.length, defenders.length);
  for (let i = 0; i < count; i++) {
    rows.push(h('tr', null, sideCells(attackers[i], war, false), sideCells(defenders[i], war, true)));
  }
  return h(
    'div',
    { class: 'ck3-participants' },
    h(
      'table',
      { class: 'wikitable ck3-participants-table' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', { colspan: 2, scope: 'colgroup' }, 'Attaquants'),
          h('th', { colspan: 2, scope: 'colgroup', class: 'ck3-side-start' }, 'Défenseurs'),
        ),
        h(
          'tr',
          null,
          h('th', { scope: 'col' }, 'Attaquant'),
          h('th', { scope: 'col' }, 'Depuis'),
          h('th', { scope: 'col', class: 'ck3-side-start' }, 'Défenseur'),
          h('th', { scope: 'col' }, 'Depuis'),
        ),
      ),
      h('tbody', null, rows),
    ),
  );
}

function battlesTable(war, names) {
  const headers = ['Date', 'Lieu', 'Vainqueur', 'Vaincu'];
  if (war.active) headers.push('Score de guerre');
  const rows = war.battles.map((b) => {
    const cells = [ckDate(b.date), placeOf(b.location, names), link('character', b.winner), link('character', b.loser)];
    if (war.active) cells.push(score(b.warScore));
    return cells;
  });
  return wikitable(headers, rows);
}

function reconstitutionText(war) {
  let text =
    'Cette guerre est reconstituée à partir des souvenirs des personnages : ses dates, son issue et ses alliés sont approximatifs.';
  if (!war.casus_belli) text += ' Son casus belli n’est pas connu.';
  return text;
}

export async function render(container, params) {
  const war = await ck3War(params.id);
  if (!war) throw new Error('Guerre introuvable');

  document.title = `${war.name} — Chronique`;

  const battles = war.battles;
  const names = await locationNames(battles.map((b) => b.location));

  const infoRows = [
    ['Début', ckDate(war.start_date)],
    ['Fin', war.active ? 'en cours' : war.end_date ? ckDate(war.end_date) : 'inconnue'],
    ['État', stateText(war)],
    ['Issue', issueText(war)],
    ['Casus belli', war.casus_belli],
    ['Titre visé', war.targets.length ? joined(war.targets.map((t) => link('title', t))) : null],
    ['Prétendant', war.claimant ? link('character', war.claimant) : null],
    ['Attaquant', link('character', war.attacker)],
    ['Défenseur', link('character', war.defender)],
    ['Score de guerre', scoreText(war)],
  ];

  const sections = [];

  // Battles with a known province can be placed on the map; sides are the characters of each side of the war.
  const mapBattles = battles
    .filter((b) => b.location !== null && b.location !== undefined)
    .map((b) => ({
      location: b.location,
      label: b.date ? `${ckDate(b.date)} · ${placeOf(b.location, names)}` : placeOf(b.location, names),
      date: b.date,
      attackerWon: b.attackerWon,
      losses: null,
    }));
  if (mapBattles.length > 0) {
    const map = await battleMap('ck3', mapBattles, {
      attackers: new Set(war.sides.attackers),
      defenders: new Set(war.sides.defenders),
    });
    sections.push(section('Carte des batailles', map));
  }

  sections.push(section('Participants', participantsTable(war)));
  sections.push(
    section(
      'Batailles',
      battles.length
        ? battlesTable(war, names)
        : h('p', { class: 'muted' }, 'Aucune bataille recensée.'),
    ),
  );

  if (!war.active) {
    sections.push(section('Reconstitution', h('p', null, reconstitutionText(war))));
  }

  container.append(
    article(
      war.name,
      {
        infobox: infobox(war.name, infoRows, { subtitle: 'Guerre' }),
        lead: h(
          'p',
          null,
          h('b', null, war.name),
          war.active ? ` est en cours depuis le ${ckDate(war.start_date)}.` : ` a débuté le ${ckDate(war.start_date)}.`,
        ),
      },
      ...sections,
    ),
  );
}
