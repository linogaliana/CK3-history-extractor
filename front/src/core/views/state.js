// Common state page: a CK3 realm and the EU4 country of the same name (route #/etat/<TAG>).
import './commons.css';
import { query, sqlId, sqlString } from '../db.js';
import { h, link, ckDate, parseJson, article, section, infobox, wikitable } from '../ui.js';
import { gameBadges } from '../badge.js';
import { allStates, dynastyForEu4Name, dynastyLink } from '../world.js';
import { makeT } from '../i18n.js';
import { tierLabel, dateKey, eu4CountryLink, rulerName } from './commons.js';

const t = makeT({
  fr: {
    noPage: 'Aucune page commune pour ce pays.',
    sharedPage: 'Page commune',
    sharedPageTitle: 'Page commune — Chronique',
    rank: 'Rang',
    titleRow: 'Titre',
    culture: 'Culture',
    religion: 'Religion',
    country: 'Pays',
    stateLead: ({ empire, tier, name, eu4Name, renamed }) =>
      `${empire ? 'L’empire' : `Le ${tier}`} de ${name} de Crusader Kings III se poursuit dans Europa Universalis IV` +
      (renamed ? ` sous le nom de ${eu4Name}` : '') +
      '.',
    ongoing: 'en cours',
    sovereignsSection: 'Souverains au fil des siècles',
    noSovereign: 'Aucun souverain connu.',
    colGame: 'Jeu',
    colDate: 'Date',
    colRuler: 'Souverain',
    colDynasty: 'Dynastie',
    colReignEnd: 'Fin du règne',
  },
  en: {
    noPage: 'No shared page for this country.',
    sharedPage: 'Shared page',
    sharedPageTitle: 'Shared page — Chronique',
    rank: 'Rank',
    titleRow: 'Title',
    culture: 'Culture',
    religion: 'Religion',
    country: 'Country',
    stateLead: ({ empire, tier, name, eu4Name, renamed }) =>
      `${empire ? 'The empire' : `The ${tier}`} of ${name} in Crusader Kings III continues in Europa Universalis IV` +
      (renamed ? ` under the name ${eu4Name}` : '') +
      '.',
    ongoing: 'ongoing',
    sovereignsSection: 'Sovereigns through the centuries',
    noSovereign: 'No known sovereign.',
    colGame: 'Game',
    colDate: 'Date',
    colRuler: 'Sovereign',
    colDynasty: 'Dynasty',
    colReignEnd: 'End of reign',
  },
});

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

// CK3 holders from titles.history: [date, holder | null, reason]. Null holders are skipped;
// the end of a reign is the date of the next entry, whatever its holder.
function ck3Reigns(raw) {
  const parsed = parseJson(raw);
  const entries = (Array.isArray(parsed) ? parsed : [])
    .filter((e) => Array.isArray(e))
    .map((e) => ({ date: e[0], holder: e[1] || null }))
    .sort((a, b) => dateKey(a.date) - dateKey(b.date));
  const reigns = [];
  entries.forEach((e, i) => {
    if (!e.holder) return;
    reigns.push({ date: e.date, holder: e.holder, end: entries[i + 1]?.date ?? null });
  });
  return reigns;
}

// House of each CK3 holder, from characters.house (null when the holder is unknown).
async function holderHouses(reigns) {
  const ids = [...new Set(reigns.map((r) => r.holder.id).filter((id) => id != null))];
  if (!ids.length) return new Map();
  const rows = await query(
    `SELECT id, house FROM characters WHERE id IN (${ids.map((id) => sqlId(id)).join(', ')})`,
  );
  return new Map(rows.map((r) => [r.id, r.house]));
}

function infoboxRows(st, title, country) {
  const tier = tierLabel(st.ck3Tier);
  const color = country && HEX_RE.test(String(country.map_color ?? '')) ? country.map_color : null;
  return {
    rows: [
      { header: 'Crusader Kings III' },
      [t('rank'), tier],
      [t('titleRow'), link('title', { id: st.ck3TitleId, name: st.ck3Name })],
      [t('culture'), title?.culture?.name ?? null],
      [t('religion'), title?.faith?.name ?? null],
      { header: 'Europa Universalis IV' },
      [t('country'), eu4CountryLink(st.tag, st.eu4Name)],
      [t('culture'), country?.culture_name ?? null],
      [t('religion'), country?.religion_name ?? null],
    ],
    swatch: color
      ? h('span', {
          class: 'state-swatch',
          style: `background-color: ${color}`,
          title: color,
          'aria-hidden': 'true',
        })
      : null,
  };
}

export async function render(root, params) {
  const tag = String(params.id ?? '');
  const st = (await allStates()).find((s) => s.tag === tag);
  if (!st) {
    document.title = t('sharedPageTitle');
    root.append(article(tag || t('sharedPage'), {}, h('p', { class: 'muted' }, t('noPage'))));
    return;
  }

  const [titleRows, countryRows, rulers] = await Promise.all([
    query(`SELECT id, name, culture, faith, history FROM titles WHERE id = ${sqlId(st.ck3TitleId)}`),
    query(
      `SELECT tag, name, map_color, culture_name, religion_name FROM eu4_countries WHERE tag = ${sqlString(tag)}`,
    ),
    query(
      `SELECT name, monarch_name, dynasty, "date", reign_end FROM eu4_rulers ` +
        `WHERE tag = ${sqlString(tag)} AND kind = 'monarch'`,
    ),
  ]);
  const title = titleRows[0] ?? null;
  const country = countryRows[0] ?? null;
  const eu4Name = country?.name || st.eu4Name;
  document.title = `${eu4Name} — Chronique`;

  const reigns = title ? ck3Reigns(title.history) : [];
  const houses = await holderHouses(reigns);

  const dynastyIds = new Map();
  for (const name of new Set(rulers.map((r) => r.dynasty).filter(Boolean))) {
    dynastyIds.set(name, await dynastyForEu4Name(name));
  }

  const ck3Entries = reigns.map((r) => ({
    key: dateKey(r.date),
    cells: [
      gameBadges(['ck3']),
      ckDate(r.date),
      link('character', r.holder),
      link('house', houses.get(r.holder.id) ?? null),
      r.end ? ckDate(r.end) : t('ongoing'),
    ],
  }));
  const eu4Entries = rulers.map((r) => {
    const dynasty = r.dynasty || null;
    const merged = dynasty ? dynastyIds.get(dynasty) : null;
    return {
      key: dateKey(r.date),
      cells: [
        gameBadges(['eu4']),
        ckDate(r.date),
        rulerName(r),
        merged ? dynastyLink(merged, dynasty) : dynasty || '—',
        r.reign_end ? ckDate(r.reign_end) : t('ongoing'),
      ],
    };
  });
  const timeline = [...ck3Entries, ...eu4Entries].sort((a, b) => (a.key === b.key ? 0 : a.key < b.key ? -1 : 1));

  const { rows: infoRows, swatch } = infoboxRows(st, title, country);
  const tier = tierLabel(st.ck3Tier).toLowerCase();
  const lead = h(
    'p',
    null,
    t('stateLead', {
      empire: tier === 'empire',
      tier,
      name: st.ck3Name,
      eu4Name,
      renamed: eu4Name !== st.ck3Name,
    }),
  );

  root.append(
    article(
      eu4Name,
      {
        infobox: infobox(eu4Name, infoRows, { subtitle: t('sharedPage'), image: swatch }),
        lead,
      },
      section(
        t('sovereignsSection'),
        timeline.length
          ? wikitable(
              [t('colGame'), t('colDate'), t('colRuler'), t('colDynasty'), t('colReignEnd')],
              timeline.map((e) => e.cells),
            )
          : h('p', { class: 'muted' }, t('noSovereign')),
      ),
    ),
  );
}
