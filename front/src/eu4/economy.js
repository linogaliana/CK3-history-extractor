// Économie block of the EU4 country page: treasury and income figures, last-month income bars,
// and one small line chart per annual statistic (from eu4_country_economy and eu4_ledger).
import { query, sqlString } from '../core/db.js';
import { h, section, subsection, stat } from '../core/ui.js';
import { lineChart } from '../core/charts.js';
import { num, muted } from './format.js';

const MISSING_ECONOMY = 'Données économiques absentes : relancez l’extracteur EU4.';
const MISSING_LEDGER = 'Données annuelles absentes : relancez l’extracteur EU4.';
const SERIES_COLOUR = '#257de0';

// Labels of last_month_income_table indices known from the save; the rest is summed into 'Autres'.
const INCOME_LABELS = ['Impôts', 'Production', 'Commerce', 'Or'];

// Annual charts, one statistic each. Each is skipped when the country has no value for it.
const CHARTS = [
  { statistic: 'income', title: 'Revenu annuel', unit: 'ducats', format: (v) => num(v) },
  { statistic: 'nation_size', title: 'Taille (provinces)', unit: 'provinces', format: (v) => num(v) },
  { statistic: 'score', title: 'Score', unit: 'score', format: (v) => dec(v, 1) },
  { statistic: 'inflation', title: 'Inflation', unit: '%', format: (v) => `${dec(v, 2)} %` },
];

// Decimal French number, or a dash for missing values.
function dec(v, digits = 1) {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString('fr-FR', { maximumFractionDigits: digits }) : '—';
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
    stat('Trésor', num(e.treasury)),
    stat('Revenu mensuel estimé', dec(e.monthly_income)),
    stat(
      'Recettes et dépenses du dernier mois',
      `${dec(e.last_month_income)} / ${dec(e.last_month_expense)} (solde ${signed(balance)})`,
    ),
    stat('Emprunts', `${num(e.loans)} (dette ${num(e.debt)})`),
    stat('Inflation', e.inflation === null || e.inflation === undefined ? '—' : `${dec(e.inflation, 2)} %`),
    stat('Main-d’œuvre', `${num(men(e.manpower))} / ${num(men(e.max_manpower))} hommes`),
    stat('Marins', `${num(e.sailors)} / ${num(e.max_sailors)}`),
    stat('Développement', num(e.development)),
    stat('Prestige', dec(e.prestige)),
    stat('Stabilité', signed(e.stability)),
    stat('Légitimité', num(e.legitimacy)),
    stat('Tradition militaire', dec(e.army_tradition)),
    stat('Tradition navale', dec(e.navy_tradition)),
    stat('Mercantilisme', dec(e.mercantilism)),
    stat('Régiments', num(e.regiments)),
    stat('Navires', num(e.ships)),
    stat('Rang de grande puissance', rankText),
  );
}

// Horizontal bars of the last month's income. Zero rows are skipped; expenses are only shown as a total.
function incomeBars(table) {
  const values = (table ?? []).map((v) => (v === null || v === undefined ? 0 : Number(v) || 0));
  const rows = INCOME_LABELS.map((label, i) => [label, values[i] ?? 0]);
  const other = values.slice(INCOME_LABELS.length).reduce((sum, v) => sum + v, 0);
  rows.push(['Autres', other]);

  const shown = rows.filter(([, v]) => v !== 0);
  if (shown.length === 0) return muted('Aucune recette enregistrée pour le dernier mois.');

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
  return blocks.length > 0 ? h('div', { class: 'chart-multiples' }, blocks) : muted('Aucune donnée annuelle pour ce pays.');
}

function economyRow(tag) {
  return query(`SELECT * FROM eu4_country_economy WHERE tag = ${sqlString(tag)}`);
}

function ledgerRows(tag) {
  return query(
    `SELECT statistic, year, value FROM eu4_ledger WHERE tag = ${sqlString(tag)} ` +
      `AND statistic IN ('income', 'nation_size', 'score', 'inflation') ORDER BY year`,
  );
}

/**
 * Économie section of the country page. Returns null when the country has no economy row,
 * and a muted note when the economy tables are missing from the extraction.
 */
export async function economySection(tag) {
  const [economy, ledger] = await Promise.allSettled([economyRow(tag), ledgerRows(tag)]);

  if (economy.status === 'rejected') {
    console.error(economy.reason);
    return section('Économie', muted(MISSING_ECONOMY));
  }
  const row = economy.value[0] ?? null;
  if (!row) return null;

  let evolution;
  if (ledger.status === 'fulfilled') {
    evolution = evolutionCharts(ledger.value);
  } else {
    console.error(ledger.reason);
    evolution = muted(MISSING_LEDGER);
  }

  return section(
    'Économie',
    subsection('Bilan', balanceStats(row)),
    subsection('Recettes du dernier mois', incomeBars(row.last_month_income_table)),
    subsection('Évolution', evolution),
  );
}
