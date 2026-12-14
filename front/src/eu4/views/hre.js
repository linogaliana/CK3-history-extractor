// Saint-Empire romain: the emperors in order, the electors and the imperial influence, from the optional
// hre tables. Without them (older extraction, or no Empire in this save) the page only says so.
import '../eu4.css';
import { query } from '../../core/db.js';
import { h, ckDate, ckYear, article, section, infobox, wikitable } from '../../core/ui.js';
import { countryWithFlag } from '../links.js';
import { muted, TAGLINE } from '../format.js';
import { rulerLink, rulerName } from '../shared.js';
import { columnsOf } from '../sql.js';
import { makeT, fmtNum } from '../../core/i18n.js';
import { hreMapsSection } from '../territoryMaps.js';

const t = makeT({
  fr: {
    title: 'Saint-Empire romain',
    absent: 'Le Saint-Empire n’existe pas (ou plus) dans cette partie.',
    currentEmperor: 'Empereur actuel',
    electors: 'Grands électeurs',
    influence: 'Influence impériale',
    inheritable: 'Titre héréditaire',
    femaleEmperor: 'Femmes autorisées à régner',
    yes: 'Oui',
    no: 'Non',
    leadCount: ({ count }) =>
      `Le Saint-Empire romain compte ${count} ${count > 1 ? 'empereurs' : 'empereur'} dans cette partie.`,
    leadLongest: ({ count, name, years }) =>
      `${t('leadCount', { count })} Le pays qui a porté la couronne le plus longtemps est ${name}, pendant ${years} ${years > 1 ? 'ans' : 'an'}.`,
    listTitle: 'Liste des empereurs',
    noEmperors: 'Aucun empereur enregistré.',
    colNumber: '#',
    colEmperor: 'Empereur',
    colCountry: 'Pays',
    colFrom: 'Accession',
    colTo: 'Fin',
    colDuration: 'Durée (ans)',
    ongoing: 'aujourd’hui',
    byCountryTitle: 'Empereurs par pays',
    colCount: 'Empereurs',
    colYears: 'Années au total',
  },
  en: {
    title: 'Holy Roman Empire',
    absent: 'The Holy Roman Empire does not exist (or no longer) in this save.',
    currentEmperor: 'Current emperor',
    electors: 'Electors',
    influence: 'Imperial influence',
    inheritable: 'Inheritable title',
    femaleEmperor: 'Female rulers allowed',
    yes: 'Yes',
    no: 'No',
    leadCount: ({ count }) => `The Holy Roman Empire had ${count} ${count > 1 ? 'emperors' : 'emperor'} in this save.`,
    leadLongest: ({ count, name, years }) =>
      `${t('leadCount', { count })} The country that held the crown longest is ${name}, for ${years} ${years > 1 ? 'years' : 'year'}.`,
    listTitle: 'List of emperors',
    noEmperors: 'No emperor recorded.',
    colNumber: '#',
    colEmperor: 'Emperor',
    colCountry: 'Country',
    colFrom: 'Accession',
    colTo: 'End',
    colDuration: 'Duration (years)',
    ongoing: 'present',
    byCountryTitle: 'Emperors by country',
    colCount: 'Emperors',
    colYears: 'Total years',
  },
});

// A table that may be missing from older extractions: its failure gives no rows instead of an error.
function optional(promise) {
  return promise.catch((err) => {
    console.error(err);
    return [];
  });
}

// Column as is when the extraction wrote it, otherwise NULL (an all-null or empty column is not written).
const colOr = (columns, name) => (columns.has(name) ? name : `NULL AS ${name}`);

// The single-row HRE table; its optional columns (electors, ...) are read as NULL when absent.
async function hreRowQuery() {
  const columns = await columnsOf('eu4_hre');
  return query(
    `SELECT emperor, ${colOr(columns, 'imperial_influence')}, ${colOr(columns, 'electors')}, ` +
      `${colOr(columns, 'hre_inheritable')}, ${colOr(columns, 'allows_female_emperor')} FROM eu4_hre LIMIT 1`,
  );
}

// Emperors in order. monarch_id may be absent: the ruler join then matches nothing.
async function emperorRowsQuery() {
  const columns = await columnsOf('eu4_hre_emperors');
  const hasMonarch = columns.has('monarch_id');
  return query(
    'SELECT e.position, e."date", e.country, ' +
      (hasMonarch ? 'e.monarch_id' : 'NULL AS monarch_id') +
      ', r.id AS ruler_id, r.name, r.monarch_name ' +
      'FROM eu4_hre_emperors e ' +
      `LEFT JOIN (SELECT DISTINCT ON (id) id, name, monarch_name FROM eu4_rulers) r ON ${hasMonarch ? 'r.id = e.monarch_id' : 'FALSE'} ` +
      'ORDER BY e.position',
  );
}

// Joins nodes with a separator text between them.
function joinNodes(nodes, sep = ', ') {
  return nodes.flatMap((node, i) => (i === 0 ? [node] : [sep, node]));
}

// Yes/no for a boolean; null stays null so that the infobox row is skipped.
const yesNo = (v) => (v === null || v === undefined ? null : v ? t('yes') : t('no'));

export async function render(container) {
  document.title = `${t('title')} — Chronique`;

  const [hreRows, emperorRows, countries, meta, mapsSec] = await Promise.all([
    optional(hreRowQuery()),
    optional(emperorRowsQuery()),
    optional(query('SELECT tag, name, map_color FROM eu4_countries')),
    optional(query('SELECT "date" AS game_date FROM eu4_meta LIMIT 1')),
    hreMapsSection(),
  ]);

  const hre = hreRows[0] ?? null;
  if (!hre) {
    container.append(article(t('title'), { tagline: TAGLINE }, muted(t('absent')), mapsSec));
    return;
  }

  const countryByTag = new Map(countries.map((c) => [c.tag, c]));
  const countryNode = (tag) => {
    if (!tag) return null;
    const c = countryByTag.get(tag);
    return countryWithFlag(tag, c?.name, c?.map_color);
  };

  // The save's current year closes the reign of the last emperor (no end date is recorded for it).
  const gameYear = ckYear(meta[0]?.game_date ?? null);
  const emperors = emperorRows.map((e, i) => {
    const next = emperorRows[i + 1] ?? null;
    const fromYear = ckYear(e.date);
    const toYear = next ? ckYear(next.date) : gameYear;
    return {
      ...e,
      toDate: next ? next.date : null,
      last: next === null,
      years: fromYear !== null && toYear !== null ? toYear - fromYear : null,
    };
  });

  // Years held per country, longest first.
  const byCountry = new Map();
  for (const e of emperors) {
    if (!e.country) continue;
    const row = byCountry.get(e.country) ?? { tag: e.country, count: 0, years: 0 };
    row.count += 1;
    row.years += e.years ?? 0;
    byCountry.set(e.country, row);
  }
  const countryTotals = [...byCountry.values()].sort(
    (a, b) => b.years - a.years || b.count - a.count || a.tag.localeCompare(b.tag),
  );

  const electors = (hre.electors ?? []).map(countryNode).filter(Boolean);
  const infoRows = [
    [t('currentEmperor'), countryNode(hre.emperor)],
    [t('electors'), electors.length ? h('span', null, joinNodes(electors)) : null],
    [t('influence'), hre.imperial_influence == null ? null : fmtNum(hre.imperial_influence, { maximumFractionDigits: 1 })],
    [t('inheritable'), yesNo(hre.hre_inheritable)],
    [t('femaleEmperor'), yesNo(hre.allows_female_emperor)],
  ];

  let lead = null;
  if (emperors.length) {
    const top = countryTotals[0];
    const topName = top ? countryByTag.get(top.tag)?.name || top.tag : null;
    const text =
      top && top.years > 0
        ? t('leadLongest', { count: emperors.length, name: topName, years: top.years })
        : t('leadCount', { count: emperors.length });
    lead = h('p', null, text);
  }

  const listBody = emperors.length
    ? wikitable(
        [t('colNumber'), t('colEmperor'), t('colCountry'), t('colFrom'), t('colTo'), t('colDuration')],
        emperors.map((e) => [
          String(Number(e.position) + 1),
          e.ruler_id != null ? rulerLink(e.ruler_id, rulerName(e)) : '—',
          countryNode(e.country) ?? '—',
          ckDate(e.date),
          e.last ? t('ongoing') : ckDate(e.toDate),
          e.years == null ? '—' : String(e.years),
        ]),
      )
    : muted(t('noEmperors'));

  const byCountrySection = countryTotals.length
    ? section(
        t('byCountryTitle'),
        wikitable(
          [t('colCountry'), t('colCount'), t('colYears')],
          countryTotals.map((c) => [countryNode(c.tag), String(c.count), String(c.years)]),
        ),
      )
    : null;

  container.append(
    article(
      t('title'),
      {
        tagline: TAGLINE,
        infobox: infobox(t('title'), infoRows),
        lead,
      },
      mapsSec,
      section(t('listTitle'), listBody),
      byCountrySection,
    ),
  );
}
