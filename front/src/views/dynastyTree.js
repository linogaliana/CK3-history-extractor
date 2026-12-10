import './dynastyTree.css';
import { query, sqlId } from '../db.js';
import { h, link, ckYear, article, section, infobox } from '../ui.js';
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

function personCard(node, mainHouseId) {
  const isRuler = node.ruler !== null;
  return h(
    'div',
    {
      class: isRuler ? 'dt-card dt-ruler' : 'dt-card',
      title: isRuler ? `Souverain n° ${node.ruler}` : null,
    },
    isRuler ? h('span', { class: 'dt-crown', 'aria-hidden': 'true' }, '♛ ') : null,
    link('character', { id: node.id, name: node.name }),
    node.nick ? h('span', null, ' ', h('em', { class: 'dt-nick' }, node.nick)) : null,
    ' ',
    h('span', { class: 'dt-life' }, lifeText(node)),
    isRuler ? h('span', { class: 'dt-order' }, ` ${roman(node.ruler)}`) : null,
    node.houseName && node.houseId !== mainHouseId ? h('div', { class: 'dt-house' }, node.houseName) : null,
  );
}

// Renders one node. Children are built now only if the node is open; otherwise on first opening.
function renderNode(node, ctx) {
  const li = h('li', { class: 'dt-node' }, personCard(node, ctx.mainHouseId));
  if (node.children.length === 0) return li;

  const details = h('details', { class: 'dt-branch' });
  details.append(
    h(
      'summary',
      null,
      h('span', { class: 'dt-when-closed' }, descendantsLabel(node.descendants)),
      h('span', { class: 'dt-when-open' }, 'Replier'),
    ),
  );

  let loaded = false;
  const fill = () => {
    if (loaded) return;
    loaded = true;
    details.append(h('ul', { class: 'dt-children' }, node.children.map((child) => renderNode(child, ctx))));
  };
  details.addEventListener('toggle', () => {
    if (details.open) fill();
  });

  if (ctx.isOpen(node.id)) {
    details.open = true;
    fill();
  }
  li.append(details);
  return li;
}

function buildTree(forest, mainHouseId, mode) {
  let isOpen;
  if (mode === 'all') isOpen = () => true;
  else if (mode === 'none') isOpen = () => false;
  else isOpen = (id) => forest.defaultOpen.has(id);

  const ctx = { isOpen, mainHouseId };
  return h(
    'div',
    { class: 'dt-tree' },
    h('ul', { class: 'dt-children dt-roots' }, forest.roots.map((root) => renderNode(root, ctx))),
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

  // Main house: the house with the most members in this dynasty; other houses are shown as cadet branches.
  const houseCount = new Map();
  for (const m of members) {
    const hid = m.house?.id;
    if (hid == null) continue;
    houseCount.set(Number(hid), (houseCount.get(Number(hid)) ?? 0) + 1);
  }
  let mainHouseId = null;
  for (const [hid, count] of houseCount) {
    if (mainHouseId === null || count > houseCount.get(mainHouseId)) mainHouseId = hid;
  }

  const forest = buildForest(memberMap, rulerOrder);
  const memberCount = forest.nodes.size;

  const treeBox = h('div', { class: 'dt-tree-box' });
  const paint = (mode) => treeBox.replaceChildren(buildTree(forest, mainHouseId, mode));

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
