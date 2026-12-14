// Release badge for the public demo: the release in which each page first appeared, next to its title.

import './releases.css';
import releasesYaml from '../../releases.yaml?raw';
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

// Remove a trailing comment: a '#' outside quotes starts it.
function stripComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '#') {
      return line.slice(0, i);
    }
  }
  return line;
}

// Parses front/releases.yaml (subset: version lines at column 0, '  - key' items) into a Map from page key to the
// first release containing the page. Malformed lines are ignored with a warning. When a key is listed twice, the
// first (oldest) version wins.
export function parseReleases(text) {
  const releases = new Map();
  let version = null;
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = stripComment(raw).trimEnd();
    if (line.trim() === '') return;
    const where = `releases.yaml line ${index + 1}`;
    if (/^\S/.test(line)) {
      const match = /^(\S+):$/.exec(line);
      if (match) {
        version = match[1];
      } else {
        version = null;
        console.warn(`${where}: malformed version line, ignored: ${line}`);
      }
      return;
    }
    const item = /^ {2}- (.*)$/.exec(line);
    if (!item) {
      console.warn(`${where}: malformed line, ignored: ${line}`);
      return;
    }
    if (version === null) {
      console.warn(`${where}: page key outside of a version, ignored: ${line}`);
      return;
    }
    const value = item[1].trim();
    const quoted = /^(['"])(.*)\1$/.exec(value);
    const key = quoted ? quoted[2] : value;
    if (!releases.has(key)) releases.set(key, version);
  });
  return releases;
}

const pageReleases = parseReleases(releasesYaml);

// Page key of decoded hash segments, as used as keys in releases.yaml.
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
  const version = pageReleases.get(pageKey(segs));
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
