import '../eu4.css';
import { query, sqlId } from '../../core/db.js';
import { h, ckDate, article, section, subsection, infobox, wikitable } from '../../core/ui.js';
import { DATE_KEY } from '../sql.js';
import { countryLink } from '../links.js';
import { num, outcomeText, muted, TAGLINE } from '../format.js';
import { loadBattles, battlesTable } from '../shared.js';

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

export async function render(container, params) {
  const sid = sqlId(params.id);
  const [w] = await query(
    `SELECT w.id, w.name, w.active, w.start_date, w.end_date, w.outcome, w.casus_belli, w.war_goal, ` +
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

  const infoRows = [
    ['Début', ckDate(w.start_date)],
    ['Fin', w.end_date ? ckDate(w.end_date) : null],
    ['État', w.active ? 'en cours' : 'terminée'],
    ['Issue', outcomeText(w.outcome)],
    ['Attaquant initial', countryLink(w.original_attacker, w.attacker_name)],
    ['Défenseur initial', countryLink(w.original_defender, w.defender_name)],
    // Casus belli and war goal are shown as the raw identifiers stored in the save.
    ['Casus belli', w.casus_belli ? h('code', null, w.casus_belli) : null],
    ['Objectif de guerre', w.war_goal ? h('code', null, w.war_goal) : null],
  ];

  const attackers = parts.filter((p) => p.side === 'attacker');
  const defenders = parts.filter((p) => p.side === 'defender');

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
      section(
        'Batailles',
        battles.length ? battlesTable(battles, 'war') : muted('Aucune bataille enregistrée.'),
      ),
    ),
  );
}
