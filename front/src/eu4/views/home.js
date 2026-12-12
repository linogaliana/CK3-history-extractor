import '../eu4.css';
import { query, sqlString } from '../../core/db.js';
import { h, ckDate, article, section, infobox, wikitable } from '../../core/ui.js';
import { DATE_KEY } from '../sql.js';
import { countryWithFlag, provinceLink, warLink, colorSwatch, flag } from '../links.js';
import { num, label, endText, muted, SIDE_LABEL, TAGLINE } from '../format.js';
import { loadCountry, loadRulers, monarchsTable } from '../shared.js';
import { GAME_INFO } from '../../core/games.js';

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
  if (!meta) throw new Error('Données de partie introuvables');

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

  const name = country?.name || meta.player_country_name || tag || 'Pays du joueur';
  // Portal title: the game first, then the player's country.
  const title = `${GAME_INFO.eu4.label} — ${name}`;
  document.title = `${title} — Chronique`;

  const period =
    meta.start_date && meta.game_date
      ? `Période : du ${ckDate(meta.start_date)} au ${ckDate(meta.game_date)}`
      : null;
  const lead = h(
    'p',
    null,
    'Pays dirigé par le joueur',
    period ? ` · ${period}` : '',
    '.',
    tag ? h('span', null, ' ', h('a', { href: '#/eu4/chronique' }, 'Lire la chronique du pays')) : null,
  );

  const infoRows = country
    ? [
        ['Capitale', country.capital != null ? provinceLink(country.capital, country.capital_name) : null],
        ['Gouvernement', country.government],
        ['Culture', country.culture],
        ['Religion', country.religion],
        ['Villes', country.num_of_cities != null ? num(country.num_of_cities) : null],
      ]
    : [];

  const warsSection = section(
    'Guerres',
    wars.length
      ? wikitable(
          ['Guerre', 'Camp', 'Début', 'Fin'],
          wars.map((w) => [warLink(w.id, w.name), label(SIDE_LABEL, w.side), ckDate(w.start_date), endText(w)]),
        )
      : muted('Aucune guerre.'),
  );

  container.append(
    article(
      title,
      {
        tagline: TAGLINE,
        infobox: infobox(name, infoRows, {
          subtitle: 'Pays du joueur',
          image: flag(country?.tag, { size: 96, mapColor: country?.map_color }) ?? colorSwatch(country?.map_color, true),
        }),
        lead,
      },
      section(
        'Souverains',
        monarchs.length ? monarchsTable(monarchs) : muted('Aucun souverain connu.'),
      ),
      warsSection,
      section(
        'Plus grands pays',
        wikitable(
          ['Rang', 'Pays', 'Villes'],
          largest.map((c, i) => [String(i + 1), countryWithFlag(c.tag, c.name, c.map_color), num(c.num_of_cities)]),
        ),
      ),
    ),
  );
}
