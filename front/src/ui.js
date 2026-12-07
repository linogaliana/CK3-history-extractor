const MONTHS = [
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
];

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

export function link(kind, ref) {
  if (!ref || ref.id === null || ref.id === undefined) {
    return h('span', { class: 'muted' }, '—');
  }
  const name = ref.name || String(ref.id);
  if (kind === 'faith' || kind === 'culture') {
    return h('span', { class: 'chip' }, name);
  }
  const path = KIND_PATH[kind] ?? kind;
  return h('a', { class: `ref ref-${kind}`, href: `#/${path}/${ref.id}` }, name);
}

export function ckDate(s) {
  if (s === null || s === undefined) return '—';
  const m = DATE_RE.exec(String(s).trim());
  if (!m) return '—';
  const [, y, mo, d] = m;
  const month = Number(mo);
  if (month < 1 || month > 12) return '—';
  return `${Number(d)} ${MONTHS[month - 1]} ${Number(y)}`;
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

export function card(title, ...children) {
  return h(
    'section',
    { class: 'card' },
    title === null || title === undefined ? null : h('h2', null, title),
    children,
  );
}

export function stat(label, value) {
  return h(
    'div',
    { class: 'stat' },
    h('span', { class: 'stat-value' }, value),
    h('span', { class: 'stat-label' }, label),
  );
}

export function chips(items) {
  const list = (items ?? []).filter((item) => item !== null && item !== undefined && item !== '');
  if (list.length === 0) return h('span', { class: 'muted' }, '—');
  return h(
    'div',
    { class: 'chips' },
    list.map((item) => h('span', { class: 'chip' }, item)),
  );
}

export function loading() {
  return h('div', { class: 'loading' }, 'Chargement…');
}

export function errorBox(err) {
  const message = err?.message ?? String(err);
  return h('div', { class: 'error' }, message);
}
