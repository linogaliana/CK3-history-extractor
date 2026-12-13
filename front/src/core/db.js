import * as duckdb from '@duckdb/duckdb-wasm';
import duckdb_wasm from '@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url';
import mvp_worker from '@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url';
import duckdb_wasm_eh from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';
import eh_worker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url';
import { makeT } from './i18n.js';
import { isDemo } from './demo.js';

const t = makeT({
  fr: {
    dataHint:
      "Données introuvables. Lancez l'extracteur (ck3_history_extractor ou eu4_history_extractor) " +
      'avec --parquet front/public/data/ck3 (Crusader Kings III) ou --parquet front/public/data/eu4 (Europa Universalis IV), ' +
      'ex. ck3_history_extractor.exe <save.ck3> --parquet front/public/data/ck3 --no-interaction, puis rechargez la page.',
    optionalMissing: ({ name }) => `Table optionnelle « ${name} » indisponible :`,
    invalidId: 'Identifiant invalide',
  },
  en: {
    dataHint:
      'Data not found. Run the extractor (ck3_history_extractor or eu4_history_extractor) ' +
      'with --parquet front/public/data/en/ck3 (Crusader Kings III) or --parquet front/public/data/en/eu4 (Europa Universalis IV), ' +
      'e.g. ck3_history_extractor.exe <save.ck3> --parquet front/public/data/en/ck3 --no-interaction, then reload the page.',
    optionalMissing: ({ name }) => `Optional table "${name}" unavailable:`,
    invalidId: 'Invalid identifier',
  },
});

const MANUAL_BUNDLES = {
  mvp: { mainModule: duckdb_wasm, mainWorker: mvp_worker },
  eh: { mainModule: duckdb_wasm_eh, mainWorker: eh_worker },
};

// jsDelivr serves the wasm in brotli with a one-year cache; the launcher keeps the bundled copy (offline use).
const CDN_DIST = `https://cdn.jsdelivr.net/npm/${duckdb.PACKAGE_NAME}@${duckdb.PACKAGE_VERSION}/dist/`;
const BUNDLES = isDemo()
  ? {
      mvp: { mainModule: `${CDN_DIST}duckdb-mvp.wasm`, mainWorker: mvp_worker },
      eh: { mainModule: `${CDN_DIST}duckdb-eh.wasm`, mainWorker: eh_worker },
    }
  : MANUAL_BUNDLES;

// Set by configureTables() before the first query: [{ name, url, optional }].
// name is the DuckDB table/view name, url the Parquet path relative to the page.
let ENTRIES = [];

const DEFAULT_DATA_HINT = t('dataHint');

// Message shown when no data can be loaded. main.js replaces it when the launcher is present.
let dataHint = DEFAULT_DATA_HINT;

export function setDataHint(text) {
  dataHint = text;
}

let connectionPromise = null;
let enginePromise = null;
let engineReady = false;

// Lets the UI tell the first (slow) engine load apart from an ordinary page load.
export function isEngineReady() {
  return engineReady;
}

// Sets the tables to register. Must be called before the first query.
export function configureTables(entries) {
  ENTRIES = entries.map(({ name, url, optional }) => ({ name, url, optional: Boolean(optional) }));
}

async function openDatabase() {
  const bundle = await duckdb.selectBundle(BUNDLES);
  const worker = new Worker(bundle.mainWorker);
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  return db;
}

// Starts the DuckDB engine once. main.js calls it at startup so the wasm download/compile
// overlaps with game discovery.
export function warmUp() {
  if (!enginePromise) {
    enginePromise = openDatabase()
      .then((db) => {
        engineReady = true;
        return db;
      })
      .catch((err) => {
        enginePromise = null;
        throw err;
      });
  }
  return enginePromise;
}

async function setup() {
  const db = await warmUp();
  await Promise.all(
    ENTRIES.map(async ({ name, url, optional }) => {
      const href = new URL(url, window.location.href).href;
      try {
        const response = await fetch(href);
        if (!response.ok) {
          throw new Error(`${href} (HTTP ${response.status})`);
        }
        const bytes = new Uint8Array(await response.arrayBuffer());
        await db.registerFileBuffer(`${name}.parquet`, bytes);
      } catch (err) {
        if (!optional) throw err;
        console.warn(t('optionalMissing', { name }), err?.message ?? err);
      }
    }),
  );
  const conn = await db.connect();
  for (const { name, optional } of ENTRIES) {
    try {
      await conn.query(`CREATE VIEW ${name} AS SELECT * FROM read_parquet('${name}.parquet')`);
    } catch (err) {
      if (!optional) throw err;
      console.warn(t('optionalMissing', { name }), err?.message ?? err);
    }
  }
  return conn;
}

// Shared connection, initialised once. A failed initialisation is retried on the next call.
function getConnection() {
  if (!connectionPromise) {
    connectionPromise = setup().catch((err) => {
      connectionPromise = null;
      throw new Error(`${dataHint} (${err?.message ?? err})`);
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
  if (id === null || id === undefined || id === '') throw new Error(t('invalidId'));
  const n = Number(id);
  if (!Number.isSafeInteger(n)) throw new Error(t('invalidId'));
  return String(n);
}

export function sqlString(s) {
  return "'" + String(s ?? '').replace(/'/g, "''") + "'";
}
