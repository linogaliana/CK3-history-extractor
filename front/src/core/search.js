import '../ck3/views/titles.css';
import '../ck3/views/lineage.css';
import { query, sqlString } from './db.js';
import { h, ckYear, errorBox, loading, article, section } from './ui.js';

const DEBOUNCE_MS = 300;
const LIMIT = 50;
const RESULTS_TITLE = 'Résultats de recherche';
const TIER_FR = { Empire: 'Empire', Kingdom: 'Royaume', Duchy: 'Duché', County: 'Comté', Barony: 'Baronnie', '': 'Titre' };

const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

function tierLabel(tier) {
  const t = tier == null ? '' : String(tier);
  return has(TIER_FR, t) ? TIER_FR[t] : t;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Returns text nodes and <mark> elements; never uses innerHTML.
function highlight(text, q) {
  const s = text == null ? '' : String(text);
  const needle = q.trim();
  if (!needle) return s;
  const re = new RegExp(escapeRegExp(needle), 'gi');
  const out = [];
  let last = 0;
  let m;
  while ((m = re.exec(s)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex++;
      continue;
    }
    if (m.index > last) out.push(s.slice(last, m.index));
    out.push(h('mark', null, m[0]));
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

// Same markup as link(), but the name is highlighted.
function anchor(kind, id, name, q) {
  return h('a', { class: `ref ref-${kind} search-result-title`, href: `#/${kind}/${id}` }, highlight(name, q));
}

function resultList(items, render) {
  return items.length
    ? h('ul', { class: 'plainlist result-list' }, items.map(render))
    : h('p', { class: 'muted' }, 'Aucun résultat.');
}

// One result: blue title link, then a grey one-line description.
function resultItem(titleNode, description) {
  return h(
    'li',
    null,
    titleNode,
    description ? h('div', { class: 'search-result-desc' }, description) : null,
  );
}

function renderResults(q, chars, titles, dyns, houses) {
  const total = chars.length + titles.length + dyns.length + houses.length;

  const charList = resultList(chars, (c) => {
    const by = ckYear(c.birth);
    const death = c.date ? ckYear(c.date) : null;
    const years = `(${by === null ? '?' : by} – ${death === null ? '…' : death})`;
    const houseName = c.house && c.house.name ? c.house.name : '';
    return resultItem(
      anchor('character', c.id, c.name, q),
      [years, houseName].filter(Boolean).join(' · '),
    );
  });

  const titleList = resultList(titles, (t) =>
    resultItem(anchor('title', t.id, t.name, q), tierLabel(t.tier)),
  );

  const dynList = resultList(dyns, (d) =>
    resultItem(anchor('dynasty', d.id, d.name, q), `${Number(d.members || 0).toLocaleString('fr-FR')} membre${Number(d.members || 0) > 1 ? "s" : ""}`),
  );

  const houseList = resultList(houses, (m) =>
    resultItem(anchor('house', m.id, m.name, q), `${Number(m.members || 0).toLocaleString('fr-FR')} membre${Number(m.members || 0) > 1 ? "s" : ""}`),
  );

  return article(
    RESULTS_TITLE,
    {
      lead: h('p', null, `${total} ${total > 1 ? 'résultats' : 'résultat'} pour « ${q} »`),
    },
    section(`Personnages (${chars.length})`, charList),
    section(`Titres (${titles.length})`, titleList),
    section(`Dynasties (${dyns.length})`, dynList),
    section(`Maisons (${houses.length})`, houseList),
  );
}

export async function render(root, params) {
  const initial = params && params.q ? String(params.q) : '';
  document.title = 'Recherche — Chronique';

  const results = h('div', { class: 'titles-search-results' });
  let timer = null;
  let seq = 0;

  async function run(value, writeUrl) {
    const my = ++seq;
    if (writeUrl) {
      history.replaceState(
        null,
        '',
        location.pathname + location.search + '#/search?q=' + encodeURIComponent(value),
      );
    }

    const q = value.trim();
    if (q.length < 2) {
      results.replaceChildren(
        article(RESULTS_TITLE, { lead: h('p', { class: 'muted' }, 'Tapez au moins deux lettres.') }),
      );
      return;
    }

    results.replaceChildren(article(RESULTS_TITLE, { lead: loading() }));
    const pat = `ILIKE ('%' || ${sqlString(q)} || '%')`;
    try {
      const [chars, titles, dyns, houses] = await Promise.all([
        query(
          `SELECT id, name, nick, birth, date, house FROM characters WHERE name ${pat} OR nick ${pat} ORDER BY len(titles) DESC LIMIT ${LIMIT}`,
        ),
        query(
          `SELECT id, name, tier FROM titles WHERE name ${pat} ORDER BY CASE tier WHEN 'Empire' THEN 0 WHEN 'Kingdom' THEN 1 WHEN 'Duchy' THEN 2 WHEN 'County' THEN 3 WHEN 'Barony' THEN 4 ELSE 5 END, name LIMIT ${LIMIT}`,
        ),
        query(`SELECT id, name, members FROM dynasties WHERE name ${pat} ORDER BY members DESC LIMIT ${LIMIT}`),
        query(`SELECT id, name, members FROM houses WHERE name ${pat} ORDER BY members DESC LIMIT ${LIMIT}`),
      ]);
      if (my !== seq) return;
      results.replaceChildren(renderResults(q, chars, titles, dyns, houses));
    } catch (err) {
      if (my === seq) results.replaceChildren(article(RESULTS_TITLE, { lead: errorBox(err) }));
    }
  }

  const input = h('input', {
    class: 'titles-search',
    type: 'search',
    placeholder: 'Personnage, titre, dynastie…',
    autocomplete: 'off',
    'aria-label': 'Recherche',
    oninput: () => {
      clearTimeout(timer);
      timer = setTimeout(() => run(input.value, true), DEBOUNCE_MS);
    },
  });
  input.value = initial;

  root.append(h('div', { class: 'titles-view' }, input, results));

  await run(initial, false);
}
