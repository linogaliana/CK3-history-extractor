import './character.css';
import { query, sqlId } from '../../core/db.js';
import {
  h,
  link,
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
import { coatOfArms } from '../coa.js';
import { titlesMap, TITLE_TIER_COLORS } from '../locator.js';
import { bioSection, loadBio } from '../../core/bio.js';
import { characterFacts } from '../characterFacts.js';

const SKILLS = ['Diplomatie', 'Martialité', 'Intendance', 'Intrigue', 'Érudition', 'Prouesse'];
const TIERS = ['Empire', 'Kingdom', 'Duchy', 'County', 'Barony'];
const TIER_FR = { Empire: 'Empire', Kingdom: 'Royaume', Duchy: 'Duché', County: 'Comté', Barony: 'Baronnie' };
const RESOURCES = [
  ['gold', 'Or'],
  ['prestige', 'Prestige'],
  ['piety', 'Piété'],
  ['dread', 'Terreur'],
  ['strength', 'Force militaire'],
];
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
          ', avec ',
          parts.map((p, i) =>
            h('span', null, i ? ', ' : '', p[0] ? `${p[0]} : ` : '', link('character', p[1] || null)),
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

export async function render(root, params) {
  const rows = await query(`SELECT * FROM characters WHERE id = ${sqlId(params.id)}`);
  const c = rows[0];
  if (!c) throw new Error('Personnage introuvable');

  const titleRefs = refList(c.titles);
  const titleIds = titleRefs.map((r) => sqlId(r.id));
  const houseId = c.house && c.house.id != null ? sqlId(c.house.id) : null;

  const [lineageRows, metaRows, tierRows, houseRows, storedBio] = await Promise.all([
    query(
      `SELECT l.*, p.name AS player FROM lineage l JOIN players p ON p.id = l.player_id WHERE l.character_id = ${sqlId(c.id)}`,
    ),
    c.dead ? Promise.resolve([]) : query('SELECT current_year FROM meta'),
    titleIds.length
      ? query(`SELECT id, tier, coat_of_arms_id FROM titles WHERE id IN (${titleIds.join(', ')})`)
      : Promise.resolve([]),
    houseId
      ? query(`SELECT parent, coat_of_arms_id FROM houses WHERE id = ${houseId}`)
      : Promise.resolve([]),
    loadBio('ck3', 'character', Number(c.id)),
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

  const tierById = new Map(tierRows.map((t) => [Number(t.id), t.tier || '']));
  const coaByTitle = new Map(tierRows.map((t) => [Number(t.id), t.coat_of_arms_id ?? null]));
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
  const nick = c.nick ? ` « ${c.nick} »` : '';
  const heading = c.nick ? [name, h('span', { class: 'character-nick' }, nick)] : name;

  // Lead paragraph.
  const female = Boolean(c.female);
  const pick = (masculine, feminine) => (female ? feminine : masculine);
  const birthTxt = c.birth ? `${pick('né', 'née')} le ${ckDate(c.birth)}` : null;
  const deathTxt = c.dead && c.date ? `${pick('mort', 'morte')} le ${ckDate(c.date)}` : null;
  const datesTxt = [birthTxt, deathTxt].filter(Boolean).join(' et ');
  const descr =
    c.house && c.house.id != null
      ? h('span', null, 'est ', pick('un', 'une'), ' membre de la maison ', link('house', c.house))
      : null;
  const titleNode = topTitle ? link('title', topTitle) : null;
  const livingTxt =
    !c.dead && currentYear != null ? `${pick('vivant', 'vivante')} en ${currentYear}` : null;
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
    : RESOURCES.filter(([k]) => c[k] != null && Number.isFinite(Number(c[k]))).map(([k, label]) => [
        label,
        Math.round(Number(c[k])).toLocaleString('fr-FR'),
      ]);

  const infoRows = [
    { header: 'Biographie' },
    c.birth ? ['Naissance', ckDate(c.birth)] : null,
    c.dead && c.date
      ? ['Décès', age != null ? `${ckDate(c.date)} (à ${age} ans)` : ckDate(c.date)]
      : null,
    c.dead && c.reason ? ['Cause du décès', c.reason] : null,
    { header: 'Famille' },
    ['Maison', refOrNull('house', c.house)],
    ['Dynastie', refOrNull('dynasty', dynastyRef)],
    ['Parents', linkList('character', parents)],
    ['Conjoint(s)', linkList('character', spouses)],
    ['Enfants', children.length ? String(children.length) : null],
    ['Suzerain', refOrNull('character', c.liege)],
    { header: 'Croyances et culture' },
    ['Religion', refOrNull('faith', c.faith)],
    ['Culture', refOrNull('culture', c.culture)],
    ['Langues', languages.length ? chips(languages) : null],
    { header: 'Situation' },
    ...resources,
    lineage ? ['Personnage joué', 'Oui'] : null,
  ];

  // Sections.
  const bioSec = sec(
    'Biographie',
    c.dead && c.reason ? h('p', null, `Cause du décès : ${c.reason}.`) : null,
    memoryList.length
      ? subsection('Souvenirs', h('ul', null, memoryList.map(memoryItem)))
      : null,
    kills.length ? subsection('Victimes', personList(kills)) : null,
  );

  const titlesMapSlot = sortedTitles.length ? h('div', { class: 'character-titles-map' }) : null;
  const titlesSec = sec(
    'Titres',
    titlesMapSlot,
    sortedTitles.length
      ? wikitable(
          ['Titre', 'Rang'],
          sortedTitles.map(({ ref, tier }) => [link('title', ref), TIER_FR[tier] || tier || '—']),
        )
      : null,
  );

  const familySec = sec(
    'Famille',
    parents.length ? subsection('Parents', personList(parents)) : null,
    spouses.length ? subsection('Conjoints', personList(spouses)) : null,
    former.length ? subsection('Anciens conjoints', personList(former)) : null,
    children.length ? subsection('Enfants', personList(children)) : null,
  );

  const skillsSec = sec(
    'Compétences',
    skills.length
      ? wikitable(SKILLS, [SKILLS.map((_, i) => Number(skills[i] ?? 0) || 0)])
      : null,
  );

  const traitsSec = sec('Traits', traits.length ? chips(traits) : null);

  const vassalsSec = sec(
    'Vassaux',
    vassals.length
      ? h(
          'ul',
          { class: 'columns' },
          vassals.slice(0, VASSAL_LIMIT).map((r) => h('li', null, link('character', r))),
        )
      : null,
    vassals.length > VASSAL_LIMIT
      ? h('p', { class: 'muted' }, `… et ${vassals.length - VASSAL_LIMIT} autres`)
      : null,
  );

  const artifactsSec = sec(
    'Artefacts',
    artifactList.length
      ? wikitable(['Nom', 'Type', 'Rareté', 'Description'], artifactList.map(artifactRow))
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
  };
  const aiSec = bioSection({
    game: 'ck3',
    kind: 'character',
    id: Number(c.id),
    buildFacts: () => characterFacts(c, ctx),
    bio: storedBio,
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
      bioSec,
      titlesSec,
      familySec,
      skillsSec,
      traitsSec,
      vassalsSec,
      artifactsSec,
    ),
  );
  document.title = `${c.name} — Chronique`;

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
                TIER_FR[tier],
              ),
            ),
          ),
          h(
            'p',
            { class: 'muted' },
            c.dead ? 'Territoires de jure des titres détenus.' : 'Territoires contrôlés des titres détenus.',
          ),
        );
      })
      .catch((err) => {
        titlesMapSlot.remove();
        console.warn('Carte des titres omise :', err?.message ?? err);
      });
  }
}
