import '../eu4.css';
import { query, sqlString } from '../../core/db.js';
import { h, ckDate, article, section, infobox, wikitable } from '../../core/ui.js';
import { DATE_KEY } from '../sql.js';
import { countryWithFlag, warLink, flag, colorSwatch } from '../links.js';
import { num, label, outcomeText, muted, endText, SIDE_LABEL, TAGLINE } from '../format.js';
import { loadCountry, loadRulers, rulerName, rulerLink, relativesTable } from '../shared.js';
import { dynastyForEu4Name, dynastyLink } from '../../core/world.js';
import { bioSection, loadBio } from '../../core/bio.js';
import { asList, RULER_PROMPT, rulerFacts } from '../rulerBio.js';
import { makeT } from '../../core/i18n.js';

const t = makeT({
  fr: {
    notFound: 'Souverain introuvable',
    country: 'Pays',
    role: 'Rôle',
    dynasty: 'Dynastie',
    reign: 'Règne',
    birth: 'Naissance',
    death: 'Décès',
    ongoing: 'en cours',
    roleMonarch: 'Souverain',
    roleHeir: 'Héritier',
    roleQueen: 'Reine consort',
    roleConsort: 'Consort',
    leadReign: ' fut souverain de {country} de {start} à {end}.',
    leadOngoing: ' est souverain de {country} depuis {start}.',
    leadReignFemale: ' fut souveraine de {country} de {start} à {end}.',
    leadOngoingFemale: ' est souveraine de {country} depuis {start}.',
    leadOther: ' fut {role} de {country}.',
    culture: 'Culture',
    religion: 'Religion',
    personality: 'Personnalité',
    succession: 'Succession',
    predecessor: 'Prédécesseur : ',
    successor: 'Successeur : ',
    noSuccession: 'Aucun autre souverain connu pour ce pays.',
    wars: 'Guerres du règne',
    noWars: 'Aucune guerre pendant ce règne.',
    headWar: 'Guerre',
    headSide: 'Camp',
    headDates: 'Dates',
    headOutcome: 'Issue',
    family: 'Famille',
    noFamily: 'Aucun héritier ni consort connu pendant ce règne.',
    bioTitle: 'Récit biographique',
    noBio: 'Aucune biographie rédigée pour ce souverain.',
    generate: 'Générer la biographie',
  },
  en: {
    notFound: 'Ruler not found',
    country: 'Country',
    role: 'Role',
    dynasty: 'Dynasty',
    reign: 'Reign',
    birth: 'Birth',
    death: 'Death',
    ongoing: 'ongoing',
    roleMonarch: 'Monarch',
    roleHeir: 'Heir',
    roleQueen: 'Queen consort',
    roleConsort: 'Consort',
    leadReign: ' was ruler of {country} from {start} to {end}.',
    leadOngoing: ' is ruler of {country} since {start}.',
    leadReignFemale: ' was ruler of {country} from {start} to {end}.',
    leadOngoingFemale: ' is ruler of {country} since {start}.',
    leadOther: ' was {role} of {country}.',
    culture: 'Culture',
    religion: 'Religion',
    personality: 'Personality',
    succession: 'Succession',
    predecessor: 'Predecessor: ',
    successor: 'Successor: ',
    noSuccession: 'No other known ruler of this country.',
    wars: 'Wars during the reign',
    noWars: 'No war during this reign.',
    headWar: 'War',
    headSide: 'Side',
    headDates: 'Dates',
    headOutcome: 'Outcome',
    family: 'Family',
    noFamily: 'No known heir or consort during this reign.',
    bioTitle: 'Biography',
    noBio: 'No biography written for this ruler.',
    generate: 'Generate the biography',
  },
});

const ROLE_KEY = { monarch: 'roleMonarch', heir: 'roleHeir', queen: 'roleQueen', consort: 'roleConsort' };

function roleName(kind) {
  return t(ROLE_KEY[kind] ?? 'roleConsort');
}

// A failed lookup of a common page must not break the ruler page: log it and treat it as absent.
function safely(promise) {
  return promise.catch((err) => {
    console.error(err);
    return null;
  });
}

// 'Y.M.D' as an integer key, in the same order as DATE_KEY (for comparisons done in JS). NaN when missing.
function keyOf(s) {
  const [y = 0, m = 0, d = 0] = String(s ?? '')
    .split('.')
    .map(Number);
  return y * 10000 + m * 100 + d;
}

// Keeps the first row of each key (a country that joined and left the same war twice is one line).
function dedupe(rows, keyOfRow) {
  const seen = new Set();
  return rows.filter((r) => {
    const key = keyOfRow(r);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Every eu4_rulers row with this id (a person can appear as heir, then as monarch), in date order.
// `*` because older extractions lack the character columns: the page then shows less, without failing.
function rowsOfRuler(id) {
  return query(`SELECT * FROM eu4_rulers WHERE id = ${id} ORDER BY ${DATE_KEY('"date"')}`);
}

// Wars of the country whose dates overlap the reign. An open reign (no end) runs to the end of the save.
function reignWars(tag, start, end) {
  const open = end ?? '9999.1.1';
  return query(
    `SELECT w.id, w.name, w.outcome, w.start_date, w.end_date, w.active, p.side ` +
      `FROM eu4_war_participants p JOIN eu4_wars w ON w.id = p.war_id ` +
      `WHERE p.tag = ${sqlString(tag)} ` +
      `AND ${DATE_KEY('w.start_date')} <= ${DATE_KEY(sqlString(open))} ` +
      `AND ${DATE_KEY("COALESCE(w.end_date, '9999.1.1')")} >= ${DATE_KEY(sqlString(start))} ` +
      `ORDER BY ${DATE_KEY('w.start_date')}, w.id`,
  ).then((rows) => dedupe(rows, (w) => `${w.id}|${w.side}`));
}

// Heirs and consorts of the country whose date falls within the reign.
function reignFamily(tag, start, end) {
  const open = end ?? '9999.1.1';
  return query(
    `SELECT * FROM eu4_rulers ` +
      `WHERE tag = ${sqlString(tag)} AND kind IN ('heir', 'queen', 'consort') ` +
      `AND ${DATE_KEY('"date"')} >= ${DATE_KEY(sqlString(start))} ` +
      `AND ${DATE_KEY('"date"')} < ${DATE_KEY(sqlString(open))} ` +
      `ORDER BY ${DATE_KEY('"date"')}, name`,
  );
}

// Game date of the save, or null when it is unknown.
function gameDate() {
  return safely(query('SELECT "date" AS game_date FROM eu4_meta LIMIT 1').then((rows) => rows[0]?.game_date ?? null));
}

export async function render(container, params) {
  const id = String(params.id ?? '');
  if (!/^\d+$/.test(id)) throw new Error(t('notFound'));

  const rows = await rowsOfRuler(Number(id));
  if (rows.length === 0) throw new Error(t('notFound'));

  // The sovereign row when there is one; an heir-only id shows the first row (no reign sections).
  const main = rows.find((r) => r.kind === 'monarch') ?? rows[0];
  const isMonarch = main.kind === 'monarch';
  const female = Boolean(main.female);
  const tag = main.tag;
  const name = rulerName(main);
  document.title = `${name} — Chronique`;

  // The reign runs from its accession to reign_end, or to the death when the save has no reign_end.
  // It is ongoing when a monarch has neither.
  const start = main.date;
  const reignEnd = main.reign_end ?? main.death_date ?? null;
  const ongoing = isMonarch && !reignEnd;

  const [c, monarchs, wars, family, meta, storedBio, dynastyId] = await Promise.all([
    loadCountry(tag),
    loadRulers(tag, ['monarch']),
    isMonarch ? reignWars(tag, start, reignEnd) : [],
    isMonarch ? reignFamily(tag, start, reignEnd) : [],
    gameDate(),
    loadBio('eu4', 'ruler', Number(id)),
    main.dynasty ? safely(dynastyForEu4Name(main.dynasty)) : null,
  ]);

  // Predecessor and successor: the nearest monarchs of the same country by date. Zero-length reigns
  // (reign_end equal to the date) are skipped, as in the chronicle.
  const startKey = keyOf(start);
  const others = monarchs.filter(
    (r) => Number(r.id) !== Number(main.id) && !(r.reign_end && r.reign_end === r.date),
  );
  const predecessor = isMonarch ? (others.filter((r) => keyOf(r.date) < startKey).pop() ?? null) : null;
  const successor = isMonarch ? (others.find((r) => keyOf(r.date) > startKey) ?? null) : null;

  const countryName = c?.name || tag;
  const mapColor = c?.map_color;
  const dynastyCell = main.dynasty ? (dynastyId ? dynastyLink(dynastyId, main.dynasty) : main.dynasty) : null;

  const personalities = asList(main.personality_names);

  const infoRows = [
    [t('country'), countryWithFlag(tag, c?.name, mapColor)],
    [t('role'), roleName(main.kind)],
    [t('dynasty'), dynastyCell],
    [t('reign'), isMonarch ? `${ckDate(start)} – ${reignEnd ? ckDate(reignEnd) : t('ongoing')}` : null],
    [t('birth'), main.birth_date ? ckDate(main.birth_date) : null],
    [t('death'), main.death_date ? ckDate(main.death_date) : null],
    [t('culture'), main.culture_name || main.culture || null],
    [t('religion'), main.religion_name || main.religion || null],
    [t('personality'), personalities.length ? personalities.join(', ') : null],
    ['ADM', num(main.adm)],
    ['DIP', num(main.dip)],
    ['MIL', num(main.mil)],
  ];

  let leadText;
  if (!isMonarch) {
    leadText = t('leadOther', { role: roleName(main.kind).toLowerCase(), country: countryName });
  } else if (ongoing) {
    leadText = t(female ? 'leadOngoingFemale' : 'leadOngoing', { country: countryName, start: ckDate(start) });
  } else {
    leadText = t(female ? 'leadReignFemale' : 'leadReign', {
      country: countryName,
      start: ckDate(start),
      end: ckDate(reignEnd),
    });
  }
  const lead = h('p', null, h('b', null, name), leadText);

  const bioSec = bioSection({
    game: 'eu4',
    kind: 'ruler',
    id: Number(id),
    buildFacts: () =>
      rulerFacts({ ruler: main, country: c, predecessor, successor, wars, family, gameDate: meta }),
    bio: storedBio,
    prompt: RULER_PROMPT,
    labels: { title: t('bioTitle'), noBio: t('noBio'), generate: t('generate') },
  });

  let successionBody = null;
  let warsBody = null;
  let familyBody = null;
  if (isMonarch) {
    const items = [];
    if (predecessor) {
      items.push(h('li', null, t('predecessor'), rulerLink(predecessor.id, rulerName(predecessor))));
    }
    if (successor) {
      items.push(h('li', null, t('successor'), rulerLink(successor.id, rulerName(successor))));
    }
    successionBody = items.length ? h('ul', null, items) : muted(t('noSuccession'));

    warsBody = wars.length
      ? wikitable(
          [t('headWar'), t('headSide'), t('headDates'), t('headOutcome')],
          wars.map((w) => [
            warLink(w.id, w.name),
            label(SIDE_LABEL, w.side),
            `${ckDate(w.start_date)} – ${endText(w)}`,
            outcomeText(w.outcome) ?? '—',
          ]),
        )
      : muted(t('noWars'));

    familyBody = family.length ? relativesTable(family) : muted(t('noFamily'));
  }

  container.append(
    article(
      name,
      {
        tagline: TAGLINE,
        infobox: infobox(name, infoRows, {
          subtitle: roleName(main.kind),
          image: flag(tag, { size: 96, mapColor }) ?? colorSwatch(mapColor, true),
        }),
        lead,
      },
      bioSec,
      isMonarch ? section(t('succession'), successionBody) : null,
      isMonarch ? section(t('wars'), warsBody) : null,
      isMonarch ? section(t('family'), familyBody) : null,
    ),
  );
}
