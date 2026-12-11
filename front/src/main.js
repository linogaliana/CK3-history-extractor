import './style.css';
import { configureTables } from './core/db.js';
import { h, loading, errorBox } from './core/ui.js';

// One module per game; each exports TABLES, OPTIONAL_TABLES, resolveRoute, buildSidebar and FOOTER_TEXT.
// Each game's Parquet files live in data/<key>/ and its game.json says {"game": "<key>"}.
const GAMES = {
  ck3: { label: 'Crusader Kings III', load: () => import('./ck3/app.js') },
  eu4: { label: 'Europa Universalis IV', load: () => import('./eu4/app.js') },
};

// localStorage key remembering the last game chosen in the selector.
const STORAGE_KEY = 'chronique-game';

// The game module in use, set at startup before any route is rendered.
let game = null;
// Key of the game in use, and the list of games found (key -> base path of its data).
let currentGame = null;
let availableGames = new Map();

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

// Finds the games whose folder data/<key>/ holds a matching game.json.
// Falls back to the legacy layout (tables directly in data/) when none is found.
async function discoverGames() {
  const keys = Object.keys(GAMES);
  const keyPerGame = await Promise.all(keys.map((key) => readGameKey(`data/${key}/game.json`)));
  const found = new Map();
  keys.forEach((key, i) => {
    if (keyPerGame[i] === key) found.set(key, `data/${key}/`);
  });
  if (found.size > 0) return found;

  // Legacy layout: data/game.json says eu4 for the old EU4 datasets; anything else (or no file) means CK3.
  const legacyGame = (await readGameKey('data/game.json')) === 'eu4' ? 'eu4' : 'ck3';
  return new Map([[legacyGame, 'data/']]);
}

// Chooses the game: ?game= in the page URL, then the last choice, then the first available game.
function chooseGame(games) {
  const fromUrl = new URLSearchParams(window.location.search).get('game');
  if (fromUrl && games.has(fromUrl)) return fromUrl;
  let stored = null;
  try {
    stored = localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage may be unavailable (privacy settings): fall through to the first game.
  }
  if (stored && games.has(stored)) return stored;
  return games.keys().next().value;
}

function rememberGame(key) {
  try {
    localStorage.setItem(STORAGE_KEY, key);
  } catch {
    // Not critical: the choice just will not persist.
  }
}

let navigationToken = 0;

async function renderRoute() {
  const token = ++navigationToken;
  const view = document.getElementById('view');
  window.scrollTo(0, 0);

  const { segs, search } = splitHash(window.location.hash);
  const route = game.resolveRoute(segs, search);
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

// Game selector, shown only when more than one game is available. Changing it reloads the page.
function buildGameSelect() {
  const select = h(
    'select',
    {
      class: 'game-select',
      'aria-label': 'Jeu',
      onchange: (event) => {
        const key = event.currentTarget.value;
        window.location.assign(`${window.location.pathname}?game=${encodeURIComponent(key)}#/`);
      },
    },
    ...[...availableGames.keys()].map((key) =>
      h('option', { value: key, selected: key === currentGame }, GAMES[key].label),
    ),
  );
  return select;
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

  const selector = availableGames.size > 1 ? [buildGameSelect()] : [];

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
      ...selector,
      form,
    ),
  );
}

function buildLayout() {
  const app = document.getElementById('app');
  const main = h('main', { id: 'view', class: 'page' });
  const footer = h('footer', { class: 'site-footer' }, game.FOOTER_TEXT);
  app.replaceChildren(
    buildHeader(),
    h('div', { class: 'page-layout' }, game.buildSidebar(), main),
    footer,
  );
}

async function start() {
  availableGames = await discoverGames();
  currentGame = chooseGame(availableGames);
  rememberGame(currentGame);
  try {
    const gameModule = await GAMES[currentGame].load();
    configureTables(gameModule.TABLES, gameModule.OPTIONAL_TABLES, availableGames.get(currentGame));
    game = gameModule;
  } catch (err) {
    console.error(err);
    document.getElementById('app').replaceChildren(errorBox(err));
    return;
  }
  buildLayout();
  window.addEventListener('hashchange', renderRoute);
  renderRoute();
}

start();
