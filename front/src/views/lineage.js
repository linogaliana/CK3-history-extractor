import './lineage.css';
import { query, sqlId } from '../db.js';
import { h, link, ckDate, ckYear, card, stat, chips } from '../ui.js';

const ROMAN = [
  ['M', 1000], ['CM', 900], ['D', 500], ['CD', 400], ['C', 100], ['XC', 90],
  ['L', 50], ['XL', 40], ['X', 10], ['IX', 9], ['V', 5], ['IV', 4], ['I', 1],
];

function roman(n) {
  let rest = n;
  let out = '';
  for (const [symbol, value] of ROMAN) {
    while (rest >= value) {
      out += symbol;
      rest -= value;
    }
  }
  return out;
}

function lifeSpan(ruler) {
  const birth = ckYear(ruler.birth) ?? '?';
  let death;
  if (ruler.dead) death = ckYear(ruler.death) ?? '?';
  else death = 'aujourd’hui';
  return `(${birth} – ${death})`;
}

function rulerItem(ruler, index, isCurrent) {
  const titles = (ruler.titles ?? []).slice(0, 3);
  const perks = ruler.perks ?? [];
  const lifestyleChips = [ruler.lifestyle, ...perks].filter(Boolean);

  return h(
    'li',
    { class: isCurrent ? 'ruler current' : 'ruler' },
    h('span', { class: 'timeline-date' }, ckDate(ruler.reign_start)),
    h(
      'div',
      { class: 'timeline-body' },
      h(
        'div',
        { class: 'ruler-name' },
        h('span', { class: 'ordinal' }, roman(index + 1)),
        link('character', { id: ruler.id, name: ruler.name }),
        ruler.nick ? h('em', null, ruler.nick) : null,
      ),
      h('div', { class: 'life muted' }, lifeSpan(ruler)),
      h(
        'div',
        { class: 'affiliations' },
        h('span', null, h('span', { class: 'label' }, 'Maison'), ' ', link('house', ruler.house)),
        h('span', null, h('span', { class: 'label' }, 'Foi'), ' ', link('faith', ruler.faith)),
        h('span', null, h('span', { class: 'label' }, 'Culture'), ' ', link('culture', ruler.culture)),
      ),
      titles.length > 0
        ? h(
            'div',
            { class: 'titles' },
            h('span', { class: 'label' }, 'Titres'),
            ' ',
            titles.map((t, i) => [i > 0 ? ' · ' : null, link('title', t)]),
          )
        : null,
      h('div', { class: 'traits-line' }, chips(lifestyleChips)),
      h('div', { class: 'traits-line' }, chips(ruler.traits ?? [])),
      h(
        'div',
        { class: 'score-line' },
        h('span', { class: 'label' }, 'Score'),
        ' ',
        h('strong', null, ruler.score ?? 0),
      ),
    ),
  );
}

function lineageSection(player, rulers, metaYear, dynasty) {
  const last = rulers[rulers.length - 1];
  const first = rulers[0];
  const dynastyName = last.house?.name || player.name;
  const firstYear = ckYear(first.reign_start);
  const currentYear = metaYear ?? ckYear(last.reign_start);
  const totalScore = rulers.reduce((sum, r) => sum + (Number(r.score) || 0), 0);
  const years = firstYear !== null && currentYear !== null ? currentYear - firstYear : null;
  const count = rulers.length;

  const header = h(
    'header',
    { class: 'page-header' },
    h('h1', null, `La lignée de ${dynastyName}`),
    h(
      'p',
      { class: 'subtitle' },
      `${count} ${count > 1 ? 'souverains' : 'souverain'}, de ${firstYear ?? '?'} à ${currentYear ?? '?'}`,
    ),
    dynasty && dynasty.id != null
      ? h('p', { class: 'subtitle' }, 'Dynastie : ', link('dynasty', dynasty))
      : null,
  );

  const stats = h(
    'div',
    { class: 'stats' },
    stat('Souverains', count),
    stat('Score total', totalScore.toLocaleString('fr-FR')),
    stat('Années couvertes', years ?? '—'),
  );

  const items = rulers.map((ruler, index) =>
    rulerItem(ruler, index, index === rulers.length - 1),
  );

  return h(
    'section',
    { class: 'lineage-section' },
    header,
    stats,
    card(null, h('ol', { class: 'timeline' }, items)),
  );
}

export async function render(root) {
  document.title = 'La lignée — Chronique';

  const [meta, players] = await Promise.all([
    query('SELECT current_year FROM meta LIMIT 1'),
    query('SELECT id, name FROM players ORDER BY id'),
  ]);
  const metaYear = meta.length > 0 && meta[0].current_year != null ? Number(meta[0].current_year) : null;

  if (players.length === 0) {
    root.append(card(null, h('p', { class: 'muted' }, 'Aucune lignée trouvée dans les données.')));
    return;
  }

  for (const player of players) {
    const rulers = await query(`
      SELECT l.position, l.date AS reign_start, l.score, l.prestige AS l_prestige, l.piety AS l_piety,
             l.dread AS l_dread, l.lifestyle, l.perks,
             c.id, c.name, c.nick, c.birth, c.date AS death, c.dead, c.reason, c.house, c.faith,
             c.culture, c.titles, c.traits, c.skills
      FROM lineage l
      JOIN characters c ON c.id = l.character_id
      WHERE l.player_id = ${sqlId(player.id)}
      ORDER BY l.position
    `);
    if (rulers.length === 0) continue;
    const houseId = rulers[rulers.length - 1].house?.id;
    const parentRows =
      houseId != null
        ? await query(`SELECT parent FROM houses WHERE id = ${sqlId(houseId)}`)
        : [];
    const dynasty = parentRows[0]?.parent ?? null;
    root.append(lineageSection(player, rulers, metaYear, dynasty));
  }
}
