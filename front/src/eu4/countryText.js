// Encyclopedic text of the EU4 country page: the two-paragraph lead, the government rank label and the
// intros above the sovereign, war and province tables. Deterministic: built only from rows the page already
// loads. A clause whose data is missing is left out, so no "undefined" or "null" ever reaches the page.
import { ckYear } from '../core/ui.js';
import { makeT } from '../core/i18n.js';
import { num } from './format.js';
import { rulerName } from './shared.js';

const t = makeT({
  fr: {
    rank1: 'Duché',
    rank2: 'Royaume',
    rank3: 'Empire',
    subjectRank1: ({ name }) => `Le duché ${deName(name)}`,
    subjectRank2: ({ name }) => `Le royaume ${deName(name)}`,
    subjectRank3: ({ name }) => `L’empire ${deName(name)}`,
    subjectPlain: '{name}',
    leadSentence: '{subject} ({tag}) est un pays d’Europa Universalis IV',
    culture: 'de culture {value}',
    religion: 'de religion {value}',
    governmentClause: ({ government, year }) =>
      year
        ? `dont le gouvernement en ${year} est de type « ${government} »`
        : `dont le gouvernement est de type « ${government} »`,
    capital: 'Sa capitale est {value}.',
    rulersOne: ({ from, to, name }) => `De ${from} à ${to}, ${name} est le seul souverain connu.`,
    rulersMany: ({ from, to, count, first, last }) =>
      `De ${from} à ${to}, ${count} souverains se sont succédé à sa tête, de ${first} à ${last}.`,
    noWar: 'Il n’a pris part à aucune guerre.',
    warsTotal: ({ count, list }) => {
      const base = `Il a pris part à ${count} ${count > 1 ? 'guerres' : 'guerre'}`;
      return list ? `${base}, dont ${list}.` : `${base}.`;
    },
    victories: ({ n }) => (n > 1 ? `${n} victoires` : `${n} victoire`),
    defeats: ({ n }) => (n > 1 ? `${n} défaites` : `${n} défaite`),
    whitePeaces: ({ n }) => (n > 1 ? `${n} paix blanches` : `${n} paix blanche`),
    ongoingWars: ({ n }) => `${n} en cours`,
    ownsProvinces: ({ count }) => `possède ${count} ${count > 1 ? 'provinces' : 'province'}`,
    ranksAmong: ({ ord }) => `occupe le ${ord} rang du classement des pays`,
    inYear: ({ year, clauses }) => (year ? `En ${year}, il ${clauses}.` : `Il ${clauses}.`),
    ordinal: ({ n }) => (n === 1 ? '1er' : `${n}e`),
    and: ' et ',
    andOthers: ({ n }) => (n === 1 ? 'et 1 autre' : `et ${n} autres`),
    years: ({ n }) => (n > 1 ? `${n} ans` : `${n} an`),
    ongoing: 'en cours',
    sovereignsCount: ({ count }) => `Il a compté ${count} ${count > 1 ? 'souverains' : 'souverain'}.`,
    sovereignsLongest: ({ count, name, span, years }) =>
      `Il a compté ${count} ${count > 1 ? 'souverains' : 'souverain'}, le plus long règne étant celui de ${name} (${span}, ${years}).`,
    dynasties: ({ count, list }) => `${count > 1 ? 'Dynasties' : 'Dynastie'} : ${list}.`,
    warsLongest: ({ name, span, years }) => `la guerre la plus longue est ${name} (${span}, ${years})`,
    warsCostliest: ({ name, losses }) => `la plus coûteuse en pertes est ${name} (${losses})`,
    lossCount: ({ n }) => `${num(n)} ${n > 1 ? 'pertes' : 'perte'}`,
    enemy: ({ name, count }) =>
      `L’adversaire le plus fréquent est ${name}, rencontré dans ${count} ${count > 1 ? 'guerres' : 'guerre'}.`,
    provinceTotals: ({ count, total }) =>
      `Le pays possède ${count} ${count > 1 ? 'provinces' : 'province'}, pour un développement total de ${total}.`,
    richest: ({ name, dev }) => `La plus riche est ${name} (développement ${dev}).`,
  },
  en: {
    rank1: 'Duchy',
    rank2: 'Kingdom',
    rank3: 'Empire',
    subjectRank1: 'The Duchy of {name}',
    subjectRank2: 'The Kingdom of {name}',
    subjectRank3: 'The Empire of {name}',
    subjectPlain: '{name}',
    leadSentence: '{subject} ({tag}) is a country of Europa Universalis IV',
    culture: 'of {value} culture',
    religion: 'of {value} religion',
    governmentClause: ({ government, year }) =>
      year
        ? `whose government in ${year} is of the “${government}” type`
        : `whose government is of the “${government}” type`,
    capital: 'Its capital is {value}.',
    rulersOne: ({ from, to, name }) => `From ${from} to ${to}, ${name} was the only known sovereign.`,
    rulersMany: ({ from, to, count, first, last }) =>
      `From ${from} to ${to}, ${count} sovereigns succeeded one another at its head, from ${first} to ${last}.`,
    noWar: 'It took part in no war.',
    warsTotal: ({ count, list }) => {
      const base = `It took part in ${count} ${count > 1 ? 'wars' : 'war'}`;
      return list ? `${base}, including ${list}.` : `${base}.`;
    },
    victories: ({ n }) => (n > 1 ? `${n} victories` : `${n} victory`),
    defeats: ({ n }) => (n > 1 ? `${n} defeats` : `${n} defeat`),
    whitePeaces: ({ n }) => (n > 1 ? `${n} white peaces` : `${n} white peace`),
    ongoingWars: ({ n }) => `${n} ongoing`,
    ownsProvinces: ({ count }) => `owns ${count} ${count > 1 ? 'provinces' : 'province'}`,
    ranksAmong: ({ ord }) => `ranks ${ord} in the country ranking`,
    inYear: ({ year, clauses }) => (year ? `In ${year}, it ${clauses}.` : `It ${clauses}.`),
    ordinal: ({ n }) => {
      const teen = n % 100 >= 11 && n % 100 <= 13;
      const suffix = teen ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] ?? 'th';
      return `${n}${suffix}`;
    },
    and: ' and ',
    andOthers: ({ n }) => (n === 1 ? 'and 1 other' : `and ${n} others`),
    years: ({ n }) => (n > 1 ? `${n} years` : `${n} year`),
    ongoing: 'ongoing',
    sovereignsCount: ({ count }) => `It had ${count} ${count > 1 ? 'sovereigns' : 'sovereign'}.`,
    sovereignsLongest: ({ count, name, span, years }) =>
      `It had ${count} ${count > 1 ? 'sovereigns' : 'sovereign'}, the longest reign being that of ${name} (${span}, ${years}).`,
    dynasties: ({ count, list }) => `${count > 1 ? 'Dynasties' : 'Dynasty'}: ${list}.`,
    warsLongest: ({ name, span, years }) => `the longest war was ${name} (${span}, ${years})`,
    warsCostliest: ({ name, losses }) => `the costliest in losses was ${name} (${losses})`,
    lossCount: ({ n }) => `${num(n)} ${n > 1 ? 'losses' : 'loss'}`,
    enemy: ({ name, count }) =>
      `The most frequent enemy is ${name}, met in ${count} ${count > 1 ? 'wars' : 'war'}.`,
    provinceTotals: ({ count, total }) =>
      `The country owns ${count} ${count > 1 ? 'provinces' : 'province'}, with a total development of ${total}.`,
    richest: ({ name, dev }) => `The richest is ${name} (development ${dev}).`,
  },
});

// French "de" before a name, elided before a vowel: « de France », « d’Autriche ».
function deName(name) {
  return /^[aeiouyàâäéèêëîïôöûüœ]/i.test(String(name)) ? `d’${name}` : `de ${name}`;
}

const RANK_NAME = { 1: 'rank1', 2: 'rank2', 3: 'rank3' };
const RANK_SUBJECT = { 1: 'subjectRank1', 2: 'subjectRank2', 3: 'subjectRank3' };

// Government rank as a label: 1 Duché / Duchy, 2 Royaume / Kingdom, 3 Empire. Other values stay as they are.
export function governmentRankText(rank) {
  if (rank === null || rank === undefined || rank === '') return null;
  const key = RANK_NAME[Number(rank)];
  return key ? t(key) : String(rank);
}

// Joins items as "A, B et C" (or "A, B and C").
function joinList(items) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')}${t('and')}${items[items.length - 1]}`;
}

function cap(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

const warName = (w) => w.name || '—';

// Reign of each sovereign as years. An ongoing reign ends at the save date.
function reignsOf(monarchs, gameYear) {
  return monarchs
    .map((m) => ({ m, from: ckYear(m.date), to: ckYear(m.reign_end) ?? gameYear ?? null }))
    .filter((r) => r.from !== null && r.to !== null);
}

// Distinct dynasties in order of first appearance.
function dynastiesOf(monarchs) {
  const names = [];
  for (const m of monarchs) {
    if (m.dynasty && !names.includes(m.dynasty)) names.push(m.dynasty);
  }
  return names;
}

// At most four dynasties, then "et N autres".
function dynastyList(names) {
  const shown = names.slice(0, 4);
  const rest = names.length - shown.length;
  if (rest > 0) return `${shown.join(', ')} ${t('andOthers', { n: rest })}`;
  return joinList(shown);
}

// Years from a war's start to its end (or to the save date while it runs). Null when the start is unknown.
function warPeriod(w, gameYear) {
  const from = ckYear(w.start_date);
  if (from === null) return null;
  const end = ckYear(w.end_date);
  const to = end ?? (w.active ? gameYear ?? null : null);
  if (to === null) return null;
  const toLabel = end !== null ? String(end) : t('ongoing');
  return { years: to - from, span: `${from}–${toLabel}` };
}

// This country's wars by result: a victory or a defeat is only counted when the side and the outcome code are known.
// Outcome codes: '1' white peace, '2' attackers won, '3' defenders won.
export function warOutcomes(wars) {
  const out = { victories: 0, defeats: 0, whitePeace: 0, ongoing: 0 };
  for (const w of wars) {
    if (w.active) {
      out.ongoing++;
      continue;
    }
    const code = String(w.outcome ?? '').trim();
    if (code === '1') {
      out.whitePeace++;
      continue;
    }
    const winner = code === '2' ? 'attacker' : code === '3' ? 'defender' : null;
    if (winner && w.side) {
      if (w.side === winner) out.victories++;
      else out.defeats++;
    }
  }
  return out;
}

// Lead, as two paragraphs. `d` holds: name, tag, rank, culture, religion, government, capital, year (save year),
// monarchs, wars, provinces (owned, sorted by development) and scorePlace.
export function leadParagraphs(d) {
  const subjectKey = RANK_SUBJECT[Number(d.rank)];
  const subject = t(subjectKey ?? 'subjectPlain', { name: d.name });

  const identity = [d.culture ? t('culture', { value: d.culture }) : null, d.religion ? t('religion', { value: d.religion }) : null]
    .filter(Boolean);
  const clauses = [];
  if (identity.length) clauses.push(joinList(identity));
  if (d.government) clauses.push(t('governmentClause', { government: d.government, year: d.year }));

  let first = t('leadSentence', { subject, tag: d.tag }) + clauses.map((c) => `, ${c}`).join('') + '.';
  if (d.capital) first += ` ${t('capital', { value: d.capital })}`;

  const second = [rulersLead(d.monarchs, d.year), warsLead(d.wars), provincesLead(d.provinces, d.scorePlace, d.year)]
    .filter(Boolean)
    .join(' ');
  return second ? [first, second] : [first];
}

function rulersLead(monarchs, gameYear) {
  if (!monarchs.length) return null;
  const from = ckYear(monarchs[0].date);
  const to = ckYear(monarchs[monarchs.length - 1].reign_end) ?? gameYear ?? null;
  if (from === null || to === null) return null;
  const first = rulerName(monarchs[0]);
  if (monarchs.length === 1) return t('rulersOne', { from, to, name: first });
  const last = rulerName(monarchs[monarchs.length - 1]);
  return t('rulersMany', { from, to, count: monarchs.length, first, last });
}

function warsLead(wars) {
  if (!wars.length) return t('noWar');
  const c = warOutcomes(wars);
  const items = [
    c.victories ? t('victories', { n: c.victories }) : null,
    c.defeats ? t('defeats', { n: c.defeats }) : null,
    c.whitePeace ? t('whitePeaces', { n: c.whitePeace }) : null,
    c.ongoing ? t('ongoingWars', { n: c.ongoing }) : null,
  ].filter(Boolean);
  return t('warsTotal', { count: wars.length, list: items.length ? joinList(items) : '' });
}

function provincesLead(provinces, scorePlace, gameYear) {
  const clauses = [];
  if (provinces.length) clauses.push(t('ownsProvinces', { count: provinces.length }));
  const rank = Number(scorePlace);
  if (scorePlace !== null && scorePlace !== undefined && scorePlace !== '' && Number.isFinite(rank) && rank > 0) {
    clauses.push(t('ranksAmong', { ord: t('ordinal', { n: rank }) }));
  }
  if (!clauses.length) return null;
  return t('inYear', { year: gameYear ?? null, clauses: joinList(clauses) });
}

// Intro above the sovereigns table: count and longest reign, then the dynasties.
export function sovereignsIntro(monarchs, gameYear) {
  if (!monarchs.length) return null;
  const count = monarchs.length;
  let longest = null;
  for (const r of reignsOf(monarchs, gameYear)) {
    const years = r.to - r.from;
    if (years > 0 && (!longest || years > longest.years)) longest = { ...r, years };
  }
  const lines = [];
  if (longest) {
    lines.push(
      t('sovereignsLongest', {
        count,
        name: rulerName(longest.m),
        span: `${longest.from}–${longest.to}`,
        years: t('years', { n: longest.years }),
      }),
    );
  } else {
    lines.push(t('sovereignsCount', { count }));
  }
  const dynasties = dynastiesOf(monarchs);
  if (dynasties.length) lines.push(t('dynasties', { count: dynasties.length, list: dynastyList(dynasties) }));
  return lines.join(' ');
}

// Intro above the wars table: longest war and costliest war by losses, then the most frequent enemy.
// `enemy` is { name, count } from the war participants, or null.
export function warsIntro(wars, enemy, gameYear) {
  if (!wars.length) return null;
  const parts = [];

  let longest = null;
  for (const w of wars) {
    const period = warPeriod(w, gameYear);
    if (period && period.years > 0 && (!longest || period.years > longest.period.years)) longest = { w, period };
  }
  if (longest) {
    parts.push(
      t('warsLongest', {
        name: warName(longest.w),
        span: longest.period.span,
        years: t('years', { n: longest.period.years }),
      }),
    );
  }

  let costliest = null;
  for (const w of wars) {
    const losses = Number(w.losses);
    if (Number.isFinite(losses) && losses > 0 && (!costliest || losses > costliest.losses)) costliest = { w, losses };
  }
  if (costliest) {
    parts.push(t('warsCostliest', { name: warName(costliest.w), losses: t('lossCount', { n: costliest.losses }) }));
  }

  const lines = [];
  if (parts.length) lines.push(`${cap(parts.join(', '))}.`);
  if (enemy) lines.push(t('enemy', { name: enemy.name, count: enemy.count }));
  return lines.length ? lines.join(' ') : null;
}

// Development of a province: tax + production + manpower, as the provinces table shows it.
const devOf = (p) => (Number(p.base_tax) || 0) + (Number(p.base_production) || 0) + (Number(p.base_manpower) || 0);

// Intro above the provinces table: count, total development and the richest province.
export function provincesIntro(provinces) {
  if (!provinces.length) return null;
  let total = 0;
  let richest = provinces[0];
  let best = devOf(richest);
  for (const p of provinces) {
    const dev = devOf(p);
    total += dev;
    if (dev > best) {
      best = dev;
      richest = p;
    }
  }
  return [
    t('provinceTotals', { count: provinces.length, total: num(total) }),
    t('richest', { name: richest.name || '—', dev: num(best) }),
  ].join(' ');
}
