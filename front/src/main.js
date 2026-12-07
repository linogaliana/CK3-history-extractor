import './style.css';
import { query } from './db.js';
import { h, loading, errorBox, ckDate } from './ui.js';

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

// Maps the current hash to a view module and its params, or null for unknown routes.
function resolveRoute(hash) {
  const raw = hash.replace(/^#/, '');
  const qIndex = raw.indexOf('?');
  const path = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
  const search = qIndex >= 0 ? raw.slice(qIndex + 1) : '';
  const segs = path.split('/').filter(Boolean).map(safeDecode);
  const [kind, id] = segs;

  if (segs.length === 0) {
    return { load: () => import('./views/lineage.js'), params: {} };
  }
  if (kind === 'character' && segs.length === 2) {
    return { load: () => import('./views/character.js'), params: { id } };
  }
  if (kind === 'title' && segs.length === 2) {
    return { load: () => import('./views/title.js'), params: { id } };
  }
  if (kind === 'dynasty' && segs.length === 2) {
    return { load: () => import('./views/dynasty.js'), params: { id } };
  }
  if (kind === 'house' && segs.length === 2) {
    return { load: () => import('./views/house.js'), params: { id } };
  }
  if (kind === 'search' && segs.length === 1) {
    const q = new URLSearchParams(search).get('q') ?? '';
    return { load: () => import('./views/search.js'), params: { q } };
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
  const subtitle = h('span', { class: 'brand-sub' }, 'Chronique d’une partie');

  // Loaded lazily: the header must not wait for DuckDB to be ready.
  query('SELECT "current_date" AS date FROM meta LIMIT 1')
    .then((rows) => {
      if (rows.length > 0 && rows[0].date) {
        subtitle.textContent = `Au ${ckDate(rows[0].date)}`;
      }
    })
    .catch((err) => console.error(err));

  const input = h('input', {
    type: 'search',
    name: 'q',
    placeholder: 'Rechercher un personnage, un titre, une dynastie…',
    'aria-label': 'Rechercher',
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
    h('button', { type: 'submit' }, 'Chercher'),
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
        h('span', { class: 'brand-name' }, 'Chronique'),
        subtitle,
      ),
      h('nav', { class: 'site-nav' }, h('a', { href: '#/' }, 'Lignée')),
      form,
    ),
  );
}

function buildLayout() {
  const app = document.getElementById('app');
  const main = h('main', { id: 'view', class: 'page' });
  const footer = h(
    'footer',
    { class: 'site-footer' },
    'Chronique CK3 — récit tiré d’une partie de Crusader Kings 3',
  );
  app.replaceChildren(buildHeader(), main, footer);
}

buildLayout();
window.addEventListener('hashchange', renderRoute);
renderRoute();
