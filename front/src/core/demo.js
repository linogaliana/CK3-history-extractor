// Demo mode: a presentation dialog for the public demo build (VITE_DEMO=1 at build time).
// When the flag is off, nothing in this module is shown.

import './demo.css';
import { h } from './ui.js';
import { makeT, lang } from './i18n.js';
import { gameBadges } from './badge.js';

const t = makeT({
  fr: {
    title: 'Bienvenue dans la démo de Chronique',
    brand: 'Chronique',
    p1a: ' transforme vos parties de ',
    p1b: ' et d’',
    p1c: ' en une encyclopédie à la manière de Wikipédia. Les données du jeu y deviennent une histoire alternative.',
    p2a:
      'Ce site est une démo construite à partir de deux parties d’exemple, l’une sur CK3, l’autre sur EU4. ' +
      'Pour écrire l’histoire de vos propres parties, lancez l’exécutable Chronique sur votre ordinateur et choisissez vos sauvegardes. La page ',
    installLink: 'Installer Chronique',
    p2b: ' explique comment faire.',
    p3:
      'Des biographies personnalisées, fondées sur les faits du jeu, peuvent être rédigées avec l’aide d’une IA ' +
      'si vous disposez d’un compte auprès d’un fournisseur courant.',
    exIntro: ' Pour un exemple, consultez ',
    exSep: ' ou ',
    download: 'Télécharger Chronique',
    source: 'Code source',
    explore: 'Explorer la chronique',
    close: 'Fermer',
  },
  en: {
    title: 'Welcome to the Chronique demo',
    brand: 'Chronique',
    p1a: ' turns your ',
    p1b: ' and ',
    p1c: ' campaigns into a Wikipedia-style encyclopedia. The game data becomes an alternate history.',
    p2a:
      'This site is a demo built from two sample campaigns, one in CK3 and one in EU4. ' +
      'To write the history of your own campaigns, run the Chronique executable on your computer and pick your saves. The ',
    installLink: 'Installing Chronique',
    p2b: ' page explains how.',
    p3:
      'Personalised biographies, based on facts from the game, can be written with the help of an AI ' +
      'if you have an account with a mainstream provider.',
    exIntro: ' For an example, see ',
    exSep: ' or ',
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

// Pages of the demo data that have a biography, linked from the third paragraph of the dialog.
// The maintainer fills this list with the demo characters that have one. Each entry:
// { href: '#/character/123', label: { fr: 'la biographie de X', en: 'the biography of X' } }.
const BIO_EXAMPLES = [
  { href: '#/character/33764276', label: { fr: 'la biographie de Cerdic', en: 'the biography of Cerdic' } },
  { href: '#/character/17097103', label: { fr: 'celle de l’impératrice Gunhilda', en: 'that of Empress Gunhilda' } },
];

// True when the site was built with VITE_DEMO=1.
export function isDemo() {
  return import.meta.env?.VITE_DEMO === '1';
}

// The three paragraphs of the dialog. Links close the dialog, then the hash navigation runs.
function introParagraphs(close) {
  const game = (key, name) => [gameBadges([key]), h('span', { class: `demo-game demo-game-${key}` }, name)];
  const installLink = h('a', { href: '#/installation', onclick: () => close() }, t('installLink'));

  const p1 = h(
    'p',
    null,
    h('strong', { class: 'demo-brand' }, t('brand')),
    t('p1a'),
    game('ck3', 'Crusader Kings III'),
    t('p1b'),
    game('eu4', 'Europa Universalis IV'),
    t('p1c'),
  );
  const p2 = h('p', null, t('p2a'), installLink, t('p2b'));

  const p3Children = [t('p3')];
  if (BIO_EXAMPLES.length > 0) {
    p3Children.push(t('exIntro'));
    BIO_EXAMPLES.forEach((example, index) => {
      if (index > 0) p3Children.push(t('exSep'));
      const label = example.label[lang()] ?? example.label.fr;
      p3Children.push(h('a', { href: example.href, onclick: () => close() }, label));
    });
    p3Children.push('.');
  }
  return [p1, p2, h('p', null, p3Children)];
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
    introParagraphs(close),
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
