import '../eu4.css';
import { query, sqlString } from '../../core/db.js';
import { h, ckDate, article, section, infobox, wikitable } from '../../core/ui.js';
import { DATE_KEY } from '../sql.js';
import { countryWithFlag, provinceLink, warLink, colorSwatch, flag } from '../links.js';
import { num, label, endText, muted, SIDE_LABEL, TAGLINE } from '../format.js';
import { loadCountry, loadRulers, monarchsTable } from '../shared.js';
import { GAME_INFO } from '../../core/games.js';
import { makeT } from '../../core/i18n.js';

const t = makeT({
  fr: {
    noGameData: 'Données de partie introuvables',
    playerCountry: 'Pays du joueur',
    period: 'Période : du {start} au {end}',
    rulerOfPlayer: 'Pays dirigé par le joueur',
    readChronicle: 'Lire la chronique du pays',
    capital: 'Capitale',
    government: 'Gouvernement',
    culture: 'Culture',
    religion: 'Religion',
    cities: 'Villes',
    wars: 'Guerres',
    noWars: 'Aucune guerre.',
    headWar: 'Guerre',
    headSide: 'Camp',
    headStart: 'Début',
    headEnd: 'Fin',
    sovereigns: 'Souverains',
    noSovereigns: 'Aucun souverain connu.',
    biggest: 'Plus grands pays',
    headRank: 'Rang',
    headCountry: 'Pays',
  },
  en: {
    noGameData: 'Game data not found',
    playerCountry: 'Player country',
    period: 'Period: from {start} to {end}',
    rulerOfPlayer: 'Country ruled by the player',
    readChronicle: 'Read the country chronicle',
    capital: 'Capital',
    government: 'Government',
    culture: 'Culture',
    religion: 'Religion',
    cities: 'Cities',
    wars: 'Wars',
    noWars: 'No war.',
    headWar: 'War',
    headSide: 'Side',
    headStart: 'Start',
    headEnd: 'End',
    sovereigns: 'Sovereigns',
    noSovereigns: 'No known sovereign.',
    biggest: 'Largest countries',
    headRank: 'Rank',
    headCountry: 'Country',
  },
});

const TOP_COUNT = 15;

// Wars the player country took part in, most recent first.
function playerWars(tag) {
  return query(
    `SELECT w.id, w.name, w.active, w.start_date, w.end_date, p.side ` +
      `FROM eu4_war_participants p JOIN eu4_wars w ON w.id = p.war_id ` +
      `WHERE p.tag = ${sqlString(tag)} ` +
      `ORDER BY ${DATE_KEY('w.start_date')} DESC NULLS LAST, w.id DESC`,
  );
}

export async function render(container) {
  const [meta] = await query(
    'SELECT player_tag, player_country_name, start_date, "date" AS game_date FROM eu4_meta LIMIT 1',
  );
  if (!meta) throw new Error(t('noGameData'));

  const tag = meta.player_tag || null;
  const [country, monarchs, wars, largest] = await Promise.all([
    tag ? loadCountry(tag) : null,
    tag ? loadRulers(tag, ['monarch']) : [],
    tag ? playerWars(tag) : [],
    query(
      `SELECT c.tag, c.name, c.num_of_cities, c.map_color FROM eu4_countries c ` +
        `ORDER BY c.num_of_cities DESC NULLS LAST, c.name LIMIT ${TOP_COUNT}`,
    ),
  ]);

  const name = country?.name || meta.player_country_name || tag || t('playerCountry');
  // Portal title: the game first, then the player's country.
  const title = `${GAME_INFO.eu4.label} — ${name}`;
  document.title = `${title} — Chronique`;

  const period =
    meta.start_date && meta.game_date
      ? t('period', { start: ckDate(meta.start_date), end: ckDate(meta.game_date) })
      : null;
  const lead = h(
    'p',
    null,
    t('rulerOfPlayer'),
    period ? ` · ${period}` : '',
    '.',
    tag ? h('span', null, ' ', h('a', { href: '#/eu4/chronique' }, t('readChronicle'))) : null,
  );

  const infoRows = country
    ? [
        [t('capital'), country.capital != null ? provinceLink(country.capital, country.capital_name) : null],
        [t('government'), country.government],
        [t('culture'), country.culture],
        [t('religion'), country.religion],
        [t('cities'), country.num_of_cities != null ? num(country.num_of_cities) : null],
      ]
    : [];

  const warsSection = section(
    t('wars'),
    wars.length
      ? wikitable(
          [t('headWar'), t('headSide'), t('headStart'), t('headEnd')],
          wars.map((w) => [warLink(w.id, w.name), label(SIDE_LABEL, w.side), ckDate(w.start_date), endText(w)]),
        )
      : muted(t('noWars')),
  );

  container.append(
    article(
      title,
      {
        tagline: TAGLINE,
        infobox: infobox(name, infoRows, {
          subtitle: t('playerCountry'),
          image: flag(country?.tag, { size: 96, mapColor: country?.map_color }) ?? colorSwatch(country?.map_color, true),
        }),
        lead,
      },
      section(
        t('sovereigns'),
        monarchs.length ? monarchsTable(monarchs) : muted(t('noSovereigns')),
      ),
      warsSection,
      section(
        t('biggest'),
        wikitable(
          [t('headRank'), t('headCountry'), t('cities')],
          largest.map((c, i) => [String(i + 1), countryWithFlag(c.tag, c.name, c.map_color), num(c.num_of_cities)]),
        ),
      ),
    ),
  );
}
