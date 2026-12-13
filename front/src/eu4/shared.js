// Queries and tables shared by several EU4 views (country, home, province, war).
import { query, sqlString } from '../core/db.js';
import { h, ckDate, wikitable } from '../core/ui.js';
import { DATE_KEY, coalesceSql } from './sql.js';
import { provinceLink, warLink, battleSide } from './links.js';
import { num, label, winnerText } from './format.js';
import { dynastyLink } from '../core/world.js';
import { makeT, lang } from '../core/i18n.js';

const t = makeT({
  fr: {
    ongoing: 'en cours',
    headName: 'Nom',
    headDynasty: 'Dynastie',
    headReign: 'Règne',
    headAccession: 'Accession',
    headRole: 'Rôle',
    headBirth: 'Naissance',
    headDeath: 'Décès',
    headSince: 'Depuis',
    headBattle: 'Bataille',
    headWar: 'Guerre',
    headProvince: 'Province',
    headAttacker: 'Attaquant',
    headDefender: 'Défenseur',
    headWinner: 'Vainqueur',
  },
  en: {
    ongoing: 'ongoing',
    headName: 'Name',
    headDynasty: 'Dynasty',
    headReign: 'Reign',
    headAccession: 'Accession',
    headRole: 'Role',
    headBirth: 'Birth',
    headDeath: 'Death',
    headSince: 'Since',
    headBattle: 'Battle',
    headWar: 'War',
    headProvince: 'Province',
    headAttacker: 'Attacker',
    headDefender: 'Defender',
    headWinner: 'Winner',
  },
});

const ACCESSION_LABEL = {
  fr: {
    monarch_heir: 'héritier',
    monarch_consort: 'conjoint',
    monarch_foreign_heir: 'héritier étranger',
  },
  en: {
    monarch_heir: 'heir',
    monarch_consort: 'consort',
    monarch_foreign_heir: 'foreign heir',
  },
}[lang()];

// Roles in the "Héritiers et consorts" table. Only kind 'monarch' is a sovereign.
const KIND_LABEL = {
  fr: {
    heir: 'Héritier',
    queen: 'Reine consort',
    consort: 'Consort',
  },
  en: {
    heir: 'Heir',
    queen: 'Queen consort',
    consort: 'Consort',
  },
}[lang()];

// Ruler display name: the regnal name when the save has one, else the plain name.
export function rulerName(r) {
  return r.monarch_name || r.name || '—';
}

// Column list for countries. Culture, religion, government and technology group prefer the localised
// *_name columns when the extractor provides them.
export async function countryColumns(p = 'c.') {
  const culture = await coalesceSql('eu4_countries', 'culture_name', 'primary_culture', p);
  const religion = await coalesceSql('eu4_countries', 'religion_name', 'religion', p);
  const government = await coalesceSql('eu4_countries', 'government_name', 'government', p);
  const techGroup = await coalesceSql('eu4_countries', 'technology_group_name', 'technology_group', p);
  return [
    `${p}tag`,
    `${p}name`,
    `${p}adjective`,
    `${p}capital`,
    `${government} AS government`,
    `${p}government_rank`,
    `${culture} AS culture`,
    `${religion} AS religion`,
    `${techGroup} AS technology_group`,
    `${p}map_color`,
    `${p}is_player`,
    `${p}num_of_cities`,
  ].join(', ');
}

// One country with its capital name, or null when the tag is unknown.
export async function loadCountry(tag) {
  const cols = await countryColumns('c.');
  const rows = await query(
    `SELECT ${cols}, pr.name AS capital_name FROM eu4_countries c LEFT JOIN eu4_provinces pr ON pr.id = c.capital WHERE c.tag = ${sqlString(tag)}`,
  );
  return rows[0] ?? null;
}

// Ruler name as a link to the ruler page; plain text when the save gives no EU4 monarch id.
export function rulerLink(id, name) {
  if (id === null || id === undefined || id === '') return name;
  return h('a', { class: 'ref ref-ruler', href: `#/eu4/ruler/${encodeURIComponent(id)}` }, name);
}

// Rulers of a country for the given kinds ('monarch', 'heir', 'queen', 'consort'), in date order.
export function loadRulers(tag, kinds) {
  const list = kinds.map((k) => sqlString(k)).join(', ');
  return query(
    `SELECT id, name, monarch_name, dynasty, kind, accession, "date", reign_end, birth_date, death_date, adm, dip, mil ` +
      `FROM eu4_rulers WHERE tag = ${sqlString(tag)} AND kind IN (${list}) ORDER BY ${DATE_KEY('"date"')}, name`,
  );
}

// dynastyLinks: optional Map from dynasty name to its common dynasty page id (a fresh link is built per row).
export function monarchsTable(rows, dynastyLinks = new Map()) {
  return wikitable(
    [t('headName'), t('headDynasty'), t('headReign'), 'ADM', 'DIP', 'MIL', t('headAccession')],
    rows.map((r) => [
      rulerLink(r.id, rulerName(r)),
      (r.dynasty && dynastyLinks.has(r.dynasty) ? dynastyLink(dynastyLinks.get(r.dynasty), r.dynasty) : r.dynasty) || '—',
      `${ckDate(r.date)} – ${r.reign_end ? ckDate(r.reign_end) : t('ongoing')}`,
      num(r.adm),
      num(r.dip),
      num(r.mil),
      label(ACCESSION_LABEL, r.accession),
    ]),
  );
}

export function relativesTable(rows) {
  return wikitable(
    [t('headName'), t('headRole'), t('headDynasty'), t('headBirth'), t('headDeath'), t('headSince')],
    rows.map((r) => [
      rulerLink(r.id, rulerName(r)),
      label(KIND_LABEL, r.kind),
      r.dynasty || '—',
      ckDate(r.birth_date),
      ckDate(r.death_date),
      ckDate(r.date),
    ]),
  );
}

// Battles matching a SQL condition on alias b, with war, province and country names joined in.
export function loadBattles(where) {
  return query(
    `SELECT b."date", b.name, b.war_id, w.name AS war_name, b.location, pr.name AS province_name, ` +
      `b.attacker_won, b.attacker_country, ca.name AS attacker_name, b.attacker_commander, ` +
      `b.attacker_infantry, b.attacker_cavalry, b.attacker_artillery, b.attacker_losses, ` +
      `b.defender_country, cd.name AS defender_name, b.defender_commander, ` +
      `b.defender_infantry, b.defender_cavalry, b.defender_artillery, b.defender_losses ` +
      `FROM eu4_battles b ` +
      `LEFT JOIN eu4_wars w ON w.id = b.war_id ` +
      `LEFT JOIN eu4_provinces pr ON pr.id = b.location ` +
      `LEFT JOIN eu4_countries ca ON ca.tag = b.attacker_country ` +
      `LEFT JOIN eu4_countries cd ON cd.tag = b.defender_country ` +
      `WHERE ${where} ORDER BY ${DATE_KEY('b."date"')}, b.name`,
  );
}

// mode 'province' shows the war link; mode 'war' shows the province link.
export function battlesTable(rows, mode) {
  return wikitable(
    [
      'Date',
      t('headBattle'),
      mode === 'war' ? t('headProvince') : t('headWar'),
      t('headAttacker'),
      t('headDefender'),
      t('headWinner'),
    ],
    rows.map((b) => [
      ckDate(b.date),
      b.name || '—',
      mode === 'war' ? provinceLink(b.location, b.province_name) : warLink(b.war_id, b.war_name),
      battleSide(
        b.attacker_country,
        b.attacker_name,
        b.attacker_commander,
        b.attacker_infantry,
        b.attacker_cavalry,
        b.attacker_artillery,
        b.attacker_losses,
      ),
      battleSide(
        b.defender_country,
        b.defender_name,
        b.defender_commander,
        b.defender_infantry,
        b.defender_cavalry,
        b.defender_artillery,
        b.defender_losses,
      ),
      winnerText(b.attacker_won),
    ]),
  );
}
