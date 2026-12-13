// Fact sheet and LLM prompt for the AI-written history of an EU4 country page.
import { BIO_OUTPUT_FORMAT } from '../core/bio.js';
import { incomeBreakdown } from './economy.js';

// Caps keep the fact sheet compact enough for the prompt.
const MAX_WARS = 60;
const MAX_PROVINCES = 40;
const MAX_DIPLOMACY = 40;
const OPINIONS_PER_SIDE = 5; // best and worst opinions, each
const TREND_POINTS = 6; // evenly spaced years in ledger_trend

// Raw wars.outcome codes, written in English for the model. Other values are passed through as they are.
const OUTCOME_TEXT = {
  1: 'white peace',
  2: 'attackers victorious',
  3: 'defenders victorious',
};

// Order in which relations are kept when the list is capped: the most telling kinds first.
const DIPLOMACY_RANK = {
  alliance: 0,
  royal_marriage: 1,
  overlord: 2,
  subject: 3,
  rival: 4,
  guarantee_given: 5,
  guarantee_received: 6,
  military_access: 7,
  casus_belli_held: 8,
  casus_belli_suffered: 9,
};

const n = (v) => Number(v) || 0;
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

// Relations of the country, phrased from its point of view. In eu4_diplomacy, `first` is the actor:
// for a dependency, first is the overlord and second the subject; for a guarantee, first is the guarantor;
// for a casus belli, first holds it against second. `rows` come from relationsOf(tag).
function diplomacyFacts(tag, rows) {
  const seen = new Set();
  const out = [];
  for (const r of rows ?? []) {
    const outgoing = r.first === tag;
    const incoming = r.second === tag;
    if (outgoing === incoming) continue; // self relation, or a row that does not involve the tag
    const otherTag = outgoing ? r.second : r.first;
    const otherName = outgoing ? r.second_name : r.first_name;
    if (!otherTag) continue;

    let kind = r.kind ?? 'other';
    let detail = null;
    switch (r.kind) {
      case 'alliance':
      case 'royal_marriage':
      case 'rival':
        break;
      case 'dependency':
        // Outgoing: this country is the overlord of otherTag. Incoming: this country is a subject.
        kind = outgoing ? 'subject' : 'overlord';
        detail = outgoing ? r.subject_type_name || r.subject_type || null : null;
        break;
      case 'guarantee':
        kind = outgoing ? 'guarantee_given' : 'guarantee_received';
        break;
      case 'casus_belli':
        kind = outgoing ? 'casus_belli_held' : 'casus_belli_suffered';
        detail = r.cb_type_name || r.cb_type || null;
        break;
      default:
        // Other kinds (military access, ...) keep their raw name.
        break;
    }

    // Rivalries are stored once per direction: keep one entry per kind and country.
    const key = `${kind}|${otherTag}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      kind,
      other_tag: otherTag,
      other_name: otherName || otherTag,
      since: r.start_date ?? null,
      detail,
    });
  }
  out.sort((a, b) => (DIPLOMACY_RANK[a.kind] ?? 10) - (DIPLOMACY_RANK[b.kind] ?? 10));
  return out.slice(0, MAX_DIPLOMACY);
}

// Opinions of this country towards the others (opinionsOf: relation rows where tag is this country).
// `opinions` is the Map from opinionsOf. Returns the 5 best, then the 5 worst (worst first), or [].
function opinionFacts(tag, opinions) {
  if (!(opinions instanceof Map)) return [];
  const ranked = [...opinions]
    .filter(([target]) => target !== tag)
    .sort((a, b) => b[1].opinion - a[1].opinion);
  const best = ranked.slice(0, OPINIONS_PER_SIDE);
  const worst = ranked.slice(best.length).slice(-OPINIONS_PER_SIDE).reverse();
  return [...best, ...worst].map(([target, o]) => ({
    tag: target,
    name: o.name ?? target,
    opinion: o.opinion,
    // Attitude key without its attitude_ prefix, e.g. 'friendly'.
    attitude: o.attitude ? String(o.attitude).replace(/^attitude_/, '') : null,
  }));
}

// Economy snapshot from the eu4_country_economy row.
function economyFacts(e) {
  if (!e) return null;
  return {
    treasury: num(e.treasury),
    monthly_income: num(e.monthly_income),
    income_breakdown: incomeBreakdown(e.last_month_income_table),
    loans: num(e.loans),
    debt: num(e.debt),
    inflation: num(e.inflation),
    mercantilism: num(e.mercantilism),
    development: num(e.development),
    prestige: num(e.prestige),
    stability: num(e.stability),
    great_power_rank: num(e.score_place),
    regiments: num(e.regiments),
    ships: num(e.ships),
    // Stored in thousands of men in the save; converted to men.
    manpower: e.manpower == null ? null : Number(e.manpower) * 1000,
  };
}

// Up to `count` points spread evenly over a sorted list, first and last included.
function pickEvenly(points, count) {
  if (points.length <= count) return points;
  const picked = [];
  for (let i = 0; i < count; i++) {
    picked.push(points[Math.round((i * (points.length - 1)) / (count - 1))]);
  }
  return picked;
}

// Income and score of the annual ledger (eu4_ledger rows) at evenly spaced years.
function ledgerTrend(rows) {
  const trend = {};
  for (const statistic of ['income', 'score']) {
    const points = (rows ?? [])
      .filter((r) => r.statistic === statistic && r.value !== null && r.value !== undefined)
      .map((r) => ({ year: Number(r.year), value: Number(r.value) }))
      .filter((p) => Number.isFinite(p.year) && Number.isFinite(p.value))
      .sort((a, b) => a.year - b.year);
    trend[statistic] = pickEvenly(points, TREND_POINTS);
  }
  return trend;
}

// Fact sheet of a country, built from the data country.js already loads.
// `data` holds: country (row of eu4_countries), monarchs and heirs (rows of eu4_rulers),
// wars (rows of countryWars, most recent first), provinces (rows of ownedProvinces, by development),
// diplomacy (rows of relationsOf), opinions (Map from opinionsOf), economy (row of eu4_country_economy),
// ledger (rows of eu4_ledger for income and score) and gameDate (eu4_meta.date).
// Missing tables arrive as null or empty and simply leave their fields empty.
export function countryFacts({
  country,
  monarchs = [],
  heirs = [],
  wars = [],
  provinces = [],
  diplomacy = [],
  opinions = null,
  economy = null,
  ledger = [],
  gameDate = null,
}) {
  const c = country ?? {};
  return {
    game_date: gameDate,
    // Diplomacy, opinions and economy describe the country's state at game_date, not dated events.
    state_note: 'diplomacy, opinions and economy are the state at game_date; ledger_trend gives yearly values',
    country: {
      tag: c.tag ?? null,
      name: c.name ?? null,
      adjective: c.adjective ?? null,
      government: c.government ?? null,
      government_rank: c.government_rank ?? null,
      culture: c.culture ?? null,
      religion: c.religion ?? null,
      technology_group: c.technology_group ?? null,
      capital: c.capital != null ? { id: c.capital, name: c.capital_name ?? null } : null,
      is_player: Boolean(c.is_player),
      num_of_cities: c.num_of_cities ?? null,
    },
    monarchs: monarchs.map((r) => ({
      id: r.id ?? null,
      name: r.monarch_name || r.name || null,
      dynasty: r.dynasty ?? null,
      reign_start: r.date ?? null,
      reign_end: r.reign_end ?? null,
      adm: r.adm ?? null,
      dip: r.dip ?? null,
      mil: r.mil ?? null,
    })),
    heirs_and_consorts: heirs.map((r) => ({
      id: r.id ?? null,
      name: r.monarch_name || r.name || null,
      role: r.kind ?? null,
      dynasty: r.dynasty ?? null,
      since: r.date ?? null,
    })),
    wars: wars.slice(0, MAX_WARS).map((w) => ({
      id: w.id,
      name: w.name ?? null,
      start: w.start_date ?? null,
      end: w.end_date ?? null,
      side: w.side ?? null,
      outcome: w.outcome == null ? null : OUTCOME_TEXT[String(w.outcome).trim()] ?? String(w.outcome),
      losses: n(w.losses),
    })),
    // Current ownership only: the save does not give the history of province transfers.
    owned_provinces_now: provinces.slice(0, MAX_PROVINCES).map((p) => ({
      id: p.id,
      name: p.name ?? null,
      development: n(p.base_tax) + n(p.base_production) + n(p.base_manpower),
    })),
    owned_provinces_count: provinces.length,
    // Relations with other countries at game_date. other_tag and other_name identify the country.
    // `detail` gives the subject type (subject) or the casus belli type (casus_belli_*).
    diplomacy: diplomacyFacts(c.tag, diplomacy),
    // Opinions of this country towards other countries (not the reverse). attitude is the save's key without its prefix.
    opinions: opinionFacts(c.tag, opinions),
    economy: economyFacts(economy),
    ledger_trend: ledgerTrend(ledger),
  };
}

const SYSTEM = `You are an encyclopedia writer. You write the history article of a country from an alternate history built from Europa Universalis IV campaigns, in the style of Wikipedia: neutral and factual tone, past tense, third person. You write the article twice: once in English, then once in French.

Rules:
1. Base the article on the facts of the JSON fact sheet. You may embellish some transitions to make the narrative flow, but stay faithful to the facts described: never contradict them, and never invent dates, places, rulers, battles or outcomes.
2. Dates in the fact sheet are written Year.Month.Day. Give them as years or in full, never in that raw form.
3. If a piece of information is missing, do not mention it, and do not point out that it is missing.
4. Structure: one introductory paragraph, then "##" sections chosen among: Origins, Rulers, Wars and conflicts, Territorial evolution, Diplomacy, Economy and trade, Situation in <game year> (in French: Origines, Souverains, Guerres et conflits, Évolution territoriale, Diplomatie, Économie et commerce, Situation en <année>). Use the game year of the fact sheet for the last heading. Keep only the sections you have material for.
5. Length: 450 to 1000 words per language, depending on how rich the fact sheet is.
6. When you mention a country, a ruler, a province or a war of the fact sheet, write [[country:TAG|Name]], [[ruler:ID|Name]], [[province:ID|Name]] or [[war:ID|Name]] with its ID from the fact sheet. Diplomacy and opinion entries give the other_tag and other_name of each country. Keep personal names and province names as written in the fact sheet; you may translate titles and generic labels.
7. Answer only in Markdown (paragraphs, ##, bold, italics). No tables, no infobox, no preamble.
8. When the fact sheet has diplomacy or economy data, cover them: alliances, royal marriages, subjects and overlord, rivalries; income sources and trade share, mercantilism, fleet. They are central to an EU4 country. Present them as the situation at the game date, not as events with invented dates.`;

export const COUNTRY_PROMPT = {
  system: `${SYSTEM}\n\n${BIO_OUTPUT_FORMAT}`,
  // User message: the fact sheet as a fenced JSON block.
  user: (facts) =>
    'Write the history article of this country from the following fact sheet:\n\n```json\n' +
    JSON.stringify(facts, null, 2) +
    '\n```',
};
