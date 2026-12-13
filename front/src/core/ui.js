import { lang, makeT } from './i18n.js';

const t = makeT({
  fr: {
    contents: 'Sommaire',
    tagline: 'Un article de la Chronique.',
    loading: 'Chargement…',
    engineLoading: 'Chargement du moteur de données…',
    engineLoadingHint: 'Le premier affichage prend quelques secondes ; les suivants sont immédiats.',
  },
  en: {
    contents: 'Contents',
    tagline: 'An article from the Chronicle.',
    loading: 'Loading…',
    engineLoading: 'Loading the data engine…',
    engineLoadingHint: 'The first display takes a few seconds; the next ones are instant.',
  },
});

// Month names per language, for ckDate.
const MONTHS = {
  fr: [
    'janvier',
    'février',
    'mars',
    'avril',
    'mai',
    'juin',
    'juillet',
    'août',
    'septembre',
    'octobre',
    'novembre',
    'décembre',
  ],
  en: [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ],
};

const DATE_RE = /^(-?\d+)\.(\d+)\.(\d+)$/;

function appendChildren(parent, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) {
      appendChildren(parent, child);
    } else if (child instanceof Node) {
      parent.appendChild(child);
    } else {
      parent.appendChild(document.createTextNode(String(child)));
    }
  }
}

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (key.startsWith('on') && typeof value === 'function') {
        el.addEventListener(key.slice(2), value);
      } else if (key === 'class') {
        el.className = value;
      } else if (key === 'style') {
        el.setAttribute('style', value);
      } else {
        el.setAttribute(key, value === true ? '' : String(value));
      }
    }
  }
  appendChildren(el, children);
  return el;
}

const KIND_PATH = { character: 'character', title: 'title', dynasty: 'dynasty', house: 'house' };

// Kinds that may get an icon (the CK3 coats of arms) from the decorator below.
const DECORATED_KINDS = new Set(['character', 'title', 'dynasty', 'house']);

// Optional icon source, registered by the game module that owns the kind (ck3/app.js), so core never imports it.
// fn(kind, id) returns a node to show before the link, or null.
let linkDecorator = null;

export function setLinkDecorator(fn) {
  linkDecorator = typeof fn === 'function' ? fn : null;
}

// Icon node for (kind, id) from the registered decorator, or null when there is none.
export function linkDecoration(kind, id) {
  if (!linkDecorator || !DECORATED_KINDS.has(kind)) return null;
  if (id === null || id === undefined || id === '') return null;
  return linkDecorator(kind, id) ?? null;
}

// Link without any icon.
export function plainLink(kind, ref) {
  if (!ref || ref.id === null || ref.id === undefined) {
    return h('span', { class: 'muted' }, '—');
  }
  const name = ref.name || String(ref.id);
  if (kind === 'faith' || kind === 'culture') {
    return h('span', null, name);
  }
  const path = KIND_PATH[kind] ?? kind;
  return h('a', { class: `ref ref-${kind}`, href: `#/${path}/${ref.id}` }, name);
}

// Link with its icon, when the kind has one: icon then link, in an inline-flex span.
export function link(kind, ref) {
  const anchor = plainLink(kind, ref);
  if (!ref || ref.id === null || ref.id === undefined || !DECORATED_KINDS.has(kind)) return anchor;
  const icon = linkDecoration(kind, ref.id);
  return icon ? h('span', { class: 'ref-with-coa' }, icon, anchor) : anchor;
}

export function ckDate(s) {
  if (s === null || s === undefined) return '—';
  const m = DATE_RE.exec(String(s).trim());
  if (!m) return '—';
  const [, y, mo, d] = m;
  const month = Number(mo);
  if (month < 1 || month > 12) return '—';
  return `${Number(d)} ${MONTHS[lang()][month - 1]} ${Number(y)}`;
}

export function ckYear(s) {
  if (s === null || s === undefined) return null;
  const m = DATE_RE.exec(String(s).trim());
  return m ? Number(m[1]) : null;
}

export function parseJson(s) {
  if (s === null || s === undefined) return null;
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

// Kept for compatibility: a card is now a plain section.
export function card(title, ...children) {
  return section(title, ...children);
}

export function stat(label, value) {
  return h(
    'span',
    { class: 'stat' },
    h('span', { class: 'stat-label' }, label),
    ' : ',
    h('span', { class: 'stat-value' }, value),
  );
}

export function chips(items) {
  const list = (items ?? []).filter((item) => item !== null && item !== undefined && item !== '');
  if (list.length === 0) return h('span', { class: 'muted' }, '—');
  const children = [];
  list.forEach((item, i) => {
    if (i > 0) children.push(' · ');
    children.push(h('span', null, item));
  });
  return h('span', { class: 'inline-list' }, children);
}

export function section(title, ...children) {
  return h(
    'section',
    { class: 'wiki-section' },
    title === null || title === undefined ? null : h('h2', null, title),
    children,
  );
}

export function subsection(title, ...children) {
  return h(
    'div',
    { class: 'wiki-subsection' },
    title === null || title === undefined ? null : h('h3', null, title),
    children,
  );
}

function isEmptyValue(value) {
  return (
    value === null ||
    value === undefined ||
    value === '' ||
    value === false ||
    (Array.isArray(value) && value.length === 0)
  );
}

export function infobox(title, rows, opts) {
  const o = opts ?? {};
  const trs = [
    h('tr', null, h('th', { colspan: 2, class: 'infobox-title' }, title)),
  ];
  if (o.subtitle) {
    trs.push(h('tr', null, h('td', { colspan: 2, class: 'infobox-subtitle' }, o.subtitle)));
  }
  if (o.image) {
    trs.push(h('tr', null, h('td', { colspan: 2, class: 'infobox-image' }, o.image)));
  }

  // Group rows under their header; a header without data rows is dropped.
  const groups = [{ header: null, rows: [] }];
  for (const item of rows ?? []) {
    if (item === null || item === undefined) continue;
    if (!Array.isArray(item) && typeof item === 'object' && 'header' in item) {
      groups.push({ header: item.header, rows: [] });
      continue;
    }
    if (!Array.isArray(item)) continue;
    const [label, value] = item;
    if (isEmptyValue(value)) continue;
    groups[groups.length - 1].rows.push(
      h('tr', null, h('th', { scope: 'row' }, label), h('td', null, value)),
    );
  }
  for (const group of groups) {
    if (group.header !== null) {
      if (group.rows.length === 0) continue;
      trs.push(h('tr', null, h('th', { colspan: 2, class: 'infobox-header' }, group.header)));
    }
    trs.push(...group.rows);
  }
  if (o.map) {
    trs.push(h('tr', null, h('td', { colspan: 2, class: 'infobox-map' }, o.map)));
  }

  return h(
    'table',
    { class: 'infobox' },
    o.caption ? h('caption', null, o.caption) : null,
    h('tbody', null, trs),
  );
}

export function wikitable(headers, rows, opts) {
  const o = opts ?? {};
  const className = o.className ? `wikitable ${o.className}` : 'wikitable';
  return h(
    'table',
    { class: className },
    o.caption ? h('caption', null, o.caption) : null,
    h(
      'thead',
      null,
      h(
        'tr',
        null,
        (headers ?? []).map((head) => h('th', { scope: 'col' }, head)),
      ),
    ),
    h(
      'tbody',
      null,
      (rows ?? []).map((row) => h('tr', null, row.map((cell) => h('td', null, cell)))),
    ),
  );
}

export function article(title, opts, ...sections) {
  const o = opts ?? {};
  const body = sections.filter((s) => s !== null && s !== undefined && s !== false);

  // Number the sections that have a heading; they get ids s-1, s-2, ...
  const headed = [];
  for (const node of body) {
    if (node instanceof Element && node.querySelector(':scope > h2')) {
      headed.push(node);
      node.id = `s-${headed.length}`;
    }
  }

  let toc = null;
  if (headed.length >= 3) {
    const items = headed.map((node, index) => {
      const number = index + 1;
      const text = node.querySelector(':scope > h2').textContent;
      return h(
        'li',
        null,
        h(
          'a',
          {
            href: `#s-${number}`,
            onclick: (event) => {
              // Scroll without changing location.hash (hash routing).
              event.preventDefault();
              node.scrollIntoView({ behavior: 'smooth', block: 'start' });
            },
          },
          h('span', { class: 'tocnumber' }, String(number)),
          ' ',
          h('span', { class: 'toctext' }, text),
        ),
      );
    });
    toc = h('div', { class: 'toc' }, h('div', { class: 'toc-title' }, t('contents')), h('ol', null, items));
  }

  return h(
    'article',
    { class: 'wiki-article' },
    h('h1', { class: 'firstHeading' }, title),
    h('div', { class: 'siteSub' }, o.tagline ?? t('tagline')),
    h(
      'div',
      { class: 'wiki-body' },
      o.infobox ?? null,
      o.lead ?? null,
      toc,
      body,
    ),
  );
}

export function loading() {
  return h('div', { class: 'loading' }, t('loading'));
}

// Shown while the DuckDB engine is still downloading/compiling (first page of a visit).
export function engineLoading() {
  return h('div', { class: 'loading engine-loading', role: 'status' },
    h('div', { class: 'spinner', 'aria-hidden': 'true' }),
    h('p', {}, t('engineLoading')),
    h('p', { class: 'loading-hint' }, t('engineLoadingHint')),
  );
}

export function errorBox(err) {
  const message = err?.message ?? String(err);
  return h('div', { class: 'error' }, message);
}
