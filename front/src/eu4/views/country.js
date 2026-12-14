import '../eu4.css';
import { query, sqlString } from '../../core/db.js';
import { h, ckDate, ckYear, article, section, infobox, wikitable } from '../../core/ui.js';
import { DATE_KEY } from '../sql.js';
import { provinceLink, warLink, colorSwatch, flag } from '../links.js';
import { num, label, outcomeText, muted, SIDE_LABEL, TAGLINE } from '../format.js';
import { loadCountry, loadRulers, monarchsTable, relativesTable } from '../shared.js';
import { GAME_INFO } from '../../core/games.js';
import { stateForEu4Tag, stateLink, dynastyForEu4Name } from '../../core/world.js';
import { diplomacySection, relationsOf, opinionsOf } from '../diplomacy.js';
import { economySection, economyRow, ledgerRows } from '../economy.js';
import { makeT } from '../../core/i18n.js';
import { bioSection, loadBio } from '../../core/bio.js';
import { countryFacts, COUNTRY_PROMPT } from '../countryBio.js';
import { territorySection } from '../territoryMaps.js';
import { leadParagraphs, governmentRankText, sovereignsIntro, warsIntro, provincesIntro } from '../countryText.js';

const t = makeT({
  fr: {
    notFound: 'Pays introuvable',
    commonPage: 'Page commune : ',
    alsoExisted: ' — ce royaume a aussi existé dans {game}.',
    country: 'Pays',
    playerCountry: 'Pays du joueur',
    adjective: 'Adjectif',
    tag: 'Tag',
    capital: 'Capitale',
    government: 'Gouvernement',
    governmentRank: 'Rang de gouvernement',
    culture: 'Culture',
    religion: 'Religion',
    technologyGroup: 'Groupe technologique',
    cities: 'Villes',
    status: 'Statut',
    wars: 'Guerres',
    noWars: 'Aucune guerre.',
    headWar: 'Guerre',
    headSide: 'Camp',
    headEntry: 'Entrée',
    headExit: 'Sortie',
    headLosses: 'Pertes',
    headOutcome: 'Issue',
    ownedCount: '{count} province(s) possédée(s).',
    noProvinces: 'Aucune province.',
    headProvince: 'Province',
    headDevelopment: 'Développement',
    headTaxes: 'Impôts',
    headProduction: 'Production',
    headManpower: 'Main-d’œuvre',
    sovereigns: 'Souverains',
    noSovereigns: 'Aucun souverain connu.',
    heirsAndConsorts: 'Héritiers et consorts',
    noHeirs: 'Aucun héritier ou consort connu.',
    historyTitle: 'Histoire',
    noHistory: 'Aucune histoire rédigée pour ce pays.',
    generateHistory: 'Rédiger l’histoire du pays',
    provinces: 'Provinces',
    greatPower: 'Grande puissance',
    greatPowerRank: 'n° {rank}',
  },
  en: {
    notFound: 'Country not found',
    commonPage: 'Common page: ',
    alsoExisted: ' — this realm also existed in {game}.',
    country: 'Country',
    playerCountry: 'Player country',
    adjective: 'Adjective',
    tag: 'Tag',
    capital: 'Capital',
    government: 'Government',
    governmentRank: 'Government rank',
    culture: 'Culture',
    religion: 'Religion',
    technologyGroup: 'Technology group',
    cities: 'Cities',
    status: 'Status',
    wars: 'Wars',
    noWars: 'No war.',
    headWar: 'War',
    headSide: 'Side',
    headEntry: 'Entry',
    headExit: 'Exit',
    headLosses: 'Losses',
    headOutcome: 'Outcome',
    ownedCount: '{count} owned province(s).',
    noProvinces: 'No province.',
    headProvince: 'Province',
    headDevelopment: 'Development',
    headTaxes: 'Taxes',
    headProduction: 'Production',
    headManpower: 'Manpower',
    sovereigns: 'Sovereigns',
    noSovereigns: 'No known sovereign.',
    heirsAndConsorts: 'Heirs and consorts',
    noHeirs: 'No known heir or consort.',
    historyTitle: 'History',
    noHistory: 'No history written for this country.',
    generateHistory: 'Write the country\'s history',
    provinces: 'Provinces',
    greatPower: 'Great power',
    greatPowerRank: 'no. {rank}',
  },
});

// Accepts only plausible EU4 tags before they reach SQL (the value is also escaped).
const TAG_RE = /^[A-Z0-9-]{3}$/;

// A failed common-page lookup must not break the country page: log it and treat it as absent.
function safely(promise) {
  return promise.catch((err) => {
    console.error(err);
    return null;
  });
}

// Links to the common pages shared with CK3: the state page for this tag, and the dynasties of the monarchs.
async function commonLinks(tag, monarchs) {
  const names = [...new Set(monarchs.map((r) => r.dynasty).filter(Boolean))];
  const [stateTag, dynastyIds] = await Promise.all([
    safely(stateForEu4Tag(tag)),
    Promise.all(names.map((name) => safely(dynastyForEu4Name(name)))),
  ]);
  const dynastyLinks = new Map();
  names.forEach((name, i) => {
    if (dynastyIds[i]) dynastyLinks.set(name, dynastyIds[i]);
  });
  return { stateTag, dynastyLinks };
}

// Wars where the country was a participant, most recent first.
function countryWars(tag) {
  return query(
    `SELECT w.id, w.name, w.outcome, w.start_date, w.end_date, w.active, ` +
      `p.side, p.joined, p."left" AS left_date, p.losses ` +
      `FROM eu4_war_participants p JOIN eu4_wars w ON w.id = p.war_id ` +
      `WHERE p.tag = ${sqlString(tag)} ` +
      `ORDER BY ${DATE_KEY('w.start_date')} DESC NULLS LAST, w.id DESC`,
  );
}

// Most frequent opponent across the country's wars (other countries on the opposite side), as { name, count }, or null.
async function frequentEnemy(tag) {
  const rows = await query(
    `SELECT o.tag, c.name, COUNT(*) AS n ` +
      `FROM eu4_war_participants me JOIN eu4_war_participants o ON o.war_id = me.war_id AND o.side <> me.side AND o.tag <> me.tag ` +
      `LEFT JOIN eu4_countries c ON c.tag = o.tag ` +
      `WHERE me.tag = ${sqlString(tag)} GROUP BY o.tag, c.name ORDER BY n DESC, o.tag LIMIT 1`,
  );
  const r = rows[0];
  return r ? { name: r.name || r.tag, count: Number(r.n) } : null;
}

// Date of the save (eu4_meta.date), or null when it is missing.
function gameDate() {
  return safely(
    query('SELECT "date" AS game_date FROM eu4_meta LIMIT 1').then((rows) => rows[0]?.game_date ?? null),
  );
}

// Provinces currently owned by the country, by development (tax + production + manpower).
function ownedProvinces(tag) {
  return query(
    `SELECT p.id, p.name, p.base_tax, p.base_production, p.base_manpower ` +
      `FROM eu4_provinces p WHERE p.owner = ${sqlString(tag)} ` +
      `ORDER BY (COALESCE(p.base_tax, 0) + COALESCE(p.base_production, 0) + COALESCE(p.base_manpower, 0)) DESC, p.id`,
  );
}

// Rank among the great powers, or null when the country is not one (or the table is missing).
async function greatPowerRank(tag) {
  const rows = await query(`SELECT "rank" FROM eu4_great_powers WHERE country = ${sqlString(tag)}`);
  return rows[0] ? Number(rows[0].rank) : null;
}

const n = (v) => Number(v) || 0;

export async function render(container, params) {
  const tag = String(params.id ?? '');
  if (!TAG_RE.test(tag)) throw new Error(t('notFound'));

  // Diplomacy, opinions, economy and ledger feed the AI fact sheet only: a missing table must not break the page.
  // The frequent enemy feeds the wars intro only: a failed query must not break the page.
  const [c, monarchs, heirs, wars, provinces, storedBio, currentDate, relations, opinions, economyRows, ledger, enemy, greatPower] =
    await Promise.all([
      loadCountry(tag),
      loadRulers(tag, ['monarch']),
      loadRulers(tag, ['heir', 'queen', 'consort']),
      countryWars(tag),
      ownedProvinces(tag),
      loadBio('eu4', 'country', tag),
      gameDate(),
      safely(relationsOf(tag)),
      safely(opinionsOf(tag)),
      safely(economyRow(tag)),
      safely(ledgerRows(tag)),
      safely(frequentEnemy(tag)),
      safely(greatPowerRank(tag)),
    ]);
  if (!c) throw new Error(t('notFound'));

  const name = c.name || tag;
  document.title = `${name} — Chronique`;
  // Territory maps (null when the country never owned land or the map assets are missing).
  const territory = await territorySection(tag, { name, mapColor: c.map_color });

  const [{ stateTag, dynastyLinks }, diplomacy, economy] = await Promise.all([
    commonLinks(tag, monarchs),
    diplomacySection(tag).catch((err) => (console.error(err), null)),
    economySection(tag).catch((err) => (console.error(err), null)),
  ]);
  // What the AI history is written from, built from the data loaded above.
  const aiSec = bioSection({
    game: 'eu4',
    kind: 'country',
    id: tag,
    bio: storedBio,
    buildFacts: () =>
      countryFacts({
        country: c,
        monarchs,
        heirs,
        wars,
        provinces,
        diplomacy: relations ?? [],
        opinions,
        economy: economyRows?.[0] ?? null,
        ledger: ledger ?? [],
        gameDate: currentDate,
      }),
    prompt: COUNTRY_PROMPT,
    labels: { title: t('historyTitle'), noBio: t('noHistory'), generate: t('generateHistory') },
  });

  // Editorial intros, built from the rows above; each is null when its data is missing.
  const year = ckYear(currentDate);
  const leadParas = leadParagraphs({
    name,
    tag: c.tag || tag,
    rank: c.government_rank,
    culture: c.culture,
    religion: c.religion,
    government: c.government,
    capital: c.capital_name,
    year,
    monarchs,
    wars,
    provinces,
    scorePlace: economyRows?.[0]?.score_place ?? null,
  });
  const intro = (text) => (text ? h('p', null, text) : null);

  const commonLine = stateTag
    ? h(
        'p',
        { class: 'muted' },
        t('commonPage'),
        stateLink(stateTag, name),
        t('alsoExisted', { game: GAME_INFO.ck3.label }),
      )
    : null;

  const infoRows = [
    [t('adjective'), c.adjective],
    [t('tag'), c.tag],
    [t('capital'), c.capital != null ? provinceLink(c.capital, c.capital_name) : null],
    [t('government'), c.government],
    [t('governmentRank'), governmentRankText(c.government_rank)],
    [t('culture'), c.culture],
    [t('religion'), c.religion],
    [t('technologyGroup'), c.technology_group],
    [t('cities'), c.num_of_cities != null ? num(c.num_of_cities) : null],
    [t('greatPower'), greatPower != null ? t('greatPowerRank', { rank: greatPower }) : null],
    [t('status'), c.is_player ? t('playerCountry') : null],
  ];

  const warsBody = wars.length
    ? wikitable(
        [t('headWar'), t('headSide'), t('headEntry'), t('headExit'), t('headLosses'), t('headOutcome')],
        wars.map((w) => [
          warLink(w.id, w.name),
          label(SIDE_LABEL, w.side),
          ckDate(w.joined),
          ckDate(w.left_date),
          num(w.losses),
          outcomeText(w.outcome) ?? '—',
        ]),
      )
    : muted(t('noWars'));

  const provincesBody = provinces.length
    ? [
        muted(t('ownedCount', { count: provinces.length })),
        wikitable(
          [t('headProvince'), t('headDevelopment'), t('headTaxes'), t('headProduction'), t('headManpower')],
          provinces.map((p) => [
            provinceLink(p.id, p.name),
            num(n(p.base_tax) + n(p.base_production) + n(p.base_manpower)),
            num(p.base_tax),
            num(p.base_production),
            num(p.base_manpower),
          ]),
        ),
      ]
    : muted(t('noProvinces'));

  container.append(
    article(
      name,
      {
        tagline: TAGLINE,
        infobox: infobox(name, infoRows, {
          subtitle: t('country'),
          image: flag(c.tag, { size: 96, mapColor: c.map_color }) ?? colorSwatch(c.map_color, true),
        }),
        lead: h('div', null, leadParas.map((s) => h('p', null, s)), commonLine),
      },
      aiSec,
      section(
        t('sovereigns'),
        intro(sovereignsIntro(monarchs, year)),
        monarchs.length ? monarchsTable(monarchs, dynastyLinks) : muted(t('noSovereigns')),
      ),
      section(
        t('heirsAndConsorts'),
        heirs.length ? relativesTable(heirs) : muted(t('noHeirs')),
      ),
      economy,
      diplomacy,
      section(t('wars'), intro(warsIntro(wars, enemy, year)), warsBody),
      territory,
      section(t('provinces'), intro(provincesIntro(provinces)), provincesBody),
    ),
  );
}
