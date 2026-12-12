import './titles.css';
import { query, sqlId } from '../../core/db.js';
import { h, link, ckDate, ckYear, parseJson, article, section, infobox, wikitable, chips } from '../../core/ui.js';
import { coatOfArms } from '../coa.js';
import { dynastyForCk3House, dynastyLink } from '../../core/world.js';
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
  const rows = await query(`SELECT * FROM houses WHERE id = ${sid}`);
  const d = rows[0];
  if (!d) throw new Error('Maison introuvable');
  document.title = `Maison ${d.name} — Chronique`;

  const leaders = (Array.isArray(d.leaders) ? d.leaders : []).filter((l) => l && l.id != null);
  const leaderIds = leaders.map((l) => l.id);

  const commune = await commonLine(dynastyForCk3House(d.id), (id) =>
    communeLine(dynastyLink(id, d.name), 'cette maison se poursuit dans Europa Universalis IV.'),
  );

  const [leaderRows, members] = await Promise.all([
    leaderIds.length
      ? query(`SELECT id, birth, date, nick FROM characters WHERE id IN (${leaderIds.map((x) => sqlId(x)).join(', ')})`)
      : Promise.resolve([]),
    query(
      `SELECT id, name, nick, birth, date, titles FROM characters WHERE house.id = ${sid} ORDER BY len(titles) DESC, birth LIMIT 40`,
    ),
  ]);

  const hasParent = !!(d.parent && d.parent.id != null);
  const hasM = d.members != null && Number.isFinite(Number(d.members));

  const leaderById = new Map(leaderRows.map((r) => [r.id, r]));
  const living = leaders.filter((l) => !(leaderById.get(l.id) || {}).date);
  const currentLeader = living.length ? living[living.length - 1] : leaders[leaders.length - 1];

  const perks = parseJson(d.perks);
  const perkItems = (Array.isArray(perks) ? perks : [])
    .filter((p) => Array.isArray(p))
    .map(([name, level]) => `${name} (niveau ${level})`);

  const hatnote = hasParent ? h('div', { class: 'hatnote' }, 'Article détaillé : ', link('dynasty', d.parent)) : null;
  const leadNode = h(
    'p',
    null,
    'La ',
    h('b', null, `maison ${d.name}`),
    ...(hasParent ? [' est une branche de la dynastie ', link('dynasty', d.parent)] : [' est une maison']),
    d.found_date ? ` fondée le ${ckDate(d.found_date)}` : null,
    '.',
    hasM ? ` Elle compte ${countText(d.members, 'membre', 'membres')}.` : null,
  );

  const infoRows = [
    ['Dynastie', hasParent ? link('dynasty', d.parent) : null],
    ['Fondation', d.found_date ? ckDate(d.found_date) : null],
    ['Devise', d.motto ? h('em', null, d.motto) : null],
    ['Chef actuel', currentLeader ? link('character', currentLeader) : null],
    ['Membres', hasM ? num(d.members) : null],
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
  ]);

  root.append(
    article(
      d.name,
      {
        infobox: infobox(d.name, infoRows, {
          subtitle: 'Maison',
          image: coatOfArms(d.coat_of_arms_id, { size: 160 }),
        }),
        lead: [hatnote, commune, leadNode],
      },
      section(
        'Chefs de la maison',
        leaders.length
          ? wikitable(['N°', 'Chef', 'Naissance', 'Mort', 'Surnom'], leaderRowsTable)
          : h('p', { class: 'muted' }, 'Aucun chef connu.'),
      ),
      section(
        'Membres',
        members.length
          ? wikitable(['Nom', 'Surnom', 'Naissance', 'Mort', 'Titres'], memberRows)
          : h('p', { class: 'muted' }, 'Aucun membre connu.'),
      ),
    ),
  );
}
