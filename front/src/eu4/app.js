// EU4 shell contract: tables to load, footer text, route table and sidebar.
import { query } from '../core/db.js';
import { h, ckDate } from '../core/ui.js';

export const TABLES = [
  'meta',
  'countries',
  'rulers',
  'provinces',
  'province_owners',
  'wars',
  'war_participants',
  'battles',
];

export const OPTIONAL_TABLES = new Set();

export const FOOTER_TEXT = 'Cette page a été générée à partir d’une sauvegarde d’Europa Universalis IV.';

// Maps path segments (already decoded) and the query string to a view module and its params, or null.
export function resolveRoute(segs, search) {
  const [kind, id] = segs;
  const n = segs.length;

  if (n === 0) {
    return { load: () => import('./views/home.js'), params: {} };
  }
  if (kind === 'countries' && n === 1) {
    return { load: () => import('./views/countries.js'), params: {} };
  }
  if (kind === 'country' && n === 2) {
    return { load: () => import('./views/country.js'), params: { id } };
  }
  if (kind === 'province' && n === 2) {
    return { load: () => import('./views/province.js'), params: { id } };
  }
  if (kind === 'wars' && n === 1) {
    return { load: () => import('./views/wars.js'), params: {} };
  }
  if (kind === 'war' && n === 2) {
    return { load: () => import('./views/war.js'), params: { id } };
  }
  if (kind === 'map' && n === 1) {
    return { load: () => import('./views/map.js'), params: {} };
  }
  if (kind === 'search' && n === 1) {
    const q = new URLSearchParams(search).get('q') ?? '';
    return { load: () => import('./views/search.js'), params: { q } };
  }
  return null;
}

function navLink(label, href) {
  return h('li', null, h('a', { href }, label));
}

// Sidebar in the same shape as the CK3 one. The game date is loaded lazily so the page does not wait for DuckDB.
export function buildSidebar() {
  const date = h('div', { class: 'sidebar-date' }, '…');

  query('SELECT "date" AS game_date FROM meta LIMIT 1')
    .then((rows) => {
      if (rows.length > 0 && rows[0].game_date) {
        date.textContent = `Au ${ckDate(rows[0].game_date)}`;
      }
    })
    .catch((err) => console.error(err));

  return h(
    'aside',
    { class: 'sidebar' },
    h('h2', { class: 'sidebar-heading' }, 'Navigation'),
    h(
      'ul',
      { class: 'sidebar-links' },
      navLink('Accueil', '#/'),
      navLink('Pays', '#/countries'),
      navLink('Guerres', '#/wars'),
      navLink('Recherche', '#/search?q='),
    ),
    h('h2', { class: 'sidebar-heading' }, 'Cartes'),
    h('ul', { class: 'sidebar-links' }, navLink('Carte politique', '#/map')),
    h('h2', { class: 'sidebar-heading' }, 'Partie'),
    date,
  );
}
