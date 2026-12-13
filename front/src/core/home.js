import './home.css';
import { query, sqlId, sqlString } from './db.js';
import { h, ckDate, ckYear, article, section, plainLink } from './ui.js';
import { hasGame, availableGames, GAME_INFO } from './games.js';
import { gameBadges } from './badge.js';
import { allStates, allDynasties } from './world.js';
import { makeT, fmtNum, lang, locale } from './i18n.js';

const t = makeT({
  fr: {
    noFrise: 'Frise indisponible : dates manquantes.',
    infoUnavailable: 'Information indisponible pour le moment.',
    introSpan: 'La chronique couvre les années {from} à {to}.',
    // Sentence parts: strings, or nodes for the links (house, realm, rulers count, EU4 country).
    ck3Part: ({ house, start, end, count, realm }) => [
      `La partie Crusader Kings III court de ${start} à ${end} et compte `,
      h('a', { href: '#/lineage' }, `${count} souverain${count > 1 ? 's' : ''}`),
      ' ',
      ...(house ? ['de la maison « ', house, ' »'] : ['du joueur']),
      ...(realm ? [', d’abord à la tête de « ', realm, ' »'] : []),
      '.',
    ],
    eu4Part: ({ country, start, end }) => ['La partie Europa Universalis IV dirige « ', country, ` » de ${start} à ${end}.`],
    gap: 'Une lacune de {years} ans, de {from} à {to}, sépare la fin de la partie CK3 du début de la partie EU4.',
    overlap: 'Les deux parties se recouvrent de {from} à {to}.',
    noGame: 'Aucune partie n’est chargée pour le moment.',
    gapLabel: 'Lacune',
    gapTitle: 'Lacune : {from} – {to}',
    today: 'aujourd’hui',
    monarchSpan: '{name} : {from} – {to}',
    legendCk3: 'Souverains du joueur (CK3)',
    legendEu4: 'Souverains du pays (EU4)',
    kindCk3Ruler: 'Souverain du joueur (CK3)',
    kindEu4Ruler: 'Souverain du joueur (EU4)',
    kindCommonState: 'État commun',
    factReign: 'Règne',
    factHouse: 'Maison',
    factRealm: 'Royaume',
    factDynasty: 'Dynastie',
    factCountry: 'Pays',
    factRealmCk3: 'Royaume CK3',
    factRank: 'Rang',
    factLine: '{label} : {value}',
    readArticle: 'Lire l’article',
    noArticle: 'Aucun article disponible.',
    longestReign: 'Le plus long règne d’un souverain du joueur : ',
    yearsSpan: ' ({years} ans, de {from} à {to}).',
    bloodiestBattle: 'La bataille la plus meurtrière de la partie EU4 : ',
    unnamedBattle: 'bataille sans nom',
    battleLoss: ' ({year}), avec {total} pertes.',
    biggestWar: 'La guerre qui a réuni le plus de belligérants : ',
    warFallback: 'Guerre {id}',
    participants: ', avec {count} participants.',
    biggestDynasty: 'La dynastie la plus nombreuse : ',
    dynastyFallback: 'Dynastie {id}',
    members: ', avec {count} membres.',
    provinceFlips: 'La province qui a le plus changé de mains : ',
    provinceFallback: 'Province {id}',
    ownerChanges: ', avec {count} changements de propriétaire.',
    oldestMonarch: 'Le souverain qui a vécu le plus longtemps : ',
    diedAged: ' ({country}), mort à {age} ans.',
    noFact: 'Aucun fait disponible.',
    birthOf: 'Naissance de {name}',
    deathOf: 'Mort de {name}',
    battleEvent: 'Bataille : {name}',
    warStart: 'Début de la guerre : {name}',
    accession: 'Avènement de {name}',
    ephemerisDay: 'Un {day} {month}',
    noEventThatDay: 'Aucun événement ce jour-là ; le plus proche suivant est le {day} {month}.',
    noDatedEvents: 'Aucun événement daté.',
    playerLineage: 'Lignée du joueur',
    chronicle: 'Chronique',
    map: 'Carte',
    eu4Home: 'Accueil EU4',
    countries: 'Pays',
    wars: 'Guerres',
    statCharacters: 'Personnages',
    statDynasties: 'Dynasties',
    statTitles: 'Titres',
    statCountries: 'Pays',
    statWars: 'Guerres',
    statBattles: 'Batailles',
    statsUnavailable: 'Statistiques indisponibles.',
    commonsCount: '{states} états et {dynasties} dynasties en commun.',
    sharedPages: 'Pages communes',
    sharedIndex: 'Index des pages communes',
    homeTagline: 'Page d’accueil de la chronique',
    timelineSection: 'Frise chronologique',
    articleOfDay: 'Article du jour',
    ephemeris: 'Éphéméride',
    didYouKnow: 'Le saviez-vous ?',
    portals: 'Portails',
  },
  en: {
    noFrise: 'Timeline unavailable: dates missing.',
    infoUnavailable: 'Information unavailable for now.',
    introSpan: 'The chronicle covers the years {from} to {to}.',
    // Sentence parts: strings, or nodes for the links (house, realm, rulers count, EU4 country).
    ck3Part: ({ house, start, end, count, realm }) => [
      `The Crusader Kings III part runs from ${start} to ${end} and has `,
      h('a', { href: '#/lineage' }, `${count} ${count > 1 ? 'rulers' : 'ruler'}`),
      ' ',
      ...(house ? ['of the house “', house, '”'] : ['of the player']),
      ...(realm ? [', first at the head of “', realm, '”'] : []),
      '.',
    ],
    eu4Part: ({ country, start, end }) => ['The Europa Universalis IV part rules “', country, `” from ${start} to ${end}.`],
    gap: 'A gap of {years} years, from {from} to {to}, separates the end of the CK3 part from the start of the EU4 part.',
    overlap: 'The two parts overlap from {from} to {to}.',
    noGame: 'No game is loaded for now.',
    gapLabel: 'Gap',
    gapTitle: 'Gap: {from} – {to}',
    today: 'today',
    monarchSpan: '{name}: {from} – {to}',
    legendCk3: 'Player rulers (CK3)',
    legendEu4: 'Country rulers (EU4)',
    kindCk3Ruler: 'Player ruler (CK3)',
    kindEu4Ruler: 'Player ruler (EU4)',
    kindCommonState: 'Shared state',
    factReign: 'Reign',
    factHouse: 'House',
    factRealm: 'Realm',
    factDynasty: 'Dynasty',
    factCountry: 'Country',
    factRealmCk3: 'CK3 realm',
    factRank: 'Rank',
    factLine: '{label}: {value}',
    readArticle: 'Read the article',
    noArticle: 'No article available.',
    longestReign: 'Longest reign of a player ruler: ',
    yearsSpan: ' ({years} years, from {from} to {to}).',
    bloodiestBattle: 'Deadliest battle of the EU4 part: ',
    unnamedBattle: 'unnamed battle',
    battleLoss: ' ({year}), with {total} casualties.',
    biggestWar: 'The war with the most belligerents: ',
    warFallback: 'War {id}',
    participants: ', with {count} participants.',
    biggestDynasty: 'The largest dynasty: ',
    dynastyFallback: 'Dynasty {id}',
    members: ', with {count} members.',
    provinceFlips: 'The province that changed hands most often: ',
    provinceFallback: 'Province {id}',
    ownerChanges: ', with {count} changes of owner.',
    oldestMonarch: 'The ruler who lived the longest: ',
    diedAged: ' ({country}), died aged {age}.',
    noFact: 'No fact available.',
    birthOf: 'Birth of {name}',
    deathOf: 'Death of {name}',
    battleEvent: 'Battle: {name}',
    warStart: 'Start of war: {name}',
    accession: 'Accession of {name}',
    ephemerisDay: '{month} {day}',
    noEventThatDay: 'No event on this day; the nearest following one is on {month} {day}.',
    noDatedEvents: 'No dated event.',
    playerLineage: 'Player lineage',
    chronicle: 'Chronicle',
    map: 'Map',
    eu4Home: 'EU4 home',
    countries: 'Countries',
    wars: 'Wars',
    statCharacters: 'Characters',
    statDynasties: 'Dynasties',
    statTitles: 'Titles',
    statCountries: 'Countries',
    statWars: 'Wars',
    statBattles: 'Battles',
    statsUnavailable: 'Statistics unavailable.',
    commonsCount: '{states} states and {dynasties} dynasties in common.',
    sharedPages: 'Shared pages',
    sharedIndex: 'Index of shared pages',
    homeTagline: 'Chronicle home page',
    timelineSection: 'Timeline',
    articleOfDay: 'Article of the day',
    ephemeris: 'Ephemeris',
    didYouKnow: 'Did you know?',
    portals: 'Portals',
  },
});

// Display label of a CK3 title tier in the current language.
const TIER_LABEL = {
  fr: { Empire: 'Empire', Kingdom: 'Royaume', Duchy: 'Duché', County: 'Comté', Barony: 'Baronnie' },
  en: { Empire: 'Empire', Kingdom: 'Kingdom', Duchy: 'Duchy', County: 'County', Barony: 'Barony' },
};
const TIER_RANK = { Empire: 0, Kingdom: 1, Duchy: 2, County: 3, Barony: 4 };
const DATE_RE = /^(-?\d+)\.(\d+)\.(\d+)$/;
const DAY_MS = 86400000;
const EVENT_LIMIT = 8;
const FACT_COUNT = 4;
// Segments at least this wide (in % of the frise) show their label.
const LABEL_MIN_PERCENT = 7;
const MAX_TICKS = 8;
const TICK_STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];

// Parses a "Y.M.D" date string. Returns null when the string is not one.
function parseDate(s) {
  if (s === null || s === undefined) return null;
  const m = DATE_RE.exec(String(s).trim());
  return m ? { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null;
}

// Continuous year position: year + month/12 + day/365.
function axisPos(s) {
  const p = parseDate(s);
  return p ? p.y + p.m / 12 + p.d / 365 : null;
}

// Month name of a date in the current language.
function monthName(date) {
  return date.toLocaleDateString(locale(), { month: 'long' });
}

function muted(text) {
  return h('p', { class: 'muted home-empty' }, text);
}

function linkTo(href, text) {
  return h('a', { class: 'ref', href }, text);
}

// A link when there is a target, plain text otherwise.
function maybeLink(href, text) {
  return href ? linkTo(href, text) : text;
}

function fmt(n) {
  return fmtNum(Number(n ?? 0));
}

function dayOfYear(date) {
  const y = date.getFullYear();
  return Math.floor((Date.UTC(y, date.getMonth(), date.getDate()) - Date.UTC(y, 0, 0)) / DAY_MS);
}

// Runs a loader; a failure is logged and gives null instead of breaking the page.
async function settle(build) {
  try {
    return await build();
  } catch (err) {
    console.warn('Accueil : donnée indisponible', err);
    return null;
  }
}

// Runs a block builder; a failure only mutes that block.
async function block(build) {
  const node = await settle(build);
  return node ?? muted(t('infoUnavailable'));
}

// A titled block of the page. Its body is built by `build`, which always returns a node.
async function panel(title, { wide = false } = {}, build) {
  const node = section(title, await block(build));
  if (wide) node.classList.add('home-wide');
  return node;
}

// Highest-tier title held by each character: Map(character id -> { id, name, tier }).
async function topTitlesOf(characterIds) {
  const ids = [...new Set(characterIds.filter((id) => id !== null && id !== undefined).map(Number))];
  const result = new Map();
  if (ids.length === 0) return result;

  const chars = await query(`SELECT id, titles FROM characters WHERE id IN (${ids.map(sqlId).join(', ')})`);
  const heldBy = new Map();
  const titleIds = new Set();
  for (const c of chars) {
    const refs = (Array.isArray(c.titles) ? c.titles : [])
      .filter((r) => r && r.id !== null && r.id !== undefined)
      .map((r) => Number(r.id));
    heldBy.set(Number(c.id), refs);
    refs.forEach((id) => titleIds.add(id));
  }
  if (titleIds.size === 0) return result;

  const titles = await query(
    `SELECT id, name, tier FROM titles WHERE id IN (${[...titleIds].map(sqlId).join(', ')})`,
  );
  const byId = new Map(titles.map((t) => [Number(t.id), t]));
  const rank = (tier) => (Object.prototype.hasOwnProperty.call(TIER_RANK, tier) ? TIER_RANK[tier] : 5);
  for (const [charId, refs] of heldBy) {
    let best = null;
    for (const titleId of refs) {
      const title = byId.get(titleId);
      if (title && (best === null || rank(title.tier) < rank(best.tier))) best = title;
    }
    if (best) result.set(charId, { id: Number(best.id), name: best.name, tier: best.tier });
  }
  return result;
}

// CK3 data of the player: reigns (lineage) and realms.
async function loadCk3Core() {
  const [metaRows, lineage] = await Promise.all([
    query('SELECT "current_date" AS current_day FROM meta LIMIT 1'),
    query(
      `SELECT l.position, l.character_id, l.date AS reign_start, c.name, c.house ` +
        `FROM lineage l LEFT JOIN characters c ON c.id = l.character_id ORDER BY l.position`,
    ),
  ]);
  const current = metaRows[0]?.current_day ?? null;
  const rulers = lineage.map((row, i) => ({
    characterId: row.character_id === null || row.character_id === undefined ? null : Number(row.character_id),
    name: row.name ?? `Personnage ${row.character_id}`,
    house: row.house?.name ?? null,
    houseId: row.house?.id ?? null,
    start: row.reign_start,
    // A reign ends when the next ruler starts, or at the current date for the last one.
    end: lineage[i + 1]?.reign_start ?? current,
  }));
  const realms = await settle(() => topTitlesOf(rulers.map((r) => r.characterId)));
  return {
    rulers,
    current,
    realms: realms ?? new Map(),
  };
}

// EU4 data of the player country: meta, and the sovereigns of its tag.
async function loadEu4Core() {
  const [meta] = await query(
    'SELECT player_tag, player_country_name, start_date, "date" AS game_date FROM eu4_meta LIMIT 1',
  );
  if (!meta) throw new Error('Métadonnées EU4 introuvables');
  const tag = meta.player_tag || null;
  const rows = tag
    ? await query(
        `SELECT id, tag, monarch_name, name, dynasty, date, reign_end FROM eu4_rulers ` +
          `WHERE kind = 'monarch' AND tag = ${sqlString(tag)}`,
      )
    : [];
  const monarchs = rows
    .map((m) => ({ ...m, from: m.date, to: m.reign_end }))
    .sort((a, b) => (axisPos(a.from) ?? Infinity) - (axisPos(b.from) ?? Infinity));
  return {
    tag,
    country: meta.player_country_name || tag,
    start: meta.start_date,
    end: meta.game_date,
    monarchs,
  };
}

// A named entity as a link when its id is known, as plain text otherwise; null when it has no name.
function nameLink(kind, id, name) {
  if (!name) return null;
  if (id === null || id === undefined) return name;
  return plainLink(kind, { id, name });
}

function buildIntro(ck3, eu4) {
  const sentences = [];
  const ck3Start = ck3 && ck3.rulers.length ? ckYear(ck3.rulers[0].start) : null;
  const ck3End = ck3 ? ckYear(ck3.current) : null;
  const eu4Start = eu4 ? ckYear(eu4.start) : null;
  const eu4End = eu4 ? ckYear(eu4.end) : null;

  const starts = [ck3Start, eu4Start].filter((y) => y !== null);
  const ends = [ck3End, eu4End].filter((y) => y !== null);
  if (starts.length && ends.length) {
    sentences.push(t('introSpan', { from: Math.min(...starts), to: Math.max(...ends) }));
  }

  if (ck3 && ck3Start !== null) {
    // House of the last ruler (the first one when that is unknown), else the generic "of the player".
    const last = ck3.rulers[ck3.rulers.length - 1];
    const houseRuler = last.house ? last : ck3.rulers[0];
    const house = nameLink('house', houseRuler.houseId, houseRuler.house);
    const realmRef = ck3.realms.get(ck3.rulers[0].characterId);
    const realm = realmRef ? nameLink('title', realmRef.id, realmRef.name) : null;
    sentences.push(
      t('ck3Part', {
        house,
        start: ck3Start,
        end: ck3End ?? '…',
        count: ck3.rulers.length,
        realm,
      }),
    );
  }

  if (eu4 && eu4Start !== null) {
    sentences.push(
      t('eu4Part', {
        country: eu4.tag
          ? h('a', { class: 'ref ref-country', href: `#/eu4/country/${encodeURIComponent(eu4.tag)}` }, eu4.country)
          : eu4.country,
        start: eu4Start,
        end: eu4End ?? '…',
      }),
    );
  }

  if (ck3End !== null && eu4Start !== null) {
    if (eu4Start > ck3End) {
      sentences.push(t('gap', { years: eu4Start - ck3End, from: ck3End, to: eu4Start }));
    } else if (eu4Start < ck3End) {
      sentences.push(t('overlap', { from: eu4Start, to: ck3End }));
    }
  }

  if (sentences.length === 0) sentences.push(t('noGame'));

  // Each sentence is a string or an array of strings and nodes; flatten them into one paragraph.
  const parts = [];
  sentences.forEach((sentence, i) => {
    if (i > 0) parts.push(' ');
    if (Array.isArray(sentence)) parts.push(...sentence);
    else parts.push(sentence);
  });
  return h('p', { class: 'home-intro home-wide' }, ...parts);
}

// Greedy packing: an item goes on the first row whose last segment ends before it starts.
// Rows are numbered from `firstRow`; returns how many rows were used.
function packRows(items, firstRow) {
  const ends = [];
  const sorted = [...items].sort((a, b) => a.from - b.from || a.to - b.to);
  for (const item of sorted) {
    let r = ends.findIndex((end) => end <= item.from);
    if (r === -1) {
      r = ends.length;
      ends.push(item.to);
    } else {
      ends[r] = item.to;
    }
    item.row = firstRow + r;
  }
  return ends.length;
}

function buildFrise(ck3, eu4) {
  const lo = (ck3 && ck3.rulers.length ? axisPos(ck3.rulers[0].start) : null) ??
    (eu4 ? axisPos(eu4.start) : null);
  const hi = (eu4 ? axisPos(eu4.end) : null) ?? (ck3 ? axisPos(ck3.current) : null);
  if (lo === null || hi === null || hi <= lo) return muted(t('noFrise'));

  const span = hi - lo;
  const pct = (x) => ((x - lo) / span) * 100;
  // Keeps the part of [from, to] inside the frise, or null when nothing is left.
  const clip = (from, to) => {
    if (from === null || to === null) return null;
    const a = Math.max(from, lo);
    const b = Math.min(to, hi);
    return b > a ? { from: a, to: b } : null;
  };

  const ck3Items = [];
  const eu4Items = [];

  if (ck3) {
    for (const r of ck3.rulers) {
      const range = clip(axisPos(r.start), axisPos(r.end));
      if (!range) continue;
      ck3Items.push({
        kind: 'ck3',
        ...range,
        alt: ck3Items.length % 2,
        label: r.name,
        title: `${r.name} (${ckYear(r.start) ?? '?'} – ${ckYear(r.end) ?? '…'})`,
        href: r.characterId !== null ? `#/character/${r.characterId}` : null,
      });
    }
    // The gap between the end of CK3 and the start of EU4, when there is one.
    const ck3End = axisPos(ck3.current);
    const eu4Start = eu4 ? axisPos(eu4.start) : null;
    if (eu4 && ck3End !== null && eu4Start !== null && eu4Start > ck3End) {
      const range = clip(ck3End, eu4Start);
      if (range) {
        ck3Items.push({
          kind: 'gap',
          ...range,
          alt: 0,
          label: t('gapLabel'),
          title: t('gapTitle', { from: ckYear(ck3.current), to: ckYear(eu4.start) }),
          href: null,
        });
      }
    }
  }

  if (eu4) {
    for (const m of eu4.monarchs) {
      // Sovereigns without a reign end run to the current EU4 date.
      const range = clip(axisPos(m.from), axisPos(m.to) ?? hi);
      if (!range) continue;
      const name = m.monarch_name || m.name || '?';
      eu4Items.push({
        kind: 'eu4',
        ...range,
        alt: eu4Items.length % 2,
        label: name,
        title: t('monarchSpan', {
          name: `${name}${m.dynasty ? ` (${m.dynasty})` : ''}`,
          from: ckYear(m.from) ?? '?',
          to: ckYear(m.to) ?? t('today'),
        }),
        href: eu4.tag ? `#/eu4/country/${eu4.tag}` : null,
      });
    }
  }

  // CK3 rows first, then EU4 rows below them.
  const ck3Rows = packRows(ck3Items, 0);
  const eu4Rows = packRows(eu4Items, ck3Rows);
  const rows = Array.from({ length: ck3Rows + eu4Rows }, () => h('div', { class: 'home-frise-row' }));

  for (const item of [...ck3Items, ...eu4Items]) {
    const left = pct(item.from);
    const width = Math.max(pct(item.to) - left, 0.3);
    rows[item.row].append(
      h(
        item.href ? 'a' : 'span',
        {
          class: `home-seg home-seg-${item.kind} home-seg-alt-${item.alt}`,
          href: item.href,
          title: item.title,
          'aria-label': item.title,
          style: `left:${left.toFixed(3)}%;width:${width.toFixed(3)}%`,
        },
        width >= LABEL_MIN_PERCENT ? item.label : null,
      ),
    );
  }

  const step = TICK_STEPS.find((s) => span / s <= MAX_TICKS) ?? TICK_STEPS[TICK_STEPS.length - 1];
  const ticks = [];
  for (let tick = Math.ceil(lo / step) * step; tick <= hi; tick += step) {
    ticks.push(h('span', { class: 'home-tick', style: `left:${pct(tick).toFixed(3)}%` }, String(tick)));
  }

  const legend = [];
  if (ck3Items.length) legend.push(h('span', { class: 'home-legend-ck3' }, t('legendCk3')));
  if (eu4Items.length) legend.push(h('span', { class: 'home-legend-eu4' }, t('legendEu4')));
  if (ck3Items.some((i) => i.kind === 'gap')) legend.push(h('span', { class: 'home-legend-gap' }, t('gapLabel')));

  return h(
    'div',
    { class: 'home-frise' },
    rows,
    h('div', { class: 'home-axis' }, ticks),
    legend.length ? h('p', { class: 'home-legend' }, legend) : null,
  );
}

async function buildArticleOfDay(ck3, eu4) {
  // Candidate pages: CK3 rulers, EU4 sovereigns, then common states. One is chosen per day.
  const pool = [];
  if (ck3) {
    for (const r of ck3.rulers) {
      if (r.characterId === null) continue;
      pool.push({
        kind: t('kindCk3Ruler'),
        title: r.name,
        href: `#/character/${r.characterId}`,
        facts: [
          [t('factReign'), `${ckDate(r.start)} – ${r.end ? ckDate(r.end) : '…'}`],
          [t('factHouse'), r.house],
          [t('factRealm'), ck3.realms.get(r.characterId)?.name],
        ],
      });
    }
  }
  if (eu4) {
    for (const m of eu4.monarchs) {
      pool.push({
        kind: t('kindEu4Ruler'),
        title: m.monarch_name || m.name || '?',
        href: eu4.tag ? `#/eu4/country/${eu4.tag}` : null,
        facts: [
          [t('factReign'), `${ckDate(m.date)} – ${m.reign_end ? ckDate(m.reign_end) : ckDate(eu4.end)}`],
          [t('factDynasty'), m.dynasty],
          [t('factCountry'), eu4.country],
        ],
      });
    }
  }
  if (hasGame('ck3') && hasGame('eu4')) {
    for (const s of await allStates()) {
      pool.push({
        kind: t('kindCommonState'),
        title: s.eu4Name || s.ck3Name,
        href: `#/etat/${s.tag}`,
        facts: [
          [t('factRealmCk3'), s.ck3Name],
          [t('factRank'), TIER_LABEL[lang()][s.ck3Tier] ?? null],
        ],
      });
    }
  }

  if (pool.length === 0) return muted(t('noArticle'));
  const item = pool[dayOfYear(new Date()) % pool.length];
  const facts = item.facts.filter(([, value]) => value && value !== '—');
  return h(
    'div',
    { class: 'home-aotd' },
    h('p', null, h('span', { class: 'muted' }, item.kind), ' · ', h('strong', null, item.title)),
    h('ul', { class: 'home-facts' }, facts.map(([label, value]) => h('li', null, t('factLine', { label, value })))),
    h('p', null, linkTo(item.href, t('readArticle'))),
  );
}

// Each fact runs one templated query and returns an <li>, or null when it has nothing to say.
async function factLongestReign(ctx) {
  const rulers = ctx.ck3.rulers.filter(
    (r) => r.characterId !== null && axisPos(r.start) !== null && axisPos(r.end) !== null,
  );
  let best = null;
  for (const r of rulers) {
    const years = axisPos(r.end) - axisPos(r.start);
    if (best === null || years > best.years) best = { ...r, years };
  }
  if (!best) return null;
  return h(
    'li',
    null,
    t('longestReign'),
    linkTo(`#/character/${best.characterId}`, best.name),
    t('yearsSpan', { years: Math.round(best.years), from: ckYear(best.start), to: ckYear(best.end) }),
  );
}

async function factBloodiestBattle() {
  const [row] = await query(
    'SELECT war_id, name, date, COALESCE(attacker_losses, 0) + COALESCE(defender_losses, 0) AS total ' +
      'FROM eu4_battles ORDER BY total DESC LIMIT 1',
  );
  if (!row || !(Number(row.total) > 0)) return null;
  const href = row.war_id === null || row.war_id === undefined ? null : `#/eu4/war/${Number(row.war_id)}`;
  return h(
    'li',
    null,
    t('bloodiestBattle'),
    maybeLink(href, row.name || t('unnamedBattle')),
    t('battleLoss', { year: ckYear(row.date) ?? '?', total: fmt(row.total) }),
  );
}

async function factBiggestWar() {
  const [row] = await query(
    'SELECT w.id, w.name, COUNT(*) AS n FROM eu4_war_participants p ' +
      'JOIN eu4_wars w ON w.id = p.war_id GROUP BY w.id, w.name ORDER BY n DESC LIMIT 1',
  );
  if (!row || !(Number(row.n) > 0)) return null;
  return h(
    'li',
    null,
    t('biggestWar'),
    linkTo(`#/eu4/war/${Number(row.id)}`, row.name || t('warFallback', { id: row.id })),
    t('participants', { count: fmt(row.n) }),
  );
}

async function factBiggestDynasty() {
  const [row] = await query('SELECT id, name, members FROM dynasties ORDER BY members DESC NULLS LAST LIMIT 1');
  if (!row) return null;
  return h(
    'li',
    null,
    t('biggestDynasty'),
    linkTo(`#/dynasty/${Number(row.id)}`, row.name || t('dynastyFallback', { id: row.id })),
    t('members', { count: fmt(row.members) }),
  );
}

async function factProvinceFlips() {
  const [row] = await query(
    'SELECT p.id, p.name, COUNT(*) AS n FROM eu4_province_owners o ' +
      'JOIN eu4_provinces p ON p.id = o.province_id WHERE o.date IS NOT NULL ' +
      'GROUP BY p.id, p.name ORDER BY n DESC LIMIT 1',
  );
  if (!row || !(Number(row.n) > 0)) return null;
  return h(
    'li',
    null,
    t('provinceFlips'),
    linkTo(`#/eu4/province/${Number(row.id)}`, row.name || t('provinceFallback', { id: row.id })),
    t('ownerChanges', { count: fmt(row.n) }),
  );
}

async function factOldestMonarch() {
  const rows = await query(
    "SELECT r.tag, r.name, c.name AS country, r.birth_date, r.death_date FROM eu4_rulers r " +
      "LEFT JOIN eu4_countries c ON c.tag = r.tag " +
      "WHERE r.kind = 'monarch' AND r.name IS NOT NULL AND r.birth_date IS NOT NULL AND r.death_date IS NOT NULL",
  );
  let best = null;
  for (const r of rows) {
    const born = ckYear(r.birth_date);
    const died = ckYear(r.death_date);
    if (born === null || died === null) continue;
    const age = died - born;
    // Some scripted EU4 histories carry implausible dates: ignore them.
    if (age > 105) continue;
    if (best === null || age > best.age) best = { ...r, age };
  }
  if (!best || best.age <= 0) return null;
  return h(
    'li',
    null,
    t('oldestMonarch'),
    maybeLink(best.tag ? `#/eu4/country/${best.tag}` : null, best.name),
    t('diedAged', { country: best.country || best.tag || '?', age: best.age }),
  );
}

const FACTS = [
  { game: 'ck3', run: factLongestReign },
  { game: 'eu4', run: factBloodiestBattle },
  { game: 'eu4', run: factBiggestWar },
  { game: 'ck3', run: factBiggestDynasty },
  { game: 'eu4', run: factProvinceFlips },
  { game: 'eu4', run: factOldestMonarch },
];

function shuffle(items) {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function buildFacts(ctx) {
  const candidates = shuffle(FACTS.filter((f) => hasGame(f.game)));
  const items = [];
  for (const fact of candidates) {
    if (items.length >= FACT_COUNT) break;
    const li = await settle(() => fact.run(ctx));
    if (li) items.push(li);
  }
  if (items.length === 0) return muted(t('noFact'));
  return h('ul', { class: 'home-facts-list' }, items);
}

// Dated events of both games, indexed by month*100 + day.
async function loadDatedEvents() {
  const [chars, battles, wars, monarchs] = await Promise.all([
    hasGame('ck3')
      ? query(
          'SELECT id, name, birth, date AS death, dead FROM characters ' +
            'WHERE id IN (SELECT character_id FROM lineage) ' +
            "OR id IN (SELECT holder.id FROM titles WHERE tier IN ('Kingdom', 'Empire') AND holder.id IS NOT NULL)",
        )
      : [],
    hasGame('eu4') ? query('SELECT war_id, name, date FROM eu4_battles') : [],
    hasGame('eu4') ? query('SELECT id, name, start_date FROM eu4_wars') : [],
    hasGame('eu4') ? query(
          "SELECT r.tag, r.name, c.name AS country, r.date FROM eu4_rulers r " +
            "LEFT JOIN eu4_countries c ON c.tag = r.tag WHERE r.kind = 'monarch'",
        ) : [],
  ]);

  const events = [];
  for (const c of chars) {
    const name = c.name ?? '?';
    const href = `#/character/${Number(c.id)}`;
    if (c.birth) events.push({ date: c.birth, text: t('birthOf', { name }), href });
    if (c.dead && c.death) events.push({ date: c.death, text: t('deathOf', { name }), href });
  }
  for (const b of battles) {
    events.push({
      date: b.date,
      text: t('battleEvent', { name: b.name ?? '?' }),
      href: b.war_id === null || b.war_id === undefined ? null : `#/eu4/war/${Number(b.war_id)}`,
    });
  }
  for (const w of wars) {
    events.push({ date: w.start_date, text: t('warStart', { name: w.name ?? '?' }), href: `#/eu4/war/${Number(w.id)}` });
  }
  for (const m of monarchs) {
    events.push({
      date: m.date,
      text: t('accession', { name: m.name ?? '?' }) + (m.country || m.tag ? ` (${m.country || m.tag})` : ''),
      href: m.tag ? `#/eu4/country/${m.tag}` : null,
    });
  }

  const byDay = new Map();
  for (const e of events) {
    const p = parseDate(e.date);
    if (!p) continue;
    const key = p.m * 100 + p.d;
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push({ text: e.text, href: e.href, year: p.y });
  }
  return byDay;
}

async function buildEphemeride() {
  const byDay = await loadDatedEvents();
  if (byDay.size === 0) return muted(t('noDatedEvents'));

  const today = new Date();
  const keyOf = (d) => (d.getMonth() + 1) * 100 + d.getDate();
  let events = byDay.get(keyOf(today)) ?? null;
  let note = null;
  if (!events) {
    // Nearest following day with events, wrapping around the year.
    for (let offset = 1; offset <= 366; offset++) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
      if (byDay.has(keyOf(d))) {
        events = byDay.get(keyOf(d));
        note = t('noEventThatDay', { day: d.getDate(), month: monthName(d) });
        break;
      }
    }
  }
  if (!events) return muted(t('noDatedEvents'));

  const shown = [...events].sort((a, b) => a.year - b.year).slice(0, EVENT_LIMIT);
  return h(
    'div',
    null,
    h('p', null, h('strong', null, t('ephemerisDay', { day: today.getDate(), month: monthName(today) }))),
    note ? muted(note) : null,
    h(
      'ul',
      { class: 'home-events' },
      shown.map((e) => h('li', null, `${e.year} : `, maybeLink(e.href, e.text))),
    ),
  );
}

// Links of one game's portal card.
function portalLinks(key) {
  const links = {
    ck3: [
      [t('playerLineage'), '#/lineage'],
      [t('chronicle'), '#/chronicle'],
      [t('map'), '#/map'],
    ],
    eu4: [
      [t('eu4Home'), '#/eu4'],
      [t('countries'), '#/eu4/countries'],
      [t('wars'), '#/guerres?jeu=eu4'],
      [t('map'), '#/eu4/map'],
    ],
  };
  return links[key] ?? [];
}

async function portalStats(key) {
  if (key === 'ck3') {
    const [r] = await query(
      'SELECT (SELECT COUNT(*) FROM characters) AS characters, ' +
        '(SELECT COUNT(*) FROM dynasties) AS dynasties, (SELECT COUNT(*) FROM titles) AS titles',
    );
    return [
      [t('statCharacters'), r.characters],
      [t('statDynasties'), r.dynasties],
      [t('statTitles'), r.titles],
    ];
  }
  const [r] = await query(
    'SELECT (SELECT COUNT(*) FROM eu4_countries) AS countries, ' +
      '(SELECT COUNT(*) FROM eu4_wars) AS wars, (SELECT COUNT(*) FROM eu4_battles) AS battles',
  );
  return [
    [t('statCountries'), r.countries],
    [t('statWars'), r.wars],
    [t('statBattles'), r.battles],
  ];
}

function portalCardShell(keys, title, body, links) {
  return h(
    'div',
    { class: 'home-card home-portal' },
    h('div', { class: 'home-portal-head' }, gameBadges(keys), h('h3', null, title)),
    body,
    h(
      'ul',
      { class: 'home-links' },
      links.map(([text, href]) => h('li', null, linkTo(href, text))),
    ),
  );
}

async function gameCard(key) {
  let stats = null;
  try {
    stats = await portalStats(key);
  } catch (err) {
    console.warn('Accueil : statistiques indisponibles', err);
  }
  const body = stats
    ? h(
        'ul',
        { class: 'home-stats' },
        stats.map(([label, value]) => h('li', null, t('factLine', { label, value: fmt(value) }))),
      )
    : muted(t('statsUnavailable'));
  return portalCardShell([key], GAME_INFO[key]?.label ?? key, body, portalLinks(key));
}

async function commonsCard() {
  let counts = null;
  try {
    const [states, dynasties] = await Promise.all([allStates(), allDynasties()]);
    counts = { states: states.length, dynasties: dynasties.length };
  } catch (err) {
    console.warn('Accueil : pages communes indisponibles', err);
  }
  const body = counts
    ? h('p', null, t('commonsCount', { states: fmt(counts.states), dynasties: fmt(counts.dynasties) }))
    : muted(t('statsUnavailable'));
  return portalCardShell(['ck3', 'eu4'], t('sharedPages'), body, [[t('sharedIndex'), '#/etats']]);
}

async function buildPortals() {
  const cards = availableGames().map((key) => gameCard(key));
  if (hasGame('ck3') && hasGame('eu4')) cards.push(commonsCard());
  return h('div', { class: 'home-portals' }, await Promise.all(cards));
}

export async function render(root, params) {
  void params;
  document.title = 'Chronique';
  const games = availableGames();
  root.dataset.games = games.join(' ');

  const [ck3, eu4] = await Promise.all([
    hasGame('ck3') ? settle(loadCk3Core) : null,
    hasGame('eu4') ? settle(loadEu4Core) : null,
  ]);
  const ctx = { ck3, eu4 };

  const [intro, frise, aotd, ephem, facts, portals] = await Promise.all([
    block(() => buildIntro(ck3, eu4)),
    panel(t('timelineSection'), { wide: true }, () => buildFrise(ck3, eu4)),
    panel(t('articleOfDay'), {}, () => buildArticleOfDay(ck3, eu4)),
    panel(t('ephemeris'), {}, buildEphemeride),
    panel(t('didYouKnow'), { wide: true }, () => buildFacts(ctx)),
    panel(t('portals'), { wide: true }, buildPortals),
  ]);

  const page = article(
    'Chronique',
    { tagline: t('homeTagline'), lead: intro },
    frise,
    aotd,
    ephem,
    facts,
    portals,
  );
  // Two-column layout: the .home-body grid is styled in home.css.
  page.querySelector(':scope > .wiki-body')?.classList.add('home-body');
  root.append(page);
}
