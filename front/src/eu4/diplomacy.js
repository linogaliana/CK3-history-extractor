// EU4 diplomacy: labels, the relation queries shared by the country page, the diplomacy page
// and the diplomatic map mode, and the country page section. Tables are eu4_diplomacy,
// eu4_country_relations and eu4_countries; they may be absent in older extractions (callers catch errors).
import { query, sqlString } from '../core/db.js';
import { h, ckDate, section, subsection, wikitable } from '../core/ui.js';
import { countryWithFlag } from './links.js';
import { num, muted } from './format.js';
import { makeT, lang } from '../core/i18n.js';

const t = makeT({
  fr: {
    missing: 'Données diplomatiques absentes : relancez l’extracteur EU4.',
    casusBelli: 'Casus belli ({cb})',
    allyOf: 'Allié de',
    royalMarriageWith: 'Mariage royal avec',
    rivalOf: 'Rival de',
    subjectOf: '{kind} de',
    overlordOf: 'Suzerain de',
    guaranteedBy: 'Garanti par',
    guarantorOf: 'Garant de',
    militaryAccessWith: 'Accès militaire avec',
    kindWith: '{kind} avec',
    since: ' — depuis {date}',
    groupAllies: 'Alliés',
    groupMarriages: 'Mariages royaux',
    groupOverlords: 'Suzerain',
    groupSubjects: 'Sujets',
    groupGuaranteed: 'Garanties données',
    groupGuarantors: 'Garanti par',
    groupRivals: 'Rivaux',
    groupRivaled: 'Rivalisé par',
    groupAccess: 'Accès militaires',
    groupOther: 'Autres',
    groupCbHeld: 'Casus belli détenus',
    groupCbSuffered: 'Casus belli subis',
    opinions: 'Opinions',
    opinionsNote: 'Les cinq meilleures et les cinq pires opinions envers les autres pays.',
    headCountry: 'Pays',
    headOpinion: 'Opinion',
    headAttitude: 'Attitude',
    section: 'Diplomatie',
  },
  en: {
    missing: 'Diplomatic data missing: rerun the EU4 extractor.',
    casusBelli: 'Casus belli ({cb})',
    allyOf: 'Ally of',
    royalMarriageWith: 'Royal marriage with',
    rivalOf: 'Rival of',
    subjectOf: '{kind} of',
    overlordOf: 'Overlord of',
    guaranteedBy: 'Guaranteed by',
    guarantorOf: 'Guarantor of',
    militaryAccessWith: 'Military access with',
    kindWith: '{kind} with',
    since: ' — since {date}',
    groupAllies: 'Allies',
    groupMarriages: 'Royal marriages',
    groupOverlords: 'Overlord',
    groupSubjects: 'Subjects',
    groupGuaranteed: 'Guarantees given',
    groupGuarantors: 'Guaranteed by',
    groupRivals: 'Rivals',
    groupRivaled: 'Rivaled by',
    groupAccess: 'Military access',
    groupOther: 'Other',
    groupCbHeld: 'Casus belli held',
    groupCbSuffered: 'Casus belli suffered',
    opinions: 'Opinions',
    opinionsNote: 'The five best and the five worst opinions of other countries.',
    headCountry: 'Country',
    headOpinion: 'Opinion',
    headAttitude: 'Attitude',
    section: 'Diplomacy',
  },
});

export const MISSING_DIPLOMACY = t('missing');

export const KIND_LABEL = {
  fr: {
    alliance: 'Alliance',
    royal_marriage: 'Mariage royal',
    dependency: 'Sujet',
    guarantee: 'Garantie',
    military_access: 'Accès militaire',
    fleet_access: 'Accès naval',
    war_reparations: 'Réparations de guerre',
    transfer_trade_power: 'Transfert de puissance commerciale',
    improve_relation: 'Amélioration des relations',
    casus_belli: 'Casus belli',
    annul_treaties: 'Annulation des traités',
    warning: 'Avertissement',
    concede_colonial_region: 'Concession de région coloniale',
    rival: 'Rivalité',
  },
  en: {
    alliance: 'Alliance',
    royal_marriage: 'Royal marriage',
    dependency: 'Subject',
    guarantee: 'Guarantee',
    military_access: 'Military access',
    fleet_access: 'Naval access',
    war_reparations: 'War reparations',
    transfer_trade_power: 'Transfer of trade power',
    improve_relation: 'Improve relations',
    casus_belli: 'Casus belli',
    annul_treaties: 'Annulment of treaties',
    warning: 'Warning',
    concede_colonial_region: 'Concession of a colonial region',
    rival: 'Rivalry',
  },
}[lang()];

export const SUBJECT_TYPE_LABEL = {
  fr: {
    vassal: 'Vassal',
    client_vassal: 'Vassal client',
    colony: 'Nation coloniale',
    march: 'Marche',
    tributary_state: 'État tributaire',
    personal_union: 'Union personnelle',
    daimyo_vassal: 'Daimyo',
  },
  en: {
    vassal: 'Vassal',
    client_vassal: 'Client vassal',
    colony: 'Colonial nation',
    march: 'March',
    tributary_state: 'Tributary state',
    personal_union: 'Personal union',
    daimyo_vassal: 'Daimyo',
  },
}[lang()];

// Attitudes are the save's attitude_* keys. The list is not exhaustive: unknown keys fall back to the raw key.
export const ATTITUDE_LABEL = {
  fr: {
    attitude_friendly: 'Amical',
    attitude_hostile: 'Hostile',
    attitude_rivalry: 'Rivalité',
    attitude_neutral: 'Neutre',
    attitude_threatened: 'Menacé',
    attitude_threatening: 'Menaçant',
    attitude_protective: 'Protecteur',
    attitude_loyal: 'Loyal',
    attitude_rebellious: 'Rebelle',
    attitude_allied: 'Allié',
    attitude_vassal: 'Vassal',
    attitude_suzerain: 'Suzerain',
    attitude_overlord: 'Suzerain',
    attitude_conquering: 'Conquérant',
    attitude_aggressive: 'Agressif',
    attitude_defensive: 'Défensif',
    attitude_domineering: 'Dominateur',
    attitude_befriending: 'Conciliant',
    attitude_equal: 'Égal',
    attitude_cautious: 'Prudent',
  },
  en: {
    attitude_friendly: 'Friendly',
    attitude_hostile: 'Hostile',
    attitude_rivalry: 'Rivalry',
    attitude_neutral: 'Neutral',
    attitude_threatened: 'Threatened',
    attitude_threatening: 'Threatening',
    attitude_protective: 'Protective',
    attitude_loyal: 'Loyal',
    attitude_rebellious: 'Rebellious',
    attitude_allied: 'Allied',
    attitude_vassal: 'Vassal',
    attitude_suzerain: 'Suzerain',
    attitude_overlord: 'Suzerain',
    attitude_conquering: 'Conquering',
    attitude_aggressive: 'Aggressive',
    attitude_defensive: 'Defensive',
    attitude_domineering: 'Domineering',
    attitude_befriending: 'Conciliatory',
    attitude_equal: 'Equal',
    attitude_cautious: 'Cautious',
  },
}[lang()];

const has = (map, key) => Object.prototype.hasOwnProperty.call(map, key);

// Name of a relation kind in the current language, without its details.
export function kindName(kind) {
  if (kind === null || kind === undefined) return '—';
  return has(KIND_LABEL, kind) ? KIND_LABEL[kind] : String(kind);
}

// Full label of one relation row: dependencies show the subject type, casus belli the CB type.
export function kindLabel(row) {
  if (row.kind === 'dependency') {
    if (row.subject_type_name) return row.subject_type_name;
    if (row.subject_type) {
      return has(SUBJECT_TYPE_LABEL, row.subject_type) ? SUBJECT_TYPE_LABEL[row.subject_type] : String(row.subject_type);
    }
    return KIND_LABEL.dependency;
  }
  if (row.kind === 'casus_belli') {
    const cb = row.cb_type_name || row.cb_type;
    return cb ? t('casusBelli', { cb }) : KIND_LABEL.casus_belli;
  }
  return kindName(row.kind);
}

export function attitudeLabel(raw) {
  if (raw === null || raw === undefined || raw === '') return '—';
  return has(ATTITUDE_LABEL, raw) ? ATTITUDE_LABEL[raw] : String(raw).replace(/^attitude_/, '');
}

// One row per relation, with the names of both sides (null when the tag has no country row).
const RELATION_SELECT =
  'SELECT d.kind, d."first", d."second", d.start_date, d.end_date, d.subject_type, d.subject_type_name, ' +
  'd.cb_type, d.cb_type_name, a.name AS first_name, b.name AS second_name, a.map_color AS first_map_color, b.map_color AS second_map_color ' +
  'FROM eu4_diplomacy d ' +
  'LEFT JOIN eu4_countries a ON a.tag = d."first" ' +
  'LEFT JOIN eu4_countries b ON b.tag = d."second"';

// Every relation of the save, for the diplomacy page.
export function loadAllRelations() {
  return query(`${RELATION_SELECT} ORDER BY d.kind, d."first", d."second"`);
}

// Relations where the tag is either side, for the country page and the AI fact sheet.
export function relationsOf(tag) {
  const tagSql = sqlString(tag);
  return query(`${RELATION_SELECT} WHERE d."first" = ${tagSql} OR d."second" = ${tagSql}`);
}

const CLASS_OF_KIND = { alliance: 'ally', royal_marriage: 'ally', dependency: 'subject', rival: 'rival' };
const CLASS_RANK = { ally: 3, subject: 2, rival: 1 };

// Relation class of each country linked to tag: 'ally' (alliance or royal marriage), 'subject' (overlord or
// subject, either direction) or 'rival' (either direction). A country with several links keeps the highest rank.
// Returns Map tag -> class.
export async function diplomaticClasses(tag) {
  const tagSql = sqlString(tag);
  const rows = await query(
    `SELECT d.kind, d."first", d."second" FROM eu4_diplomacy d ` +
      `WHERE (d."first" = ${tagSql} OR d."second" = ${tagSql}) ` +
      `AND d.kind IN ('alliance', 'royal_marriage', 'dependency', 'rival')`,
  );
  const classes = new Map();
  for (const row of rows) {
    const other = row.first === tag ? row.second : row.first;
    const cls = CLASS_OF_KIND[row.kind];
    if (!other || other === tag || !cls) continue;
    const current = classes.get(other);
    if (!current || CLASS_RANK[cls] > CLASS_RANK[current]) classes.set(other, cls);
  }
  return classes;
}

// Opinion of tag towards each other country: Map target -> { name, opinion (number), attitude (raw key or null) }.
export async function opinionsOf(tag) {
  const rows = await query(
    `SELECT r.target, r.opinion, r.attitude, c.name AS name, c.map_color AS map_color FROM eu4_country_relations r ` +
      `LEFT JOIN eu4_countries c ON c.tag = r.target WHERE r.tag = ${sqlString(tag)}`,
  );
  const opinions = new Map();
  for (const row of rows) {
    if (row.opinion === null || row.opinion === undefined) continue;
    const target = String(row.target);
    opinions.set(target, {
      name: row.name || target,
      mapColor: row.map_color,
      opinion: Number(row.opinion),
      attitude: row.attitude ?? null,
    });
  }
  return opinions;
}

function signed(v) {
  return `${v > 0 ? '+' : ''}${num(v)}`;
}

// Label prefix of one relation seen from the tag (the selected country): 'Allié de', 'Vassal de', 'Suzerain de'...
// The caller appends the tag's name. null for kinds with no sensible phrasing (casus belli is directional and detailed).
function relationPrefix(row, outgoing) {
  switch (row.kind) {
    case 'alliance':
      return t('allyOf');
    case 'royal_marriage':
      return t('royalMarriageWith');
    case 'rival':
      return t('rivalOf');
    // dependency: first = overlord, second = subject. outgoing = the tag is the overlord.
    case 'dependency':
      return outgoing ? t('subjectOf', { kind: kindLabel(row) }) : t('overlordOf');
    // guarantee: first guarantees second.
    case 'guarantee':
      return outgoing ? t('guaranteedBy') : t('guarantorOf');
    case 'military_access':
      return t('militaryAccessWith');
    case 'casus_belli':
      return null;
    default:
      return t('kindWith', { kind: kindName(row.kind) });
  }
}

// Labels of every relation of tag, keyed by the other country: Map other tag -> [prefix, ...].
// Phrased relative to tag, e.g. 'Vassal de' when tag is the overlord; the caller appends the name of tag.
export async function relationsWith(tag) {
  const rows = await relationsOf(tag);
  const labels = new Map();
  for (const row of rows) {
    const outgoing = row.first === tag;
    const incoming = row.second === tag;
    if (outgoing === incoming) continue; // self relation, or a row that does not involve the tag
    const other = outgoing ? row.second : row.first;
    if (!other) continue;
    const prefix = relationPrefix(row, outgoing);
    if (!prefix) continue;
    const list = labels.get(other) ?? [];
    // Rivalries are stored once per direction: one label each.
    if (!list.includes(prefix)) list.push(prefix);
    labels.set(other, list);
  }
  return labels;
}

// One list item: the other country, an optional detail, and the start date when known.
function item(row, other, detail) {
  const parts = [countryWithFlag(other.tag, other.name, other.mapColor)];
  if (detail) parts.push(` (${detail})`);
  if (row.start_date) parts.push(t('since', { date: ckDate(row.start_date) }));
  return h('li', null, parts);
}

// Country page section 'Diplomatie'. Returns null when there is nothing to show.
export async function diplomacySection(tag) {
  let relations = [];
  let missing = false;
  try {
    relations = await relationsOf(tag);
  } catch (err) {
    console.warn(err);
    missing = true;
  }
  let opinions = new Map();
  try {
    opinions = await opinionsOf(tag);
  } catch (err) {
    console.warn(err);
    missing = true;
  }

  const groups = {
    allies: [],
    marriages: [],
    overlords: [],
    subjects: [],
    guaranteed: [],
    guarantors: [],
    rivals: [],
    rivaled: [],
    access: [],
    cbHeld: [],
    cbSuffered: [],
    other: [],
  };

  for (const row of relations) {
    const outgoing = row.first === tag; // the tag is the first side
    const incoming = row.second === tag;
    if (outgoing === incoming) continue; // self relation, or a row that does not involve the tag
    const other = outgoing
      ? { tag: row.second, name: row.second_name, mapColor: row.second_map_color }
      : { tag: row.first, name: row.first_name, mapColor: row.first_map_color };

    switch (row.kind) {
      case 'alliance':
        groups.allies.push(item(row, other));
        break;
      case 'royal_marriage':
        groups.marriages.push(item(row, other));
        break;
      // dependency: first = overlord, second = subject.
      case 'dependency':
        if (outgoing) groups.subjects.push(item(row, other, kindLabel(row)));
        else groups.overlords.push(item(row, other));
        break;
      // guarantee: first guarantees second.
      case 'guarantee':
        (outgoing ? groups.guaranteed : groups.guarantors).push(item(row, other));
        break;
      case 'rival':
        (outgoing ? groups.rivals : groups.rivaled).push(item(row, other));
        break;
      case 'military_access':
        groups.access.push(item(row, other));
        break;
      // casus_belli: first holds a CB against second.
      case 'casus_belli':
        (outgoing ? groups.cbHeld : groups.cbSuffered).push(
          item(row, other, row.cb_type_name || row.cb_type || null),
        );
        break;
      default:
        groups.other.push(item(row, other, kindLabel(row)));
    }
  }

  const body = [];
  const addGroup = (title, items) => {
    if (items.length) body.push(subsection(title, h('ul', null, items)));
  };
  const addCollapsed = (title, items) => {
    if (items.length) {
      body.push(h('details', null, h('summary', null, `${title} (${items.length})`), h('ul', null, items)));
    }
  };

  addGroup(t('groupAllies'), groups.allies);
  addGroup(t('groupMarriages'), groups.marriages);
  addGroup(t('groupOverlords'), groups.overlords);
  addGroup(t('groupSubjects'), groups.subjects);
  addGroup(t('groupGuaranteed'), groups.guaranteed);
  addGroup(t('groupGuarantors'), groups.guarantors);
  addGroup(t('groupRivals'), groups.rivals);
  addGroup(t('groupRivaled'), groups.rivaled);
  addGroup(t('groupAccess'), groups.access);
  addGroup(t('groupOther'), groups.other);
  addCollapsed(t('groupCbHeld'), groups.cbHeld);
  addCollapsed(t('groupCbSuffered'), groups.cbSuffered);

  // The 5 best opinions, then the 5 worst among the rest (worst first).
  const ranked = [...opinions]
    .filter(([target]) => target !== tag)
    .sort((a, b) => b[1].opinion - a[1].opinion);
  if (ranked.length) {
    const best = ranked.slice(0, 5);
    const worst = ranked.slice(best.length).slice(-5).reverse();
    const opinionRows = [...best, ...worst].map(([target, o]) => [
      countryWithFlag(target, o.name, o.mapColor),
      signed(o.opinion),
      attitudeLabel(o.attitude),
    ]);
    body.push(
      subsection(
        t('opinions'),
        muted(t('opinionsNote')),
        wikitable([t('headCountry'), t('headOpinion'), t('headAttitude')], opinionRows),
      ),
    );
  }

  if (missing) body.push(muted(MISSING_DIPLOMACY));
  if (body.length === 0) return null;
  return section(t('section'), body);
}
