import './style.css';
import { configureTables, setDataHint, warmUp, isEngineReady } from './core/db.js';
import { fetchLauncherStatus, isLauncher } from './core/launcher.js';
import { h, loading, errorBox, engineLoading } from './core/ui.js';
import { GAME_INFO, setAvailableGames, hasGame, availableGames } from './core/games.js';
import { gameBadges } from './core/badge.js';
import { LANGS, lang, setLang, makeT } from './core/i18n.js';
import { isDemo, showDemoIntro, maybeShowDemoIntro } from './core/demo.js';
import { releaseBadge } from './core/releases.js';

const t = makeT({
  fr: {
    launcherDataHint: 'Aucune donnée : ouvrez la page Paramètres pour extraire une partie.',
    pageNotFound: 'Page introuvable',
    searchLabel: 'Rechercher dans la Chronique',
    searchButton: 'Rechercher',
    tagline: 'L’encyclopédie de votre partie',
    demoTagline: 'Démo — l’encyclopédie d’une partie',
    home: 'Accueil',
    commonPages: 'Pages communes',
    wars: 'Guerres',
    search: 'Recherche',
    settings: 'Paramètres',
    aboutDemo: 'À propos de cette démo',
    installLink: 'Installer Chronique',
    languageSwitch: 'Langue',
  },
  en: {
    launcherDataHint: 'No data: open the Settings page to extract a campaign.',
    pageNotFound: 'Page not found',
    searchLabel: 'Search the Chronicle',
    searchButton: 'Search',
    tagline: 'The encyclopedia of your game',
    demoTagline: 'Demo — the encyclopedia of a campaign',
    home: 'Home',
    commonPages: 'Common pages',
    wars: 'Wars',
    search: 'Search',
    settings: 'Settings',
    aboutDemo: 'About this demo',
    installLink: 'Installing Chronique',
    languageSwitch: 'Language',
  },
});

// One module per game. Each exports TABLES and OPTIONAL_TABLES (plain names), resolveRoute, sidebarSections and FOOTER_TEXT.
// prefix is added to the DuckDB table names so both games can share one database (CK3 tables keep plain names).
// Each game's Parquet files live in data/<lang>/<key>/ (or the legacy data/<key>/) and its game.json says {"game": "<key>"}.
const GAMES = {
  ck3: { prefix: '', load: () => import('./ck3/app.js') },
  eu4: { prefix: 'eu4_', load: () => import('./eu4/app.js') },
};

// Both games: the pages that merge a CK3 realm/dynasty with an EU4 country/dynasty.
const BOTH_GAMES = ['ck3', 'eu4'];

// Loaded game modules, key -> module, for the games found at startup.
const modules = new Map();

// Launcher status payload when chronique.exe serves the site, else null. Read by the header.
let launcherStatus = null;

const LAUNCHER_DATA_HINT = t('launcherDataHint');

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

// Splits the current hash into decoded path segments and the raw query string.
function splitHash(hash) {
  const raw = hash.replace(/^#/, '');
  const qIndex = raw.indexOf('?');
  const path = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
  const search = qIndex >= 0 ? raw.slice(qIndex + 1) : '';
  const segs = path.split('/').filter(Boolean).map(safeDecode);
  return { segs, search };
}

// Reads the "game" field of a game.json file. Returns null when the file is missing or unreadable.
// In Vite dev mode a missing file answers with index.html (status 200), so a parse error means "no file".
async function readGameKey(url) {
  try {
    const response = await fetch(new URL(url, window.location.href).href);
    if (!response.ok) return null;
    const data = await response.json();
    return typeof data?.game === 'string' ? data.game : null;
  } catch {
    return null;
  }
}

// Finds the games whose data is available: Map key -> base path of its files.
// For each game key, the folders are probed in parallel: data/<current lang>/<key>/, data/<other lang>/<key>/,
// then the legacy data/<key>/. The first one in that priority order whose game.json says that key wins.
async function discoverGames() {
  const keys = Object.keys(GAMES);
  const other = LANGS.find((code) => code !== lang());
  const bases = await Promise.all(
    keys.map(async (key) => {
      const candidates = [`data/${lang()}/${key}/`, `data/${other}/${key}/`, `data/${key}/`];
      // All candidates are probed in parallel; the first one in priority order that matches wins.
      const answers = await Promise.all(candidates.map((base) => readGameKey(`${base}game.json`)));
      const i = answers.findIndex((answer) => answer === key);
      return i >= 0 ? candidates[i] : null;
    }),
  );
  const found = new Map();
  keys.forEach((key, i) => {
    if (bases[i] !== null) found.set(key, bases[i]);
  });
  if (found.size > 0) return found;
  // Served by the launcher without any game data: the Parameters page is the only one usable.
  if (isLauncher()) return found;

  // Legacy layout: data/game.json says eu4 for the old EU4 datasets; anything else (or no file) means CK3.
  const legacyGame = (await readGameKey('data/game.json')) === 'eu4' ? 'eu4' : 'ck3';
  return new Map([[legacyGame, 'data/']]);
}

// Loads every available game module and registers its tables with the database layer.
async function loadGames() {
  const found = await discoverGames();
  setAvailableGames([...found.keys()]);

  const keys = availableGames();
  const mods = await Promise.all(keys.map((key) => GAMES[key].load()));
  const entries = [];
  keys.forEach((key, i) => {
    const mod = mods[i];
    modules.set(key, mod);
    const base = found.get(key);
    for (const table of mod.TABLES) {
      entries.push({
        name: GAMES[key].prefix + table,
        url: `${base}${table}.parquet`,
        optional: mod.OPTIONAL_TABLES.has(table),
      });
    }
  });
  configureTables(entries);
}

// Maps the decoded hash segments and the raw query string to a route { load, params, games }, or null.
function dispatch(segs, search) {
  const [kind] = segs;
  const n = segs.length;
  const everyGame = availableGames();

  if (n === 0) {
    return { load: () => import('./core/home.js'), params: {}, games: everyGame };
  }
  if (kind === 'search' && n === 1) {
    const q = new URLSearchParams(search).get('q') ?? '';
    return { load: () => import('./core/search.js'), params: { q }, games: everyGame };
  }
  if (kind === 'guerres' && n === 1) {
    return { load: () => import('./core/views/wars.js'), params: { search }, games: everyGame };
  }
  if (kind === 'ck3' && segs[1] === 'guerre' && n === 3) {
    if (!hasGame('ck3')) return null;
    return { load: () => import('./core/views/ck3War.js'), params: { id: segs[2] }, games: ['ck3'] };
  }
  if (kind === 'installation' && n === 1) {
    return { load: () => import('./core/views/install.js'), params: {}, games: [] };
  }
  if (kind === 'parameters' && n === 1) {
    if (!isLauncher()) return null;
    return { load: () => import('./core/views/saves.js'), params: {}, games: [] };
  }
  if (kind === 'etats' && n === 1) {
    return { load: () => import('./core/views/commons.js'), params: {}, games: BOTH_GAMES };
  }
  if (kind === 'etat' && n === 2) {
    return { load: () => import('./core/views/state.js'), params: { id: segs[1] }, games: BOTH_GAMES };
  }
  if (kind === 'dynastie' && n === 2) {
    return { load: () => import('./core/views/mergedDynasty.js'), params: { id: segs[1] }, games: BOTH_GAMES };
  }
  if (kind === 'eu4') {
    if (!hasGame('eu4')) return null;
    const route = modules.get('eu4').resolveRoute(segs.slice(1), search);
    return route ? { ...route, games: route.games ?? ['eu4'] } : null;
  }
  if (!hasGame('ck3')) return null;
  const route = modules.get('ck3').resolveRoute(segs, search);
  return route ? { ...route, games: route.games ?? ['ck3'] } : null;
}

let navigationToken = 0;

async function renderRoute() {
  const token = ++navigationToken;
  const view = document.getElementById('view');
  window.scrollTo(0, 0);

  const { segs, search } = splitHash(window.location.hash);
  // The former launcher page address: old links and bookmarks move to the renamed page.
  if (segs[0] === 'sauvegardes' && segs.length === 1) {
    window.location.replace('#/parameters');
    return;
  }
  // Launcher without game data: every page but Parameters and Installation would fail, so go there instead.
  if (isLauncher() && availableGames().length === 0 && segs[0] !== 'parameters' && segs[0] !== 'installation') {
    window.location.hash = '#/parameters';
    return;
  }
  const route = dispatch(segs, search);
  if (!route) {
    view.replaceChildren(errorBox(new Error(t('pageNotFound'))));
    return;
  }

  view.replaceChildren(isEngineReady() ? loading() : engineLoading());
  try {
    const mod = await route.load();
    const root = h('div');
    await mod.render(root, route.params);
    if (token !== navigationToken) return; // a newer navigation started meanwhile

    // Medallion(s) of the game(s) feeding the page, at the right of its title. A view may override them.
    const games = root.dataset.games ? root.dataset.games.split(/\s+/).filter(Boolean) : route.games;
    const title = root.querySelector('.firstHeading');
    if (title) title.appendChild(gameBadges(games));
    if (title && isDemo()) title.appendChild(releaseBadge(segs));

    view.replaceChildren(root);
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
    placeholder: t('searchLabel'),
    'aria-label': t('searchLabel'),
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
    h('button', { type: 'submit' }, t('searchButton')),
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
          h('span', { class: 'brand-sub' }, isDemo() ? t('demoTagline') : t('tagline')),
        ),
      ),
      form,
      buildLangSwitch(),
      launcherStatus ? buildSettingsLink() : null,
    ),
  );
}

// Gear icon linking to the launcher's Settings page; only shown when the launcher serves the site.
// The SVG is parsed through a template so it gets the SVG namespace (h() would create HTML elements).
const GEAR_SVG =
  '<svg class="header-settings-icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
  'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
  '<circle cx="12" cy="12" r="3"/>' +
  '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 ' +
  '1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83 ' +
  'l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82 ' +
  'l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 ' +
  '1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>' +
  '</svg>';

function buildSettingsLink() {
  const label = t('settings');
  const template = document.createElement('template');
  template.innerHTML = GEAR_SVG;
  return h('a', { class: 'header-settings', href: '#/parameters', 'aria-label': label, title: label }, template.content.firstElementChild);
}

// Two buttons, FR and EN; the current language is highlighted, the other one switches the site.
function buildLangSwitch() {
  return h(
    'div',
    { class: 'lang-switch', role: 'group', 'aria-label': t('languageSwitch') },
    LANGS.map((code) => {
      const current = code === lang();
      return h(
        'button',
        {
          type: 'button',
          class: current ? 'lang-option lang-current' : 'lang-option',
          'aria-pressed': String(current),
          title: code === 'fr' ? 'Français' : 'English',
          onclick: () => {
            if (!current) setLang(code);
          },
        },
        code.toUpperCase(),
      );
    }),
  );
}

// Sidebar: the common section first, then one section per available game.
function buildSidebar() {
  const games = availableGames();
  const commonLinks = [];
  // Without game data only the launcher page is reachable.
  if (games.length > 0) {
    commonLinks.push(h('li', null, h('a', { href: '#/' }, t('home'))));
    if (games.length === BOTH_GAMES.length) {
      commonLinks.push(h('li', null, h('a', { href: '#/etats' }, t('commonPages'))));
    }
    commonLinks.push(h('li', null, h('a', { href: '#/guerres' }, t('wars'))));
    commonLinks.push(h('li', null, h('a', { href: '#/search?q=' }, t('search'))));
  }
  if (isLauncher()) {
    commonLinks.push(h('li', null, h('a', { href: '#/parameters' }, t('settings'))));
  }
  if (isDemo()) {
    // An anchor with href "#" so it keeps the link look; preventDefault stops the navigation.
    commonLinks.push(
      h(
        'li',
        null,
        h(
          'a',
          {
            href: '#',
            onclick: (event) => {
              event.preventDefault();
              showDemoIntro();
            },
          },
          t('aboutDemo'),
        ),
      ),
    );
    commonLinks.push(h('li', null, h('a', { href: '#/installation' }, t('installLink'))));
  }

  const children = [
    h('h2', { class: 'sidebar-heading' }, 'Chronique'),
    h('ul', { class: 'sidebar-links' }, commonLinks),
  ];
  for (const key of games) {
    children.push(
      h('h2', { class: 'sidebar-heading' }, gameBadges([key]), GAME_INFO[key].label),
      ...modules.get(key).sidebarSections(),
    );
  }
  return h('aside', { class: 'sidebar' }, children);
}

function buildLayout() {
  const app = document.getElementById('app');
  const main = h('main', { id: 'view', class: 'page' });
  const footer = h(
    'footer',
    { class: 'site-footer' },
    availableGames()
      .map((key) => modules.get(key).FOOTER_TEXT)
      .join(' ') || 'Chronique',
  );
  app.replaceChildren(
    buildHeader(),
    h('div', { class: 'page-layout' }, buildSidebar(), main),
    footer,
  );
}

async function start() {
  // Starts loading the DuckDB engine now, in parallel with game discovery.
  warmUp().catch(() => {}); // errors resurface on the first query
  // Before loadGames: game discovery and the sidebar depend on whether the launcher answered.
  launcherStatus = await fetchLauncherStatus();
  if (isLauncher()) setDataHint(LAUNCHER_DATA_HINT);
  try {
    await loadGames();
  } catch (err) {
    console.error(err);
    document.getElementById('app').replaceChildren(errorBox(err));
    return;
  }
  buildLayout();
  window.addEventListener('hashchange', renderRoute);
  renderRoute();
  if (isDemo()) maybeShowDemoIntro();
}

start();
