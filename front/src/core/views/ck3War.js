import { query, sqlId } from '../db.js';
import { h, link, ckDate, article, section, infobox, wikitable } from '../ui.js';
import { ck3War } from '../ck3wars.js';
import { battleMap } from '../battleMap.js';

const OUTCOME = {
  attacker: 'Victoire des attaquants',
  defender: 'Victoire des défenseurs',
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
  return names.get(location) || `Province ${location}`;
}

// Battle result from the attacker's side: true when the attacker won, false when the defender won, null otherwise.
function attackerWon(battle, war) {
  const winnerId = battle.winner ? battle.winner.id : null;
  if (winnerId === null) return null;
  if (winnerId === war.attacker.id) return true;
  if (winnerId === war.defender.id) return false;
  return null;
}

export async function render(container, params) {
  const war = await ck3War(params.id);
  if (!war) throw new Error('Guerre introuvable');

  document.title = `${war.name} — Chronique`;

  const names = await locationNames(war.battles.map((b) => b.location));
  const battles = war.battles;

  const infoRows = [
    ['Début', ckDate(war.start_date)],
    ['Fin', war.end_date ? ckDate(war.end_date) : 'inconnue'],
    ['Attaquant', link('character', war.attacker)],
    ['Défenseur', link('character', war.defender)],
    ['Issue', war.outcome ? OUTCOME[war.outcome] : 'inconnue'],
  ];

  const battleRows = battles.map((b) => [
    ckDate(b.date),
    placeOf(b.location, names),
    link('character', b.winner),
    link('character', b.loser),
  ]);

  // Battles with a known province can be placed on the map; sides are the two characters of the war.
  const mapBattles = battles
    .filter((b) => b.location !== null && b.location !== undefined)
    .map((b) => ({
      location: b.location,
      label: `${ckDate(b.date)} · ${placeOf(b.location, names)}`,
      date: b.date,
      attackerWon: attackerWon(b, war),
      losses: null,
    }));

  const sections = [
    section(
      'Reconstitution',
      h(
        'p',
        null,
        'Cette guerre est reconstituée à partir des souvenirs des personnages : ses dates, son issue et ses batailles sont approximatives, et son casus belli n’est pas connu.',
      ),
    ),
    section(
      'Batailles',
      battles.length
        ? wikitable(['Date', 'Lieu', 'Vainqueur', 'Vaincu'], battleRows)
        : h('p', { class: 'muted' }, 'Aucune bataille recensée.'),
    ),
  ];

  if (mapBattles.length > 0) {
    const map = await battleMap('ck3', mapBattles, {
      attackers: new Set([war.attacker.id]),
      defenders: new Set([war.defender.id]),
    });
    sections.push(section('Carte des batailles', map));
  }

  container.append(
    article(war.name, {
      infobox: infobox(war.name, infoRows, { subtitle: 'Guerre' }),
      lead: h('p', null, h('b', null, war.name), ` a débuté le ${ckDate(war.start_date)}.`),
    }, ...sections),
  );
}
