// Fact sheet and LLM prompt of the EU4 ruler biography (the "Récit biographique" section of a ruler page).
import { BIO_OUTPUT_FORMAT } from '../core/bio.js';

// Raw wars.outcome codes, in English for the prompt (the model writes both languages itself).
const OUTCOME_EN = {
  1: 'white peace',
  2: 'attackers victorious',
  3: 'defenders victorious',
};

const outcomeOf = (raw) => {
  if (raw === null || raw === undefined) return null;
  const key = String(raw).trim();
  if (key === '') return null;
  return OUTCOME_EN[key] ?? key;
};

const orNull = (v) => (v === null || v === undefined || v === '' ? null : v);

// DuckDB list columns come back as arrays or as Arrow vectors; a missing column gives an empty list.
export function asList(v) {
  if (v === null || v === undefined) return [];
  if (Array.isArray(v)) return v;
  if (typeof v.toArray === 'function') return Array.from(v.toArray());
  return Array.from(v);
}

// Compact, JSON-serialisable fact sheet. Ids are kept so that the model can write links.
// `data` comes from ruler.js: { ruler, country, predecessor, successor, wars, family, gameDate }.
//   ruler: the main eu4_rulers row of the page; wars: war rows of the reign (with `side`);
//   family: heir/consort rows of the reign; predecessor/successor: monarch rows of the same country.
export function rulerFacts(data) {
  const r = data.ruler;
  const c = data.country ?? {};
  const pick = (row) => (row ? { id: orNull(row.id), name: row.name } : null);
  return {
    ruler: {
      id: orNull(r.id),
      name: r.monarch_name || r.name || null,
      dynasty: orNull(r.dynasty),
      role: r.kind,
      birth: orNull(r.birth_date),
      death: orNull(r.death_date),
      reign_start: orNull(r.date),
      reign_end: orNull(r.reign_end),
      gender: r.female ? 'female' : 'male',
      adm: orNull(r.adm),
      dip: orNull(r.dip),
      mil: orNull(r.mil),
      culture: orNull(r.culture_name || r.culture),
      religion: orNull(r.religion_name || r.religion),
      personality_traits: asList(r.personality_names),
      declared_wars: asList(r.declared_wars),
    },
    country: {
      tag: r.tag,
      name: orNull(c.name),
      adjective: orNull(c.adjective),
      government: orNull(c.government),
      culture: orNull(c.culture),
      religion: orNull(c.religion),
    },
    predecessor: pick(data.predecessor),
    successor: pick(data.successor),
    game_date: orNull(data.gameDate),
    wars: (data.wars ?? []).map((w) => ({
      id: orNull(w.id),
      name: w.name || null,
      start: orNull(w.start_date),
      end: orNull(w.end_date),
      side: orNull(w.side),
      outcome: outcomeOf(w.outcome),
    })),
    family: (data.family ?? []).map((f) => ({
      id: orNull(f.id),
      name: f.monarch_name || f.name || null,
      role: f.kind,
      birth: orNull(f.birth_date),
      death: orNull(f.death_date),
    })),
  };
}

const SYSTEM_TEXT = `You are an encyclopedia writer. You write the biographical article of a ruler (a monarch, or an heir or consort of a country) from a Europa Universalis IV campaign, in the style of Wikipedia: neutral and factual tone, past tense, third person. The goal is to chronicle an alternate history built from players' campaigns. You write the article twice: once in English, then once in French.

Rules:
1. Base the article on the facts of the JSON fact sheet. You may embellish some events to make the narrative flow, but stay faithful to the facts described: never contradict them, and never change dates, places, relationships or outcomes.
2. The EU4 facts are sparse. Do not pad: write between 200 and 450 words per language, up to 550 when personality_traits and declared_wars are rich, and only as much as the facts support.
3. The fields adm, dip and mil are the ruler's administrative, diplomatic and military scores on a 0 to 6 scale. Interpret them as administrative, diplomatic and military talent (for example "a capable administrator"), never as numbers to recite at length.
4. If a piece of information is missing, do not mention it, and do not point out that it is missing. Never invent dates, places, battles, marriages or outcomes.
5. Structure: one introductory paragraph, then "##" sections chosen among: Accession, Reign, Personality, Wars and conflicts, Succession (in French: Accession au trône, Règne, Personnalité, Guerres et conflits, Succession). Keep only the sections you have material for.
6. Links: when you mention the ruler, a country, a province or a war of the fact sheet, write [[ruler:ID|Name]], [[country:TAG|Name]], [[province:ID|Name]] or [[war:ID|Name]], with the ID taken from the fact sheet. Skip the link when the fact sheet gives no ID. Keep personal names as written in the fact sheet.
7. The field personality_traits lists the ruler's character traits from the game (for example Calm, Just or Embezzler). They shape the portrait of the ruler, and belong in the Personality section when you write one. Never list them mechanically: describe the character through the narrative.
8. The field declared_wars lists the wars this ruler personally declared. Present them as the ruler's own decisions.
9. The field gender gives the ruler's gender. Use the matching forms throughout, including grammatical agreement in French for a female ruler.
10. Answer only in Markdown (paragraphs, ##, bold, italics). No tables, no infobox, no preamble.`;

// Prompt of the ruler biography: the system text, then the output format shared with the other biographies.
export const RULER_PROMPT = {
  system: `${SYSTEM_TEXT}\n\n${BIO_OUTPUT_FORMAT}`,
  user: (facts) =>
    'Write the biographical article of this ruler from the following fact sheet:\n\n```json\n' +
    JSON.stringify(facts, null, 2) +
    '\n```',
};
