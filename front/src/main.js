import './style.css';
import { configureTables } from './core/db.js';
import { h, loading, errorBox } from './core/ui.js';

// One module per game; each exports TABLES, OPTIONAL_TABLES, resolveRoute, buildSidebar and FOOTER_TEXT.
const GAMES = {
  ck3: () => import('./ck3/app.js'),
  eu4: () => import('./eu4/app.js'),
};

// The game module in use, set at startup before any route is rendered.
let game = null;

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

// Detects the dataset's game from data/game.json. Missing or unreadable file means CK3 (older datasets have none).
async function detectGame() {
  try {
    const response = await fetch(new URL('data/game.json', window.location.href).href);
    if (!response.ok) return 'ck3';
    const data = await response.json();
    return data?.game === 'eu4' ? 'eu4' : 'ck3';
  } catch {
    return 'ck3';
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
  const gameName = await detectGame();
  try {
    const gameModule = await GAMES[gameName]();
    configureTables(gameModule.TABLES, gameModule.OPTIONAL_TABLES);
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
