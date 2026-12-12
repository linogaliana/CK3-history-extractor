import './titles.css';
import { query, sqlId } from '../../core/db.js';
import { h, link, ckDate, parseJson, article, section, subsection, infobox, wikitable } from '../../core/ui.js';
import { coatOfArms } from '../coa.js';
import { locatorMap } from '../locator.js';
import { stateForCk3Title, stateLink } from '../../core/world.js';
import { commonLine, communeLine } from '../common.js';

const TIER_FR = { Empire: 'Empire', Kingdom: 'Royaume', Duchy: 'Duché', County: 'Comté', Barony: 'Baronnie', '': 'Titre' };
const TIER_RANK = { Empire: 0, Kingdom: 1, Duchy: 2, County: 3, Barony: 4 };
// Keys are lower-case: events come from the save with varying case (Inherited, destroyed, CREATED...).
const EVENTS = {
  inherited: 'Héritage',
  created: 'Création',
  conquest: 'Conquête',
  conquered: 'Conquête',
  usurped: 'Usurpation',
  granted: 'Concession',
  destroyed: 'Destruction',
  abdicated: 'Abdication',
  election: 'Élection',
  elected: 'Élection',
  'leased out': 'Bail',
};
const VASSAL_LIMIT = 50;
const HISTORY_LIMIT = 200;
const BREADCRUMB_MAX = 6;

const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const hasRef = (ref) => !!ref && ref.id != null;

function tierLabel(tier) {
  const t = tier == null ? '' : String(tier);
  return has(TIER_FR, t) ? TIER_FR[t] : t;
}

function tierRank(tier) {
  return has(TIER_RANK, tier) ? TIER_RANK[tier] : 5;
}

function sortTitles(list) {
  return list.sort(
    (a, b) => tierRank(a.tier) - tierRank(b.tier) || String(a.name).localeCompare(String(b.name), 'fr'),
  );
}

function refIds(list) {
  return (Array.isArray(list) ? list : []).map((r) => (r ? r.id : null)).filter((id) => id != null);
}

// Walks up the de jure hierarchy (max BREADCRUMB_MAX levels, stops on null or cycle).
async function loadAncestors(title) {
  const chain = [];
  const seen = new Set([title.id]);
  let ref = title.de_jure;
  while (ref && ref.id != null && chain.length < BREADCRUMB_MAX && !seen.has(ref.id)) {
    const rows = await query(`SELECT id, name, de_jure FROM titles WHERE id = ${sqlId(ref.id)}`);
    const row = rows[0];
    if (!row) break;
    seen.add(row.id);
    chain.unshift(row);
    ref = row.de_jure;
  }
  return chain;
}

async function loadVassals(title) {
  const jureIds = refIds(title.de_jure_vassals);
  const factoIds = refIds(title.de_facto_vassals);
  const all = [...new Set([...jureIds, ...factoIds])];
  const rows = all.length
    ? await query(`SELECT id, name, tier FROM titles WHERE id IN (${all.map((x) => sqlId(x)).join(', ')})`)
    : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const pick = (ids) => sortTitles(ids.map((i) => byId.get(i)).filter(Boolean));
  return { jure: pick(jureIds), facto: pick(factoIds) };
}

function vassalList(list) {
  if (!list.length) return h('p', { class: 'muted' }, 'Aucun');
  const shown = list.slice(0, VASSAL_LIMIT);
  const more = list.length - shown.length;
  return h(
    'div',
    null,
    h('ul', { class: 'columns' }, shown.map((r) => h('li', null, link('title', { id: r.id, name: r.name })))),
    more > 0 ? h('p', { class: 'muted' }, `… et ${more} autres`) : null,
  );
}

function dateKey(s) {
  if (!s) return Infinity;
  const [y, m, d] = String(s).split('.').map(Number);
  if (!Number.isFinite(y)) return Infinity;
  return y * 10000 + (m || 0) * 100 + (d || 0);
}

// Parses the save's holder history into chronological entries.
function holderEntries(raw) {
  const parsed = parseJson(raw);
  return (Array.isArray(parsed) ? parsed : [])
    .filter((e) => Array.isArray(e))
    .map((e) => ({ date: e[0], holder: e[1] || null, event: e[2] || '', key: dateKey(e[0]) }))
    .sort((a, b) => (a.key === b.key ? 0 : a.key < b.key ? -1 : 1));
}

function eventLabel(event) {
  if (!event) return '';
  const key = String(event).toLowerCase();
  return has(EVENTS, key) ? EVENTS[key] : String(event);
}

function leadParagraph(t, current) {
  const feminine = t.tier === 'Barony';
  const parts = [feminine ? 'La ' : 'Le ', h('b', null, t.name), ` est ${feminine ? 'une' : 'un'} ${tierLabel(t.tier).toLowerCase()}`];
  if (current && current.holder && current.date) {
    parts.push(`, détenu${feminine ? 'e' : ''} au ${ckDate(current.date)} par `, link('character', current.holder));
  }
  parts.push('.');
  return h('p', null, parts);
}

function holdersSection(entries) {
  if (!entries.length) return section('Liste des titulaires', h('p', { class: 'muted' }, 'Aucun historique.'));
  const truncated = entries.length > HISTORY_LIMIT;
  const offset = truncated ? entries.length - HISTORY_LIMIT : 0;
  const rows = entries.slice(offset).map((e, i) => {
    const next = entries[offset + i + 1];
    return [
      String(offset + i + 1),
      e.holder ? link('character', e.holder) : '—',
      ckDate(e.date),
      next ? ckDate(next.date) : 'en cours',
    ];
  });
  return section(
    'Liste des titulaires',
    truncated
      ? h('p', { class: 'muted' }, `Seules les ${HISTORY_LIMIT} dernières entrées sur ${entries.length} sont affichées.`)
      : null,
    wikitable(['N°', 'Titulaire', 'Début', 'Fin'], rows),
  );
}

function historySection(entries) {
  if (!entries.length) return section('Histoire', h('p', { class: 'muted' }, 'Aucun historique.'));
  const truncated = entries.length > HISTORY_LIMIT;
  const shown = truncated ? entries.slice(-HISTORY_LIMIT) : entries;
  const items = shown.map((e) =>
    h(
      'li',
      null,
      ckDate(e.date),
      ' — ',
      eventLabel(e.event) || 'Changement de détenteur',
      e.holder ? [' : ', link('character', e.holder)] : null,
    ),
  );
  return section(
    'Histoire',
    truncated
      ? h('p', { class: 'muted' }, `Seules les ${HISTORY_LIMIT} dernières entrées sur ${entries.length} sont affichées.`)
      : null,
    h('ul', null, items),
  );
}

export async function render(root, params) {
  const rows = await query(`SELECT * FROM titles WHERE id = ${sqlId(params.id)}`);
  const t = rows[0];
  if (!t) throw new Error('Titre introuvable');
  document.title = `${t.name} — Chronique`;

  const [chain, vassals, commune] = await Promise.all([
    loadAncestors(t),
    loadVassals(t),
    commonLine(stateForCk3Title(t.id), (tag) =>
      communeLine(stateLink(tag, t.name), 'ce royaume se poursuit dans Europa Universalis IV.'),
    ),
  ]);
  const entries = holderEntries(t.history);
  const current = entries.length ? entries[entries.length - 1] : null;
  const created = entries.find((e) => String(e.event).toLowerCase() === 'created');

  const infoRows = [
    ['Rang', tierLabel(t.tier)],
    ['Titulaire actuel', current && current.holder ? link('character', current.holder) : null],
    ['Suzerain / titre de jure', hasRef(t.de_jure) ? link('title', t.de_jure) : null],
    ['Capitale', hasRef(t.capital) ? link('title', t.capital) : null],
    ['Fondation', created ? ckDate(created.date) : null],
    ['Foi', t.faith ? link('faith', t.faith) : null],
    ['Culture', t.culture ? link('culture', t.culture) : null],
  ];

  const trail = [...chain.map((r) => link('title', { id: r.id, name: r.name })), t.name];
  const hierarchy = chain.length
    ? h('div', { class: 'hatnote' }, 'Hiérarchie : ', trail.map((x, i) => (i ? [' › ', x] : x)))
    : null;

  const claimRefs = (Array.isArray(t.claims) ? t.claims : []).filter((c) => c && c.id != null);
  const claimsBody = claimRefs.length
    ? h('ul', null, claimRefs.map((c) => h('li', null, link('character', c))))
    : h('p', { class: 'muted' }, 'Aucun');

  const leadNode = leadParagraph(t, current);

  root.append(
    article(
      t.name,
      {
        infobox: infobox(t.name, infoRows, {
          subtitle: tierLabel(t.tier),
          image: coatOfArms(t.coat_of_arms_id, { size: 160 }),
          map: locatorMap(t.id),
        }),
        lead: [hierarchy, commune, leadNode],
      },
      holdersSection(entries),
      historySection(entries),
      section(
        'Titres vassaux',
        subsection('De jure', vassalList(vassals.jure)),
        subsection('De facto', vassalList(vassals.facto)),
      ),
      section('Prétendants', claimsBody),
    ),
  );
}
