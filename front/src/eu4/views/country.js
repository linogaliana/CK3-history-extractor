import '../eu4.css';
import { query, sqlString } from '../../core/db.js';
import { h, ckDate, article, section, infobox, wikitable } from '../../core/ui.js';
import { DATE_KEY } from '../sql.js';
import { provinceLink, warLink, colorSwatch, flag } from '../links.js';
import { num, label, outcomeText, muted, SIDE_LABEL, TAGLINE } from '../format.js';
import { loadCountry, loadRulers, monarchsTable, relativesTable } from '../shared.js';
import { GAME_INFO } from '../../core/games.js';
import { stateForEu4Tag, stateLink, dynastyForEu4Name } from '../../core/world.js';
import { diplomacySection } from '../diplomacy.js';
import { economySection } from '../economy.js';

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

// Provinces currently owned by the country, by development (tax + production + manpower).
function ownedProvinces(tag) {
  return query(
    `SELECT p.id, p.name, p.base_tax, p.base_production, p.base_manpower ` +
      `FROM eu4_provinces p WHERE p.owner = ${sqlString(tag)} ` +
      `ORDER BY (COALESCE(p.base_tax, 0) + COALESCE(p.base_production, 0) + COALESCE(p.base_manpower, 0)) DESC, p.id`,
  );
}

const n = (v) => Number(v) || 0;

export async function render(container, params) {
  const tag = String(params.id ?? '');
  if (!TAG_RE.test(tag)) throw new Error('Pays introuvable');

  const [c, monarchs, heirs, wars, provinces] = await Promise.all([
    loadCountry(tag),
    loadRulers(tag, ['monarch']),
    loadRulers(tag, ['heir', 'queen', 'consort']),
    countryWars(tag),
    ownedProvinces(tag),
  ]);
  if (!c) throw new Error('Pays introuvable');

  const name = c.name || tag;
  document.title = `${name} — Chronique`;

  const [{ stateTag, dynastyLinks }, diplomacy, economy] = await Promise.all([
    commonLinks(tag, monarchs),
    diplomacySection(tag).catch((err) => (console.error(err), null)),
    economySection(tag).catch((err) => (console.error(err), null)),
  ]);
  const commonLine = stateTag
    ? h(
        'p',
        { class: 'muted' },
        'Page commune : ',
        stateLink(stateTag, name),
        ` — ce royaume a aussi existé dans ${GAME_INFO.ck3.label}.`,
      )
    : null;

  const infoRows = [
    ['Adjectif', c.adjective],
    ['Tag', c.tag],
    ['Capitale', c.capital != null ? provinceLink(c.capital, c.capital_name) : null],
    ['Gouvernement', c.government],
    ['Rang de gouvernement', c.government_rank],
    ['Culture', c.culture],
    ['Religion', c.religion],
    ['Groupe technologique', c.technology_group],
    ['Villes', c.num_of_cities != null ? num(c.num_of_cities) : null],
    ['Statut', c.is_player ? 'Pays du joueur' : null],
  ];

  const lead = h(
    'p',
    null,
    h('b', null, name),
    c.is_player ? ' est le pays dirigé par le joueur.' : ' est un pays de la partie.',
  );

  const warsBody = wars.length
    ? wikitable(
        ['Guerre', 'Camp', 'Entrée', 'Sortie', 'Pertes', 'Issue'],
        wars.map((w) => [
          warLink(w.id, w.name),
          label(SIDE_LABEL, w.side),
          ckDate(w.joined),
          ckDate(w.left_date),
          num(w.losses),
          outcomeText(w.outcome) ?? '—',
        ]),
      )
    : muted('Aucune guerre.');

  const provincesBody = provinces.length
    ? [
        muted(`${provinces.length} province(s) possédée(s).`),
        wikitable(
          ['Province', 'Développement', 'Impôts', 'Production', 'Main-d’œuvre'],
          provinces.map((p) => [
            provinceLink(p.id, p.name),
            num(n(p.base_tax) + n(p.base_production) + n(p.base_manpower)),
            num(p.base_tax),
            num(p.base_production),
            num(p.base_manpower),
          ]),
        ),
      ]
    : muted('Aucune province.');

  container.append(
    article(
      name,
      {
        tagline: TAGLINE,
        infobox: infobox(name, infoRows, {
          subtitle: 'Pays',
          image: flag(c.tag, { size: 96, mapColor: c.map_color }) ?? colorSwatch(c.map_color, true),
        }),
        lead: commonLine ? h('div', null, lead, commonLine) : lead,
      },
      section(
        'Souverains',
        monarchs.length ? monarchsTable(monarchs, dynastyLinks) : muted('Aucun souverain connu.'),
      ),
      section(
        'Héritiers et consorts',
        heirs.length ? relativesTable(heirs) : muted('Aucun héritier ou consort connu.'),
      ),
      economy,
      diplomacy,
      section('Guerres', warsBody),
      section('Provinces', provincesBody),
    ),
  );
}
