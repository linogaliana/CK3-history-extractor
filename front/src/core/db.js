import * as duckdb from '@duckdb/duckdb-wasm';
import duckdb_wasm from '@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url';
import mvp_worker from '@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url';
import duckdb_wasm_eh from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';
import eh_worker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url';

const MANUAL_BUNDLES = {
  mvp: { mainModule: duckdb_wasm, mainWorker: mvp_worker },
  eh: { mainModule: duckdb_wasm_eh, mainWorker: eh_worker },
};

// Set by configureTables() before the first query (the game module provides them).
let TABLES = [];
let OPTIONAL_TABLES = new Set();
// Folder holding the Parquet files of the current game, e.g. 'data/ck3/' (legacy layout: 'data/').
let BASE_PATH = 'data/';

const DATA_HINT =
  "Données introuvables. Lancez l'extracteur (ck3_history_extractor ou eu4_history_extractor) " +
  'avec --parquet front/public/data/<jeu> (<jeu> = ck3 ou eu4, ex. ' +
  'ck3_history_extractor.exe <save.ck3> --parquet front/public/data/ck3 --no-interaction), puis rechargez la page.';

let connectionPromise = null;

// Sets the tables to register and the folder they are read from. Must be called before the first query.
export function configureTables(tables, optionalTables, basePath = 'data/') {
  TABLES = [...tables];
  OPTIONAL_TABLES = new Set(optionalTables);
  BASE_PATH = basePath;
}

async function openDatabase() {
  const bundle = await duckdb.selectBundle(MANUAL_BUNDLES);
  const worker = new Worker(bundle.mainWorker);
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  return db;
}

async function setup() {
  const db = await openDatabase();
  for (const name of TABLES) {
    const url = new URL(`${BASE_PATH}${name}.parquet`, window.location.href).href;
    try {
      await db.registerFileURL(`${name}.parquet`, url, duckdb.DuckDBDataProtocol.HTTP, false);
    } catch (err) {
      if (!OPTIONAL_TABLES.has(name)) throw err;
      console.warn(`Table optionnelle « ${name} » indisponible :`, err?.message ?? err);
    }
  }
  const conn = await db.connect();
  for (const name of TABLES) {
    try {
      await conn.query(`CREATE VIEW ${name} AS SELECT * FROM read_parquet('${name}.parquet')`);
    } catch (err) {
      if (!OPTIONAL_TABLES.has(name)) throw err;
      console.warn(`Table optionnelle « ${name} » indisponible :`, err?.message ?? err);
    }
  }
  return conn;
}

// Shared connection, initialised once. A failed initialisation is retried on the next call.
function getConnection() {
  if (!connectionPromise) {
    connectionPromise = setup().catch((err) => {
      connectionPromise = null;
      throw new Error(`${DATA_HINT} (${err?.message ?? err})`);
    });
  }
  return connectionPromise;
}

// Converts Arrow values (BigInt, Vector, StructRow, typed arrays) into plain JS values.
export function toPlain(v) {
  if (typeof v === 'bigint') return Number(v);
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) return v.map(toPlain);
  if (ArrayBuffer.isView(v)) return Array.from(v, toPlain);
  if (typeof v === 'object') {
    if (typeof v.toJSON === 'function') return toPlain(v.toJSON());
    if (typeof v.toArray === 'function') return toPlain(Array.from(v.toArray()));
    const out = {};
    for (const [key, value] of Object.entries(v)) out[key] = toPlain(value);
    return out;
  }
  return v;
}

export async function query(sql) {
  const conn = await getConnection();
  const table = await conn.query(sql);
  return table.toArray().map((row) => toPlain(row.toJSON()));
}

export function sqlId(id) {
  if (id === null || id === undefined || id === '') throw new Error('Identifiant invalide');
  const n = Number(id);
  if (!Number.isSafeInteger(n)) throw new Error('Identifiant invalide');
  return String(n);
}

export function sqlString(s) {
  return "'" + String(s ?? '').replace(/'/g, "''") + "'";
}
