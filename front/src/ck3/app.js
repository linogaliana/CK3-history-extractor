// Crusader Kings III configuration: tables, routes, sidebar and footer.
// main.js loads this module for data/ck3/ (or a legacy data/ folder whose game.json is absent or says "ck3").
import { query } from '../core/db.js';
import { h, ckDate, setLinkDecorator } from '../core/ui.js';
import { makeT } from '../core/i18n.js';
import { coaIcon } from './coa.js';

const t = makeT({
  fr: {
    'footer': 'Cette page a été générée à partir d’une sauvegarde de Crusader Kings III. Le contenu est disponible selon les caprices de vos ancêtres.',
    'sidebar.lineage': 'Lignée des souverains',
    'sidebar.tree': 'Arbre de la dynastie',
    'sidebar.chronicle': 'Chronique',
    'sidebar.wars': 'Guerres',
    'sidebar.accolades': 'Distinctions',
    'sidebar.epidemics': 'Épidémies',
    'sidebar.maps': 'Cartes',
    'sidebar.mapPolitical': 'Carte politique',
    'sidebar.mapCultural': 'Carte culturelle',
    'sidebar.mapReligious': 'Carte religieuse',
    'sidebar.mapEvolution': 'Évolution de la carte',
    'sidebar.mapDynasty': 'Terres de la dynastie',
    'sidebar.session': ({ date }) => `Partie au ${date}`,
  },
  en: {
    'footer': 'This page was generated from a Crusader Kings III save game. The content is available at the whim of your ancestors.',
    'sidebar.lineage': 'Lineage of rulers',
    'sidebar.tree': 'Dynasty tree',
    'sidebar.chronicle': 'Chronicle',
    'sidebar.wars': 'Wars',
    'sidebar.accolades': 'Accolades',
    'sidebar.epidemics': 'Epidemics',
    'sidebar.maps': 'Maps',
    'sidebar.mapPolitical': 'Political map',
    'sidebar.mapCultural': 'Cultural map',
    'sidebar.mapReligious': 'Religious map',
    'sidebar.mapEvolution': 'Map evolution',
    'sidebar.mapDynasty': 'Dynasty lands',
    'sidebar.session': ({ date }) => `Game as of ${date}`,
  },
});

// Small coats of arms next to CK3 names (core/ui.js link() and the search and wars pages call the decorator).
setLinkDecorator((kind, id) => coaIcon(kind, id));

// Tables read by the site (views registered in db.js setup()).
export const TABLES = [
  'characters',
  'titles',
  'dynasties',
  'houses',
  'faiths',
  'cultures',
  'memories',
  'artifacts',
  'traits',
  'meta',
  'players',
  'lineage',
  'coats_of_arms',
  'colors',
  'provinces',
  'active_wars',
  'active_war_participants',
  'active_war_battles',
  'accolades',
  'accolade_holders',
  'epidemics',
  'epidemic_provinces',
];

// Tables that may be missing (extractor run without coats of arms, map data or wars in progress): only their features are lost.
export const OPTIONAL_TABLES = new Set([
  'coats_of_arms',
  'colors',
  'provinces',
  'active_wars',
  'active_war_participants',
  'active_war_battles',
  // Knightly accolades and epidemics: extractions older than these tables do not have them.
  'accolades',
  'accolade_holders',
  'epidemics',
  'epidemic_provinces',
]);

export const FOOTER_TEXT = t('footer');

// Map route keys (#/map/<key>) and the map mode each one shows.
const MAP_PAGES = {
  duches: 'duches',
  royaumes: 'royaumes',
  empires: 'empires',
  cultures: 'cultures',
  religions: 'fois',
  evolution: 'evolution',
  dynastie: 'dynastie',
};

// Maps decoded hash segments to a view module and its params, or null for unknown routes.
// The empty list is not a CK3 page: the shared home page (core/home.js) owns it.
export function resolveRoute(segs) {
  const [kind, id] = segs;

  if (kind === 'lineage' && segs.length === 1) {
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
  if (kind === 'dynasty' && segs.length === 3 && segs[2] === 'tree') {
    return { load: () => import('./views/dynastyTree.js'), params: { id } };
  }
  if (kind === 'house' && segs.length === 2) {
    return { load: () => import('./views/house.js'), params: { id } };
  }
  if (kind === 'map' && segs.length === 1) {
    return { load: () => import('./views/map.js'), params: { mode: 'politique' } };
  }
  // Map pages: route key to map mode (religions is the 'fois' mode).
  if (kind === 'map' && segs.length === 2 && Object.prototype.hasOwnProperty.call(MAP_PAGES, id)) {
    return { load: () => import('./views/map.js'), params: { mode: MAP_PAGES[id] } };
  }
  if (kind === 'chronicle' && segs.length === 1) {
    return { load: () => import('./views/chronicle.js'), params: {} };
  }
  if (kind === 'accolades' && segs.length === 1) {
    return { load: () => import('./views/accolades.js'), params: {} };
  }
  if (kind === 'accolade' && segs.length === 2) {
    return { load: () => import('./views/accolade.js'), params: { id } };
  }
  if (kind === 'epidemics' && segs.length === 1) {
    return { load: () => import('./views/epidemics.js'), params: {} };
  }
  if (kind === 'epidemic' && segs.length === 2) {
    return { load: () => import('./views/epidemic.js'), params: { id } };
  }
  return null;
}

// Sidebar nodes for the CK3 part of the shared sidebar (main.js adds the game heading).
export function sidebarSections() {
  const date = h('div', { class: 'sidebar-date' }, '…');

  // Loaded lazily: the page must not wait for DuckDB to be ready.
  query('SELECT "current_date" AS date FROM meta LIMIT 1')
    .then((rows) => {
      if (rows.length > 0 && rows[0].date) {
        date.textContent = t('sidebar.session', { date: ckDate(rows[0].date) });
      }
    })
    .catch((err) => console.error(err));

  // Dynasty of the first player's last ruler; the link stays hidden when it cannot be found.
  const treeItem = h('li', { hidden: true }, h('a', { href: '#/dynasty' }, t('sidebar.tree')));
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

  return [
    h(
      'ul',
      { class: 'sidebar-links' },
      h('li', null, h('a', { href: '#/lineage' }, t('sidebar.lineage'))),
      treeItem,
      h('li', null, h('a', { href: '#/chronicle' }, t('sidebar.chronicle'))),
      h('li', null, h('a', { href: '#/guerres?jeu=ck3' }, t('sidebar.wars'))),
      h('li', null, h('a', { href: '#/accolades' }, t('sidebar.accolades'))),
      h('li', null, h('a', { href: '#/epidemics' }, t('sidebar.epidemics'))),
    ),
    h('h2', { class: 'sidebar-heading' }, t('sidebar.maps')),
    h(
      'ul',
      { class: 'sidebar-links' },
      h('li', null, h('a', { href: '#/map' }, t('sidebar.mapPolitical'))),
      h('li', null, h('a', { href: '#/map/cultures' }, t('sidebar.mapCultural'))),
      h('li', null, h('a', { href: '#/map/religions' }, t('sidebar.mapReligious'))),
      h('li', null, h('a', { href: '#/map/evolution' }, t('sidebar.mapEvolution'))),
      h('li', null, h('a', { href: '#/map/dynastie' }, t('sidebar.mapDynasty'))),
    ),
    date,
  ];
}
