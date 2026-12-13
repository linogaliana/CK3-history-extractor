// Demo mode: a presentation dialog for the public demo build (VITE_DEMO=1 at build time).
// When the flag is off, nothing in this module is shown.

import './demo.css';
import { h } from './ui.js';
import { makeT } from './i18n.js';

const t = makeT({
  fr: {
    title: 'Bienvenue dans la démo de Chronique',
    intro1:
      'Chronique transforme vos parties de Crusader Kings III et d’Europa Universalis IV en une petite encyclopédie : souverains, personnages, dynasties, titres, guerres et cartes, tous reliés entre eux. Avec les deux jeux, les dynasties se suivent de CK3 vers EU4.',
    intro2:
      'Ce site est une démo construite à partir d’une partie d’exemple de CK3 et d’une partie d’exemple d’EU4. Tout est consultable, en lecture seule. Sur votre ordinateur, le lanceur Chronique extrait vos propres sauvegardes depuis sa page Paramètres. Les biographies IA fonctionnent si vous saisissez votre propre clé d’API, qui reste dans votre navigateur.',
    download: 'Télécharger Chronique',
    source: 'Code source',
    explore: 'Explorer la chronique',
    close: 'Fermer',
  },
  en: {
    title: 'Welcome to the Chronique demo',
    intro1:
      'Chronique turns your Crusader Kings III and Europa Universalis IV campaigns into a small wiki: rulers, characters, dynasties, titles, wars and maps, all linked together. With both games, dynasties can be followed from CK3 into EU4.',
    intro2:
      'This site is a demo built from one sample CK3 campaign and one sample EU4 campaign. Everything can be browsed; it is read-only. On your own computer, the Chronique launcher extracts your own saves from its Settings page. AI biographies work if you enter your own API key, which stays in your browser.',
    download: 'Download Chronique',
    source: 'Source code',
    explore: 'Explore the chronicle',
    close: 'Close',
  },
});

const SEEN_KEY = 'chronique.demoIntroSeen';
const TITLE_ID = 'demo-intro-title';
const RELEASES_URL = 'https://github.com/linogaliana/CK3-history-extractor/releases/latest';
const REPO_URL = 'https://github.com/linogaliana/CK3-history-extractor';

// True when the site was built with VITE_DEMO=1.
export function isDemo() {
  return import.meta.env?.VITE_DEMO === '1';
}

// The open dialog overlay, or null. Only one dialog exists at a time.
let openOverlay = null;

// Opens the presentation dialog. A second call while it is open does nothing.
export function showDemoIntro() {
  if (openOverlay) return;
  const previous = document.activeElement;

  const primary = h(
    'button',
    { type: 'button', class: 'demo-btn demo-btn-primary', onclick: () => close() },
    t('explore'),
  );
  const closeBtn = h(
    'button',
    { type: 'button', class: 'demo-close', 'aria-label': t('close'), title: t('close'), onclick: () => close() },
    '×',
  );
  const panel = h(
    'div',
    { class: 'demo-panel', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': TITLE_ID },
    h('div', { class: 'demo-head' }, closeBtn),
    h('h2', { id: TITLE_ID, class: 'demo-title' }, t('title')),
    h('p', null, t('intro1')),
    h('p', null, t('intro2')),
    h(
      'p',
      { class: 'demo-links' },
      h('a', { href: RELEASES_URL, target: '_blank', rel: 'noopener' }, t('download')),
      ' · ',
      h('a', { href: REPO_URL, target: '_blank', rel: 'noopener' }, t('source')),
    ),
    h('div', { class: 'demo-actions' }, primary),
  );
  const overlay = h('div', { class: 'demo-overlay' }, panel);

  function onKey(event) {
    if (event.key === 'Escape') close();
  }

  function close() {
    document.removeEventListener('keydown', onKey);
    overlay.remove();
    openOverlay = null;
    markSeen();
    if (previous && typeof previous.focus === 'function') previous.focus();
  }

  overlay.addEventListener('click', (event) => {
    // Only a click on the backdrop itself, not on the panel.
    if (event.target === overlay) close();
  });
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
  openOverlay = overlay;
  primary.focus();
}

// Shows the dialog on the first visit only. Without usable storage it shows every time.
export function maybeShowDemoIntro() {
  if (!isDemo()) return;
  if (!hasSeen()) showDemoIntro();
}

function hasSeen() {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    // Storage unavailable: treat the dialog as never seen.
    return false;
  }
}

function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    // Storage unavailable: the dialog will show again on the next visit.
  }
}
