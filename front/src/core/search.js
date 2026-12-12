import '../ck3/views/titles.css';
import '../ck3/views/lineage.css';
import { query, sqlString } from './db.js';
import { h, ckYear, errorBox, loading, article, section, subsection, linkDecoration } from './ui.js';
import { hasGame } from './games.js';
import { gameBadges } from './badge.js';
import { allStates, allDynasties, normalizeName, stateLink, dynastyLink } from './world.js';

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

// Same markup as link(), but the name is highlighted. `kind` sets the CSS class and, for CK3 kinds, the icon.
function anchor(href, kind, name, q, id) {
  const a = h('a', { class: `ref ref-${kind} search-result-title`, href }, highlight(name, q));
  const icon = linkDecoration(kind, id);
  return icon ? h('span', { class: 'ref-with-coa' }, icon, a) : a;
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

const pattern = (q) => `ILIKE ('%' || ${sqlString(q)} || '%')`;

// CK3 tables: characters, titles, dynasties, houses.
async function searchCk3(q) {
  const pat = pattern(q);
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
  return { chars, titles, dyns, houses };
}

// EU4 tables: eu4_countries, eu4_provinces, eu4_wars.
async function searchEu4(q) {
  const pat = pattern(q);
  const [countries, provinces, wars] = await Promise.all([
    query(
      `SELECT tag, name, government_name, culture_name FROM eu4_countries WHERE name ${pat} OR tag ${pat} ORDER BY name LIMIT ${LIMIT}`,
    ),
    query(
      `SELECT p.id, p.name, p.owner, p.culture_name, c.name AS owner_name ` +
        `FROM eu4_provinces p LEFT JOIN eu4_countries c ON c.tag = p.owner ` +
        `WHERE p.name ${pat} ORDER BY p.name LIMIT ${LIMIT}`,
    ),
    query(`SELECT id, name, start_date, end_date FROM eu4_wars WHERE name ${pat} ORDER BY name LIMIT ${LIMIT}`),
  ]);
  return { countries, provinces, wars };
}

// Common pages: states and dynasties present in both games, matched on normalised names.
async function searchCommons(q) {
  const needle = normalizeName(q);
  if (!needle) return { states: [], dynasties: [] };
  const [states, dynasties] = await Promise.all([allStates(), allDynasties()]);
  const hit = (names) => names.some((name) => name && normalizeName(name).includes(needle));
  return {
    states: states.filter((s) => hit([s.eu4Name, s.ck3Name])).slice(0, LIMIT),
    dynasties: dynasties.filter((d) => hit([d.name, ...(d.eu4Names ?? [])])).slice(0, LIMIT),
  };
}

function renderResults(q, { commons, ck3, eu4 }) {
  // Sections that get a game medallion next to their heading. Badges are added after
  // article() has built its table of contents, so they do not end up in the TOC text.
  const badged = [];
  const badgedSection = (title, keys, ...children) => {
    const node = section(title, ...children);
    badged.push([node, keys]);
    return node;
  };

  const sections = [];
  let total = 0;

  if (commons) {
    const { states, dynasties } = commons;
    total += states.length + dynasties.length;
    const stateList = resultList(states, (s) => {
      const desc = [s.ck3Name && `CK3 : ${s.ck3Name}`, s.eu4Name && `EU4 : ${s.eu4Name}`].filter(Boolean).join(' · ');
      return resultItem(stateLink(s.tag, s.eu4Name || s.ck3Name || s.tag), desc);
    });
    const dynList = resultList(dynasties, (d) => {
      const kind = d.ck3Kind === 'house' ? 'Maison CK3' : 'Dynastie CK3';
      const eu4Part = d.eu4Names && d.eu4Names.length ? `EU4 : ${d.eu4Names.join(', ')}` : null;
      return resultItem(dynastyLink(d.id, d.name), [kind, eu4Part].filter(Boolean).join(' · '));
    });
    sections.push(
      badgedSection(
        `Pages communes (${states.length + dynasties.length})`,
        ['ck3', 'eu4'],
        subsection(`États (${states.length})`, stateList),
        subsection(`Dynasties (${dynasties.length})`, dynList),
      ),
    );
  }

  if (ck3) {
    const { chars, titles, dyns, houses } = ck3;
    total += chars.length + titles.length + dyns.length + houses.length;

    const charList = resultList(chars, (c) => {
      const by = ckYear(c.birth);
      const death = c.date ? ckYear(c.date) : null;
      const years = `(${by === null ? '?' : by} – ${death === null ? '…' : death})`;
      const houseName = c.house && c.house.name ? c.house.name : '';
      return resultItem(
        anchor(`#/character/${c.id}`, 'character', c.name, q, c.id),
        [years, houseName].filter(Boolean).join(' · '),
      );
    });

    const titleList = resultList(titles, (t) =>
      resultItem(anchor(`#/title/${t.id}`, 'title', t.name, q, t.id), tierLabel(t.tier)),
    );

    const dynList = resultList(dyns, (d) =>
      resultItem(
        anchor(`#/dynasty/${d.id}`, 'dynasty', d.name, q, d.id),
        `${Number(d.members || 0).toLocaleString('fr-FR')} membre${Number(d.members || 0) > 1 ? 's' : ''}`,
      ),
    );

    const houseList = resultList(houses, (m) =>
      resultItem(
        anchor(`#/house/${m.id}`, 'house', m.name, q, m.id),
        `${Number(m.members || 0).toLocaleString('fr-FR')} membre${Number(m.members || 0) > 1 ? 's' : ''}`,
      ),
    );

    sections.push(
      badgedSection(`Personnages (${chars.length})`, ['ck3'], charList),
      badgedSection(`Titres (${titles.length})`, ['ck3'], titleList),
      badgedSection(`Dynasties (${dyns.length})`, ['ck3'], dynList),
      badgedSection(`Maisons (${houses.length})`, ['ck3'], houseList),
    );
  }

  if (eu4) {
    const { countries, provinces, wars } = eu4;
    total += countries.length + provinces.length + wars.length;

    const countryList = resultList(countries, (c) =>
      resultItem(
        anchor(`#/eu4/country/${c.tag}`, 'eu4', c.name || c.tag, q),
        [c.government_name, c.culture_name].filter(Boolean).join(' · '),
      ),
    );

    const provinceList = resultList(provinces, (p) =>
      resultItem(
        anchor(`#/eu4/province/${Number(p.id)}`, 'eu4', p.name || `Province ${p.id}`, q),
        [p.owner_name || p.owner, p.culture_name].filter(Boolean).join(' · '),
      ),
    );

    const warList = resultList(wars, (w) =>
      resultItem(
        anchor(`#/eu4/war/${Number(w.id)}`, 'eu4', w.name || `Guerre ${w.id}`, q),
        `${ckYear(w.start_date) ?? '?'} – ${ckYear(w.end_date) ?? '…'}`,
      ),
    );

    sections.push(
      badgedSection(`Pays (${countries.length})`, ['eu4'], countryList),
      badgedSection(`Provinces (${provinces.length})`, ['eu4'], provinceList),
      badgedSection(`Guerres (${wars.length})`, ['eu4'], warList),
    );
  }

  const lead =
    !ck3 && !eu4 && !commons
      ? h('p', { class: 'muted' }, 'Aucune partie chargée.')
      : h('p', null, `${total} ${total > 1 ? 'résultats' : 'résultat'} pour « ${q} »`);

  const page = article(RESULTS_TITLE, { lead }, ...sections);
  for (const [node, keys] of badged) {
    node.querySelector(':scope > h2')?.append(' ', gameBadges(keys));
  }
  return page;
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
    try {
      const both = hasGame('ck3') && hasGame('eu4');
      const [ck3, eu4, commons] = await Promise.all([
        hasGame('ck3') ? searchCk3(q) : null,
        hasGame('eu4') ? searchEu4(q) : null,
        both ? searchCommons(q) : null,
      ]);
      if (my !== seq) return;
      results.replaceChildren(renderResults(q, { commons, ck3, eu4 }));
    } catch (err) {
      if (my === seq) results.replaceChildren(article(RESULTS_TITLE, { lead: errorBox(err) }));
    }
  }

  const input = h('input', {
    class: 'titles-search',
    type: 'search',
    placeholder: 'Personnage, titre, pays, dynastie…',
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
