// Labels and small query helpers shared by the accolade and epidemic pages and the character page section.
import { query, sqlId } from '../core/db.js';
import { lang } from '../core/i18n.js';
import { link } from '../core/ui.js';

// Epidemic types and intensities for the common keys. The save's own *_name wins when present.
const EPIDEMIC_TYPES = {
  fr: {
    smallpox: 'variole',
    typhus: 'typhus',
    consumption: 'tuberculose',
    bubonic_plague: 'peste bubonique',
    measles: 'rougeole',
    leprosy: 'lèpre',
    dancing_plague: 'épidémie dansante',
    ergotism: 'ergotisme',
  },
  en: {
    smallpox: 'smallpox',
    typhus: 'typhus',
    consumption: 'consumption',
    bubonic_plague: 'bubonic plague',
    measles: 'measles',
    leprosy: 'leprosy',
    dancing_plague: 'dancing plague',
    ergotism: 'ergotism',
  },
};

const INTENSITIES = {
  fr: { minor: 'mineure', major: 'majeure', apocalyptic: 'apocalyptique' },
  en: { minor: 'minor', major: 'major', apocalyptic: 'apocalyptic' },
};

// 'master_of_revels_attribute' -> 'Master of revels': the fallback when the save gives no localized name.
export function humanize(key) {
  if (key === null || key === undefined || key === '') return '—';
  const text = String(key).replace(/_attribute$/, '').replace(/_/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function attributeLabel(key, name) {
  return name || humanize(key);
}

// Name of an accolade: the save's name, else its primary attribute.
export function accoladeName(a) {
  return a.name || attributeLabel(a.primary, a.primary_name);
}

export function epidemicTypeLabel(type, typeName) {
  if (typeName) return typeName;
  return EPIDEMIC_TYPES[lang()][type] ?? humanize(type);
}

export function intensityLabel(intensity, intensityName) {
  if (intensityName) return intensityName;
  return INTENSITIES[lang()][intensity] ?? humanize(intensity);
}

export function epidemicName(e) {
  return e.name || epidemicTypeLabel(e.type, e.type_name);
}

// Sort key of a 'Y.M.D' date: monotone in time and roughly proportional to days. Infinity when missing.
export function dateIndex(s) {
  const p = String(s ?? '').split('.').map(Number);
  if (p.length !== 3 || !p.every(Number.isFinite)) return Infinity;
  return p[0] * 372 + (p[1] - 1) * 31 + (p[2] - 1);
}

// query() for the optional tables: a missing table gives an empty list, so only its feature is lost.
export async function tryQuery(sql) {
  try {
    return await query(sql);
  } catch (err) {
    console.warn('Table optionnelle indisponible :', err?.message ?? err);
    return [];
  }
}

// Rows of `table` for the given ids, keyed by numeric id. Missing and duplicate ids are dropped; no ids, no query.
export async function rowsById(table, columns, ids) {
  const list = [...new Set(ids.filter((x) => x !== null && x !== undefined).map(Number))];
  if (list.length === 0) return new Map();
  const rows = await query(`SELECT ${columns} FROM ${table} WHERE id IN (${list.map((x) => sqlId(x)).join(', ')})`);
  return new Map(rows.map((r) => [Number(r.id), r]));
}

// { id, name } for a link, or null when the id is missing. The name is null when the row is not in the map.
export function refOf(id, byId) {
  if (id === null || id === undefined) return null;
  const n = Number(id);
  return { id: n, name: byId.get(n)?.name ?? null };
}

// Link to the id's row, or null when the id is missing (so infobox rows are skipped).
export function linkOrNull(kind, id, byId) {
  const ref = refOf(id, byId);
  return ref ? link(kind, ref) : null;
}

// Barony of each province, keyed by province id: { id, name } of provinces.barony_id. Empty when the tables are missing.
export async function baronyOfProvinces(ids) {
  const list = [...new Set(ids.filter((x) => x !== null && x !== undefined).map(Number))];
  if (list.length === 0) return new Map();
  const rows = await tryQuery(
    `SELECT p.id AS province, t.id AS barony, t.name AS name
     FROM provinces p
     JOIN titles t ON t.id = p.barony_id
     WHERE p.id IN (${list.map((x) => sqlId(x)).join(', ')})`,
  );
  return new Map(rows.map((r) => [Number(r.province), { id: Number(r.barony), name: r.name ?? null }]));
}
