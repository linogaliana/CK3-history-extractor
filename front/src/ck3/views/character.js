import './character.css';
import { query, sqlId } from '../../core/db.js';
import {
  h,
  link,
  plainLink,
  ckDate,
  ckYear,
  parseJson,
  chips,
  article,
  section,
  subsection,
  infobox,
  wikitable,
} from '../../core/ui.js';
import { makeT, lang, fmtNum } from '../../core/i18n.js';
import { coatOfArms } from '../coa.js';
import { titlesMap, TITLE_TIER_COLORS } from '../locator.js';
import { bioSection, loadBio } from '../../core/bio.js';
import { characterFacts } from '../characterFacts.js';
import { accoladeName, epidemicName, dateIndex, tryQuery } from '../labels.js';

const t = makeT({
  fr: {
    'error.notFound': 'Personnage introuvable',
    'pageTitle': '{name} — Chronique',
    'nick': ' « {nick} »',
    'lead.dates': ({ female, birth, death }) => {
      const parts = [];
      if (birth) parts.push(`${female ? 'née' : 'né'} le ${birth}`);
      if (death) parts.push(`${female ? 'morte' : 'mort'} le ${death}`);
      return parts.join(' et ');
    },
    'lead.member': ({ female }) => `est ${female ? 'une' : 'un'} membre de la maison `,
    'lead.living': ({ female, year }) => `${female ? 'vivante' : 'vivant'} en ${year}`,
    'info.biography': 'Biographie',
    'info.birth': 'Naissance',
    'info.death': 'Décès',
    'info.deathAge': '{date} (à {age} ans)',
    'info.causeOfDeath': 'Cause du décès',
    'info.family': 'Famille',
    'info.house': 'Maison',
    'info.dynasty': 'Dynastie',
    'info.parents': 'Parents',
    'info.spouses': 'Conjoint(s)',
    'info.children': 'Enfants',
    'info.liege': 'Suzerain',
    'info.beliefs': 'Croyances et culture',
    'info.faith': 'Religion',
    'info.culture': 'Culture',
    'info.languages': 'Langues',
    'info.situation': 'Situation',
    'info.played': 'Personnage joué',
    'info.yes': 'Oui',
    'bio.cause': 'Cause du décès : {reason}.',
    'bio.memories': 'Souvenirs',
    'bio.victims': 'Victimes',
    'memory.with': ', avec ',
    'memory.role': '{role} : ',
    'section.biography': 'Biographie',
    'section.titles': 'Titres',
    'section.family': 'Famille',
    'section.skills': 'Compétences',
    'section.traits': 'Traits',
    'section.vassals': 'Vassaux',
    'section.artifacts': 'Artefacts',
    'section.accolades': 'Distinctions',
    'accolades.held': 'Distinctions portées',
    'accolades.owned': 'Distinctions dont il est suzerain',
    'accolades.current': '(actuel)',
    'accolades.epidemics': 'Épidémies',
    'section.government': 'Gouvernement',
    'gov.form': 'Forme de gouvernement : {form}',
    'gov.lawSuccession': 'Loi de succession',
    'gov.lawGender': 'Loi de genre',
    'gov.lawAuthority': 'Autorité de la couronne',
    'gov.lawOther': 'Autres lois',
    'gov.council': 'Conseil',
    'gov.line': 'Ligne de succession',
    'gov.more': '… et {count} autres',
    'council.position': 'Poste',
    'council.councillor': 'Titulaire',
    'council.task': 'Tâche',
    'family.parents': 'Parents',
    'family.spouses': 'Conjoints',
    'family.formerSpouses': 'Anciens conjoints',
    'family.children': 'Enfants',
    'table.title': 'Titre',
    'table.rank': 'Rang',
    'table.name': 'Nom',
    'table.type': 'Type',
    'table.rarity': 'Rareté',
    'table.description': 'Description',
    'vassals.more': '… et {count} autres',
    'map.deJure': 'Territoires de jure des titres détenus.',
    'map.controlled': 'Territoires contrôlés des titres détenus.',
    'map.omitted': 'Carte des titres omise :',
  },
  en: {
    'error.notFound': 'Character not found',
    'pageTitle': '{name} — Chronicle',
    'nick': ' “{nick}”',
    'lead.dates': ({ birth, death }) => {
      const parts = [];
      if (birth) parts.push(`born ${birth}`);
      if (death) parts.push(`died ${death}`);
      return parts.join(' and ');
    },
    'lead.member': () => 'was a member of the house ',
    'lead.living': ({ year }) => `alive in ${year}`,
    'info.biography': 'Biography',
    'info.birth': 'Born',
    'info.death': 'Died',
    'info.deathAge': '{date} (aged {age})',
    'info.causeOfDeath': 'Cause of death',
    'info.family': 'Family',
    'info.house': 'House',
    'info.dynasty': 'Dynasty',
    'info.parents': 'Parents',
    'info.spouses': 'Spouse(s)',
    'info.children': 'Children',
    'info.liege': 'Liege',
    'info.beliefs': 'Faith and culture',
    'info.faith': 'Faith',
    'info.culture': 'Culture',
    'info.languages': 'Languages',
    'info.situation': 'Status',
    'info.played': 'Played character',
    'info.yes': 'Yes',
    'bio.cause': 'Cause of death: {reason}.',
    'bio.memories': 'Memories',
    'bio.victims': 'Victims',
    'memory.with': ', with ',
    'memory.role': '{role}: ',
    'section.biography': 'Biography',
    'section.titles': 'Titles',
    'section.family': 'Family',
    'section.skills': 'Skills',
    'section.traits': 'Traits',
    'section.vassals': 'Vassals',
    'section.artifacts': 'Artifacts',
    'section.accolades': 'Distinctions',
    'accolades.held': 'Accolades held',
    'accolades.owned': 'Accolades owned as liege',
    'accolades.current': '(current)',
    'accolades.epidemics': 'Epidemics',
    'section.government': 'Government',
    'gov.form': 'Form of government: {form}',
    'gov.lawSuccession': 'Succession law',
    'gov.lawGender': 'Gender law',
    'gov.lawAuthority': 'Crown authority',
    'gov.lawOther': 'Other laws',
    'gov.council': 'Council',
    'gov.line': 'Line of succession',
    'gov.more': '… and {count} more',
    'council.position': 'Position',
    'council.councillor': 'Councillor',
    'council.task': 'Task',
    'family.parents': 'Parents',
    'family.spouses': 'Spouses',
    'family.formerSpouses': 'Former spouses',
    'family.children': 'Children',
    'table.title': 'Title',
    'table.rank': 'Rank',
    'table.name': 'Name',
    'table.type': 'Type',
    'table.rarity': 'Rarity',
    'table.description': 'Description',
    'vassals.more': '… and {count} more',
    'map.deJure': 'De jure territories of the titles held.',
    'map.controlled': 'Controlled territories of the titles held.',
    'map.omitted': 'Titles map omitted:',
  },
});

// Labels per language; the keys are the save's own names (skills by position, tiers, resources).
const SKILL_NAMES = {
  fr: ['Diplomatie', 'Martialité', 'Intendance', 'Intrigue', 'Érudition', 'Prouesse'],
  en: ['Diplomacy', 'Martial', 'Stewardship', 'Intrigue', 'Learning', 'Prowess'],
};
const TIERS = ['Empire', 'Kingdom', 'Duchy', 'County', 'Barony'];
const TIER_LABELS = {
  fr: { Empire: 'Empire', Kingdom: 'Royaume', Duchy: 'Duché', County: 'Comté', Barony: 'Baronnie' },
  en: { Empire: 'Empire', Kingdom: 'Kingdom', Duchy: 'Duchy', County: 'County', Barony: 'Barony' },
};
const RESOURCES = ['gold', 'prestige', 'piety', 'dread', 'strength'];
const RESOURCE_LABELS = {
  fr: { gold: 'Or', prestige: 'Prestige', piety: 'Piété', dread: 'Terreur', strength: 'Force militaire' },
  en: { gold: 'Gold', prestige: 'Prestige', piety: 'Piety', dread: 'Dread', strength: 'Military strength' },
};
const VASSAL_LIMIT = 30;

// "Y.M.D" -> [Y, M, D] as numbers; missing or invalid parts count as 0.
function dateParts(s) {
  const p = String(s ?? '').split('.').map(Number);
  return [p[0] || 0, p[1] || 0, p[2] || 0];
}

function compareDates(a, b) {
  const x = dateParts(a);
  const y = dateParts(b);
  for (let i = 0; i < 3; i++) {
    if (x[i] !== y[i]) return x[i] - y[i];
  }
  return 0;
}

function tierRank(tier) {
  const i = TIERS.indexOf(tier);
  return i === -1 ? TIERS.length : i;
}

// Localised tier name; unknown tiers are shown as they are.
function tierLabel(tier) {
  return TIER_LABELS[lang()][tier] || tier || '—';
}

function refList(refs) {
  return (Array.isArray(refs) ? refs : []).filter((r) => r && r.id != null);
}

// A link node, or null when the ref is missing (so infobox rows are skipped).
function refOrNull(kind, ref) {
  return ref && ref.id != null ? link(kind, ref) : null;
}

// Comma-separated links, or null when the list is empty.
function linkList(kind, refs) {
  const list = refList(refs);
  if (!list.length) return null;
  return list.map((r, i) => h('span', null, i ? ', ' : '', link(kind, r)));
}

// Muted "(birth–death)" years for a referenced character, when known.
function yearSpan(r) {
  const by = ckYear(r.birth);
  if (by == null) return null;
  const dy = ckYear(r.date);
  return h('span', { class: 'muted' }, ` (${by}–${dy ?? ''})`);
}

function personList(refs) {
  return h(
    'ul',
    null,
    refList(refs).map((r) => h('li', null, link('character', r), yearSpan(r))),
  );
}

// Accolades of a character (held, "(actuel)" for the current knight; owned as liege) and the epidemics whose
// infected list has the character. Null when there is nothing to show or the tables are missing.
async function characterAccolades(id) {
  const sid = sqlId(id);
  const [held, owned, epidemics] = await Promise.all([
    tryQuery(
      `SELECT a.id AS id, a.name AS name, a."primary", a.primary_name AS primary_name, a.acclaimed AS acclaimed, ah.date AS date
       FROM accolade_holders ah
       JOIN accolades a ON a.id = ah.accolade_id
       WHERE ah."character" = ${sid}`,
    ),
    tryQuery(`SELECT id, name, "primary", primary_name FROM accolades WHERE owner = ${sid}`),
    tryQuery(`SELECT id, name, type, type_name FROM epidemics WHERE list_contains(characters, ${sid})`),
  ]);

  const heldItems = [...held]
    .sort((x, y) => dateIndex(x.date) - dateIndex(y.date))
    .map((r) =>
      h(
        'li',
        null,
        plainLink('accolade', { id: Number(r.id), name: accoladeName(r) }),
        ' — ',
        ckDate(r.date),
        Number(r.acclaimed) === Number(id) ? h('span', { class: 'muted' }, ` ${t('accolades.current')}`) : null,
      ),
    );
  const ownedItems = owned.map((r) => h('li', null, plainLink('accolade', { id: Number(r.id), name: accoladeName(r) })));
  const epidemicItems = epidemics.map((r) =>
    h('li', null, plainLink('epidemic', { id: Number(r.id), name: epidemicName(r) })),
  );

  const parts = [
    held.length ? subsection(t('accolades.held'), h('ul', null, heldItems)) : null,
    owned.length ? subsection(t('accolades.owned'), h('ul', null, ownedItems)) : null,
    epidemics.length ? subsection(t('accolades.epidemics'), h('ul', null, epidemicItems)) : null,
  ].filter(Boolean);
  return parts.length ? section(t('section.accolades'), parts) : null;
}

// Wraps children in a section only when at least one child has content.
function sec(title, ...children) {
  return children.some(Boolean) ? section(title, ...children) : null;
}

function memoryItem(m) {
  const parts = (Array.isArray(m.participants) ? m.participants : []).filter(Array.isArray);
  return h(
    'li',
    null,
    ckDate(m.date),
    ' — ',
    m.type || '—',
    parts.length
      ? [
          t('memory.with'),
          parts.map((p, i) =>
            h('span', null, i ? ', ' : '', p[0] ? t('memory.role', { role: p[0] }) : '', link('character', p[1] || null)),
          ),
        ]
      : null,
  );
}

function artifactRow(a) {
  const history = (Array.isArray(a.history) ? a.history : []).filter(Array.isArray);
  return [
    a.name || '—',
    a.type || '—',
    a.rarity || '—',
    [
      a.description || null,
      history.length
        ? h(
            'ul',
            { class: 'plainlist' },
            history.map((e) =>
              h(
                'li',
                null,
                e[0] || '—',
                ' — ',
                ckDate(e[1]),
                ' — ',
                link('character', e[2] || null),
                ' → ',
                link('character', e[3] || null),
              ),
            ),
          )
        : null,
    ],
  ];
}

const GENDER_LAWS = new Set([
  'male_only_law',
  'male_preference_law',
  'equal_law',
  'female_preference_law',
  'female_only_law',
]);
const AUTHORITY_PREFIXES = ['crown_authority_', 'tribal_authority_', 'theocratic_authority_'];
const LAW_GROUPS = [
  ['succession', 'gov.lawSuccession'],
  ['gender', 'gov.lawGender'],
  ['authority', 'gov.lawAuthority'],
  ['other', 'gov.lawOther'],
];
// Council posts in display order; unknown posts come after them, the spouse last.
const COUNCIL_ORDER = [
  'councillor_chancellor',
  'councillor_marshal',
  'councillor_steward',
  'councillor_spymaster',
  'councillor_court_chaplain',
];
const SUCCESSION_SHOWN = 5;

// A nested column as a list: a JSON string or an already-parsed array; anything else is empty.
function listOf(value) {
  const parsed = typeof value === 'string' ? parseJson(value) : value;
  return Array.isArray(parsed) ? parsed : [];
}

function lawGroupOf(key) {
  if (key.endsWith('_succession_law')) return 'succession';
  if (GENDER_LAWS.has(key)) return 'gender';
  if (AUTHORITY_PREFIXES.some((p) => key.startsWith(p))) return 'authority';
  return 'other';
}

function councilRank(entry) {
  const i = COUNCIL_ORDER.indexOf(entry.position_key);
  if (i !== -1) return i;
  return entry.position_key === 'councillor_spouse' ? COUNCIL_ORDER.length + 1 : COUNCIL_ORDER.length;
}

function lawSubsections(laws) {
  return LAW_GROUPS.map(([group, key]) => {
    const items = laws.filter((l) => lawGroupOf(l.key) === group);
    return items.length
      ? subsection(t(key), h('ul', null, items.map((l) => h('li', null, l.name || l.key))))
      : null;
  });
}

function councilSubsection(council) {
  const rows = council.map((e) => [
    e.position || e.task || '—',
    link('character', e.councillor),
    e.position ? e.task || '—' : '—',
  ]);
  return subsection(
    t('gov.council'),
    wikitable([t('council.position'), t('council.councillor'), t('council.task')], rows),
  );
}

function successionSubsection(refs) {
  const shown = refs.slice(0, SUCCESSION_SHOWN);
  const more = refs.length - shown.length;
  return subsection(
    t('gov.line'),
    h('ol', null, shown.map((r) => h('li', null, link('character', r)))),
    more > 0 ? h('p', { class: 'muted' }, t('gov.more', { count: more })) : null,
  );
}

export async function render(root, params) {
  const rows = await query(`SELECT * FROM characters WHERE id = ${sqlId(params.id)}`);
  const c = rows[0];
  if (!c) throw new Error(t('error.notFound'));

  const titleRefs = refList(c.titles);
  const titleIds = titleRefs.map((r) => sqlId(r.id));
  const houseId = c.house && c.house.id != null ? sqlId(c.house.id) : null;

  const [lineageRows, metaRows, tierRows, houseRows, storedBio, accoladesSec] = await Promise.all([
    query(
      `SELECT l.* FROM lineage l WHERE l.character_id = ${sqlId(c.id)}`,
    ),
    c.dead ? Promise.resolve([]) : query('SELECT current_year FROM meta'),
    titleIds.length
      ? query(`SELECT id, tier, coat_of_arms_id FROM titles WHERE id IN (${titleIds.join(', ')})`)
      : Promise.resolve([]),
    houseId
      ? query(`SELECT parent, coat_of_arms_id FROM houses WHERE id = ${houseId}`)
      : Promise.resolve([]),
    loadBio('ck3', 'character', Number(c.id)),
    characterAccolades(Number(c.id)),
  ]);

  const lineage = lineageRows[0] || null;
  const cy = metaRows[0] ? Number(metaRows[0].current_year) : NaN;
  const currentYear = Number.isFinite(cy) ? cy : null;

  const birthYear = ckYear(c.birth);
  const endYear = c.dead ? ckYear(c.date) : currentYear;
  const age =
    Number.isFinite(birthYear) && Number.isFinite(endYear) ? endYear - birthYear : null;

  // The house's parent is the dynasty.
  const dynastyRef = houseRows[0]?.parent && houseRows[0].parent.id != null ? houseRows[0].parent : null;

  const tierById = new Map(tierRows.map((row) => [Number(row.id), row.tier || '']));
  const coaByTitle = new Map(tierRows.map((row) => [Number(row.id), row.coat_of_arms_id ?? null]));
  const sortedTitles = titleRefs
    .map((r) => ({ ref: r, tier: tierById.get(Number(r.id)) || '' }))
    .sort((a, b) => tierRank(a.tier) - tierRank(b.tier));
  const topTitle = sortedTitles.length ? sortedTitles[0].ref : null;
  const topTitleName = topTitle ? topTitle.name || String(topTitle.id) : null;

  // Arms: the highest-tier title's, otherwise the house's.
  const houseCoaId = houseRows[0]?.coat_of_arms_id ?? null;
  const topTitleCoaId = topTitle ? coaByTitle.get(Number(topTitle.id)) ?? null : null;
  const coaId = topTitleCoaId ?? houseCoaId;

  const name = c.name || '—';
  const nick = c.nick ? t('nick', { nick: c.nick }) : '';
  const heading = c.nick ? [name, h('span', { class: 'character-nick' }, nick)] : name;

  // Lead paragraph.
  const female = Boolean(c.female);
  const birthDate = c.birth ? ckDate(c.birth) : null;
  const deathDate = c.dead && c.date ? ckDate(c.date) : null;
  const datesTxt = t('lead.dates', { female, birth: birthDate, death: deathDate });
  const descr =
    c.house && c.house.id != null
      ? h('span', null, t('lead.member', { female }), link('house', c.house))
      : null;
  const titleNode = topTitle ? link('title', topTitle) : null;
  const livingTxt =
    !c.dead && currentYear != null ? t('lead.living', { female, year: currentYear }) : null;
  const clauses = [datesTxt || null, descr, titleNode, livingTxt].filter(Boolean);
  const leadPara = h(
    'p',
    null,
    h('b', null, name),
    nick,
    clauses.length ? ', ' : null,
    clauses.flatMap((x, i) => (i ? [', ', x] : [x])),
    '.',
  );

  // Infobox.
  const skills = Array.isArray(c.skills) ? c.skills : [];
  const traits = (c.traits || []).filter(Boolean);
  const languages = (c.languages || []).filter(Boolean);
  const children = refList(c.children);
  const parents = refList(c.parents);
  const spouses = refList(c.spouses);
  const former = refList(c.former);
  const vassals = refList(c.vassals);
  const kills = refList(c.kills);
  const artifacts = parseJson(c.artifacts);
  const artifactList = (Array.isArray(artifacts) ? artifacts : []).filter(
    (a) => a && typeof a === 'object',
  );
  const memories = parseJson(c.memories);
  const memoryList = (Array.isArray(memories) ? memories : [])
    .filter((m) => m && typeof m === 'object')
    .sort((a, b) => compareDates(a.date, b.date));

  const resources = c.dead
    ? []
    : RESOURCES.filter((k) => c[k] != null && Number.isFinite(Number(c[k]))).map((k) => [
        RESOURCE_LABELS[lang()][k],
        fmtNum(Math.round(Number(c[k]))),
      ]);

  const infoRows = [
    { header: t('info.biography') },
    c.birth ? [t('info.birth'), ckDate(c.birth)] : null,
    c.dead && c.date
      ? [t('info.death'), age != null ? t('info.deathAge', { date: ckDate(c.date), age }) : ckDate(c.date)]
      : null,
    c.dead && c.reason ? [t('info.causeOfDeath'), c.reason] : null,
    { header: t('info.family') },
    [t('info.house'), refOrNull('house', c.house)],
    [t('info.dynasty'), refOrNull('dynasty', dynastyRef)],
    [t('info.parents'), linkList('character', parents)],
    [t('info.spouses'), linkList('character', spouses)],
    [t('info.children'), children.length ? String(children.length) : null],
    [t('info.liege'), refOrNull('character', c.liege)],
    { header: t('info.beliefs') },
    [t('info.faith'), refOrNull('faith', c.faith)],
    [t('info.culture'), refOrNull('culture', c.culture)],
    [t('info.languages'), languages.length ? chips(languages) : null],
    { header: t('info.situation') },
    ...resources,
    lineage ? [t('info.played'), t('info.yes')] : null,
  ];

  // Government: form, laws, council and line of succession (filled for living landed rulers only).
  const govForm = c.government || null;
  const laws = listOf(c.laws).filter((l) => l && typeof l.key === 'string');
  const successionRefs = refList(listOf(c.succession));
  const council = listOf(c.council)
    .filter((e) => e && e.councillor && e.councillor.id != null)
    .sort((a, b) => councilRank(a) - councilRank(b));
  const govSec = sec(
    t('section.government'),
    govForm ? h('p', null, t('gov.form', { form: govForm })) : null,
    ...lawSubsections(laws),
    council.length ? councilSubsection(council) : null,
    successionRefs.length ? successionSubsection(successionRefs) : null,
  );

  // Sections.
  const bioSec = sec(
    t('section.biography'),
    c.dead && c.reason ? h('p', null, t('bio.cause', { reason: c.reason })) : null,
    memoryList.length
      ? subsection(t('bio.memories'), h('ul', null, memoryList.map(memoryItem)))
      : null,
    kills.length ? subsection(t('bio.victims'), personList(kills)) : null,
  );

  const titlesMapSlot = sortedTitles.length ? h('div', { class: 'character-titles-map' }) : null;
  const titlesSec = sec(
    t('section.titles'),
    titlesMapSlot,
    sortedTitles.length
      ? wikitable(
          [t('table.title'), t('table.rank')],
          sortedTitles.map(({ ref, tier }) => [link('title', ref), tierLabel(tier)]),
        )
      : null,
  );

  const familySec = sec(
    t('section.family'),
    parents.length ? subsection(t('family.parents'), personList(parents)) : null,
    spouses.length ? subsection(t('family.spouses'), personList(spouses)) : null,
    former.length ? subsection(t('family.formerSpouses'), personList(former)) : null,
    children.length ? subsection(t('family.children'), personList(children)) : null,
  );

  const skillNames = SKILL_NAMES[lang()];
  const skillsSec = sec(
    t('section.skills'),
    skills.length
      ? wikitable(skillNames, [skillNames.map((_, i) => Number(skills[i] ?? 0) || 0)])
      : null,
  );

  const traitsSec = sec(t('section.traits'), traits.length ? chips(traits) : null);

  const vassalsSec = sec(
    t('section.vassals'),
    vassals.length
      ? h(
          'ul',
          { class: 'columns' },
          vassals.slice(0, VASSAL_LIMIT).map((r) => h('li', null, link('character', r))),
        )
      : null,
    vassals.length > VASSAL_LIMIT
      ? h('p', { class: 'muted' }, t('vassals.more', { count: vassals.length - VASSAL_LIMIT }))
      : null,
  );

  const artifactsSec = sec(
    t('section.artifacts'),
    artifactList.length
      ? wikitable(
          [t('table.name'), t('table.type'), t('table.rarity'), t('table.description')],
          artifactList.map(artifactRow),
        )
      : null,
  );

  // What the AI biography is written from, built from the data loaded above.
  const ctx = {
    lineage,
    currentYear,
    age,
    dynastyRef,
    sortedTitles,
    memoryList,
    artifactList,
    laws,
    succession: successionRefs,
  };
  const aiSec = bioSection({
    game: 'ck3',
    kind: 'character',
    id: Number(c.id),
    buildFacts: () => characterFacts(c, ctx),
    bio: storedBio,
    onGenerated: () => {
      // The older "Biographie" section is superseded by the new bio: drop it and its table-of-contents entry.
      bioSec?.remove();
      if (bioSec?.id) {
        root.querySelector(`.toc a[href="#${bioSec.id}"]`)?.closest('li')?.remove();
        // Renumber the remaining entries so the visible numbering has no gap.
        root.querySelectorAll('.toc .tocnumber').forEach((node, index) => {
          node.textContent = String(index + 1);
        });
      }
    },
  });

  root.append(
    article(
      heading,
      {
        infobox: infobox(name, infoRows, {
          subtitle: topTitleName,
          image: coatOfArms(coaId, { size: 160 }),
        }),
        lead: leadPara,
      },
      aiSec,
      storedBio ? null : bioSec,
      titlesSec,
      govSec,
      familySec,
      skillsSec,
      traitsSec,
      vassalsSec,
      artifactsSec,
      accoladesSec,
    ),
  );
  document.title = t('pageTitle', { name: c.name });

  // The titles map loads on its own, after the page is shown.
  if (titlesMapSlot) {
    titlesMap(sortedTitles.map(({ ref, tier }) => ({ id: Number(ref.id), tier })), {
      width: 480,
      deJure: Boolean(c.dead),
    })
      .then((result) => {
        if (!result) {
          titlesMapSlot.remove();
          return;
        }
        titlesMapSlot.append(
          result.figure,
          h(
            'ul',
            { class: 'character-map-legend' },
            result.tiers.map((tier) =>
              h(
                'li',
                null,
                h('span', { class: 'character-swatch', style: `background:${TITLE_TIER_COLORS[tier]}` }),
                tierLabel(tier),
              ),
            ),
          ),
          h(
            'p',
            { class: 'muted' },
            c.dead ? t('map.deJure') : t('map.controlled'),
          ),
        );
      })
      .catch((err) => {
        titlesMapSlot.remove();
        console.warn(t('map.omitted'), err?.message ?? err);
      });
  }
}
