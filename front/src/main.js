import './style.css';
import { query } from './core/db.js';
import { h, loading, errorBox, ckDate } from './core/ui.js';

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

// Map route keys (#/map/<key>) and the map mode each one shows.
const MAP_PAGES = {
  duches: 'duches',
  royaumes: 'royaumes',
  empires: 'empires',
  cultures: 'cultures',
  religions: 'fois',
  evolution: 'evolution',
};

// Maps the current hash to a view module and its params, or null for unknown routes.
function resolveRoute(hash) {
  const raw = hash.replace(/^#/, '');
  const qIndex = raw.indexOf('?');
  const path = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
  const search = qIndex >= 0 ? raw.slice(qIndex + 1) : '';
  const segs = path.split('/').filter(Boolean).map(safeDecode);
  const [kind, id] = segs;

  if (segs.length === 0) {
    return { load: () => import('./ck3/views/lineage.js'), params: {} };
  }
  if (kind === 'character' && segs.length === 2) {
    return { load: () => import('./ck3/views/character.js'), params: { id } };
  }
  if (kind === 'title' && segs.length === 2) {
    return { load: () => import('./ck3/views/title.js'), params: { id } };
  }
  if (kind === 'dynasty' && segs.length === 2) {
    return { load: () => import('./ck3/views/dynasty.js'), params: { id } };
  }
  if (kind === 'dynasty' && segs.length === 3 && segs[2] === 'tree') {
    return { load: () => import('./ck3/views/dynastyTree.js'), params: { id } };
  }
  if (kind === 'house' && segs.length === 2) {
    return { load: () => import('./ck3/views/house.js'), params: { id } };
  }
  if (kind === 'map' && segs.length === 1) {
    return { load: () => import('./ck3/views/map.js'), params: { mode: 'politique' } };
  }
  // Map pages: route key to map mode (religions is the 'fois' mode).
  if (kind === 'map' && segs.length === 2 && Object.prototype.hasOwnProperty.call(MAP_PAGES, id)) {
    return { load: () => import('./ck3/views/map.js'), params: { mode: MAP_PAGES[id] } };
  }
  if (kind === 'chronicle' && segs.length === 1) {
    return { load: () => import('./ck3/views/chronicle.js'), params: {} };
  }
  if (kind === 'search' && segs.length === 1) {
    const q = new URLSearchParams(search).get('q') ?? '';
    return { load: () => import('./core/search.js'), params: { q } };
  }
  return null;
}

let navigationToken = 0;

async function renderRoute() {
  const token = ++navigationToken;
  const view = document.getElementById('view');
  window.scrollTo(0, 0);

  const route = resolveRoute(window.location.hash);
  if (!route) {
    view.replaceChildren(errorBox(new Error('Page introuvable')));
    return;
  }

  view.replaceChildren(loading());
  try {
    const mod = await route.load();
    const container = h('div');
    await mod.render(container, route.params);
    if (token !== navigationToken) return; // a newer navigation started meanwhile
    view.replaceChildren(container);
  } catch (err) {
    if (token !== navigationToken) return;
    console.error(err);
    view.replaceChildren(errorBox(err));
  }
}

function buildHeader() {
  const input = h('input', {
    type: 'search',
    name: 'q',
    placeholder: 'Rechercher dans la Chronique',
    'aria-label': 'Rechercher dans la Chronique',
  });

  const form = h(
    'form',
    {
      class: 'search',
      role: 'search',
      onsubmit: (event) => {
        event.preventDefault();
        const q = input.value.trim();
        window.location.hash = `#/search?q=${encodeURIComponent(q)}`;
      },
    },
    input,
    h('button', { type: 'submit' }, 'Rechercher'),
  );

  return h(
    'header',
    { class: 'site-header' },
    h(
      'div',
      { class: 'site-header-inner' },
      h(
        'a',
        { class: 'brand', href: '#/' },
        h('span', { class: 'brand-emblem', 'aria-hidden': 'true' }, '⚜'),
        h(
          'span',
          { class: 'brand-text' },
          h('span', { class: 'brand-name' }, 'Chronique'),
          h('span', { class: 'brand-sub' }, 'L’encyclopédie de votre partie'),
        ),
      ),
      form,
    ),
  );
}

function buildSidebar() {
  const date = h('div', { class: 'sidebar-date' }, '…');

  // Loaded lazily: the page must not wait for DuckDB to be ready.
  query('SELECT "current_date" AS date FROM meta LIMIT 1')
    .then((rows) => {
      if (rows.length > 0 && rows[0].date) {
        date.textContent = `Au ${ckDate(rows[0].date)}`;
      }
    })
    .catch((err) => console.error(err));

  // Dynasty of the first player's last ruler; the link stays hidden when it cannot be found.
  const treeItem = h('li', { hidden: true }, h('a', { href: '#/' }, 'Arbre de la dynastie'));
  query(
    `SELECT h.parent.id AS dynasty_id
     FROM lineage l
     JOIN characters c ON c.id = l.character_id
     JOIN houses h ON h.id = c.house.id
     WHERE l.player_id = (
       SELECT p.id FROM players p WHERE p.id IN (SELECT player_id FROM lineage) ORDER BY p.id LIMIT 1
     )
     ORDER BY l.position DESC
     LIMIT 1`,
  )
    .then((rows) => {
      const dynastyId = rows[0]?.dynasty_id;
      if (dynastyId == null) return;
      treeItem.querySelector('a').setAttribute('href', `#/dynasty/${dynastyId}/tree`);
      treeItem.hidden = false;
    })
    .catch((err) => console.error(err));

  return h(
    'aside',
    { class: 'sidebar' },
    h('h2', { class: 'sidebar-heading' }, 'Navigation'),
    h(
      'ul',
      { class: 'sidebar-links' },
      h('li', null, h('a', { href: '#/' }, 'Lignée des souverains')),
      treeItem,
      h('li', null, h('a', { href: '#/chronicle' }, 'Chronique')),
      h('li', null, h('a', { href: '#/search?q=' }, 'Recherche')),
    ),
    h('h2', { class: 'sidebar-heading' }, 'Cartes'),
    h(
      'ul',
      { class: 'sidebar-links' },
      h('li', null, h('a', { href: '#/map' }, 'Carte politique')),
      h('li', null, h('a', { href: '#/map/cultures' }, 'Carte culturelle')),
      h('li', null, h('a', { href: '#/map/religions' }, 'Carte religieuse')),
      h('li', null, h('a', { href: '#/map/evolution' }, 'Évolution de la carte')),
    ),
    h('h2', { class: 'sidebar-heading' }, 'Partie'),
    date,
  );
}

function buildLayout() {
  const app = document.getElementById('app');
  const main = h('main', { id: 'view', class: 'page' });
  const footer = h(
    'footer',
    { class: 'site-footer' },
    'Cette page a été générée à partir d’une sauvegarde de Crusader Kings III. Le contenu est disponible selon les caprices de vos ancêtres.',
  );
  app.replaceChildren(
    buildHeader(),
    h('div', { class: 'page-layout' }, buildSidebar(), main),
    footer,
  );
}

buildLayout();
window.addEventListener('hashchange', renderRoute);
renderRoute();
