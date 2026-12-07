import './titles.css';
import { query, sqlId } from '../db.js';
import { h, link, ckDate, ckYear, parseJson, card } from '../ui.js';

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

function tierBadge(tier) {
  const t = tier == null ? '' : String(tier);
  const label = has(TIER_FR, t) ? TIER_FR[t] : t;
  return h('span', { class: t ? `badge tier-${t.toLowerCase()}` : 'badge' }, label);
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
    h(
      'ul',
      { class: 'result-list' },
      shown.map((r) => h('li', null, tierBadge(r.tier), ' ', link('title', { id: r.id, name: r.name }))),
    ),
    more > 0 ? h('p', { class: 'muted' }, `… et ${more} autres`) : null,
  );
}

function dateKey(s) {
  if (!s) return Infinity;
  const [y, m, d] = String(s).split('.').map(Number);
  if (!Number.isFinite(y)) return Infinity;
  return y * 10000 + (m || 0) * 100 + (d || 0);
}

function historyCard(raw) {
  const parsed = parseJson(raw);
  const entries = (Array.isArray(parsed) ? parsed : [])
    .filter((e) => Array.isArray(e))
    .map((e) => ({ date: e[0], holder: e[1] || null, event: e[2] || '', key: dateKey(e[0]) }))
    .sort((a, b) => (a.key === b.key ? 0 : a.key < b.key ? -1 : 1));

  // Reign lengths are computed on the full history, before any truncation.
  entries.forEach((e, i) => {
    if (i === entries.length - 1) {
      e.reign = 'en cours';
      return;
    }
    const y1 = ckYear(e.date);
    const y2 = ckYear(entries[i + 1].date);
    if (y1 !== null && y2 !== null && y2 >= y1) {
      const n = y2 - y1;
      e.reign = `${n} an${n > 1 ? 's' : ''}`;
    }
  });

  const total = entries.length;
  const truncated = total > HISTORY_LIMIT;
  const shown = truncated ? entries.slice(-HISTORY_LIMIT) : entries;

  const items = shown.map((e) => {
    const key = e.event ? String(e.event).toLowerCase() : '';
    const label = e.event ? (has(EVENTS, key) ? EVENTS[key] : String(e.event)) : '';
    return h(
      'li',
      null,
      h('span', { class: 'timeline-date' }, ckDate(e.date)),
      h(
        'div',
        { class: 'timeline-body' },
        link('character', e.holder),
        label ? [' ', h('span', { class: 'badge muted' }, label)] : null,
        e.reign ? [' ', h('span', { class: 'muted' }, e.reign)] : null,
      ),
    );
  });

  return card(
    'Histoire des détenteurs',
    truncated
      ? h('p', { class: 'muted' }, `Seules les ${HISTORY_LIMIT} dernières entrées sur ${total} sont affichées.`)
      : null,
    total ? h('ol', { class: 'timeline' }, items) : h('p', { class: 'muted' }, 'Aucun historique.'),
  );
}

export async function render(root, params) {
  const rows = await query(`SELECT * FROM titles WHERE id = ${sqlId(params.id)}`);
  const t = rows[0];
  if (!t) throw new Error('Titre introuvable');
  document.title = `${t.name} — Chronique`;

  const [chain, vassals] = await Promise.all([loadAncestors(t), loadVassals(t)]);

  const crumbs = [];
  chain.forEach((r) => {
    crumbs.push(link('title', { id: r.id, name: r.name }), h('span', { class: 'sep' }, ' › '));
  });
  crumbs.push(h('span', { class: 'current' }, t.name));

  const header = h(
    'div',
    { class: 'page-header' },
    chain.length ? h('nav', { class: 'breadcrumb' }, crumbs) : null,
    h('h1', null, t.name),
    h(
      'p',
      { class: 'subtitle' },
      tierBadge(t.tier),
      ' de jure : ',
      link('title', t.de_jure),
      ' · de facto : ',
      link('title', t.de_facto),
    ),
    h(
      'p',
      { class: 'subtitle' },
      t.capital ? ['Capitale : ', link('title', t.capital), ' · '] : null,
      'Foi : ',
      link('faith', t.faith),
      ' · Culture : ',
      link('culture', t.culture),
    ),
  );

  const claimRefs = (Array.isArray(t.claims) ? t.claims : []).filter((c) => c && c.id != null);
  const claimsBody = claimRefs.length
    ? h(
        'ul',
        { class: 'result-list' },
        claimRefs.map((c) => h('li', null, link('character', c))),
      )
    : h('p', { class: 'muted' }, 'Aucun');

  const body = h(
    'div',
    { class: 'two-col' },
    h('div', null, card('Vassaux de jure', vassalList(vassals.jure)), card('Vassaux de facto', vassalList(vassals.facto))),
    card('Prétendants', claimsBody),
  );

  root.append(h('div', { class: 'titles-view' }, header, body, historyCard(t.history)));
}
