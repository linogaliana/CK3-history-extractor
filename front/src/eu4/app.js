// EU4 shell contract: tables to load, footer text, route table and sidebar.
// Table names are unprefixed here; main.js adds the eu4_ prefix when it registers them.
import { query } from '../core/db.js';
import { h, ckDate } from '../core/ui.js';
import { makeT } from '../core/i18n.js';

const t = makeT({
  fr: {
    footer: 'Cette page a été générée à partir d’une sauvegarde d’Europa Universalis IV.',
    gameDate: 'Partie au {date}',
    portal: 'Portail EU4',
    chronicle: 'Chronique',
    countries: 'Pays',
    wars: 'Guerres',
    diplomacy: 'Diplomatie',
    holyRoman: 'Saint-Empire',
    rankings: 'Classements',
    politicalMap: 'Carte politique',
    diplomaticMap: 'Carte diplomatique',
  },
  en: {
    footer: 'This page was generated from a save file of Europa Universalis IV.',
    gameDate: 'Game date: {date}',
    portal: 'EU4 portal',
    chronicle: 'Chronique',
    countries: 'Countries',
    wars: 'Wars',
    diplomacy: 'Diplomacy',
    holyRoman: 'Holy Roman Empire',
    rankings: 'Rankings',
    politicalMap: 'Political map',
    diplomaticMap: 'Diplomatic map',
  },
});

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
  'war_peace_terms',
  'hre',
  'hre_emperors',
  'great_powers',
  'province_history',
  'advisors',
];

export const OPTIONAL_TABLES = new Set([
  'diplomacy',
  'country_relations',
  'country_economy',
  'ledger',
  'war_peace_terms',
  'hre',
  'hre_emperors',
  'great_powers',
  'province_history',
  'advisors',
]);

export const FOOTER_TEXT = t('footer');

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
  if (kind === 'ruler' && n === 2) {
    return { load: () => import('./views/ruler.js'), params: { id } };
  }
  if (kind === 'map' && n === 1) {
    return { load: () => import('./views/map.js'), params: { search } };
  }
  if (kind === 'diplomatie' && n === 1) {
    return { load: () => import('./views/diplomacy.js'), params: { search } };
  }
  if (kind === 'saint-empire' && n === 1) {
    return { load: () => import('./views/hre.js'), params: {} };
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
        date.textContent = t('gameDate', { date: ckDate(rows[0].game_date) });
      }
    })
    .catch((err) => console.error(err));

  return [
    h(
      'ul',
      { class: 'sidebar-links' },
      navLink(t('portal'), '#/eu4'),
      navLink(t('chronicle'), '#/eu4/chronique'),
      navLink(t('countries'), '#/eu4/countries'),
      navLink(t('wars'), '#/guerres?jeu=eu4'),
      navLink(t('diplomacy'), '#/eu4/diplomatie'),
      navLink(t('holyRoman'), '#/eu4/saint-empire'),
      navLink(t('rankings'), '#/eu4/classements'),
      navLink(t('politicalMap'), '#/eu4/map'),
      navLink(t('diplomaticMap'), '#/eu4/map?mode=diplomatie'),
    ),
    date,
  ];
}
