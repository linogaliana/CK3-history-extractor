import './home.css';
import { query, sqlId, sqlString } from './db.js';
import { h, ckDate, ckYear, article, section } from './ui.js';
import { hasGame, availableGames, GAME_INFO } from './games.js';
import { gameBadges } from './badge.js';
import { allStates, allDynasties } from './world.js';

const MONTHS = [
  'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
];
const TIER_FR = { Empire: 'Empire', Kingdom: 'Royaume', Duchy: 'Duché', County: 'Comté', Barony: 'Baronnie' };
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
  return Number(n ?? 0).toLocaleString('fr-FR');
}

function joinNames(names) {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`;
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
  return node ?? muted('Information indisponible pour le moment.');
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
      const t = byId.get(titleId);
      if (t && (best === null || rank(t.tier) < rank(best.tier))) best = t;
    }
    if (best) result.set(charId, { id: Number(best.id), name: best.name, tier: best.tier });
  }
  return result;
}

// CK3 data of the player: names, reigns (lineage) and realms.
async function loadCk3Core() {
  const [metaRows, players, lineage] = await Promise.all([
    query('SELECT "current_date" AS current_day FROM meta LIMIT 1'),
    query('SELECT id, name FROM players ORDER BY id'),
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
    start: row.reign_start,
    // A reign ends when the next ruler starts, or at the current date for the last one.
    end: lineage[i + 1]?.reign_start ?? current,
  }));
  const realms = await settle(() => topTitlesOf(rulers.map((r) => r.characterId)));
  return {
    players: players.map((p) => p.name).filter(Boolean),
    rulers,
    current,
    realms: realms ?? new Map(),
  };
}

// EU4 data of the player country: meta, and the sovereigns of its tag.
async function loadEu4Core() {
  const [meta] = await query(
    'SELECT player_name, player_tag, player_country_name, start_date, "date" AS game_date FROM eu4_meta LIMIT 1',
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
    playerName: meta.player_name || null,
    tag,
    country: meta.player_country_name || tag,
    start: meta.start_date,
    end: meta.game_date,
    monarchs,
  };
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
    sentences.push(`La chronique couvre les années ${Math.min(...starts)} à ${Math.max(...ends)}.`);
  }

  if (ck3 && ck3Start !== null) {
    const who = ck3.players.length ? joinNames(ck3.players) : 'le joueur';
    const count = ck3.rulers.length;
    const realm = ck3.realms.get(ck3.rulers[0].characterId)?.name;
    sentences.push(
      `La partie Crusader Kings III de ${who} court de ${ck3Start} à ${ck3End ?? '…'} ` +
        `et compte ${count} souverain${count > 1 ? 's' : ''} du joueur` +
        (realm ? `, d’abord à la tête de « ${realm} »` : '') +
        '.',
    );
  }

  if (eu4 && eu4Start !== null) {
    sentences.push(
      `La partie Europa Universalis IV de ${eu4.playerName || 'le joueur'} dirige « ${eu4.country} » ` +
        `de ${eu4Start} à ${eu4End ?? '…'}.`,
    );
  }

  if (ck3End !== null && eu4Start !== null) {
    if (eu4Start > ck3End) {
      sentences.push(
        `Une lacune de ${eu4Start - ck3End} ans, de ${ck3End} à ${eu4Start}, sépare la fin de la partie CK3 ` +
          'du début de la partie EU4.',
      );
    } else if (eu4Start < ck3End) {
      sentences.push(`Les deux parties se recouvrent de ${eu4Start} à ${ck3End}.`);
    }
  }

  if (sentences.length === 0) sentences.push('Aucune partie n’est chargée pour le moment.');
  return h('p', { class: 'home-intro home-wide' }, sentences.join(' '));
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
  if (lo === null || hi === null || hi <= lo) return muted('Frise indisponible : dates manquantes.');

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
          label: 'Lacune',
          title: `Lacune : ${ckYear(ck3.current)} – ${ckYear(eu4.start)}`,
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
        title: `${name}${m.dynasty ? ` (${m.dynasty})` : ''} : ${ckYear(m.from) ?? '?'} – ${
          ckYear(m.to) ?? 'aujourd’hui'
        }`,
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
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) {
    ticks.push(h('span', { class: 'home-tick', style: `left:${pct(t).toFixed(3)}%` }, String(t)));
  }

  const legend = [];
  if (ck3Items.length) legend.push(h('span', { class: 'home-legend-ck3' }, 'Souverains du joueur (CK3)'));
  if (eu4Items.length) legend.push(h('span', { class: 'home-legend-eu4' }, 'Souverains du pays (EU4)'));
  if (ck3Items.some((i) => i.kind === 'gap')) legend.push(h('span', { class: 'home-legend-gap' }, 'Lacune'));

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
        kind: 'Souverain du joueur (CK3)',
        title: r.name,
        href: `#/character/${r.characterId}`,
        facts: [
          ['Règne', `${ckDate(r.start)} – ${r.end ? ckDate(r.end) : '…'}`],
          ['Maison', r.house],
          ['Royaume', ck3.realms.get(r.characterId)?.name],
        ],
      });
    }
  }
  if (eu4) {
    for (const m of eu4.monarchs) {
      pool.push({
        kind: 'Souverain du joueur (EU4)',
        title: m.monarch_name || m.name || '?',
        href: eu4.tag ? `#/eu4/country/${eu4.tag}` : null,
        facts: [
          ['Règne', `${ckDate(m.date)} – ${m.reign_end ? ckDate(m.reign_end) : ckDate(eu4.end)}`],
          ['Dynastie', m.dynasty],
          ['Pays', eu4.country],
        ],
      });
    }
  }
  if (hasGame('ck3') && hasGame('eu4')) {
    for (const s of await allStates()) {
      pool.push({
        kind: 'État commun',
        title: s.eu4Name || s.ck3Name,
        href: `#/etat/${s.tag}`,
        facts: [
          ['Royaume CK3', s.ck3Name],
          ['Rang', TIER_FR[s.ck3Tier] ?? null],
        ],
      });
    }
  }

  if (pool.length === 0) return muted('Aucun article disponible.');
  const item = pool[dayOfYear(new Date()) % pool.length];
  const facts = item.facts.filter(([, value]) => value && value !== '—');
  return h(
    'div',
    { class: 'home-aotd' },
    h('p', null, h('span', { class: 'muted' }, item.kind), ' · ', h('strong', null, item.title)),
    h('ul', { class: 'home-facts' }, facts.map(([label, value]) => h('li', null, `${label} : ${value}`))),
    h('p', null, linkTo(item.href, 'Lire l’article')),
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
    'Le plus long règne d’un souverain du joueur : ',
    linkTo(`#/character/${best.characterId}`, best.name),
    ` (${Math.round(best.years)} ans, de ${ckYear(best.start)} à ${ckYear(best.end)}).`,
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
    'La bataille la plus meurtrière de la partie EU4 : ',
    maybeLink(href, row.name || 'bataille sans nom'),
    ` (${ckYear(row.date) ?? '?'}), avec ${fmt(row.total)} pertes.`,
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
    'La guerre qui a réuni le plus de belligérants : ',
    linkTo(`#/eu4/war/${Number(row.id)}`, row.name || `Guerre ${row.id}`),
    `, avec ${fmt(row.n)} participants.`,
  );
}

async function factBiggestDynasty() {
  const [row] = await query('SELECT id, name, members FROM dynasties ORDER BY members DESC NULLS LAST LIMIT 1');
  if (!row) return null;
  return h(
    'li',
    null,
    'La dynastie la plus nombreuse : ',
    linkTo(`#/dynasty/${Number(row.id)}`, row.name || `Dynastie ${row.id}`),
    `, avec ${fmt(row.members)} membres.`,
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
    'La province qui a le plus changé de mains : ',
    linkTo(`#/eu4/province/${Number(row.id)}`, row.name || `Province ${row.id}`),
    `, avec ${fmt(row.n)} changements de propriétaire.`,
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
    'Le souverain qui a vécu le plus longtemps : ',
    maybeLink(best.tag ? `#/eu4/country/${best.tag}` : null, best.name),
    ` (${best.country || best.tag || '?'}), mort à ${best.age} ans.`,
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
  if (items.length === 0) return muted('Aucun fait disponible.');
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
    if (c.birth) events.push({ date: c.birth, text: `Naissance de ${name}`, href });
    if (c.dead && c.death) events.push({ date: c.death, text: `Mort de ${name}`, href });
  }
  for (const b of battles) {
    events.push({
      date: b.date,
      text: `Bataille : ${b.name ?? '?'}`,
      href: b.war_id === null || b.war_id === undefined ? null : `#/eu4/war/${Number(b.war_id)}`,
    });
  }
  for (const w of wars) {
    events.push({ date: w.start_date, text: `Début de la guerre : ${w.name ?? '?'}`, href: `#/eu4/war/${Number(w.id)}` });
  }
  for (const m of monarchs) {
    events.push({
      date: m.date,
      text: `Avènement de ${m.name ?? '?'}${m.country || m.tag ? ` (${m.country || m.tag})` : ''}`,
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
  if (byDay.size === 0) return muted('Aucun événement daté.');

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
        note = `Aucun événement ce jour-là ; le plus proche suivant est le ${d.getDate()} ${MONTHS[d.getMonth()]}.`;
        break;
      }
    }
  }
  if (!events) return muted('Aucun événement daté.');

  const shown = [...events].sort((a, b) => a.year - b.year).slice(0, EVENT_LIMIT);
  return h(
    'div',
    null,
    h('p', null, h('strong', null, `Un ${today.getDate()} ${MONTHS[today.getMonth()]}`)),
    note ? muted(note) : null,
    h(
      'ul',
      { class: 'home-events' },
      shown.map((e) => h('li', null, `${e.year} : `, maybeLink(e.href, e.text))),
    ),
  );
}

// Counts and links of one game's portal card.
const PORTAL_LINKS = {
  ck3: [
    ['Lignée du joueur', '#/lineage'],
    ['Chronique', '#/chronicle'],
    ['Carte', '#/map'],
  ],
  eu4: [
    ['Accueil EU4', '#/eu4'],
    ['Pays', '#/eu4/countries'],
    ['Guerres', '#/guerres?jeu=eu4'],
    ['Carte', '#/eu4/map'],
  ],
};

async function portalStats(key) {
  if (key === 'ck3') {
    const [r] = await query(
      'SELECT (SELECT COUNT(*) FROM characters) AS characters, ' +
        '(SELECT COUNT(*) FROM dynasties) AS dynasties, (SELECT COUNT(*) FROM titles) AS titles',
    );
    return [
      ['Personnages', r.characters],
      ['Dynasties', r.dynasties],
      ['Titres', r.titles],
    ];
  }
  const [r] = await query(
    'SELECT (SELECT COUNT(*) FROM eu4_countries) AS countries, ' +
      '(SELECT COUNT(*) FROM eu4_wars) AS wars, (SELECT COUNT(*) FROM eu4_battles) AS battles',
  );
  return [
    ['Pays', r.countries],
    ['Guerres', r.wars],
    ['Batailles', r.battles],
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
        stats.map(([label, value]) => h('li', null, `${label} : ${fmt(value)}`)),
      )
    : muted('Statistiques indisponibles.');
  return portalCardShell([key], GAME_INFO[key]?.label ?? key, body, PORTAL_LINKS[key] ?? []);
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
    ? h('p', null, `${fmt(counts.states)} états et ${fmt(counts.dynasties)} dynasties en commun.`)
    : muted('Statistiques indisponibles.');
  return portalCardShell(['ck3', 'eu4'], 'Pages communes', body, [['Index des pages communes', '#/etats']]);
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
    panel('Frise chronologique', { wide: true }, () => buildFrise(ck3, eu4)),
    panel('Article du jour', {}, () => buildArticleOfDay(ck3, eu4)),
    panel('Éphéméride', {}, buildEphemeride),
    panel('Le saviez-vous ?', { wide: true }, () => buildFacts(ctx)),
    panel('Portails', { wide: true }, buildPortals),
  ]);

  const page = article(
    'Chronique',
    { tagline: 'Page d’accueil de la chronique', lead: intro },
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
