// Économie block of the EU4 country page: treasury and income figures, last-month income bars,
// and one small line chart per annual statistic (from eu4_country_economy and eu4_ledger).
import { query, sqlString } from '../core/db.js';
import { h, section, subsection, stat } from '../core/ui.js';
import { lineChart } from '../core/charts.js';
import { num, muted } from './format.js';
import { makeT, lang, fmtNum } from '../core/i18n.js';

const t = makeT({
  fr: {
    missingEconomy: 'Données économiques absentes : relancez l’extracteur EU4.',
    missingLedger: 'Données annuelles absentes : relancez l’extracteur EU4.',
    noIncome: 'Aucune recette enregistrée pour le dernier mois.',
    noData: 'Aucune donnée annuelle pour ce pays.',
    other: 'Autres',
    section: 'Économie',
    balance: 'Bilan',
    lastMonthIncome: 'Recettes du dernier mois',
    evolution: 'Évolution',
    chartIncome: 'Revenu annuel',
    chartSize: 'Taille (provinces)',
    chartScore: 'Score',
    chartInflation: 'Inflation',
    unitDucats: 'ducats',
    unitProvinces: 'provinces',
    unitScore: 'score',
    treasury: 'Trésor',
    monthlyIncome: 'Revenu mensuel estimé',
    lastMonthFlow: 'Recettes et dépenses du dernier mois',
    flow: '{income} / {expense} (solde {balance})',
    loans: 'Emprunts',
    loansValue: '{loans} (dette {debt})',
    inflation: 'Inflation',
    manpower: 'Main-d’œuvre',
    manpowerValue: '{current} / {max} hommes',
    sailors: 'Marins',
    development: 'Développement',
    prestige: 'Prestige',
    stability: 'Stabilité',
    legitimacy: 'Légitimité',
    armyTradition: 'Tradition militaire',
    navyTradition: 'Tradition navale',
    mercantilism: 'Mercantilisme',
    regiments: 'Régiments',
    ships: 'Navires',
    greatPowerRank: 'Rang de grande puissance',
  },
  en: {
    missingEconomy: 'Economic data missing: rerun the EU4 extractor.',
    missingLedger: 'Annual data missing: rerun the EU4 extractor.',
    noIncome: 'No income recorded for the last month.',
    noData: 'No annual data for this country.',
    other: 'Other',
    section: 'Economy',
    balance: 'Balance',
    lastMonthIncome: 'Income of the last month',
    evolution: 'Trends',
    chartIncome: 'Annual income',
    chartSize: 'Size (provinces)',
    chartScore: 'Score',
    chartInflation: 'Inflation',
    unitDucats: 'ducats',
    unitProvinces: 'provinces',
    unitScore: 'score',
    treasury: 'Treasury',
    monthlyIncome: 'Estimated monthly income',
    lastMonthFlow: 'Income and expenses of the last month',
    flow: '{income} / {expense} (balance {balance})',
    loans: 'Loans',
    loansValue: '{loans} (debt {debt})',
    inflation: 'Inflation',
    manpower: 'Manpower',
    manpowerValue: '{current} / {max} men',
    sailors: 'Sailors',
    development: 'Development',
    prestige: 'Prestige',
    stability: 'Stability',
    legitimacy: 'Legitimacy',
    armyTradition: 'Army tradition',
    navyTradition: 'Navy tradition',
    mercantilism: 'Mercantilism',
    regiments: 'Regiments',
    ships: 'Ships',
    greatPowerRank: 'Great power rank',
  },
});

const SERIES_COLOUR = '#257de0';

// Labels of last_month_income_table indices known from the save; the rest is summed into 'Other'.
const INCOME_LABELS = {
  fr: ['Impôts', 'Production', 'Commerce', 'Or'],
  en: ['Taxes', 'Production', 'Trade', 'Gold'],
}[lang()];

// English keys of the same indexes, for the AI fact sheet (locale-independent).
const INCOME_KEYS = ['taxation', 'production', 'trade', 'gold'];

// Annual charts, one statistic each. Each is skipped when the country has no value for it.
const CHARTS = [
  { statistic: 'income', title: t('chartIncome'), unit: t('unitDucats'), format: (v) => num(v) },
  { statistic: 'nation_size', title: t('chartSize'), unit: t('unitProvinces'), format: (v) => num(v) },
  { statistic: 'score', title: t('chartScore'), unit: t('unitScore'), format: (v) => dec(v, 1) },
  { statistic: 'inflation', title: t('chartInflation'), unit: '%', format: (v) => `${dec(v, 2)} %` },
];

// Decimal number in the current locale, or a dash for missing values.
function dec(v, digits = 1) {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  return Number.isFinite(n) ? fmtNum(n, { maximumFractionDigits: digits }) : '—';
}

// Signed value with a true minus sign: +12 / −3.
function signed(v) {
  if (v === null || v === undefined) return '—';
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  const sign = n > 0 ? '+' : n < 0 ? '−' : '';
  return sign + dec(Math.abs(n), 1);
}

// EU4 manpower is stored in thousands of men (sailors are plain counts); returns men, or null.
function men(v) {
  return v === null || v === undefined ? null : Number(v) * 1000;
}

function balanceStats(e) {
  const hasFlow = e.last_month_income !== null && e.last_month_expense !== null;
  const balance = hasFlow ? Number(e.last_month_income) - Number(e.last_month_expense) : null;
  const rankText = e.score_place === null || e.score_place === undefined ? '—' : `#${num(e.score_place)}`;

  return h(
    'div',
    { class: 'stats' },
    stat(t('treasury'), num(e.treasury)),
    stat(t('monthlyIncome'), dec(e.monthly_income)),
    stat(
      t('lastMonthFlow'),
      t('flow', {
        income: dec(e.last_month_income),
        expense: dec(e.last_month_expense),
        balance: signed(balance),
      }),
    ),
    stat(t('loans'), t('loansValue', { loans: num(e.loans), debt: num(e.debt) })),
    stat(t('inflation'), e.inflation === null || e.inflation === undefined ? '—' : `${dec(e.inflation, 2)} %`),
    stat(t('manpower'), t('manpowerValue', { current: num(men(e.manpower)), max: num(men(e.max_manpower)) })),
    stat(t('sailors'), `${num(e.sailors)} / ${num(e.max_sailors)}`),
    stat(t('development'), num(e.development)),
    stat(t('prestige'), dec(e.prestige)),
    stat(t('stability'), signed(e.stability)),
    stat(t('legitimacy'), num(e.legitimacy)),
    stat(t('armyTradition'), dec(e.army_tradition)),
    stat(t('navyTradition'), dec(e.navy_tradition)),
    stat(t('mercantilism'), dec(e.mercantilism)),
    stat(t('regiments'), num(e.regiments)),
    stat(t('ships'), num(e.ships)),
    stat(t('greatPowerRank'), rankText),
  );
}

// Horizontal bars of the last month's income. Zero rows are skipped; expenses are only shown as a total.
function incomeBars(table) {
  const values = (table ?? []).map((v) => (v === null || v === undefined ? 0 : Number(v) || 0));
  const rows = INCOME_LABELS.map((label, i) => [label, values[i] ?? 0]);
  const other = values.slice(INCOME_LABELS.length).reduce((sum, v) => sum + v, 0);
  rows.push([t('other'), other]);

  const shown = rows.filter(([, v]) => v !== 0);
  if (shown.length === 0) return muted(t('noIncome'));

  const max = Math.max(...shown.map(([, v]) => Math.abs(v)));
  return h(
    'div',
    { class: 'hbars' },
    shown.map(([label, v]) => [
      h('span', { class: 'hbars-label' }, label),
      h('span', { class: 'hbars-track' }, h('span', { class: 'hbars-fill', style: `width: ${((Math.abs(v) / max) * 100).toFixed(1)}%` })),
      h('span', { class: 'hbars-value' }, dec(v, 1)),
    ]),
  );
}

// One small line chart per statistic, from the country's ledger rows.
function evolutionCharts(rows) {
  const byStatistic = new Map();
  for (const r of rows) {
    if (r.value === null || r.value === undefined) continue;
    if (!byStatistic.has(r.statistic)) byStatistic.set(r.statistic, []);
    byStatistic.get(r.statistic).push({ x: Number(r.year), y: Number(r.value) });
  }

  const blocks = [];
  for (const spec of CHARTS) {
    const points = byStatistic.get(spec.statistic);
    if (!points || points.length === 0) continue;
    blocks.push(
      h(
        'div',
        null,
        h('p', { class: 'chart-title' }, spec.title),
        lineChart({
          series: [{ key: spec.statistic, label: spec.title, color: SERIES_COLOUR, points }],
          yLabel: spec.unit,
          format: spec.format,
          height: 200,
        }),
      ),
    );
  }
  return blocks.length > 0 ? h('div', { class: 'chart-multiples' }, blocks) : muted(t('noData'));
}

// Economy row of the country (eu4_country_economy), as an array of at most one row.
export function economyRow(tag) {
  return query(`SELECT * FROM eu4_country_economy WHERE tag = ${sqlString(tag)}`);
}

// Annual ledger rows of the country, for the statistics shown in the charts.
export function ledgerRows(tag) {
  return query(
    `SELECT statistic, year, value FROM eu4_ledger WHERE tag = ${sqlString(tag)} ` +
      `AND statistic IN ('income', 'nation_size', 'score', 'inflation') ORDER BY year`,
  );
}

// Last month's income by category as { taxation, production, trade, gold, other } (numbers),
// or null when the table is missing. Uses the same indexes as INCOME_LABELS.
export function incomeBreakdown(table) {
  if (!Array.isArray(table)) return null;
  const out = {};
  INCOME_KEYS.forEach((key, i) => {
    out[key] = Number(table[i]) || 0;
  });
  out.other = table.slice(INCOME_KEYS.length).reduce((sum, v) => sum + (Number(v) || 0), 0);
  return out;
}

/**
 * Économie section of the country page. Returns null when the country has no economy row,
 * and a muted note when the economy tables are missing from the extraction.
 */
export async function economySection(tag) {
  const [economy, ledger] = await Promise.allSettled([economyRow(tag), ledgerRows(tag)]);

  if (economy.status === 'rejected') {
    console.error(economy.reason);
    return section(t('section'), muted(t('missingEconomy')));
  }
  const row = economy.value[0] ?? null;
  if (!row) return null;

  let evolution;
  if (ledger.status === 'fulfilled') {
    evolution = evolutionCharts(ledger.value);
  } else {
    console.error(ledger.reason);
    evolution = muted(t('missingLedger'));
  }

  return section(
    t('section'),
    subsection(t('balance'), balanceStats(row)),
    subsection(t('lastMonthIncome'), incomeBars(row.last_month_income_table)),
    subsection(t('evolution'), evolution),
  );
}
