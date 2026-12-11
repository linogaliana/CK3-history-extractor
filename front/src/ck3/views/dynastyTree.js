import './dynastyTree.css';
import { query, sqlId } from '../../core/db.js';
import { h, link, ckYear, article, section, infobox } from '../../core/ui.js';
import { coatOfArms } from '../coa.js';

const ROMAN = [
  ['M', 1000], ['CM', 900], ['D', 500], ['CD', 400], ['C', 100], ['XC', 90],
  ['L', 50], ['XL', 40], ['X', 10], ['IX', 9], ['V', 5], ['IV', 4], ['I', 1],
];

const DATE_RE = /^(-?\d+)\.(\d+)\.(\d+)$/;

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
  return `(né en ${birth})`;
}

function descendantsLabel(n) {
  return n === 1 ? '1 descendant' : `${n} descendants`;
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
      title: isRuler ? `Souverain n° ${node.ruler}` : null,
    },
    isRuler ? h('span', { class: 'dt-crown', 'aria-hidden': 'true' }, '♛ ') : null,
    isRuler ? h('span', { class: 'dt-order' }, `${roman(node.ruler)} `) : null,
    link('character', { id: node.id, name: node.name }),
    node.nick ? h('span', null, ' ', h('em', { class: 'dt-nick' }, node.nick)) : null,
    ' ',
    h('span', { class: 'dt-life' }, lifeText(node)),
    showHouse ? h('span', { class: 'dt-house' }, ` maison ${node.houseName}`) : null,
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
    toggle.title = open ? 'Replier' : 'Déplier';
    toggle.setAttribute('aria-expanded', String(open));
    count.hidden = open;
  };
  toggle.addEventListener('click', () => setOpen(!open));
  setOpen(ctx.isOpen(node.id));
  return li;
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
  if (!dynasty) throw new Error('Dynastie introuvable');
  document.title = `Arbre généalogique de la dynastie ${dynasty.name} — Chronique`;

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

  const treeBox = h('div', { class: 'dt-tree-box' });
  const paint = (mode) => treeBox.replaceChildren(buildTree(forest, mode));

  const button = (label, mode) =>
    h('button', { type: 'button', class: 'dt-btn', onclick: () => paint(mode) }, label);
  const toolbar = h(
    'div',
    { class: 'dt-toolbar' },
    button('Tout déplier', 'all'),
    button('Tout replier', 'none'),
    button('Lignée des souverains', 'default'),
  );
  paint('default');

  const founders = forest.roots.map((r) => link('character', { id: r.id, name: r.name }));
  const foundersNode =
    founders.length > 0
      ? h(
          'span',
          null,
          `Fondateur${founders.length > 1 ? 's' : ''} : `,
          founders.flatMap((node, i) => (i === 0 ? [node] : [', ', node])),
        )
      : null;

  const leadNode = h(
    'div',
    null,
    h(
      'p',
      null,
      'Arbre généalogique de la ',
      h('b', null, `dynastie ${dynasty.name}`),
      ` : ${memberCount} ${memberCount > 1 ? 'membres' : 'membre'}` +
        (forest.maxDepth > 0 ? `, sur ${forest.maxDepth} ${forest.maxDepth > 1 ? 'générations' : 'génération'}.` : '.'),
    ),
    foundersNode ? h('p', null, foundersNode) : null,
    h('p', null, h('a', { href: `#/dynasty/${dynasty.id}` }, 'Retour à la page de la dynastie')),
  );

  const infoRows = [
    ['Membres', String(memberCount)],
    ['Générations', forest.maxDepth > 0 ? String(forest.maxDepth) : null],
    ['Souverains joués', rulerOrder.size > 0 ? String(rulerOrder.size) : null],
  ];

  root.append(
    article(
      `Arbre généalogique de la dynastie ${dynasty.name}`,
      {
        infobox: infobox(dynasty.name, infoRows, {
          subtitle: 'Arbre généalogique',
          image: coatOfArms(dynasty.coat_of_arms_id, { size: 160 }),
        }),
        lead: leadNode,
      },
      section(
        'Arbre',
        memberCount > 0
          ? [toolbar, treeBox]
          : h('p', { class: 'muted' }, 'Aucun membre connu pour cette dynastie.'),
      ),
    ),
  );
}
