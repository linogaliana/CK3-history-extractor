import './titles.css';
import { query, sqlId } from '../db.js';
import { h, link, ckDate, ckYear, parseJson, card, chips, stat } from '../ui.js';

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

export async function render(root, params) {
  const sid = sqlId(params.id);
  const rows = await query(`SELECT * FROM dynasties WHERE id = ${sid}`);
  const d = rows[0];
  if (!d) throw new Error('Dynastie introuvable');
  document.title = `${d.name} — Chronique`;

  const leaders = (Array.isArray(d.leaders) ? d.leaders : []).filter((l) => l && l.id != null);
  const leaderIds = leaders.map((l) => l.id);

  const [houses, leaderRows, members] = await Promise.all([
    query(
      `SELECT id, name, members, found_date FROM houses WHERE parent.id = ${sid} ORDER BY members DESC`,
    ),
    leaderIds.length
      ? query(`SELECT id, birth, date, nick FROM characters WHERE id IN (${leaderIds.map((x) => sqlId(x)).join(', ')})`)
      : Promise.resolve([]),
    query(
      `SELECT id, name, nick, birth, date, titles, house FROM characters WHERE house.id IN (SELECT id FROM houses WHERE parent.id = ${sid}) ORDER BY len(titles) DESC, birth LIMIT 40`,
    ),
  ]);

  const header = h(
    'div',
    { class: 'page-header' },
    h('h1', null, `Dynastie ${d.name}`),
    d.motto ? h('p', { class: 'subtitle' }, h('em', null, d.motto)) : null,
    d.found_date ? h('p', { class: 'subtitle' }, `Fondée le ${ckDate(d.found_date)}`) : null,
  );

  const stats = h(
    'div',
    { class: 'stats' },
    stat('Membres', num(d.members)),
    stat('Maisons', num(d.houses)),
    stat('Prestige', num(d.prestige)),
    stat('Prestige total', num(d.prestige_tot)),
  );

  const perks = parseJson(d.perks);
  const perkItems = (Array.isArray(perks) ? perks : [])
    .filter((p) => Array.isArray(p))
    .map(([name, level]) => `${name} (niveau ${level})`);
  const perksCard = card('Héritages dynastiques', chips(perkItems));

  const leaderById = new Map(leaderRows.map((r) => [r.id, r]));
  const leaderItems = leaders.map((l) => {
    const r = leaderById.get(l.id) || {};
    const by = yearOr(r.birth, '?');
    const dy = r.date ? yearOr(r.date, '?') : '…';
    return h(
      'li',
      null,
      link('character', l),
      ' ',
      h('span', { class: 'muted' }, `(${by} – ${dy})`),
      r.nick ? h('span', { class: 'muted' }, ` · ${r.nick}`) : null,
    );
  });
  const leadersCard = card(
    'Chefs successifs',
    leaderItems.length ? h('ol', null, leaderItems) : h('p', { class: 'muted' }, 'Aucun chef connu.'),
  );

  const housesCard = card(
    'Maisons',
    houses.length
      ? h(
          'ul',
          { class: 'result-list' },
          houses.map((m) =>
            h(
              'li',
              null,
              link('house', m),
              ' ',
              h(
                'span',
                { class: 'muted' },
                `${num(m.members)} membres` +
                  (ckYear(m.found_date) !== null ? ` · fondée en ${ckYear(m.found_date)}` : ''),
              ),
            ),
          ),
        )
      : h('p', { class: 'muted' }, 'Aucune.'),
  );

  const thead = h(
    'thead',
    null,
    h(
      'tr',
      null,
      ['Nom', 'Surnom', 'Naissance', 'Mort', 'Titres', 'Maison'].map((x) => h('th', null, x)),
    ),
  );
  const tbody = h(
    'tbody',
    null,
    members.map((m) =>
      h(
        'tr',
        null,
        h('td', null, link('character', m)),
        h('td', null, m.nick || '—'),
        h('td', null, yearOr(m.birth, '—')),
        h('td', null, m.date ? yearOr(m.date, '—') : '—'),
        h('td', null, Array.isArray(m.titles) ? m.titles.length : 0),
        h('td', null, link('house', m.house)),
      ),
    ),
  );
  const membersCard = card(
    'Membres notables',
    members.length ? h('table', { class: 'data' }, thead, tbody) : h('p', { class: 'muted' }, 'Aucun membre connu.'),
  );

  root.append(
    h(
      'div',
      { class: 'titles-view' },
      header,
      stats,
      h('div', { class: 'grid' }, perksCard, leadersCard, housesCard),
      membersCard,
    ),
  );
}
