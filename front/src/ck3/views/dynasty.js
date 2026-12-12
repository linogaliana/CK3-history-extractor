import './titles.css';
import { query, sqlId } from '../../core/db.js';
import { h, link, plainLink, ckDate, ckYear, parseJson, article, section, infobox, wikitable, chips } from '../../core/ui.js';
import { coatOfArms } from '../coa.js';
import { dynastyForCk3Dynasty, dynastyLink } from '../../core/world.js';
import { commonLine, communeLine } from '../common.js';

// Formats a number for fr-FR display; null or non-numeric shows a dash.
function num(v) {
  if (v == null) return '—';
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n).toLocaleString('fr-FR') : '—';
}

function yearOr(s, fallback) {
  const y = ckYear(s);
  return y === null ? fallback : y;
}

function countText(n, one, many) {
  return `${num(n)} ${Number(n) === 1 ? one : many}`;
}

export async function render(root, params) {
  const sid = sqlId(params.id);
  const rows = await query(`SELECT * FROM dynasties WHERE id = ${sid}`);
  const d = rows[0];
  if (!d) throw new Error('Dynastie introuvable');
  document.title = `${d.name} — Chronique`;

  const leaders = (Array.isArray(d.leaders) ? d.leaders : []).filter((l) => l && l.id != null);
  const leaderIds = leaders.map((l) => l.id);

  const commune = await commonLine(dynastyForCk3Dynasty(d.id), (id) =>
    communeLine(dynastyLink(id, d.name), 'cette dynastie se poursuit dans Europa Universalis IV.'),
  );

  const [houses, leaderRows, members] = await Promise.all([
    query(
      `SELECT id, name, members, found_date, coat_of_arms_id FROM houses WHERE parent.id = ${sid} ORDER BY members DESC`,
    ),
    leaderIds.length
      ? query(`SELECT id, birth, date, nick FROM characters WHERE id IN (${leaderIds.map((x) => sqlId(x)).join(', ')})`)
      : Promise.resolve([]),
    query(
      `SELECT id, name, nick, birth, date, titles, house FROM characters WHERE house.id IN (SELECT id FROM houses WHERE parent.id = ${sid}) ORDER BY len(titles) DESC, birth LIMIT 40`,
    ),
  ]);

  const leaderById = new Map(leaderRows.map((r) => [r.id, r]));
  const living = leaders.filter((l) => !(leaderById.get(l.id) || {}).date);
  const currentLeader = living.length ? living[living.length - 1] : leaders[leaders.length - 1];

  const hasM = d.members != null && Number.isFinite(Number(d.members));
  const hasH = d.houses != null && Number.isFinite(Number(d.houses));

  const perks = parseJson(d.perks);
  const perkItems = (Array.isArray(perks) ? perks : [])
    .filter((p) => Array.isArray(p))
    .map(([name, level]) => `${name} (niveau ${level})`);

  let count = null;
  if (hasM && hasH) {
    count = `Elle compte ${countText(d.members, 'membre', 'membres')} répartis en ${countText(d.houses, 'maison', 'maisons')}.`;
  } else if (hasM) {
    count = `Elle compte ${countText(d.members, 'membre', 'membres')}.`;
  } else if (hasH) {
    count = `Elle compte ${countText(d.houses, 'maison', 'maisons')}.`;
  }

  const leadNode = h(
    'p',
    null,
    'La ',
    h('b', null, `dynastie ${d.name}`),
    ' est une dynastie',
    d.found_date ? ` fondée le ${ckDate(d.found_date)}` : null,
    '.',
    count ? ` ${count}` : null,
  );

  const infoRows = [
    ['Fondation', d.found_date ? ckDate(d.found_date) : null],
    ['Devise', d.motto ? h('em', null, d.motto) : null],
    ['Chef actuel', currentLeader ? link('character', currentLeader) : null],
    ['Membres', hasM ? num(d.members) : null],
    ['Maisons', hasH ? num(d.houses) : null],
    ['Prestige', d.prestige != null ? num(d.prestige) : null],
    ['Prestige total', d.prestige_tot != null ? num(d.prestige_tot) : null],
    ['Héritages', perkItems.length ? chips(perkItems) : null],
  ];

  const leaderRowsTable = leaders.map((l, i) => {
    const r = leaderById.get(l.id) || {};
    return [
      String(i + 1),
      link('character', l),
      yearOr(r.birth, '—'),
      r.date ? yearOr(r.date, '—') : '—',
      r.nick || '—',
    ];
  });

  const memberRows = members.map((m) => [
    link('character', m),
    m.nick || '—',
    yearOr(m.birth, '—'),
    m.date ? yearOr(m.date, '—') : '—',
    Array.isArray(m.titles) ? m.titles.length : 0,
    link('house', m.house),
  ]);

  root.append(
    article(
      d.name,
      {
        infobox: infobox(d.name, infoRows, {
          subtitle: 'Dynastie',
          image: coatOfArms(d.coat_of_arms_id, { size: 160 }),
        }),
        lead: h(
          'div',
          null,
          commune,
          leadNode,
          h('p', null, h('a', { href: `#/dynasty/${d.id}/tree` }, "Voir l’arbre généalogique de la dynastie")),
        ),
      },
      section(
        'Chefs de la dynastie',
        leaders.length
          ? wikitable(['N°', 'Chef', 'Naissance', 'Mort', 'Surnom'], leaderRowsTable)
          : h('p', { class: 'muted' }, 'Aucun chef connu.'),
      ),
      section(
        'Maisons',
        houses.length
          ? h(
              'ul',
              { class: 'columns' },
              houses.map((m) => {
                const small = coatOfArms(m.coat_of_arms_id, { size: 20 });
                if (small) small.classList.add('coa-small');
                return h(
                  'li',
                  null,
                  small,
                  plainLink('house', m),
                  m.members != null ? h('span', { class: 'muted' }, ` — ${countText(m.members, 'membre', 'membres')}`) : null,
                );
              }),
            )
          : h('p', { class: 'muted' }, 'Aucune.'),
      ),
      section(
        'Membres',
        members.length
          ? wikitable(['Nom', 'Surnom', 'Naissance', 'Mort', 'Titres', 'Maison'], memberRows)
          : h('p', { class: 'muted' }, 'Aucun membre connu.'),
      ),
    ),
  );
}
