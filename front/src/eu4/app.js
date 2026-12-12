// EU4 shell contract: tables to load, footer text, route table and sidebar.
// Table names are unprefixed here; main.js adds the eu4_ prefix when it registers them.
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
  // Added later to the extractor: optional so that older extractions still load.
  'diplomacy',
  'country_relations',
  'country_economy',
  'ledger',
];

export const OPTIONAL_TABLES = new Set(['diplomacy', 'country_relations', 'country_economy', 'ledger']);

export const FOOTER_TEXT = 'Cette page a été générée à partir d’une sauvegarde d’Europa Universalis IV.';

// Maps path segments after 'eu4' (already decoded) to a view module and its params, or null.
// The empty list is the EU4 portal.
export function resolveRoute(segs, search = '') {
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
    // The common wars page, filtered on EU4 (it lists both games' wars).
    return { load: () => import('../core/views/wars.js'), params: { search: 'jeu=eu4' }, games: ['ck3', 'eu4'] };
  }
  if (kind === 'war' && n === 2) {
    return { load: () => import('./views/war.js'), params: { id } };
  }
  if (kind === 'map' && n === 1) {
    return { load: () => import('./views/map.js'), params: { search } };
  }
  if (kind === 'diplomatie' && n === 1) {
    return { load: () => import('./views/diplomacy.js'), params: { search } };
  }
  if (kind === 'classements' && n === 1) {
    return { load: () => import('./views/rankings.js'), params: {} };
  }
  if (kind === 'chronique' && n === 1) {
    return { load: () => import('./views/chronicle.js'), params: {} };
  }
  return null;
}

function navLink(label, href) {
  return h('li', null, h('a', { href }, label));
}

// Sidebar nodes for the EU4 part of the shared sidebar (main.js adds the game heading).
// The game date is loaded lazily so the page does not wait for DuckDB.
export function sidebarSections() {
  const date = h('div', { class: 'sidebar-date' }, '…');

  query('SELECT "date" AS game_date FROM eu4_meta LIMIT 1')
    .then((rows) => {
      if (rows.length > 0 && rows[0].game_date) {
        date.textContent = `Partie au ${ckDate(rows[0].game_date)}`;
      }
    })
    .catch((err) => console.error(err));

  return [
    h(
      'ul',
      { class: 'sidebar-links' },
      navLink('Portail EU4', '#/eu4'),
      navLink('Chronique', '#/eu4/chronique'),
      navLink('Pays', '#/eu4/countries'),
      navLink('Guerres', '#/guerres?jeu=eu4'),
      navLink('Diplomatie', '#/eu4/diplomatie'),
      navLink('Classements', '#/eu4/classements'),
      navLink('Carte politique', '#/eu4/map'),
      navLink('Carte diplomatique', '#/eu4/map?mode=diplomatie'),
    ),
    date,
  ];
}
