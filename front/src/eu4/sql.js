import { query } from '../core/db.js';

// EU4 dates are "Y.M.D" strings. Sorting or comparing them as text is wrong
// ("1500.10.1" < "1500.2.1"), so they are turned into an integer key for SQL.
export const DATE_KEY = (col) =>
  `(split_part(${col},'.',1)::INT*10000 + split_part(${col},'.',2)::INT*100 + split_part(${col},'.',3)::INT)`;

// Column lists are read once per table (DESCRIBE) because some columns are optional.
const columnCache = new Map();

export function columnsOf(table) {
  if (!columnCache.has(table)) {
    const pending = query(`SELECT column_name FROM (DESCRIBE ${table})`)
      .then((rows) => new Set(rows.map((row) => row.column_name)))
      .catch((err) => {
        columnCache.delete(table);
        throw err;
      });
    columnCache.set(table, pending);
  }
  return columnCache.get(table);
}

// SQL expression for `preferred` when the column exists (e.g. culture_name), otherwise `fallback`.
// `prefix` is the table alias including the dot, e.g. 'c.'.
export async function coalesceSql(table, preferred, fallback, prefix = '') {
  const columns = await columnsOf(table);
  return columns.has(preferred)
    ? `COALESCE(${prefix}${preferred}, ${prefix}${fallback})`
    : `${prefix}${fallback}`;
}
