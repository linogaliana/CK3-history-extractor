// Editorial prose of the EU4 ruler page: the lead (two paragraphs) and one intro sentence before each list.
// Deterministic (no AI): every sentence is assembled from the eu4_rulers row, the wars of the reign and the
// game date of the save. Missing facts drop their clause instead of printing a placeholder.
import { makeT } from '../core/i18n.js';
import { ckDate, ckYear } from '../core/ui.js';
import { asList } from './rulerBio.js';

const t = makeT({
  fr: {
    birthYear: '(né en {year})',
    deathYear: '(mort en {year})',
    lifeYears: '({birth} – {death})',
    dynasty: ', de la dynastie de {dynasty}',
    roleMonarchM: 'est un souverain de {country}',
    roleMonarchF: 'est une souveraine de {country}',
    roleHeirM: 'est héritier du trône de {country}',
    roleHeirF: 'est héritière du trône de {country}',
    roleQueen: 'est reine consort de {country}',
    roleConsortM: 'est consort de {country}',
    roleConsortF: 'est consorte de {country}',
    accedeM: 'Il monte sur le trône le {date}',
    accedeF: 'Elle monte sur le trône le {date}',
    ageAt: ', à {n} {years}',
    reignFor: ', et règne {n} {years}',
    reignSince: ', et règne depuis {n} {years}',
    untilDeathM: ', jusqu’à sa mort',
    untilDeathF: ', jusqu’à sa mort',
    untilYear: ', jusqu’en {year}',
    years: (p) => (p.n === 1 ? 'an' : 'ans'),
    nounAdm: (p) => (p.f ? 'administratrice' : 'administrateur'),
    nounDip: 'diplomate',
    nounMil: (p) => (p.f ? 'cheffe de guerre' : 'chef de guerre'),
    q6: (p) => (p.f ? 'exceptionnelle' : 'exceptionnel'),
    q5: 'remarquable',
    q4: 'habile',
    q3: 'honnête',
    q2: 'médiocre',
    domAdm: 'en administration',
    domDip: 'en diplomatie',
    domMil: 'dans le domaine militaire',
    skillMain: (p) => `${cap(p.noun)} ${p.qual} (${p.v} ${p.dom})`,
    scorePart: '{dom} ({v})',
    modestM: 'il se montre plus modeste',
    modestF: 'elle se montre plus modeste',
    eqM: 'il est tout aussi à l’aise',
    eqF: 'elle est tout aussi à l’aise',
    personalityM: 'On lui prête un tempérament {traits}.',
    personalityF: 'On lui prête un tempérament {traits}.',
    declaredM: 'Il déclare lui-même {n} {wars}.',
    declaredF: 'Elle déclare elle-même {n} {wars}.',
    warWord: (p) => (p.n === 1 ? 'guerre' : 'guerres'),
    joinLast: ' et ',
    succeedsBothM: 'Il succède à {pred} et a pour successeur {succ}.',
    succeedsBothF: 'Elle succède à {pred} et a pour successeur {succ}.',
    succeedsM: 'Il succède à {pred}.',
    succeedsF: 'Elle succède à {pred}.',
    hasSuccM: 'Il a pour successeur {succ}.',
    hasSuccF: 'Elle a pour successeur {succ}.',
    warsCount: (p) => `Le règne compte ${p.n} ${p.n === 1 ? 'guerre' : 'guerres'}`,
    warsParts: ' : {parts}',
    victories: (p) => `${p.n} ${p.n === 1 ? 'victoire' : 'victoires'}`,
    defeats: (p) => `${p.n} ${p.n === 1 ? 'défaite' : 'défaites'}`,
    whitePeaces: (p) => `${p.n} ${p.n === 1 ? 'paix blanche' : 'paix blanches'}`,
    ongoingWars: (p) => `${p.n} en cours`,
    heirsCount: (p) => `${p.n} ${p.n === 1 ? 'héritier' : 'héritiers'}`,
    consortsCount: (p) => `${p.n} ${p.n === 1 ? 'consort' : 'consorts'}`,
    familyIntro: 'Pendant son règne, on compte {parts}.',
  },
  en: {
    birthYear: '(born {year})',
    deathYear: '(died {year})',
    lifeYears: '({birth} – {death})',
    dynasty: ', of the {dynasty} dynasty',
    roleMonarchM: 'was a ruler of {country}',
    roleMonarchF: 'was a ruler of {country}',
    roleHeirM: 'was heir to the throne of {country}',
    roleHeirF: 'was heir to the throne of {country}',
    roleQueen: 'was queen consort of {country}',
    roleConsortM: 'was consort of {country}',
    roleConsortF: 'was consort of {country}',
    accedeM: 'He ascended the throne on {date}',
    accedeF: 'She ascended the throne on {date}',
    ageAt: ', at age {n}',
    reignFor: ', and reigned for {n} {years}',
    reignSince: ', and has reigned for {n} {years}',
    untilDeathM: ', until his death',
    untilDeathF: ', until her death',
    untilYear: ', until {year}',
    years: (p) => (p.n === 1 ? 'year' : 'years'),
    nounAdm: 'administrator',
    nounDip: 'diplomat',
    nounMil: 'war leader',
    q6: 'outstanding',
    q5: 'remarkable',
    q4: 'able',
    q3: 'fair',
    q2: 'poor',
    domAdm: 'in administration',
    domDip: 'in diplomacy',
    domMil: 'in military affairs',
    skillMain: (p) => `${/^[aeiou]/i.test(p.qual) ? 'An' : 'A'} ${p.qual} ${p.noun} (${p.v} ${p.dom})`,
    scorePart: '{dom} ({v})',
    modestM: 'he was more modest',
    modestF: 'she was more modest',
    eqM: 'he was just as comfortable',
    eqF: 'she was just as comfortable',
    personalityM: 'He was described as {traits}.',
    personalityF: 'She was described as {traits}.',
    declaredM: 'He personally declared {n} {wars}.',
    declaredF: 'She personally declared {n} {wars}.',
    warWord: (p) => (p.n === 1 ? 'war' : 'wars'),
    joinLast: ' and ',
    succeedsBothM: 'He succeeded {pred} and was succeeded by {succ}.',
    succeedsBothF: 'She succeeded {pred} and was succeeded by {succ}.',
    succeedsM: 'He succeeded {pred}.',
    succeedsF: 'She succeeded {pred}.',
    hasSuccM: 'He was succeeded by {succ}.',
    hasSuccF: 'She was succeeded by {succ}.',
    warsCount: (p) => `The reign saw ${p.n} ${p.n === 1 ? 'war' : 'wars'}`,
    warsParts: ': {parts}',
    victories: (p) => `${p.n} ${p.n === 1 ? 'victory' : 'victories'}`,
    defeats: (p) => `${p.n} ${p.n === 1 ? 'defeat' : 'defeats'}`,
    whitePeaces: (p) => `${p.n} ${p.n === 1 ? 'white peace' : 'white peaces'}`,
    ongoingWars: (p) => `${p.n} ongoing`,
    heirsCount: (p) => `${p.n} ${p.n === 1 ? 'heir' : 'heirs'}`,
    consortsCount: (p) => `${p.n} ${p.n === 1 ? 'consort' : 'consorts'}`,
    familyIntro: 'During the reign, the known family included {parts}.',
  },
});

// Upper-cases the first letter (French sentence start).
function cap(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// 'Y.M.D' to [y, m, d], or null when the value is missing or malformed.
function parseDate(s) {
  const m = /^(-?\d+)\.(\d+)\.(\d+)$/.exec(String(s ?? '').trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function sameDay(a, b) {
  const pa = parseDate(a);
  const pb = parseDate(b);
  return Boolean(pa && pb && pa[0] === pb[0] && pa[1] === pb[1] && pa[2] === pb[2]);
}

// Whole years from one date to another, or null when a date is missing or the order is reversed.
function yearsBetween(a, b) {
  const pa = parseDate(a);
  const pb = parseDate(b);
  if (!pa || !pb) return null;
  let years = pb[0] - pa[0];
  if (pb[1] < pa[1] || (pb[1] === pa[1] && pb[2] < pa[2])) years -= 1;
  return years < 0 ? null : years;
}

// Joins items as "a, b et c" (or "a, b and c").
function joinList(items) {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')}${t('joinLast')}${items[items.length - 1]}`;
}

// A skill score as a number in 0..6, or null when absent.
function scoreOf(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const ROLE_KEY = {
  monarch: { M: 'roleMonarchM', F: 'roleMonarchF' },
  heir: { M: 'roleHeirM', F: 'roleHeirF' },
  queen: { M: 'roleQueen', F: 'roleQueen' },
  consort: { M: 'roleConsortM', F: 'roleConsortF' },
};

const NOUN_KEY = { adm: 'nounAdm', dip: 'nounDip', mil: 'nounMil' };
const DOM_KEY = { adm: 'domAdm', dip: 'domDip', mil: 'domMil' };

// Qualifier of a skill score: 6 exceptional down to 2 and under poor.
function qualifierKey(v) {
  if (v >= 6) return 'q6';
  if (v >= 5) return 'q5';
  if (v >= 4) return 'q4';
  if (v >= 3) return 'q3';
  return 'q2';
}

// Sentences on the ADM/DIP/MIL scores. All-zero scores are the placeholder of historical rulers: skipped.
function skillText(ruler, female) {
  const scores = [
    { key: 'adm', value: scoreOf(ruler.adm) },
    { key: 'dip', value: scoreOf(ruler.dip) },
    { key: 'mil', value: scoreOf(ruler.mil) },
  ].filter((s) => s.value !== null);
  if (scores.length === 0) return '';
  const top = Math.max(...scores.map((s) => s.value));
  if (top <= 0) return '';

  const best = scores.find((s) => s.value === top);
  const others = scores.filter((s) => s !== best);
  const lower = others.filter((s) => s.value < top);
  const equal = others.filter((s) => s.value === top);
  const part = (s) => t('scorePart', { dom: t(DOM_KEY[s.key]), v: s.value });

  let text = t('skillMain', {
    noun: t(NOUN_KEY[best.key], { f: female }),
    qual: t(qualifierKey(top), { f: female }),
    v: top,
    dom: t(DOM_KEY[best.key]),
  });
  if (lower.length) text += `, ${t(female ? 'modestF' : 'modestM')} ${joinList(lower.map(part))}`;
  text += '.';
  if (equal.length) text += ` ${t(female ? 'eqF' : 'eqM')} ${joinList(equal.map(part))}.`;
  return text;
}

// Sentence on the personality traits of the ruler. Empty when there are none.
function personalityText(ruler, female) {
  const traits = asList(ruler.personality_names)
    .map((s) => String(s ?? '').trim().toLowerCase())
    .filter(Boolean);
  if (traits.length === 0) return '';
  return t(female ? 'personalityF' : 'personalityM', { traits: joinList(traits) });
}

// Sentence on the wars the ruler declared personally. Empty when there are none.
function declaredText(ruler, female) {
  const n = asList(ruler.declared_wars).length;
  if (n === 0) return '';
  return t(female ? 'declaredF' : 'declaredM', { n, wars: t('warWord', { n }) });
}

// Lead of the ruler page, as two paragraphs.
//   opening: text that follows the bold name in the first paragraph (it starts with a space or a comma).
//   detail:  the second paragraph (skills, personality, declared wars), or '' when there is nothing to say.
// ruler: the main eu4_rulers row; countryName: display name of the country; gameDate: 'Y.M.D' of the save or null.
export function rulerLead({ ruler, countryName, gameDate }) {
  const female = Boolean(ruler.female);
  const isMonarch = ruler.kind === 'monarch';

  const birthYear = ckYear(ruler.birth_date);
  const deathYear = ckYear(ruler.death_date);
  let life = '';
  if (birthYear !== null && deathYear !== null) life = t('lifeYears', { birth: birthYear, death: deathYear });
  else if (birthYear !== null) life = t('birthYear', { year: birthYear });
  else if (deathYear !== null) life = t('deathYear', { year: deathYear });
  const dynasty = ruler.dynasty ? t('dynasty', { dynasty: ruler.dynasty }) : '';
  const identity = `${life ? ` ${life}` : ''}${dynasty}`;
  const roleKeys = ROLE_KEY[ruler.kind] ?? ROLE_KEY.consort;
  const role = t(roleKeys[female ? 'F' : 'M'], { country: countryName });
  let opening = identity ? `${identity}, ${role}.` : ` ${role}.`;

  // Accession, age and reign length: only for a monarch with a known accession date.
  if (isMonarch && parseDate(ruler.date)) {
    const pieces = [t(female ? 'accedeF' : 'accedeM', { date: ckDate(ruler.date) })];
    const age = yearsBetween(ruler.birth_date, ruler.date);
    if (age !== null) pieces.push(t('ageAt', { n: age, years: t('years', { n: age }) }));

    // The reign ends at reign_end, or at the death when the save has no reign_end; it is open when neither is known.
    const end = parseDate(ruler.reign_end) ? ruler.reign_end : parseDate(ruler.death_date) ? ruler.death_date : null;
    if (end) {
      const length = yearsBetween(ruler.date, end);
      if (length !== null) pieces.push(t('reignFor', { n: length, years: t('years', { n: length }) }));
      if (ruler.death_date && sameDay(end, ruler.death_date)) {
        pieces.push(t(female ? 'untilDeathF' : 'untilDeathM'));
      } else if (ckYear(end) !== null) {
        pieces.push(t('untilYear', { year: ckYear(end) }));
      }
    } else {
      const length = yearsBetween(ruler.date, gameDate);
      if (length !== null) pieces.push(t('reignSince', { n: length, years: t('years', { n: length }) }));
    }
    opening += ` ${pieces.join('')}.`;
  }

  const detail = [skillText(ruler, female), personalityText(ruler, female), declaredText(ruler, female)]
    .filter(Boolean)
    .join(' ');
  return { opening, detail };
}

// Intro sentence before the succession list. null when there is neither predecessor nor successor.
export function successionIntro({ female, predecessor, successor }) {
  if (!predecessor && !successor) return null;
  if (predecessor && successor) {
    return t(female ? 'succeedsBothF' : 'succeedsBothM', { pred: predecessor, succ: successor });
  }
  if (predecessor) return t(female ? 'succeedsF' : 'succeedsM', { pred: predecessor });
  return t(female ? 'hasSuccF' : 'hasSuccM', { succ: successor });
}

// Raw wars.outcome codes, with the side of the country: '1' white peace, '2' attackers won, '3' defenders won.
// Returns 'ongoing', 'victory', 'defeat', 'white' or null (unknown).
function warOutcome(war) {
  if (!war.end_date && war.active) return 'ongoing';
  const code = String(war.outcome ?? '').trim();
  if (code === '1') return 'white';
  if (code === '2') return war.side === 'attacker' ? 'victory' : war.side === 'defender' ? 'defeat' : null;
  if (code === '3') return war.side === 'defender' ? 'victory' : war.side === 'attacker' ? 'defeat' : null;
  return null;
}

// Intro sentence before the wars list: the count, then the victories, defeats, white peaces and ongoing wars.
// null when the reign had no war.
export function warsIntro(wars) {
  const rows = wars ?? [];
  if (rows.length === 0) return null;
  const counts = { victory: 0, defeat: 0, white: 0, ongoing: 0 };
  for (const war of rows) {
    const kind = warOutcome(war);
    if (kind) counts[kind] += 1;
  }
  const parts = [];
  if (counts.victory) parts.push(t('victories', { n: counts.victory }));
  if (counts.defeat) parts.push(t('defeats', { n: counts.defeat }));
  if (counts.white) parts.push(t('whitePeaces', { n: counts.white }));
  if (counts.ongoing) parts.push(t('ongoingWars', { n: counts.ongoing }));
  const head = t('warsCount', { n: rows.length });
  return parts.length ? `${head}${t('warsParts', { parts: joinList(parts) })}.` : `${head}.`;
}

// Intro sentence before the family list: the heirs and consorts of the reign. null when there are none.
export function familyIntro(family) {
  const rows = family ?? [];
  const heirs = rows.filter((f) => f.kind === 'heir').length;
  const consorts = rows.filter((f) => f.kind === 'queen' || f.kind === 'consort').length;
  const parts = [];
  if (heirs) parts.push(t('heirsCount', { n: heirs }));
  if (consorts) parts.push(t('consortsCount', { n: consorts }));
  if (parts.length === 0) return null;
  return t('familyIntro', { parts: joinList(parts) });
}
