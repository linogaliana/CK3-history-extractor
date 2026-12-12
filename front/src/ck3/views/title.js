import './titles.css';
import { query, sqlId } from '../../core/db.js';
import { h, link, ckDate, parseJson, article, section, subsection, infobox, wikitable } from '../../core/ui.js';
import { makeT, lang, locale } from '../../core/i18n.js';
import { coatOfArms } from '../coa.js';
import { locatorMap } from '../locator.js';
import { stateForCk3Title, stateLink } from '../../core/world.js';
import { commonLine, communeLine } from '../common.js';

const t = makeT({
  fr: {
    'error.notFound': 'Titre introuvable',
    'pageTitle': '{name} — Chronique',
    'commune.eu4': 'ce royaume se poursuit dans Europa Universalis IV.',
    'lead.start': ({ feminine }) => (feminine ? 'La ' : 'Le '),
    'lead.isA': ({ tier, feminine }) => ` est ${feminine ? 'une' : 'un'} ${tier}`,
    'lead.held': ({ date, feminine }) => `, détenu${feminine ? 'e' : ''} au ${date} par `,
    'holders.title': 'Liste des titulaires',
    'holders.none': 'Aucun historique.',
    'holders.truncated': 'Seules les {limit} dernières entrées sur {total} sont affichées.',
    'holders.table.no': 'N°',
    'holders.table.holder': 'Titulaire',
    'holders.table.start': 'Début',
    'holders.table.end': 'Fin',
    'holders.ongoing': 'en cours',
    'history.title': 'Histoire',
    'history.none': 'Aucun historique.',
    'history.truncated': 'Seules les {limit} dernières entrées sur {total} sont affichées.',
    'history.change': 'Changement de détenteur',
    'history.sep': ' : ',
    'info.rank': 'Rang',
    'info.currentHolder': 'Titulaire actuel',
    'info.liege': 'Suzerain / titre de jure',
    'info.capital': 'Capitale',
    'info.founded': 'Fondation',
    'info.faith': 'Foi',
    'info.culture': 'Culture',
    'hierarchy': 'Hiérarchie : ',
    'vassals.title': 'Titres vassaux',
    'vassals.jure': 'De jure',
    'vassals.facto': 'De facto',
    'vassals.more': '… et {count} autres',
    'vassals.none': 'Aucun',
    'claimants.title': 'Prétendants',
    'claimants.none': 'Aucun',
  },
  en: {
    'error.notFound': 'Title not found',
    'pageTitle': '{name} — Chronicle',
    'commune.eu4': 'this kingdom continues in Europa Universalis IV.',
    'lead.start': () => '',
    'lead.isA': ({ tier }) => ` is ${/^[aeiou]/i.test(tier) ? 'an' : 'a'} ${tier}`,
    'lead.held': ({ date }) => `, held as of ${date} by `,
    'holders.title': 'Holders',
    'holders.none': 'No history.',
    'holders.truncated': 'Only the last {limit} of {total} entries are shown.',
    'holders.table.no': 'No.',
    'holders.table.holder': 'Holder',
    'holders.table.start': 'Start',
    'holders.table.end': 'End',
    'holders.ongoing': 'ongoing',
    'history.title': 'History',
    'history.none': 'No history.',
    'history.truncated': 'Only the last {limit} of {total} entries are shown.',
    'history.change': 'Change of holder',
    'history.sep': ': ',
    'info.rank': 'Rank',
    'info.currentHolder': 'Current holder',
    'info.liege': 'Liege / de jure title',
    'info.capital': 'Capital',
    'info.founded': 'Founded',
    'info.faith': 'Faith',
    'info.culture': 'Culture',
    'hierarchy': 'Hierarchy: ',
    'vassals.title': 'Vassal titles',
    'vassals.jure': 'De jure',
    'vassals.facto': 'De facto',
    'vassals.more': '… and {count} more',
    'vassals.none': 'None',
    'claimants.title': 'Claimants',
    'claimants.none': 'None',
  },
});

// Tier labels per language; the key is the save's tier name ('' for an untiered title).
const TIER_LABELS = {
  fr: { Empire: 'Empire', Kingdom: 'Royaume', Duchy: 'Duché', County: 'Comté', Barony: 'Baronnie', '': 'Titre' },
  en: { Empire: 'Empire', Kingdom: 'Kingdom', Duchy: 'Duchy', County: 'County', Barony: 'Barony', '': 'Title' },
};
const TIER_RANK = { Empire: 0, Kingdom: 1, Duchy: 2, County: 3, Barony: 4 };
// Keys are lower-case: events come from the save with varying case (Inherited, destroyed, CREATED...).
const EVENT_LABELS = {
  fr: {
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
  },
  en: {
    inherited: 'Inheritance',
    created: 'Creation',
    conquest: 'Conquest',
    conquered: 'Conquest',
    usurped: 'Usurpation',
    granted: 'Grant',
    destroyed: 'Destruction',
    abdicated: 'Abdication',
    election: 'Election',
    elected: 'Election',
    'leased out': 'Lease',
  },
};
const VASSAL_LIMIT = 50;
const HISTORY_LIMIT = 200;
const BREADCRUMB_MAX = 6;

const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const hasRef = (ref) => !!ref && ref.id != null;

function tierLabel(tier) {
  const key = tier == null ? '' : String(tier);
  const labels = TIER_LABELS[lang()];
  return has(labels, key) ? labels[key] : key;
}

function tierRank(tier) {
  return has(TIER_RANK, tier) ? TIER_RANK[tier] : 5;
}

function sortTitles(list) {
  return list.sort(
    (a, b) => tierRank(a.tier) - tierRank(b.tier) || String(a.name).localeCompare(String(b.name), locale()),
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
  if (!list.length) return h('p', { class: 'muted' }, t('vassals.none'));
  const shown = list.slice(0, VASSAL_LIMIT);
  const more = list.length - shown.length;
  return h(
    'div',
    null,
    h('ul', { class: 'columns' }, shown.map((r) => h('li', null, link('title', { id: r.id, name: r.name })))),
    more > 0 ? h('p', { class: 'muted' }, t('vassals.more', { count: more })) : null,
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
  const labels = EVENT_LABELS[lang()];
  return has(labels, key) ? labels[key] : String(event);
}

function leadParagraph(title, current) {
  const feminine = title.tier === 'Barony';
  const parts = [
    t('lead.start', { feminine }),
    h('b', null, title.name),
    t('lead.isA', { tier: tierLabel(title.tier).toLowerCase(), feminine }),
  ];
  if (current && current.holder && current.date) {
    parts.push(t('lead.held', { date: ckDate(current.date), feminine }), link('character', current.holder));
  }
  parts.push('.');
  return h('p', null, parts);
}

function holdersSection(entries) {
  if (!entries.length) return section(t('holders.title'), h('p', { class: 'muted' }, t('holders.none')));
  const truncated = entries.length > HISTORY_LIMIT;
  const offset = truncated ? entries.length - HISTORY_LIMIT : 0;
  const rows = entries.slice(offset).map((e, i) => {
    const next = entries[offset + i + 1];
    return [
      String(offset + i + 1),
      e.holder ? link('character', e.holder) : '—',
      ckDate(e.date),
      next ? ckDate(next.date) : t('holders.ongoing'),
    ];
  });
  return section(
    t('holders.title'),
    truncated
      ? h('p', { class: 'muted' }, t('holders.truncated', { limit: HISTORY_LIMIT, total: entries.length }))
      : null,
    wikitable([t('holders.table.no'), t('holders.table.holder'), t('holders.table.start'), t('holders.table.end')], rows),
  );
}

function historySection(entries) {
  if (!entries.length) return section(t('history.title'), h('p', { class: 'muted' }, t('history.none')));
  const truncated = entries.length > HISTORY_LIMIT;
  const shown = truncated ? entries.slice(-HISTORY_LIMIT) : entries;
  const items = shown.map((e) =>
    h(
      'li',
      null,
      ckDate(e.date),
      ' — ',
      eventLabel(e.event) || t('history.change'),
      e.holder ? [t('history.sep'), link('character', e.holder)] : null,
    ),
  );
  return section(
    t('history.title'),
    truncated
      ? h('p', { class: 'muted' }, t('history.truncated', { limit: HISTORY_LIMIT, total: entries.length }))
      : null,
    h('ul', null, items),
  );
}

export async function render(root, params) {
  const rows = await query(`SELECT * FROM titles WHERE id = ${sqlId(params.id)}`);
  const title = rows[0];
  if (!title) throw new Error(t('error.notFound'));
  document.title = t('pageTitle', { name: title.name });

  const [chain, vassals, commune] = await Promise.all([
    loadAncestors(title),
    loadVassals(title),
    commonLine(stateForCk3Title(title.id), (tag) =>
      communeLine(stateLink(tag, title.name), t('commune.eu4')),
    ),
  ]);
  const entries = holderEntries(title.history);
  const current = entries.length ? entries[entries.length - 1] : null;
  const created = entries.find((e) => String(e.event).toLowerCase() === 'created');

  const infoRows = [
    [t('info.rank'), tierLabel(title.tier)],
    [t('info.currentHolder'), current && current.holder ? link('character', current.holder) : null],
    [t('info.liege'), hasRef(title.de_jure) ? link('title', title.de_jure) : null],
    [t('info.capital'), hasRef(title.capital) ? link('title', title.capital) : null],
    [t('info.founded'), created ? ckDate(created.date) : null],
    [t('info.faith'), title.faith ? link('faith', title.faith) : null],
    [t('info.culture'), title.culture ? link('culture', title.culture) : null],
  ];

  const trail = [...chain.map((r) => link('title', { id: r.id, name: r.name })), title.name];
  const hierarchy = chain.length
    ? h('div', { class: 'hatnote' }, t('hierarchy'), trail.map((x, i) => (i ? [' › ', x] : x)))
    : null;

  const claimRefs = (Array.isArray(title.claims) ? title.claims : []).filter((c) => c && c.id != null);
  const claimsBody = claimRefs.length
    ? h('ul', null, claimRefs.map((c) => h('li', null, link('character', c))))
    : h('p', { class: 'muted' }, t('claimants.none'));

  const leadNode = leadParagraph(title, current);

  root.append(
    article(
      title.name,
      {
        infobox: infobox(title.name, infoRows, {
          subtitle: tierLabel(title.tier),
          image: coatOfArms(title.coat_of_arms_id, { size: 160 }),
          map: locatorMap(title.id),
        }),
        lead: [hierarchy, commune, leadNode],
      },
      holdersSection(entries),
      historySection(entries),
      section(
        t('vassals.title'),
        subsection(t('vassals.jure'), vassalList(vassals.jure)),
        subsection(t('vassals.facto'), vassalList(vassals.facto)),
      ),
      section(t('claimants.title'), claimsBody),
    ),
  );
}
