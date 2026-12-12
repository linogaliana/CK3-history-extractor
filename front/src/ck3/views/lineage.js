import './lineage.css';
import { query, sqlId } from '../../core/db.js';
import { h, link, ckDate, ckYear, article, section, infobox } from '../../core/ui.js';
import { makeT, lang, fmtNum } from '../../core/i18n.js';
import { coatOfArms } from '../coa.js';
import { locatorMap } from '../locator.js';

const t = makeT({
  fr: {
    playedDynasty: 'la dynastie jouée',
    'pageTitle': 'La lignée — Chronique',
    'years.one': '1 an',
    'years.many': '{n} ans',
    'life.today': 'aujourd’hui',
    'age': ({ dead, years }) => `(${dead ? 'à ' : ''}${years})`,
    'table.no': 'N°',
    'table.ruler': 'Souverain',
    'table.reign': 'Règne',
    'table.born': 'Naissance',
    'table.died': 'Mort',
    'table.relation': 'Lien avec le prédécesseur',
    'table.house': 'Maison',
    'table.founder': 'Fondateur de la lignée',
    'table.noRelation': 'Sans lien direct',
    'reign.since': 'depuis {start}',
    'reign.range': '{start} – {end}',
    'reign.shortSince': 'r. depuis {start}',
    'reign.shortRange': 'r. {start}–{end}',
    'relation.of': ({ elide }) => (elide ? ' d’' : ' de '),
    'person.unlinked': 'lien non trouvé',
    'lead.founder': 'La lignée est fondée par ',
    'lead.founderReign': ({ year }) => `, qui règne à partir de ${year}.`,
    'lead.current': ' Le souverain actuel est ',
    'lead.onThrone': ({ start }) => `, sur le trône depuis ${start}.`,
    'lead.size': ({ count, firstYear, currentYear, span }) =>
      ` Elle compte ${count} ${count > 1 ? 'souverains' : 'souverain'}, de ${firstYear} à ${currentYear}, soit ${span}.`,
    'lead.sizeOnly': ({ count }) => ` Elle compte ${count} ${count > 1 ? 'souverains' : 'souverain'}.`,
    'lead.averageReign': ({ duration }) => `La durée moyenne d’un règne est de ${duration}.`,
    'lead.longest': ' Le règne le plus long est celui de ',
    'lead.longestDetail': ({ range, span, ongoing }) => `, ${range}, soit ${span}${ongoing ? ' (règne en cours)' : ''}.`,
    'range.since': 'depuis {start}',
    'range.between': 'de {start} à {end}',
    'lead.otherHouse': ({ count }) =>
      `${count > 1 ? `${count} souverains sont issus` : '1 souverain est issu'} d’une autre maison que celle du fondateur (`,
    'lead.allSameHouse': ' Tous les souverains appartiennent à la maison ',
    'title': ({ name, elide }) => `La lignée ${elide ? 'd’' : 'de '}${name}`,
    'info.house': 'Maison',
    'info.dynasty': 'Dynastie',
    'info.firstRuler': 'Premier souverain',
    'info.currentRuler': 'Souverain actuel',
    'info.rulerCount': 'Nombre de souverains',
    'info.period': 'Période',
    'period': ({ start }) => `${start} – aujourd’hui`,
    'info.subtitle': 'Lignée des souverains',
    'section.rulers': 'Liste des souverains',
    'section.tree': 'Arbre généalogique',
    'empty.title': 'Lignée des souverains',
    'empty.text': 'Aucune lignée trouvée dans les données.',
  },
  en: {
    playedDynasty: 'the played dynasty',
    'pageTitle': 'The lineage — Chronicle',
    'years.one': '1 year',
    'years.many': '{n} years',
    'life.today': 'today',
    'age': ({ dead, years }) => `(${dead ? 'aged ' : ''}${years})`,
    'table.no': 'No.',
    'table.ruler': 'Ruler',
    'table.reign': 'Reign',
    'table.born': 'Born',
    'table.died': 'Died',
    'table.relation': 'Relation to predecessor',
    'table.house': 'House',
    'table.founder': 'Founder of the line',
    'table.noRelation': 'No direct relation',
    'reign.since': 'since {start}',
    'reign.range': '{start} – {end}',
    'reign.shortSince': 'reigned since {start}',
    'reign.shortRange': 'reigned {start}–{end}',
    'relation.of': () => ' of ',
    'person.unlinked': 'link not found',
    'lead.founder': 'The line was founded by ',
    'lead.founderReign': ({ year }) => `, who reigned from ${year}.`,
    'lead.current': ' The current ruler is ',
    'lead.onThrone': ({ start }) => `, on the throne since ${start}.`,
    'lead.size': ({ count, firstYear, currentYear, span }) =>
      ` It has ${count} ${count > 1 ? 'rulers' : 'ruler'}, from ${firstYear} to ${currentYear}, a span of ${span}.`,
    'lead.sizeOnly': ({ count }) => ` It has ${count} ${count > 1 ? 'rulers' : 'ruler'}.`,
    'lead.averageReign': ({ duration }) => `The average reign lasted ${duration}.`,
    'lead.longest': ' The longest reign was that of ',
    'lead.longestDetail': ({ range, span, ongoing }) => `, ${range}, a span of ${span}${ongoing ? ' (ongoing)' : ''}.`,
    'range.since': 'since {start}',
    'range.between': 'from {start} to {end}',
    'lead.otherHouse': ({ count }) =>
      `${count > 1 ? `${count} rulers come from` : '1 ruler comes from'} a house other than the founder’s (`,
    'lead.allSameHouse': ' All rulers belong to the house ',
    'title': ({ name, elide }) => `The ${name} line`,
    'info.house': 'House',
    'info.dynasty': 'Dynasty',
    'info.firstRuler': 'First ruler',
    'info.currentRuler': 'Current ruler',
    'info.rulerCount': 'Number of rulers',
    'info.period': 'Period',
    'period': ({ start }) => `${start} – present`,
    'info.subtitle': 'Lineage of rulers',
    'section.rulers': 'Rulers',
    'section.tree': 'Family tree',
    'empty.title': 'Lineage of rulers',
    'empty.text': 'No lineage found in the data.',
  },
});

// Relation labels per language: [masculine, feminine] of the ruler B relative to his or her predecessor A.
const RELATIONS = {
  fr: {
    son: ['Fils', 'Fille'],
    grandchild: ['Petit-fils', 'Petite-fille'],
    greatGrandchild: ['Arrière-petit-fils', 'Arrière-petite-fille'],
    sibling: ['Frère', 'Sœur'],
    nephew: ['Neveu', 'Nièce'],
    cousin: ['Cousin', 'Cousine'],
    inLaw: ['Gendre', 'Belle-fille'],
  },
  en: {
    son: ['Son', 'Daughter'],
    grandchild: ['Grandson', 'Granddaughter'],
    greatGrandchild: ['Great-grandson', 'Great-granddaughter'],
    sibling: ['Brother', 'Sister'],
    nephew: ['Nephew', 'Niece'],
    cousin: ['Cousin', 'Cousin'],
    inLaw: ['Son-in-law', 'Daughter-in-law'],
  },
};

const MAX_GENERATIONS = 8;
const BATCH_SIZE = 500;

const TIER_RANK = { Empire: 0, Kingdom: 1, Duchy: 2, County: 3, Barony: 4 };

// Highest title held by a character (by tier), as a title id, or null.
async function topTitleOf(characterId) {
  const rows = await query(`SELECT titles FROM characters WHERE id = ${sqlId(characterId)}`);
  const refs = (Array.isArray(rows[0]?.titles) ? rows[0].titles : []).filter((r) => r && r.id != null);
  if (refs.length === 0) return null;
  const ids = [...new Set(refs.map((r) => Number(r.id)))];
  const tiers = await query(`SELECT id, tier FROM titles WHERE id IN (${ids.map(sqlId).join(', ')})`);
  const rank = (tier) => (Object.prototype.hasOwnProperty.call(TIER_RANK, tier) ? TIER_RANK[tier] : 5);
  let best = null;
  for (const row of tiers) {
    if (best === null || rank(row.tier) < rank(best.tier)) best = row;
  }
  return best === null ? null : Number(best.id);
}

const ROMAN = [
  ['M', 1000], ['CM', 900], ['D', 500], ['CD', 400], ['C', 100], ['XC', 90],
  ['L', 50], ['XL', 40], ['X', 10], ['IX', 9], ['V', 5], ['IV', 4], ['I', 1],
];

function tableHeaders() {
  return [
    t('table.no'),
    t('table.ruler'),
    t('table.reign'),
    t('table.born'),
    t('table.died'),
    t('table.relation'),
    t('table.house'),
  ];
}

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

// Ids from a LIST ref column (array of {id, name}), null-safe.
function idsOf(refs) {
  const out = [];
  for (const ref of refs ?? []) {
    if (ref && ref.id !== null && ref.id !== undefined) out.push(Number(ref.id));
  }
  return out;
}

function years(n) {
  return t(n === 1 ? 'years.one' : 'years.many', { n });
}

function lifeSpan(person) {
  const birth = ckYear(person.birth) ?? '?';
  const death = person.dead ? (ckYear(person.date) ?? '?') : t('life.today');
  return `(${birth} – ${death})`;
}

// Age at death, or at currentYear for a living person. Null when unknown.
function ageOf(person, currentYear) {
  const birth = ckYear(person.birth);
  const end = person.dead ? ckYear(person.date) : currentYear;
  if (birth === null || end === null || end === undefined) return null;
  return end - birth;
}

// Loads character rows into `cache` (Map id -> row, or null when the id does not exist).
async function fetchPeople(ids, cache) {
  const missing = [...new Set(ids)].filter((id) => id !== null && id !== undefined && !cache.has(id));
  for (let i = 0; i < missing.length; i += BATCH_SIZE) {
    const batch = missing.slice(i, i + BATCH_SIZE);
    const rows = await query(`
      SELECT id, name, nick, birth, date, dead, female, parents, spouses, former, children, house
      FROM characters
      WHERE id IN (${batch.map(sqlId).join(', ')})
    `);
    const found = new Map(rows.map((row) => [Number(row.id), row]));
    for (const id of batch) cache.set(id, found.get(id) ?? null);
  }
  return cache;
}

// Walks up the parents of the rulers, breadth-first, up to MAX_GENERATIONS.
async function loadAncestry(rulerIds, cache) {
  let frontier = rulerIds;
  for (let depth = 0; depth <= MAX_GENERATIONS && frontier.length > 0; depth++) {
    await fetchPeople(frontier, cache);
    const next = [];
    for (const id of frontier) {
      for (const pid of idsOf(cache.get(id)?.parents)) {
        if (!cache.has(pid)) next.push(pid);
      }
    }
    frontier = [...new Set(next)];
  }
}

/**
 * Relation of ruler `b` to his or her predecessor `a`.
 * Returns { label, person }: label is the gendered term in the current language (or null), person is `a`.
 */
export function relation(b, a, people) {
  const none = { label: null, person: null };
  if (!b || !a) return none;

  const female = Boolean(b.female);
  const terms = RELATIONS[lang()];
  const done = (key) => ({ label: terms[key][female ? 1 : 0], person: a });

  const parentsOf = (id) => idsOf(people.get(id)?.parents);
  const bParents = idsOf(b.parents);
  const aParents = idsOf(a.parents);

  if (bParents.includes(a.id)) return done('son');

  const grandparents = bParents.flatMap(parentsOf);
  if (grandparents.includes(a.id)) return done('grandchild');

  const greatGrandparents = grandparents.flatMap(parentsOf);
  if (greatGrandparents.includes(a.id)) return done('greatGrandchild');

  if (bParents.some((p) => aParents.includes(p))) return done('sibling');

  // A parent of B is a sibling of A.
  if (bParents.some((p) => parentsOf(p).some((x) => aParents.includes(x)))) return done('nephew');

  // A parent of B and a parent of A are siblings.
  const cousin = bParents.some((p) => {
    const pp = parentsOf(p);
    return aParents.some((q) => parentsOf(q).some((x) => pp.includes(x)));
  });
  if (cousin) return done('cousin');

  const spouseIds = [...idsOf(b.spouses), ...idsOf(b.former)];
  if (spouseIds.some((s) => parentsOf(s).includes(a.id))) return done('inLaw');

  return none;
}

// Shortest upward path (BFS) from `startId` to a person already in the tree.
// Returns [treeMember, ..., startId] top-down, or null.
function findPathToTree(startId, nodes, cache) {
  const childOf = new Map([[startId, null]]);
  let frontier = [startId];
  for (let depth = 0; depth < MAX_GENERATIONS && frontier.length > 0; depth++) {
    const next = [];
    for (const id of frontier) {
      for (const pid of idsOf(cache.get(id)?.parents)) {
        if (childOf.has(pid)) continue;
        childOf.set(pid, id);
        if (nodes.has(pid)) {
          const path = [];
          for (let cur = pid; cur !== null; cur = childOf.get(cur)) path.push(cur);
          return path;
        }
        next.push(pid);
      }
    }
    frontier = next;
  }
  return null;
}

// Tree of nodes { id, parentId, children: [ids], unlinked } connecting the rulers.
function buildTree(rulers, cache) {
  const nodes = new Map();
  const addNode = (id, parentId) => {
    nodes.set(id, { id, parentId, children: [], unlinked: false });
    if (parentId !== null) nodes.get(parentId).children.push(id);
    return nodes.get(id);
  };

  rulers.forEach((ruler, index) => {
    if (nodes.has(ruler.id)) return;
    if (index === 0) {
      addNode(ruler.id, null);
      return;
    }
    const path = findPathToTree(ruler.id, nodes, cache);
    if (path === null) {
      addNode(ruler.id, null).unlinked = true;
      return;
    }
    for (let k = 1; k < path.length; k++) addNode(path[k], path[k - 1]);
  });

  return nodes;
}

// Per-ruler reign data: index, start year, end year (start of next reign), and whether it is the last.
function reignInfo(rulers) {
  const info = new Map();
  rulers.forEach((ruler, index) => {
    const isLast = index === rulers.length - 1;
    info.set(ruler.id, {
      index,
      isLast,
      start: ckYear(ruler.reign_start),
      end: isLast ? null : ckYear(rulers[index + 1].reign_start),
    });
  });
  return info;
}

function reignLabel(info) {
  if (info.isLast) return t('reign.shortSince', { start: info.start ?? '?' });
  return t('reign.shortRange', { start: info.start ?? '?', end: info.end ?? '?' });
}

function relationCell(ruler, index, rulers, cache) {
  if (index === 0) return t('table.founder');
  const { label, person } = relation(ruler, rulers[index - 1], cache);
  if (!person) return h('span', { class: 'muted' }, t('table.noRelation'));
  // French elision: "Fils d'Airleid", "Fille d'Íte"
  const name = person?.name ?? '';
  const elide = /^[aeiouyhàáâäéèêëìíîïòóôöùúûüœæ]/i.test(name.normalize('NFC'));
  return [label, t('relation.of', { elide }), link('character', person)];
}

function rulersTable(rulers, reign, currentYear, cache) {
  const rows = rulers.map((ruler, index) => {
    const info = reign.get(ruler.id);
    const end = info.isLast ? currentYear : info.end;
    const duration = info.start !== null && end !== null ? end - info.start : null;
    const age = ageOf(ruler, currentYear);
    const reignText = info.isLast
      ? t('reign.since', { start: info.start ?? '?' })
      : t('reign.range', { start: info.start ?? '?', end: info.end ?? '?' });

    return h(
      'tr',
      { class: info.isLast ? 'current' : null },
      h('td', { class: 'col-num' }, roman(index + 1)),
      h(
        'td',
        null,
        h('strong', null, link('character', ruler)),
        ruler.nick ? h('div', { class: 'nick' }, h('em', null, ruler.nick)) : null,
      ),
      h(
        'td',
        null,
        h('div', null, reignText),
        duration !== null ? h('span', { class: 'sub' }, years(duration)) : null,
      ),
      h('td', null, ckDate(ruler.birth)),
      h(
        'td',
        null,
        ruler.dead ? ckDate(ruler.date) : '—',
        age !== null
          ? h('span', { class: 'sub' }, t('age', { dead: Boolean(ruler.dead), years: years(age) }))
          : null,
      ),
      h('td', null, relationCell(ruler, index, rulers, cache)),
      h('td', null, link('house', ruler.house)),
    );
  });

  return h(
    'div',
    { class: 'table-scroll' },
    h(
      'table',
      { class: 'wikitable' },
      h('thead', null, h('tr', null, tableHeaders().map((label) => h('th', null, label)))),
      h('tbody', null, rows),
    ),
  );
}

function personBox(node, person, info) {
  return h(
    'div',
    { class: info ? 'person ruler' : 'person person-ancestor' },
    info ? h('div', { class: 'person-ordinal' }, roman(info.index + 1)) : null,
    h('div', { class: 'person-name' }, link('character', { id: person.id, name: person.name })),
    person.nick ? h('div', { class: 'person-nick' }, h('em', null, person.nick)) : null,
    h('div', { class: 'person-life' }, lifeSpan(person)),
    info ? h('div', { class: 'person-reign' }, reignLabel(info)) : null,
    node.unlinked ? h('div', { class: 'person-note' }, t('person.unlinked')) : null,
  );
}

// The spouse who is the other parent of a child of this node, if known.
function spouseOf(node, cache) {
  const row = cache.get(node.id);
  if (!row) return null;
  const spouseIds = new Set([...idsOf(row.spouses), ...idsOf(row.former)]);
  for (const childId of node.children) {
    for (const pid of idsOf(cache.get(childId)?.parents)) {
      if (pid !== node.id && spouseIds.has(pid) && cache.get(pid)) return cache.get(pid);
    }
  }
  return null;
}

function renderTreeNode(node, nodes, cache, reign) {
  const info = reign.get(node.id) ?? null;
  const person = cache.get(node.id) ?? { id: node.id, name: String(node.id) };
  const spouse = info ? spouseOf(node, cache) : null;
  const kids = node.children
    .map((id) => nodes.get(id))
    .filter(Boolean)
    .map((child) => renderTreeNode(child, nodes, cache, reign));

  return h(
    'li',
    null,
    personBox(node, person, info),
    spouse ? h('div', { class: 'person-spouse' }, '∞ ', link('character', spouse)) : null,
    kids.length > 0 ? h('ul', null, kids) : null,
  );
}

function familyTree(nodes, cache, reign) {
  const roots = [...nodes.values()].filter((node) => node.parentId === null);
  return h(
    'div',
    { class: 'tree-scroll' },
    h('div', { class: 'tree' }, h('ul', null, roots.map((root) => renderTreeNode(root, nodes, cache, reign)))),
  );
}

// Reign length in years per ruler (same rule as the table), null when unknown.
function reignYears(rulers, reign, currentYear) {
  return rulers.map((ruler) => {
    const info = reign.get(ruler.id);
    const end = info.isLast ? currentYear : info.end;
    return info.start !== null && end !== null && end !== undefined ? end - info.start : null;
  });
}

// A section that starts below the floated infobox instead of beside it.
function clearedSection(title, ...children) {
  const node = section(title, ...children);
  node.classList.add('lineage-clear');
  return node;
}

// Two lead paragraphs built from the rulers list; any sentence whose data is missing is skipped.
function leadParagraphs(rulers, reign, currentYear, firstYear) {
  const count = rulers.length;
  const first = rulers[0];
  const last = rulers[count - 1];
  const lastInfo = reign.get(last.id);
  const durations = reignYears(rulers, reign, currentYear);
  const known = durations
    .map((d, index) => ({ d, ruler: rulers[index], info: reign.get(rulers[index].id) }))
    .filter((x) => x.d !== null);

  // Paragraph 1: founder, current ruler, size and span.
  const p1 = [];
  p1.push(t('lead.founder'), link('character', first));
  p1.push(firstYear !== null ? t('lead.founderReign', { year: firstYear }) : '.');
  if (count > 1) {
    p1.push(t('lead.current'), link('character', last));
    p1.push(lastInfo.start !== null ? t('lead.onThrone', { start: lastInfo.start }) : '.');
  }
  if (firstYear !== null && currentYear !== null && currentYear !== undefined) {
    p1.push(
      t('lead.size', {
        count,
        firstYear,
        currentYear,
        span: years(currentYear - firstYear),
      }),
    );
  } else {
    p1.push(t('lead.sizeOnly', { count }));
  }

  // Paragraph 2: reign lengths and houses.
  const p2 = [];
  if (known.length > 0) {
    const sum = known.reduce((acc, x) => acc + x.d, 0);
    p2.push(t('lead.averageReign', { duration: years(Math.round(sum / known.length)) }));

    let longest = known[0];
    for (const x of known) if (x.d > longest.d) longest = x;
    const range =
      longest.info.isLast
        ? t('range.since', { start: longest.info.start ?? '?' })
        : t('range.between', { start: longest.info.start ?? '?', end: longest.info.end ?? '?' });
    p2.push(t('lead.longest'), link('character', longest.ruler));
    p2.push(t('lead.longestDetail', { range, span: years(longest.d), ongoing: longest.info.isLast }));
  }

  const founderHouse = first.house?.id != null ? first.house : null;
  if (founderHouse !== null) {
    const founderHouseId = Number(founderHouse.id);
    const knownHouses = rulers.filter((r) => r.house?.id != null);
    const others = knownHouses.filter((r) => Number(r.house.id) !== founderHouseId).length;
    if (others > 0) {
      p2.push(' ', t('lead.otherHouse', { count: others }), link('house', founderHouse), ').');
    } else if (knownHouses.length === count) {
      p2.push(t('lead.allSameHouse'), link('house', founderHouse), '.');
    }
  }

  const paragraphs = [h('p', null, p1)];
  if (p2.length > 0) paragraphs.push(h('p', null, p2));
  return paragraphs;
}

function lineageSection(rulers, metaYear, dynasty, houseCoaId, cache, topTitleId) {
  const last = rulers[rulers.length - 1];
  const first = rulers[0];
  const dynastyName = last.house?.name || t('playedDynasty');
  const firstYear = ckYear(first.reign_start);
  const currentYear = metaYear ?? ckYear(last.reign_start);
  const count = rulers.length;

  const reign = reignInfo(rulers);
  const nodes = buildTree(rulers, cache);

  const title = t('title', {
    name: dynastyName,
    elide: /^[aeiouyhàáâäéèêëìíîïòóôöùúûüœæ]/i.test(dynastyName),
  });
  const rows = [
    [t('info.house'), last.house?.id != null ? link('house', last.house) : null],
    [t('info.dynasty'), dynasty && dynasty.id != null ? link('dynasty', dynasty) : null],
    [t('info.firstRuler'), link('character', first)],
    [t('info.currentRuler'), link('character', last)],
    [t('info.rulerCount'), fmtNum(count)],
    [t('info.period'), t('period', { start: firstYear ?? '?' })],
  ];

  return article(
    title,
    {
      infobox: infobox(dynastyName, rows, {
        subtitle: t('info.subtitle'),
        image: coatOfArms(houseCoaId, { size: 160 }),
        map: locatorMap(topTitleId),
      }),
      lead: leadParagraphs(rulers, reign, currentYear, firstYear),
    },
    clearedSection(t('section.rulers'), rulersTable(rulers, reign, currentYear, cache)),
    clearedSection(t('section.tree'), familyTree(nodes, cache, reign)),
  );
}

function emptyArticle() {
  return article(t('empty.title'), {
    lead: h('p', { class: 'muted' }, t('empty.text')),
  });
}

export async function render(root) {
  document.title = t('pageTitle');

  const [meta, players] = await Promise.all([
    query('SELECT current_year FROM meta LIMIT 1'),
    query('SELECT id FROM players ORDER BY id'),
  ]);
  const metaYear = meta.length > 0 && meta[0].current_year != null ? Number(meta[0].current_year) : null;

  if (players.length === 0) {
    root.append(h('div', { class: 'lineage-view' }, emptyArticle()));
    return;
  }

  const sections = [];
  for (const player of players) {
    const rulerRows = await query(`
      SELECT l.position, l.date AS reign_start, l.score, l.character_id AS id
      FROM lineage l
      WHERE l.player_id = ${sqlId(player.id)}
      ORDER BY l.position
    `);
    if (rulerRows.length === 0) continue;

    const rulerIds = rulerRows.map((r) => Number(r.id));
    const cache = new Map();
    await fetchPeople(rulerIds, cache);
    const spouseIds = rulerIds.flatMap((id) => [
      ...idsOf(cache.get(id)?.spouses),
      ...idsOf(cache.get(id)?.former),
    ]);
    await fetchPeople(spouseIds, cache);
    await loadAncestry(rulerIds, cache);

    const rulers = rulerRows.map((r) => {
      const id = Number(r.id);
      const person = cache.get(id) ?? { id, name: String(id) };
      return { ...person, id, reign_start: r.reign_start, score: r.score, position: r.position };
    });

    const last = rulers[rulers.length - 1];
    const houseId = last.house?.id;
    const parentRows =
      houseId != null
        ? await query(`SELECT parent, coat_of_arms_id FROM houses WHERE id = ${sqlId(houseId)}`)
        : [];
    const dynasty = parentRows[0]?.parent ?? null;
    const houseCoaId = parentRows[0]?.coat_of_arms_id ?? null;

    const topTitleId = await topTitleOf(last.id);
    sections.push(lineageSection(rulers, metaYear, dynasty, houseCoaId, cache, topTitleId));
  }

  const body = sections.length > 0 ? sections : emptyArticle();
  root.append(h('div', { class: 'lineage-view' }, body));
}
