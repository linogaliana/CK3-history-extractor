// Fact sheet and LLM prompt for the AI-written history of an EU4 country page.
import { BIO_OUTPUT_FORMAT } from '../core/bio.js';

// Caps keep the fact sheet compact enough for the prompt.
const MAX_WARS = 60;
const MAX_PROVINCES = 40;

// Raw wars.outcome codes, written in English for the model. Other values are passed through as they are.
const OUTCOME_TEXT = {
  1: 'white peace',
  2: 'attackers victorious',
  3: 'defenders victorious',
};

const n = (v) => Number(v) || 0;

// Fact sheet of a country, built from the data country.js already loads.
// `data` holds: country (row of eu4_countries), monarchs and heirs (rows of eu4_rulers),
// wars (rows of countryWars, most recent first), provinces (rows of ownedProvinces, by development)
// and gameDate (eu4_meta.date).
export function countryFacts({ country, monarchs = [], heirs = [], wars = [], provinces = [], gameDate = null }) {
  const c = country ?? {};
  return {
    game_date: gameDate,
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
  };
}

const SYSTEM = `You are an encyclopedia writer. You write the history article of a country from an alternate history built from Europa Universalis IV campaigns, in the style of Wikipedia: neutral and factual tone, past tense, third person. You write the article twice: once in English, then once in French.

Rules:
1. Base the article on the facts of the JSON fact sheet. You may embellish some transitions to make the narrative flow, but stay faithful to the facts described: never contradict them, and never invent dates, places, rulers, battles or outcomes.
2. Dates in the fact sheet are written Year.Month.Day. Give them as years or in full, never in that raw form.
3. If a piece of information is missing, do not mention it, and do not point out that it is missing.
4. Structure: one introductory paragraph, then "##" sections chosen among: Origins, Rulers, Wars and conflicts, Territorial evolution, Situation in <game year> (in French: Origines, Souverains, Guerres et conflits, Évolution territoriale, Situation en <année>). Use the game year of the fact sheet for the last heading. Keep only the sections you have material for.
5. Length: 350 to 800 words per language, depending on how rich the fact sheet is.
6. When you mention a country, a ruler, a province or a war of the fact sheet, write [[country:TAG|Name]], [[ruler:ID|Name]], [[province:ID|Name]] or [[war:ID|Name]] with its ID from the fact sheet. Keep personal names and province names as written in the fact sheet; you may translate titles and generic labels.
7. Answer only in Markdown (paragraphs, ##, bold, italics). No tables, no infobox, no preamble.`;

export const COUNTRY_PROMPT = {
  system: `${SYSTEM}\n\n${BIO_OUTPUT_FORMAT}`,
  // User message: the fact sheet as a fenced JSON block.
  user: (facts) =>
    'Write the history article of this country from the following fact sheet:\n\n```json\n' +
    JSON.stringify(facts, null, 2) +
    '\n```',
};
