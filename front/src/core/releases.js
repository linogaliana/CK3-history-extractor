// Release badge for the public demo: the release in which each page first appeared, next to its title.

import './releases.css';
import { h } from './ui.js';
import { makeT } from './i18n.js';

const t = makeT({
  fr: {
    devLabel: 'En développement',
    added: 'Page apparue dans la version {version}',
    dev: 'Page pas encore publiée dans une version',
  },
  en: {
    devLabel: 'In development',
    added: 'Page added in release {version}',
    dev: 'Page not yet in a release',
  },
});

const RELEASES_URL = 'https://github.com/linogaliana/CK3-history-extractor/releases/tag/';

// A page missing from the table is shown as "in development"; when a release is minted, add the keys of the new pages with that version (see docs/developers.md). The new pages accolades, accolade, epidemics, epidemic, eu4/saint-empire are deliberately absent.
const PAGE_RELEASES = {
  '': 'v0.0.1',
  search: 'v0.0.1',
  guerres: 'v0.1.0',
  'ck3/guerre': 'v0.1.0',
  installation: 'v0.1.4',
  parameters: 'v0.1.1',
  etats: 'v0.1.0',
  etat: 'v0.1.0',
  dynastie: 'v0.1.0',
  lineage: 'v0.0.1',
  character: 'v0.0.1',
  title: 'v0.0.1',
  dynasty: 'v0.0.1',
  'dynasty/tree': 'v0.0.1',
  house: 'v0.0.1',
  map: 'v0.0.1',
  chronicle: 'v0.0.1',
  'eu4/': 'v0.1.0',
  'eu4/countries': 'v0.1.0',
  'eu4/country': 'v0.1.0',
  'eu4/province': 'v0.1.0',
  'eu4/wars': 'v0.1.0',
  'eu4/war': 'v0.1.0',
  'eu4/map': 'v0.1.0',
  'eu4/diplomatie': 'v0.1.0',
  'eu4/classements': 'v0.1.0',
  'eu4/chronique': 'v0.1.1',
  'eu4/ruler': 'v0.1.4',
};

// Page key of decoded hash segments, as used in PAGE_RELEASES.
export function pageKey(segs) {
  if (segs.length === 0) return '';
  const [kind, ...rest] = segs;
  if (kind === 'eu4') return 'eu4/' + (rest[0] ?? '');
  if (kind === 'ck3' && segs[1] === 'guerre' && segs.length === 3) return 'ck3/guerre';
  if (kind === 'dynasty' && segs.length === 3 && segs[2] === 'tree') return 'dynasty/tree';
  return segs[0];
}

// Badge for the page of these segments: the release that added it (a link to its GitHub page), or "in development".
export function releaseBadge(segs) {
  const version = PAGE_RELEASES[pageKey(segs)];
  if (!version) {
    return h(
      'span',
      { class: 'release-badge release-badge-dev', title: t('dev') },
      t('devLabel'),
    );
  }
  return h(
    'a',
    {
      class: 'release-badge',
      href: RELEASES_URL + version,
      target: '_blank',
      rel: 'noopener',
      title: t('added', { version }),
    },
    version,
  );
}
