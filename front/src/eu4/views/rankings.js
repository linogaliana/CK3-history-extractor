// Classements: a sortable table of the countries with an economy row, and a chart comparing the
// countries with the highest income, one statistic at a time.
import '../eu4.css';
import { query, sqlString } from '../../core/db.js';
import { h, article, section, wikitable, loading } from '../../core/ui.js';
import { lineChart, CATEGORICAL } from '../../core/charts.js';
import { countryWithFlag } from '../links.js';
import { num, muted, TAGLINE } from '../format.js';
import { makeT, locale, fmtNum } from '../../core/i18n.js';

const t = makeT({
  fr: {
    title: 'Classements',
    missing: 'Données économiques absentes : relancez l’extracteur EU4.',
    missingLedger: 'Données annuelles absentes : relancez l’extracteur EU4.',
    statIncome: 'Revenu annuel',
    statSize: 'Taille (provinces)',
    statScore: 'Score',
    statInflation: 'Inflation',
    unitDucats: 'ducats',
    unitProvinces: 'provinces',
    unitScore: 'score',
    colCountry: 'Pays',
    colDevelopment: 'Développement',
    colMonthlyIncome: 'Revenu mensuel',
    colTreasury: 'Trésor',
    colDebt: 'Dette',
    colRegiments: 'Régiments',
    colShips: 'Navires',
    colManpower: 'Main-d’œuvre',
    colPrestige: 'Prestige',
    colRank: 'Rang',
    showAll: 'Afficher tout ({count} pays)',
    statLabel: 'Statistique',
    topTitle: 'Comparaison des pays en tête',
    topNote: 'Les {count} pays aux revenus annuels les plus élevés.',
    noChartData: 'Aucune donnée pour cette statistique.',
    tableTitle: 'Tableau des pays',
    noEconomy: 'Aucun pays avec des données économiques.',
    greatPowersTitle: 'Grandes puissances',
  },
  en: {
    title: 'Rankings',
    missing: 'Economic data missing: rerun the EU4 extractor.',
    missingLedger: 'Annual data missing: rerun the EU4 extractor.',
    statIncome: 'Annual income',
    statSize: 'Size (provinces)',
    statScore: 'Score',
    statInflation: 'Inflation',
    unitDucats: 'ducats',
    unitProvinces: 'provinces',
    unitScore: 'score',
    colCountry: 'Country',
    colDevelopment: 'Development',
    colMonthlyIncome: 'Monthly income',
    colTreasury: 'Treasury',
    colDebt: 'Debt',
    colRegiments: 'Regiments',
    colShips: 'Ships',
    colManpower: 'Manpower',
    colPrestige: 'Prestige',
    colRank: 'Rank',
    showAll: 'Show all ({count} countries)',
    statLabel: 'Statistic',
    topTitle: 'Comparison of the leading countries',
    topNote: 'The {count} countries with the highest annual income.',
    noChartData: 'No data for this statistic.',
    tableTitle: 'Table of countries',
    noEconomy: 'No country with economic data.',
    greatPowersTitle: 'Great powers',
  },
});

const TOP_ROWS = 50;
const CHART_COUNT = 8;
const CHART_HEIGHT = 320;
const DEFAULT_STAT = 'income';
const DEFAULT_SORT = 'development';

const STATS = [
  { key: 'income', label: t('statIncome'), unit: t('unitDucats'), format: (v) => num(v) },
  { key: 'nation_size', label: t('statSize'), unit: t('unitProvinces'), format: (v) => num(v) },
  { key: 'score', label: t('statScore'), unit: t('unitScore'), format: (v) => dec(v, 1) },
  { key: 'inflation', label: t('statInflation'), unit: '%', format: (v) => `${dec(v, 2)} %` },
];

// Columns of the table. `value` is the sort key; `cell` builds the displayed content.
const COLUMNS = [
  {
    key: 'name',
    label: t('colCountry'),
    value: (r) => r.name,
    cell: (r) => countryWithFlag(r.tag, r.name, r.map_color),
  },
  { key: 'development', label: t('colDevelopment'), cell: (r) => num(r.development) },
  { key: 'monthly_income', label: t('colMonthlyIncome'), cell: (r) => dec(r.monthly_income) },
  { key: 'treasury', label: t('colTreasury'), cell: (r) => num(r.treasury) },
  { key: 'debt', label: t('colDebt'), cell: (r) => num(r.debt) },
  { key: 'regiments', label: t('colRegiments'), cell: (r) => num(r.regiments) },
  { key: 'ships', label: t('colShips'), cell: (r) => num(r.ships) },
  { key: 'manpower', label: t('colManpower'), value: (r) => men(r.manpower), cell: (r) => num(men(r.manpower)) },
  { key: 'prestige', label: t('colPrestige'), cell: (r) => dec(r.prestige) },
  { key: 'score_place', label: t('colRank'), cell: (r) => (r.score_place == null ? '—' : `#${num(r.score_place)}`) },
].map((col) => ({ value: (r) => r[col.key], ...col }));

// Decimal number in the current locale, or a dash for missing values.
function dec(v, digits = 1) {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  return Number.isFinite(n) ? fmtNum(n, { maximumFractionDigits: digits }) : '—';
}

// EU4 manpower is stored in thousands of men; returns men, or null.
function men(v) {
  return v === null || v === undefined ? null : Number(v) * 1000;
}

// Missing values always go last, whatever the direction.
function compareValues(a, b, dir) {
  const missingA = a === null || a === undefined || a === '';
  const missingB = b === null || b === undefined || b === '';
  if (missingA || missingB) return missingA === missingB ? 0 : missingA ? 1 : -1;
  const c = typeof a === 'string' ? a.localeCompare(String(b), locale()) : Number(a) - Number(b);
  return dir === 'asc' ? c : -c;
}

// Sortable table; the first TOP_ROWS rows are shown until "Afficher tout" is pressed.
function rankingTable(rows) {
  let sortKey = DEFAULT_SORT;
  let sortDir = 'desc';
  let showAll = false;
  const buttons = new Map();

  const headers = COLUMNS.map((col) => {
    const button = h('button', { type: 'button', class: 'sort-button', onclick: () => sortBy(col.key) }, col.label);
    buttons.set(col.key, button);
    return button;
  });

  const table = wikitable(
    headers,
    rows.map((r) => COLUMNS.map((col) => col.cell(r))),
    { className: 'rankings-table' },
  );
  const tbody = table.tBodies[0];
  const trs = Array.from(tbody.rows);
  const entries = rows.map((row, i) => ({ row, tr: trs[i] }));

  const more =
    rows.length > TOP_ROWS
      ? h(
          'button',
          {
            type: 'button',
            class: 'rankings-more',
            onclick: () => {
              showAll = true;
              apply();
              more.remove();
            },
          },
          t('showAll', { count: rows.length }),
        )
      : null;

  function sortBy(key) {
    if (key === sortKey) {
      sortDir = sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      sortKey = key;
      sortDir = key === 'name' || key === 'score_place' ? 'asc' : 'desc';
    }
    apply();
  }

  function apply() {
    const col = COLUMNS.find((c) => c.key === sortKey);
    const sorted = [...entries].sort((a, b) => compareValues(col.value(a.row), col.value(b.row), sortDir));
    tbody.replaceChildren(...sorted.map((e) => e.tr));
    sorted.forEach((e, i) => {
      e.tr.hidden = !showAll && i >= TOP_ROWS;
    });
    for (const c of COLUMNS) {
      const button = buttons.get(c.key);
      const active = c.key === sortKey;
      button.parentElement.setAttribute(
        'aria-sort',
        active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none',
      );
      button.textContent = c.label + (active ? (sortDir === 'asc' ? ' ↑' : ' ↓') : '');
    }
  }

  apply();
  return { table, more };
}

// Great powers in rank order. Null (section hidden) when the table is missing from the extraction or empty.
async function greatPowersSection() {
  let rows;
  try {
    rows = await query(
      'SELECT g."rank", g.country, g.value, c.name, c.map_color FROM eu4_great_powers g ' +
        'LEFT JOIN eu4_countries c ON c.tag = g.country ORDER BY g."rank"',
    );
  } catch (err) {
    console.error(err);
    return null;
  }
  if (rows.length === 0) return null;
  return section(
    t('greatPowersTitle'),
    wikitable(
      [t('colRank'), t('colCountry'), t('statScore')],
      rows.map((r) => [`#${num(r.rank)}`, countryWithFlag(r.country, r.name, r.map_color), num(r.value)]),
    ),
  );
}

export async function render(container) {
  document.title = `${t('title')} — Chronique`;
  const greatPowers = greatPowersSection();

  let rows;
  try {
    rows = await query(
      'SELECT e.tag, c.name, c.map_color, e.development, e.monthly_income, e.treasury, e.debt, ' +
        'e.regiments, e.ships, e.manpower, e.prestige, e.score_place ' +
        'FROM eu4_country_economy e LEFT JOIN eu4_countries c ON c.tag = e.tag',
    );
  } catch (err) {
    console.error(err);
    container.append(
      article(t('title'), { tagline: TAGLINE }, await greatPowers, section(t('tableTitle'), muted(t('missing')))),
    );
    return;
  }
  for (const r of rows) r.name = r.name || r.tag;
  const names = new Map(rows.map((r) => [r.tag, r.name]));

  // Ledger rows per statistic, fetched once each.
  const ledgers = new Map();
  const ledgerOf = (statKey) => {
    if (!ledgers.has(statKey)) {
      ledgers.set(
        statKey,
        query(
          `SELECT tag, year, value FROM eu4_ledger WHERE statistic = ${sqlString(statKey)} ` +
            'AND value IS NOT NULL ORDER BY year',
        ),
      );
    }
    return ledgers.get(statKey);
  };

  // The countries with the highest latest income. Their colours follow this ranking, so a country
  // keeps its colour when the statistic changes. Resolves to null when the ledger is missing.
  const palettePromise = (async () => {
    try {
      const incomeRows = await ledgerOf(DEFAULT_STAT);
      const latest = new Map();
      for (const r of incomeRows) {
        const current = latest.get(r.tag);
        if (!current || r.year >= current.year) latest.set(r.tag, { year: r.year, value: r.value });
      }
      const top = [...latest.entries()].sort((a, b) => b[1].value - a[1].value).slice(0, CHART_COUNT);
      return new Map(top.map(([tag], i) => [tag, CATEGORICAL[i]]));
    } catch (err) {
      console.error(err);
      return null;
    }
  })();

  const chartHost = h('div', { class: 'rankings-chart' }, loading());
  let drawToken = 0;

  async function drawChart(statKey) {
    const token = ++drawToken;
    const stat = STATS.find((s) => s.key === statKey);
    let node;
    try {
      const palette = await palettePromise;
      if (!palette) {
        node = muted(t('missingLedger'));
      } else {
        const byTag = new Map();
        for (const r of await ledgerOf(statKey)) {
          if (!palette.has(r.tag)) continue;
          if (!byTag.has(r.tag)) byTag.set(r.tag, []);
          byTag.get(r.tag).push({ x: Number(r.year), y: Number(r.value) });
        }
        // Countries without this statistic are left out; the others keep their colours.
        const series = [...palette]
          .filter(([tag]) => byTag.has(tag))
          .map(([tag, color]) => ({ key: tag, label: names.get(tag) ?? tag, color, points: byTag.get(tag) }));
        node = series.length
          ? lineChart({ series, yLabel: stat.unit, format: stat.format, height: CHART_HEIGHT })
          : muted(t('noChartData'));
      }
    } catch (err) {
      console.error(err);
      node = muted(t('missingLedger'));
    }
    if (token === drawToken) chartHost.replaceChildren(node);
  }

  const select = h(
    'select',
    {
      id: 'rankings-stat',
      class: 'rankings-select',
      onchange: () => drawChart(select.value),
    },
    STATS.map((s) => h('option', { value: s.key, selected: s.key === DEFAULT_STAT }, s.label)),
  );
  const controls = h('div', { class: 'eu4-filters' }, h('label', { for: 'rankings-stat' }, t('statLabel')), select);

  const { table, more } = rows.length > 0 ? rankingTable(rows) : { table: null, more: null };

  container.append(
    article(
      t('title'),
      { tagline: TAGLINE },
      await greatPowers,
      section(
        t('topTitle'),
        controls,
        chartHost,
        muted(t('topNote', { count: CHART_COUNT })),
      ),
      section(t('tableTitle'), table ?? muted(t('noEconomy')), more),
    ),
  );

  await drawChart(DEFAULT_STAT);
}
