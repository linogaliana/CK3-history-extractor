import '../eu4.css';
import { query, sqlId } from '../../core/db.js';
import { h, ckDate, ckYear, article, section, infobox, wikitable } from '../../core/ui.js';
import { DATE_KEY, coalesceSql, columnsOf } from '../sql.js';
import { countryWithFlag } from '../links.js';
import { num, muted, TAGLINE } from '../format.js';
import { loadBattles, battlesTable } from '../shared.js';
import { makeT } from '../../core/i18n.js';

const t = makeT({
  fr: {
    notFound: 'Province introuvable',
    provinceFallback: 'Province {id}',
    isCity: ' est une ville',
    isProvince: ' est une province',
    ownedBy: ' appartenant à ',
    headOwner: 'Propriétaire',
    beginningOfHistory: 'Au début de l’historique',
    noOwnerHistory: 'Aucun historique de propriété.',
    owner: 'Propriétaire',
    controller: 'Contrôleur',
    culture: 'Culture',
    religion: 'Religion',
    type: 'Type',
    city: 'Ville',
    territory: 'Territoire',
    tradeGoods: 'Biens commerciaux',
    development: 'Développement',
    total: 'Total',
    taxes: 'Impôts',
    production: 'Production',
    manpower: 'Main-d’œuvre',
    subtitle: 'Province',
    ownersSection: 'Historique des propriétaires',
    battles: 'Batailles',
    noBattles: 'Aucune bataille dans cette province.',
    historySection: 'Histoire',
    headDate: 'Date',
    headEvent: 'Événement',
    evCulture: 'Culture : {value}',
    evReligion: 'Religion : {value}',
    evTradeGoods: 'Biens commerciaux : {value}',
    evBaseTax: 'Impôts de base : {value}',
    evBaseProduction: 'Production de base : {value}',
    evBaseManpower: 'Main-d’œuvre de base : {value}',
    evCity: 'Devient une ville (colonisation achevée)',
    evHreIn: 'Entre dans le Saint-Empire',
    evHreOut: 'Quitte le Saint-Empire',
    evName: 'Renommée {value}',
    evCapital: 'Capitale : {value}',
    evBuilding: 'Construction : {value}',
    evBuildingRemoved: 'Destruction : {value}',
    cultureChanges: ({ n }) => `La province a changé ${n} fois de culture.`,
    religionChanges: ({ n }) => `La province a changé ${n} fois de religion.`,
    notableSection: 'Personnalités',
    headName: 'Nom',
    headType: 'Type',
    headSkill: 'Habileté',
    headYears: 'Années',
  },
  en: {
    notFound: 'Province not found',
    provinceFallback: 'Province {id}',
    isCity: ' is a city',
    isProvince: ' is a province',
    ownedBy: ' owned by ',
    headOwner: 'Owner',
    beginningOfHistory: 'At the start of the history',
    noOwnerHistory: 'No ownership history.',
    owner: 'Owner',
    controller: 'Controller',
    culture: 'Culture',
    religion: 'Religion',
    type: 'Type',
    city: 'City',
    territory: 'Territory',
    tradeGoods: 'Trade goods',
    development: 'Development',
    total: 'Total',
    taxes: 'Taxes',
    production: 'Production',
    manpower: 'Manpower',
    subtitle: 'Province',
    ownersSection: 'Ownership history',
    battles: 'Battles',
    noBattles: 'No battle in this province.',
    historySection: 'History',
    headDate: 'Date',
    headEvent: 'Event',
    evCulture: 'Culture: {value}',
    evReligion: 'Religion: {value}',
    evTradeGoods: 'Trade goods: {value}',
    evBaseTax: 'Base tax: {value}',
    evBaseProduction: 'Base production: {value}',
    evBaseManpower: 'Base manpower: {value}',
    evCity: 'Becomes a city (colonization complete)',
    evHreIn: 'Joins the Holy Roman Empire',
    evHreOut: 'Leaves the Holy Roman Empire',
    evName: 'Renamed {value}',
    evCapital: 'Capital: {value}',
    evBuilding: 'Construction: {value}',
    evBuildingRemoved: 'Destruction: {value}',
    cultureChanges: ({ n }) => `The province changed culture ${n} ${n > 1 ? 'times' : 'time'}.`,
    religionChanges: ({ n }) => `The province changed religion ${n} ${n > 1 ? 'times' : 'time'}.`,
    notableSection: 'Notable people',
    headName: 'Name',
    headType: 'Type',
    headSkill: 'Skill',
    headYears: 'Years',
  },
});

// Ownership history: the initial owner (no date) comes first, then changes in date order.
function ownerHistory(id) {
  return query(
    `SELECT po."date", po.owner, c.name AS owner_name, c.map_color AS owner_map_color ` +
      `FROM eu4_province_owners po LEFT JOIN eu4_countries c ON c.tag = po.owner ` +
      `WHERE po.province_id = ${id} ` +
      `ORDER BY CASE WHEN po."date" IS NULL THEN 0 ELSE 1 END, ${DATE_KEY('po."date"')}`,
  );
}

// Events of the province: undated rows first, then in date order.
// value_name is absent when the extraction had no localisation files: it is then read as NULL.
async function provinceHistory(id) {
  const columns = await columnsOf('eu4_province_history');
  const valueName = columns.has('value_name') ? 'value_name' : 'NULL AS value_name';
  return query(
    `SELECT "date", kind, value, ${valueName} FROM eu4_province_history ` +
      `WHERE province_id = ${id} ` +
      `ORDER BY CASE WHEN "date" IS NULL THEN 0 ELSE 1 END, ${DATE_KEY('"date"')}`,
  );
}

// People born in the province, by appearance date. type_name is absent without localisation: read as NULL.
async function advisorsOf(id) {
  const columns = await columnsOf('eu4_advisors');
  const typeName = columns.has('type_name') ? 'type_name' : 'NULL AS type_name';
  return query(
    `SELECT name, type, ${typeName}, skill, "date", death_date FROM eu4_advisors ` +
      `WHERE province_id = ${id} ORDER BY ${DATE_KEY('"date"')} NULLS LAST, name`,
  );
}

// Optional tables (added to the extractor later): a failed query means no rows, so the section is hidden.
function optionalRows(promise) {
  return promise.catch((err) => {
    console.error(err);
    return [];
  });
}

// Display name of a key that has no localised name: underscores become spaces, first letter capitalised.
function humanize(key) {
  if (key === null || key === undefined || key === '') return '—';
  const text = String(key).replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Localised name of a history row, or the humanized key.
const nameOf = (row) => row.value_name || humanize(row.value);

// One sentence per event kind; null for rows that are not shown (they are left out of the table).
function historyEvent(row) {
  const value = row.value ?? '';
  switch (row.kind) {
    case 'culture':
      return t('evCulture', { value: nameOf(row) });
    case 'religion':
      return t('evReligion', { value: nameOf(row) });
    case 'trade_goods':
      return t('evTradeGoods', { value: nameOf(row) });
    case 'base_tax':
      return t('evBaseTax', { value: num(value) });
    case 'base_production':
      return t('evBaseProduction', { value: num(value) });
    case 'base_manpower':
      return t('evBaseManpower', { value: num(value) });
    case 'is_city':
      return value === 'yes' ? t('evCity') : null;
    case 'hre':
      return value === 'yes' ? t('evHreIn') : value === 'no' ? t('evHreOut') : null;
    case 'name':
      return t('evName', { value });
    case 'capital':
      return t('evCapital', { value });
    case 'building':
      return t('evBuilding', { value: nameOf(row) });
    case 'building_removed':
      return t('evBuildingRemoved', { value: nameOf(row) });
    default:
      return null;
  }
}

// Table of the dated and undated events. Undated base_* rows are left out: the infobox shows those values.
function historyTable(rows) {
  const events = rows
    .filter((row) => !(row.date == null && String(row.kind).startsWith('base_')))
    .map((row) => ({ date: row.date ? ckDate(row.date) : t('beginningOfHistory'), event: historyEvent(row) }))
    .filter((e) => e.event !== null);
  if (events.length === 0) return null;
  return section(
    t('historySection'),
    wikitable(
      [t('headDate'), t('headEvent')],
      events.map((e) => [e.date, e.event]),
    ),
  );
}

// Advisors born in the province, or null when there is none.
function notableSection(rows) {
  if (rows.length === 0) return null;
  return section(
    t('notableSection'),
    wikitable(
      [t('headName'), t('headType'), t('headSkill'), t('headYears')],
      rows.map((r) => {
        const start = ckYear(r.date);
        const end = ckYear(r.death_date);
        return [
          r.name || '—',
          r.type_name || humanize(r.type),
          num(r.skill),
          start === null && end === null ? '—' : `${start ?? '—'} – ${end ?? '—'}`,
        ];
      }),
    ),
  );
}

const n = (v) => Number(v) || 0;

export async function render(container, params) {
  const sid = sqlId(params.id);
  const culture = await coalesceSql('eu4_provinces', 'culture_name', 'culture', 'p.');
  const religion = await coalesceSql('eu4_provinces', 'religion_name', 'religion', 'p.');
  const tradeGoods = await coalesceSql('eu4_provinces', 'trade_goods_name', 'trade_goods', 'p.');

  const [p] = await query(
    `SELECT p.id, p.name, p.owner, p.controller, ${culture} AS culture, ${religion} AS religion, ` +
      `p.base_tax, p.base_production, p.base_manpower, ${tradeGoods} AS trade_goods, p.is_city, ` +
      `ow.name AS owner_name, ct.name AS controller_name, ow.map_color AS owner_map_color, ct.map_color AS controller_map_color ` +
      `FROM eu4_provinces p ` +
      `LEFT JOIN eu4_countries ow ON ow.tag = p.owner ` +
      `LEFT JOIN eu4_countries ct ON ct.tag = p.controller ` +
      `WHERE p.id = ${sid}`,
  );
  if (!p) throw new Error(t('notFound'));

  const [owners, battles, history, advisors] = await Promise.all([
    ownerHistory(sid),
    loadBattles(`b.location = ${sid}`),
    optionalRows(provinceHistory(sid)),
    optionalRows(advisorsOf(sid)),
  ]);

  const name = p.name || t('provinceFallback', { id: p.id });
  document.title = `${name} — Chronique`;

  const development = n(p.base_tax) + n(p.base_production) + n(p.base_manpower);
  const infoRows = [
    [t('owner'), p.owner ? countryWithFlag(p.owner, p.owner_name, p.owner_map_color) : null],
    [t('controller'), p.controller ? countryWithFlag(p.controller, p.controller_name, p.controller_map_color) : null],
    [t('culture'), p.culture],
    [t('religion'), p.religion],
    [t('type'), p.is_city == null ? null : p.is_city ? t('city') : t('territory')],
    [t('tradeGoods'), p.trade_goods],
    { header: t('development') },
    [t('total'), num(development)],
    [t('taxes'), num(p.base_tax)],
    [t('production'), num(p.base_production)],
    [t('manpower'), num(p.base_manpower)],
  ];

  // Short facts from the history: the number of dated culture and religion changes (the first ones are undated).
  const cultureChanges = history.filter((r) => r.kind === 'culture' && r.date).length;
  const religionChanges = history.filter((r) => r.kind === 'religion' && r.date).length;
  const facts = [
    cultureChanges > 0 ? t('cultureChanges', { n: cultureChanges }) : null,
    religionChanges > 0 ? t('religionChanges', { n: religionChanges }) : null,
  ].filter(Boolean);

  const leadLine = h(
    'p',
    null,
    h('b', null, name),
    p.is_city ? t('isCity') : t('isProvince'),
    p.owner ? [t('ownedBy'), countryWithFlag(p.owner, p.owner_name, p.owner_map_color)] : null,
    '.',
  );
  const lead = h('div', null, leadLine, facts.length ? h('p', null, facts.join(' ')) : null);

  const ownersBody = owners.length
    ? wikitable(
        ['Date', t('headOwner')],
        owners.map((o) => [
          o.date ? ckDate(o.date) : t('beginningOfHistory'),
          countryWithFlag(o.owner, o.owner_name, o.owner_map_color),
        ]),
      )
    : muted(t('noOwnerHistory'));

  container.append(
    article(
      name,
      {
        tagline: TAGLINE,
        infobox: infobox(name, infoRows, { subtitle: t('subtitle') }),
        lead,
      },
      section(t('ownersSection'), ownersBody),
      historyTable(history),
      notableSection(advisors),
      section(
        t('battles'),
        battles.length ? battlesTable(battles, 'province') : muted(t('noBattles')),
      ),
    ),
  );
}
