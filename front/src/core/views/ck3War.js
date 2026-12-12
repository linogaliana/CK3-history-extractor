import './ck3War.css';
import { query, sqlId } from '../db.js';
import { h, link, ckDate, article, section, infobox, wikitable } from '../ui.js';
import { ck3War } from '../ck3wars.js';
import { battleMap } from '../battleMap.js';
import { fmtNum, makeT } from '../i18n.js';

const t = makeT({
  fr: {
    war_not_found: 'Guerre introuvable',
    subtitle: 'Guerre',
    outcome_attacker: 'Victoire des attaquants',
    outcome_defender: 'Victoire des défenseurs',
    outcome_white_peace: 'Paix blanche',
    during_start: 'dès le début',
    ongoing: 'en cours',
    finished: 'terminée',
    unknown: 'inconnue',
    province_fallback: 'Province {id}',
    score_attackers: 'Attaquants : {value}',
    score_defenders: 'Défenseurs : {value}',
    war_score: 'Score de guerre',
    no_participant: 'Aucun participant.',
    no_battle: 'Aucune bataille recensée.',
    side_attackers: 'Attaquants',
    side_defenders: 'Défenseurs',
    col_attacker: 'Attaquant',
    col_defender: 'Défenseur',
    col_since: 'Depuis',
    col_date: 'Date',
    col_place: 'Lieu',
    col_winner: 'Vainqueur',
    col_loser: 'Vaincu',
    info_start: 'Début',
    info_end: 'Fin',
    info_state: 'État',
    info_issue: 'Issue',
    info_cb: 'Casus belli',
    info_targets: 'Titre visé',
    info_claimant: 'Prétendant',
    info_attacker: 'Attaquant',
    info_defender: 'Défenseur',
    map_section: 'Carte des batailles',
    participants_section: 'Participants',
    battles_section: 'Batailles',
    reconstitution_section: 'Reconstitution',
    reconstitution:
      'Cette guerre est reconstituée à partir des souvenirs des personnages : ses dates, son issue et ses alliés sont approximatifs.',
    no_casus_belli: ' Son casus belli n’est pas connu.',
    lead_ongoing: ' est en cours depuis le {date}.',
    lead_started: ' a débuté le {date}.',
  },
  en: {
    war_not_found: 'War not found',
    subtitle: 'War',
    outcome_attacker: 'Attacker victory',
    outcome_defender: 'Defender victory',
    outcome_white_peace: 'White peace',
    during_start: 'from the start',
    ongoing: 'ongoing',
    finished: 'ended',
    unknown: 'unknown',
    province_fallback: 'Province {id}',
    score_attackers: 'Attackers: {value}',
    score_defenders: 'Defenders: {value}',
    war_score: 'War score',
    no_participant: 'No participant.',
    no_battle: 'No battle on record.',
    side_attackers: 'Attackers',
    side_defenders: 'Defenders',
    col_attacker: 'Attacker',
    col_defender: 'Defender',
    col_since: 'Since',
    col_date: 'Date',
    col_place: 'Place',
    col_winner: 'Winner',
    col_loser: 'Loser',
    info_start: 'Start',
    info_end: 'End',
    info_state: 'State',
    info_issue: 'Outcome',
    info_cb: 'Casus belli',
    info_targets: 'Target title',
    info_claimant: 'Claimant',
    info_attacker: 'Attacker',
    info_defender: 'Defender',
    map_section: 'Battle map',
    participants_section: 'Participants',
    battles_section: 'Battles',
    reconstitution_section: 'Reconstruction',
    reconstitution:
      'This war is reconstructed from the memories of the characters: its dates, outcome and allies are approximate.',
    no_casus_belli: ' Its casus belli is not known.',
    lead_ongoing: ' has been ongoing since {date}.',
    lead_started: ' began on {date}.',
  },
});

// Keys of the outcome labels, by outcome value.
const OUTCOME = {
  attacker: 'outcome_attacker',
  defender: 'outcome_defender',
  white_peace: 'outcome_white_peace',
};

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
  return names.get(location) || t('province_fallback', { id: location });
}

// Number with one decimal (war scores); a missing value shows a dash.
function score(value) {
  if (value === null || value === undefined) return '—';
  const n = Number(value);
  return Number.isFinite(n) ? fmtNum(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '—';
}

function stateText(war) {
  if (war.active) return t('ongoing');
  return war.end_date ? t('finished') : t('unknown');
}

function issueText(war) {
  if (war.active) return t('ongoing');
  return OUTCOME[war.outcome] ? t(OUTCOME[war.outcome]) : t('unknown');
}

// Scores of a war in progress, only those the save gives; null otherwise.
function scoreText(war) {
  if (!war.active) return null;
  const parts = [];
  if (war.attacker_war_score !== null && war.attacker_war_score !== undefined) {
    parts.push(t('score_attackers', { value: score(war.attacker_war_score) }));
  }
  if (war.defender_war_score !== null && war.defender_war_score !== undefined) {
    parts.push(t('score_defenders', { value: score(war.defender_war_score) }));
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
  if (!p.date) return war.active ? null : t('during_start');
  return p.date === war.start_date ? t('during_start') : ckDate(p.date);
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
    return h('p', { class: 'muted' }, t('no_participant'));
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
          h('th', { colspan: 2, scope: 'colgroup' }, t('side_attackers')),
          h('th', { colspan: 2, scope: 'colgroup', class: 'ck3-side-start' }, t('side_defenders')),
        ),
        h(
          'tr',
          null,
          h('th', { scope: 'col' }, t('col_attacker')),
          h('th', { scope: 'col' }, t('col_since')),
          h('th', { scope: 'col', class: 'ck3-side-start' }, t('col_defender')),
          h('th', { scope: 'col' }, t('col_since')),
        ),
      ),
      h('tbody', null, rows),
    ),
  );
}

function battlesTable(war, names) {
  const headers = [t('col_date'), t('col_place'), t('col_winner'), t('col_loser')];
  if (war.active) headers.push(t('war_score'));
  const rows = war.battles.map((b) => {
    const cells = [ckDate(b.date), placeOf(b.location, names), link('character', b.winner), link('character', b.loser)];
    if (war.active) cells.push(score(b.warScore));
    return cells;
  });
  return wikitable(headers, rows);
}

function reconstitutionText(war) {
  let text = t('reconstitution');
  if (!war.casus_belli) text += t('no_casus_belli');
  return text;
}

export async function render(container, params) {
  const war = await ck3War(params.id);
  if (!war) throw new Error(t('war_not_found'));

  document.title = `${war.name} — Chronique`;

  const battles = war.battles;
  const names = await locationNames(battles.map((b) => b.location));

  const infoRows = [
    [t('info_start'), ckDate(war.start_date)],
    [t('info_end'), war.active ? t('ongoing') : war.end_date ? ckDate(war.end_date) : t('unknown')],
    [t('info_state'), stateText(war)],
    [t('info_issue'), issueText(war)],
    [t('info_cb'), war.casus_belli],
    [t('info_targets'), war.targets.length ? joined(war.targets.map((title) => link('title', title))) : null],
    [t('info_claimant'), war.claimant ? link('character', war.claimant) : null],
    [t('info_attacker'), link('character', war.attacker)],
    [t('info_defender'), link('character', war.defender)],
    [t('war_score'), scoreText(war)],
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
    sections.push(section(t('map_section'), map));
  }

  sections.push(section(t('participants_section'), participantsTable(war)));
  sections.push(
    section(
      t('battles_section'),
      battles.length
        ? battlesTable(war, names)
        : h('p', { class: 'muted' }, t('no_battle')),
    ),
  );

  if (!war.active) {
    sections.push(section(t('reconstitution_section'), h('p', null, reconstitutionText(war))));
  }

  container.append(
    article(
      war.name,
      {
        infobox: infobox(war.name, infoRows, { subtitle: t('subtitle') }),
        lead: h(
          'p',
          null,
          h('b', null, war.name),
          war.active
            ? t('lead_ongoing', { date: ckDate(war.start_date) })
            : t('lead_started', { date: ckDate(war.start_date) }),
        ),
      },
      ...sections,
    ),
  );
}
