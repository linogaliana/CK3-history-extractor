import './dynastyTree.css';
import { query, sqlId } from '../../core/db.js';
import { h, link, ckYear, article, section, infobox } from '../../core/ui.js';
import { makeT } from '../../core/i18n.js';
import { coatOfArms } from '../coa.js';

const t = makeT({
  fr: {
    'error.notFound': 'Dynastie introuvable',
    'pageTitle': 'Arbre généalogique de la dynastie {name} — Chronique',
    'article.title': 'Arbre généalogique de la dynastie {name}',
    'life.bornIn': '(né en {year})',
    'descendants.one': '1 descendant',
    'descendants.many': '{n} descendants',
    'ruler.title': 'Souverain n° {n}',
    'card.house': ' maison {name}',
    'toggle.collapse': 'Replier',
    'toggle.expand': 'Déplier',
    'toolbar.expandAll': 'Tout déplier',
    'toolbar.collapseAll': 'Tout replier',
    'toolbar.rulers': 'Lignée des souverains',
    'view.label': 'Affichage',
    'view.outline': 'Plan',
    'view.tree': 'Arbre',
    'founders.one': 'Fondateur : ',
    'founders.many': 'Fondateurs : ',
    'lead.prefix': 'Arbre généalogique de la ',
    'lead.label': 'dynastie {name}',
    'lead.summary': ({ members, generations }) =>
      ` : ${members} ${members > 1 ? 'membres' : 'membre'}` +
      (generations > 0 ? `, sur ${generations} ${generations > 1 ? 'générations' : 'génération'}.` : '.'),
    'lead.back': 'Retour à la page de la dynastie',
    'info.members': 'Membres',
    'info.generations': 'Générations',
    'info.rulers': 'Souverains joués',
    'info.subtitle': 'Arbre généalogique',
    'section.tree': 'Arbre',
    'empty.members': 'Aucun membre connu pour cette dynastie.',
  },
  en: {
    'error.notFound': 'Dynasty not found',
    'pageTitle': 'Family tree of the {name} dynasty — Chronicle',
    'article.title': 'Family tree of the {name} dynasty',
    'life.bornIn': '(born {year})',
    'descendants.one': '1 descendant',
    'descendants.many': '{n} descendants',
    'ruler.title': 'Ruler no. {n}',
    'card.house': ' house of {name}',
    'toggle.collapse': 'Collapse',
    'toggle.expand': 'Expand',
    'toolbar.expandAll': 'Expand all',
    'toolbar.collapseAll': 'Collapse all',
    'toolbar.rulers': 'Lineage of rulers',
    'view.label': 'View',
    'view.outline': 'Outline',
    'view.tree': 'Tree',
    'founders.one': 'Founder: ',
    'founders.many': 'Founders: ',
    'lead.prefix': 'Family tree of the ',
    'lead.label': '{name} dynasty',
    'lead.summary': ({ members, generations }) =>
      `: ${members} ${members > 1 ? 'members' : 'member'}` +
      (generations > 0 ? `, across ${generations} ${generations > 1 ? 'generations' : 'generation'}.` : '.'),
    'lead.back': 'Back to the dynasty page',
    'info.members': 'Members',
    'info.generations': 'Generations',
    'info.rulers': 'Rulers played',
    'info.subtitle': 'Family tree',
    'section.tree': 'Tree',
    'empty.members': 'No known members for this dynasty.',
  },
});

const ROMAN = [
  ['M', 1000], ['CM', 900], ['D', 500], ['CD', 400], ['C', 100], ['XC', 90],
  ['L', 50], ['XL', 40], ['X', 10], ['IX', 9], ['V', 5], ['IV', 4], ['I', 1],
];

const DATE_RE = /^(-?\d+)\.(\d+)\.(\d+)$/;

// Outline is the default view; the choice is remembered across visits.
const VIEW_KEY = 'chronique.dynastyTree.view';
// Default outline expansion: generations 1 to 3 below the roots are open, deeper ones stay collapsed.
const OUTLINE_OPEN_DEPTH = 3;

function readView() {
  try {
    return localStorage.getItem(VIEW_KEY) === 'tree' ? 'tree' : 'outline';
  } catch {
    return 'outline';
  }
}

function writeView(view) {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    // Storage unavailable: the choice simply is not remembered.
  }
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

// Sortable key for a "Y.M.D" date; unknown dates sort last.
function birthKey(s) {
  const m = DATE_RE.exec(String(s ?? '').trim());
  if (!m) return Infinity;
  return Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]);
}

function byBirth(a, b) {
  const ka = birthKey(a.birth);
  const kb = birthKey(b.birth);
  if (ka !== kb) return ka < kb ? -1 : 1;
  return a.id - b.id;
}

function lifeText(node) {
  const birth = ckYear(node.birth) ?? '?';
  if (node.dead) return `(${birth} – ${ckYear(node.date) ?? '?'})`;
  return t('life.bornIn', { year: birth });
}

function descendantsLabel(n) {
  return t(n === 1 ? 'descendants.one' : 'descendants.many', { n });
}

/**
 * Builds the dynasty forest from member rows.
 * Each member's tree parent is its first member parent, preferring a non-female one (the father).
 * Parent cycles (corrupt data) are broken so that every node is reachable from a root.
 */
function buildForest(members, rulerOrder) {
  const parentOf = new Map();
  for (const [id, m] of members) {
    const candidates = idsOf(m.parents).filter((pid) => pid !== id && members.has(pid));
    const father = candidates.find((pid) => !members.get(pid).female);
    parentOf.set(id, father ?? candidates[0] ?? null);
  }

  // Cycle breaking: walk up from each node; a walk that re-enters its own path closes a loop.
  const state = new Map(); // 1 = on current walk, 2 = done
  for (const id of members.keys()) {
    const path = [];
    let cur = id;
    while (cur !== null && state.get(cur) === undefined) {
      state.set(cur, 1);
      path.push(cur);
      cur = parentOf.get(cur) ?? null;
    }
    if (cur !== null && state.get(cur) === 1) parentOf.set(cur, null);
    for (const p of path) state.set(p, 2);
  }

  const nodes = new Map();
  for (const [id, m] of members) {
    nodes.set(id, {
      id,
      name: m.name,
      nick: m.nick,
      birth: m.birth,
      date: m.date,
      dead: Boolean(m.dead),
      female: Boolean(m.female),
      houseId: m.house?.id != null ? Number(m.house.id) : null,
      houseName: m.house?.name ?? null,
      parent: parentOf.get(id),
      children: [],
      descendants: 0,
      depth: 1,
      ruler: null,
    });
  }
  for (const node of nodes.values()) {
    if (node.parent !== null) nodes.get(node.parent).children.push(node);
  }

  const roots = [...nodes.values()].filter((n) => n.parent === null).sort(byBirth);

  // Breadth-first order: parents before children, so depths and descendant counts can be computed in two passes.
  const order = [];
  for (const root of roots) order.push(root);
  for (let i = 0; i < order.length; i++) {
    const node = order[i];
    node.children.sort(byBirth);
    for (const child of node.children) {
      child.depth = node.depth + 1;
      order.push(child);
    }
  }
  for (let i = order.length - 1; i >= 0; i--) {
    const node = order[i];
    if (node.parent !== null) nodes.get(node.parent).descendants += node.descendants + 1;
  }

  let maxDepth = 0;
  for (const node of order) {
    node.ruler = rulerOrder.has(node.id) ? rulerOrder.get(node.id) : null;
    if (node.depth > maxDepth) maxDepth = node.depth;
  }

  // Default expansion: every ancestor of a played ruler, the rulers included.
  const defaultOpen = new Set();
  for (const node of order) {
    if (node.ruler === null) continue;
    for (let cur = node; cur !== undefined && cur !== null; cur = cur.parent === null ? null : nodes.get(cur.parent)) {
      if (defaultOpen.has(cur.id)) break;
      defaultOpen.add(cur.id);
    }
  }

  return { nodes, roots, maxDepth, defaultOpen };
}

// parentHouseId is undefined for a root, so a root always shows its house.
function personCard(node, parentHouseId) {
  const isRuler = node.ruler !== null;
  const showHouse = Boolean(node.houseName) && (parentHouseId === undefined || node.houseId !== parentHouseId);
  return h(
    'span',
    {
      class: isRuler ? 'dt-card dt-ruler' : 'dt-card',
      title: isRuler ? t('ruler.title', { n: node.ruler }) : null,
    },
    isRuler ? h('span', { class: 'dt-crown', 'aria-hidden': 'true' }, '♛ ') : null,
    isRuler ? h('span', { class: 'dt-order' }, `${roman(node.ruler)} `) : null,
    link('character', { id: node.id, name: node.name }),
    node.nick ? h('span', null, ' ', h('em', { class: 'dt-nick' }, node.nick)) : null,
    ' ',
    h('span', { class: 'dt-life' }, lifeText(node)),
    showHouse ? h('span', { class: 'dt-house' }, t('card.house', { name: node.houseName })) : null,
  );
}

// Renders one person: a row (caret, card, descendant count while collapsed) and, when open, the children.
// One child continues as a chain in a ul.dt-chain at the same indentation; two or more branch in a ul.dt-children.
// Children are built on first opening.
function renderNode(node, ctx, parentHouseId) {
  const li = h('li', { class: 'dt-node' });
  const row = h('div', { class: 'dt-row' });

  if (node.children.length === 0) {
    row.append(h('span', { class: 'dt-toggle-spacer', 'aria-hidden': 'true' }), personCard(node, parentHouseId));
    li.append(row);
    return li;
  }

  const toggle = h('button', { type: 'button', class: 'dt-toggle' }, '▸');
  const count = h('span', { class: 'dt-count' }, `· ${descendantsLabel(node.descendants)}`);
  row.append(toggle, personCard(node, parentHouseId), count);
  li.append(row);

  let body = null;
  let open = false;
  let loaded = false;
  const fill = () => {
    if (loaded) return;
    loaded = true;
    body =
      node.children.length === 1
        ? h('ul', { class: 'dt-chain' }, renderNode(node.children[0], ctx, node.houseId))
        : h('ul', { class: 'dt-children' }, node.children.map((child) => renderNode(child, ctx, node.houseId)));
    li.append(body);
  };
  const setOpen = (value) => {
    open = value;
    if (open) fill();
    if (body) body.hidden = !open;
    li.classList.toggle('dt-open', open);
    toggle.textContent = open ? '▾' : '▸';
    toggle.title = open ? t('toggle.collapse') : t('toggle.expand');
    toggle.setAttribute('aria-expanded', String(open));
    count.hidden = open;
  };
  toggle.addEventListener('click', () => setOpen(!open));
  setOpen(ctx.isOpen(node.id));
  return li;
}

// Outline row: toggle, name, ruler badge, life years, cadet house, descendant count while collapsed.
// Rulers' rows are bold; rows on the path to a played ruler get a left accent (the default-open set is exactly that path).
// Children are built on first opening, like the tree.
function renderOutlineNode(node, ctx, parentHouseId) {
  const isRuler = node.ruler !== null;
  const onPath = ctx.forest.defaultOpen.has(node.id);
  const li = h('li', { class: 'dt-o-node' });
  const row = h(
    'div',
    { class: `dt-o-row${isRuler ? ' dt-o-ruler' : ''}${onPath ? ' dt-o-path' : ''}` },
  );

  const hasChildren = node.children.length > 0;
  const showHouse = Boolean(node.houseName) && (parentHouseId === undefined || node.houseId !== parentHouseId);
  row.append(
    hasChildren
      ? h('button', { type: 'button', class: 'dt-o-toggle' }, '▸')
      : h('span', { class: 'dt-o-toggle dt-o-spacer', 'aria-hidden': 'true' }),
    link('character', { id: node.id, name: node.name }),
    isRuler ? h('span', { class: 'dt-o-badge' }, t('ruler.title', { n: node.ruler })) : null,
    h('span', { class: 'dt-o-life' }, lifeText(node)),
    showHouse ? h('span', { class: 'dt-o-house' }, t('card.house', { name: node.houseName })) : null,
  );
  li.append(row);

  if (!hasChildren) return li;

  const toggle = row.querySelector('.dt-o-toggle');
  const count = h('span', { class: 'dt-o-count' }, `(${descendantsLabel(node.descendants)})`);
  row.append(count);

  let body = null;
  let open = false;
  let loaded = false;
  const fill = () => {
    if (loaded) return;
    loaded = true;
    body = h(
      'ul',
      { class: 'dt-o-list' },
      node.children.map((child) => renderOutlineNode(child, ctx, node.houseId)),
    );
    li.append(body);
  };
  const setOpen = (value) => {
    open = value;
    if (open) fill();
    if (body) body.hidden = !open;
    li.classList.toggle('dt-open', open);
    toggle.textContent = open ? '▾' : '▸';
    toggle.title = open ? t('toggle.collapse') : t('toggle.expand');
    toggle.setAttribute('aria-expanded', String(open));
    count.hidden = open;
  };
  toggle.addEventListener('click', () => setOpen(!open));
  setOpen(ctx.isOpen(node.id));
  return li;
}

// Same modes as the tree, except the default expands generations up to OUTLINE_OPEN_DEPTH (plus the ruler path).
function buildOutline(forest, mode) {
  let isOpen;
  if (mode === 'all') isOpen = () => true;
  else if (mode === 'none') isOpen = () => false;
  else isOpen = (id) => forest.defaultOpen.has(id) || forest.nodes.get(id).depth <= OUTLINE_OPEN_DEPTH;

  const ctx = { isOpen, forest };
  return h(
    'div',
    { class: 'dt-outline' },
    h('ul', { class: 'dt-o-roots' }, forest.roots.map((root) => renderOutlineNode(root, ctx, undefined))),
  );
}

function buildTree(forest, mode) {
  let isOpen;
  if (mode === 'all') isOpen = () => true;
  else if (mode === 'none') isOpen = () => false;
  else isOpen = (id) => forest.defaultOpen.has(id);

  const ctx = { isOpen };
  return h(
    'div',
    { class: 'dt-tree' },
    h('ul', { class: 'dt-roots' }, forest.roots.map((root) => renderNode(root, ctx, undefined))),
  );
}

export async function render(root, params) {
  const sid = sqlId(params.id);
  const [dynasties, members, lineageRows] = await Promise.all([
    query(`SELECT id, name, coat_of_arms_id FROM dynasties WHERE id = ${sid}`),
    query(`
      SELECT c.id, c.name, c.nick, c.birth, c.date, c.dead, c.female, c.house, c.parents
      FROM characters c
      JOIN houses hs ON hs.id = c.house.id
      WHERE hs.parent.id = ${sid}
    `),
    query('SELECT player_id, character_id AS id, position FROM lineage ORDER BY player_id, position'),
  ]);

  const dynasty = dynasties[0];
  if (!dynasty) throw new Error(t('error.notFound'));
  document.title = t('pageTitle', { name: dynasty.name });

  const memberMap = new Map(members.map((m) => [Number(m.id), m]));

  // Reign rank of each played ruler (1-based within a player's lineage, as on the lineage page).
  const rulerOrder = new Map();
  const perPlayer = new Map();
  for (const row of lineageRows) {
    if (!perPlayer.has(row.player_id)) perPlayer.set(row.player_id, []);
    perPlayer.get(row.player_id).push(row);
  }
  for (const rows of perPlayer.values()) {
    rows.forEach((row, index) => {
      const id = Number(row.id);
      if (memberMap.has(id) && !rulerOrder.has(id)) rulerOrder.set(id, index + 1);
    });
  }

  const forest = buildForest(memberMap, rulerOrder);
  const memberCount = forest.nodes.size;

  let view = readView();
  let mode = 'default';
  const treeBox = h('div', { class: 'dt-tree-box' });
  const paint = () =>
    treeBox.replaceChildren(view === 'tree' ? buildTree(forest, mode) : buildOutline(forest, mode));

  const viewButtons = new Map();
  const viewButton = (value, label) => {
    const btn = h(
      'button',
      {
        type: 'button',
        class: 'dt-btn dt-view',
        'aria-pressed': String(view === value),
        onclick: () => {
          view = value;
          writeView(value);
          for (const [key, el] of viewButtons) el.setAttribute('aria-pressed', String(key === value));
          paint();
        },
      },
      label,
    );
    viewButtons.set(value, btn);
    return btn;
  };

  const button = (label, value) =>
    h('button', { type: 'button', class: 'dt-btn', onclick: () => { mode = value; paint(); } }, label);
  const toolbar = h(
    'div',
    { class: 'dt-toolbar' },
    h(
      'div',
      { class: 'dt-view-switch', role: 'group', 'aria-label': t('view.label') },
      viewButton('outline', t('view.outline')),
      viewButton('tree', t('view.tree')),
    ),
    button(t('toolbar.expandAll'), 'all'),
    button(t('toolbar.collapseAll'), 'none'),
    button(t('toolbar.rulers'), 'default'),
  );
  paint();

  const founders = forest.roots.map((r) => link('character', { id: r.id, name: r.name }));
  const foundersNode =
    founders.length > 0
      ? h(
          'span',
          null,
          t(founders.length > 1 ? 'founders.many' : 'founders.one'),
          founders.flatMap((node, i) => (i === 0 ? [node] : [', ', node])),
        )
      : null;

  const leadNode = h(
    'div',
    null,
    h(
      'p',
      null,
      t('lead.prefix'),
      h('b', null, t('lead.label', { name: dynasty.name })),
      t('lead.summary', { members: memberCount, generations: forest.maxDepth }),
    ),
    foundersNode ? h('p', null, foundersNode) : null,
    h('p', null, h('a', { href: `#/dynasty/${dynasty.id}` }, t('lead.back'))),
  );

  const infoRows = [
    [t('info.members'), String(memberCount)],
    [t('info.generations'), forest.maxDepth > 0 ? String(forest.maxDepth) : null],
    [t('info.rulers'), rulerOrder.size > 0 ? String(rulerOrder.size) : null],
  ];

  root.append(
    article(
      t('article.title', { name: dynasty.name }),
      {
        infobox: infobox(dynasty.name, infoRows, {
          subtitle: t('info.subtitle'),
          image: coatOfArms(dynasty.coat_of_arms_id, { size: 160 }),
        }),
        lead: leadNode,
      },
      section(
        t('section.tree'),
        memberCount > 0
          ? [toolbar, treeBox]
          : h('p', { class: 'muted' }, t('empty.members')),
      ),
    ),
  );
}
