//! Parquet export of the extracted entities, meant for DuckDB / DuckDB-WASM frontends.
//!
//! The export is generic: every entity is serialized with its [serde::Serialize] implementation
//! into a [serde_json::Value] row, the rows are normalized into a shape that Arrow can infer a
//! schema from, and then arrow-json decodes them into record batches which are written with the
//! parquet [ArrowWriter]. This way no per-struct Arrow schema has to be maintained.

use std::{error::Error, fs::File, path::Path, sync::Arc};

use arrow_json::{reader::infer_json_schema_from_iterator, ReaderBuilder};
use parquet::{
    arrow::ArrowWriter,
    basic::{Compression, ZstdLevel},
    file::properties::WriterProperties,
};
use serde::Serialize;
use serde_json::{Map, Value};

use crate::{parser::GameId, types::Shared};

/// The number of rows that are decoded into Arrow at once, bounding memory usage.
const CHUNK_ROWS: usize = 50_000;

/// The kind of a scalar JSON value, used to detect arrays with mixed element types.
#[derive(PartialEq)]
enum ScalarKind {
    Bool,
    Number,
    Text,
}

/// Returns true if the value is a JSON scalar (null, bool, number or string).
fn is_scalar(v: &Value) -> bool {
    !matches!(v, Value::Array(_) | Value::Object(_))
}

/// Returns the [ScalarKind] of a scalar value, or None for null and non-scalars.
fn scalar_kind(v: &Value) -> Option<ScalarKind> {
    match v {
        Value::Bool(_) => Some(ScalarKind::Bool),
        Value::Number(_) => Some(ScalarKind::Number),
        Value::String(_) => Some(ScalarKind::Text),
        _ => None,
    }
}

/// Returns true if the value is a (non-empty) object holding only `id` and/or `name`, i.e. a shallow reference.
fn is_ref(v: &Value) -> bool {
    match v {
        Value::Object(m) => !m.is_empty() && m.keys().all(|k| k == "id" || k == "name"),
        _ => false,
    }
}

/// Converts a value to its textual form. Null stays null, strings are kept as they are,
/// everything else becomes its JSON text.
fn as_text(v: Value) -> Value {
    match v {
        Value::Null => Value::Null,
        Value::String(s) => Value::String(s),
        other => Value::String(other.to_string()),
    }
}

/// Stringifies a value into its JSON text, wrapped in a [Value::String].
fn to_json_string(v: &Value) -> Value {
    Value::String(serde_json::to_string(v).expect("serializing a Value cannot fail"))
}

/// Recursively replaces shallow references (objects containing the `shallow` key) with `{id, name}` objects.
fn normalize(v: Value) -> Value {
    match v {
        Value::Object(m) if m.contains_key("shallow") => {
            let mut out = Map::new();
            out.insert(
                "id".to_string(),
                m.get("id").cloned().unwrap_or(Value::Null),
            );
            out.insert(
                "name".to_string(),
                m.get("name").cloned().unwrap_or(Value::Null),
            );
            Value::Object(out)
        }
        Value::Object(m) => Value::Object(m.into_iter().map(|(k, v)| (k, normalize(v))).collect()),
        Value::Array(a) => Value::Array(a.into_iter().map(normalize).collect()),
        other => other,
    }
}

/// Normalizes an array that is the value of a top-level field.
///
/// Arrays of scalars are kept, but stringified if their elements have mixed types.
/// Arrays of shallow references are kept. Anything else is stringified as a whole.
fn normalize_array(items: Vec<Value>) -> Value {
    if items.iter().all(is_scalar) {
        let kinds: Vec<ScalarKind> = items.iter().filter_map(scalar_kind).collect();
        let mixed = kinds.windows(2).any(|w| w[0] != w[1]);
        if mixed {
            return Value::Array(items.into_iter().map(as_text).collect());
        }
        return Value::Array(items);
    }
    if items.iter().all(is_ref) {
        return Value::Array(items);
    }
    to_json_string(&Value::Array(items))
}

/// Normalizes a top-level field of a row. Scalars and shallow references are kept as they are,
/// arrays are normalized with [normalize_array] and any other nested object is stringified.
fn normalize_field(v: Value) -> Value {
    if is_scalar(&v) || is_ref(&v) {
        return v;
    }
    match v {
        Value::Array(items) => normalize_array(items),
        other => to_json_string(&other),
    }
}

/// Normalizes a whole row, see [normalize] and [normalize_field].
fn normalize_row(row: Value) -> Value {
    match normalize(row) {
        Value::Object(m) => Value::Object(
            m.into_iter()
                .map(|(k, v)| (k, normalize_field(v)))
                .collect(),
        ),
        other => other,
    }
}

/// Converts every non-id top-level field of a row to text. Used as a fallback when schema inference fails.
fn stringify_fields(row: &Value) -> Value {
    match row {
        Value::Object(m) => Value::Object(
            m.iter()
                .map(|(k, v)| {
                    let v = if k == "id" {
                        v.clone()
                    } else {
                        as_text(v.clone())
                    };
                    (k.clone(), v)
                })
                .collect(),
        ),
        other => other.clone(),
    }
}

/// Writes rows into a Parquet file at `path`, one column per top-level key of the rows.
///
/// Rows are normalized first (see [normalize_row]), then the schema is inferred from them.
/// If inference fails, all non-id fields are retried as text. Nothing is written if `rows` is empty.
pub fn write_table(path: &Path, rows: Vec<Value>) -> Result<(), Box<dyn Error>> {
    if rows.is_empty() {
        return Ok(());
    }
    let count = rows.len();
    let rows: Vec<Value> = rows.into_iter().map(normalize_row).collect();
    let (schema, rows) = match infer_json_schema_from_iterator(rows.iter().map(Ok)) {
        Ok(schema) => (schema, rows),
        Err(_) => {
            let stringified: Vec<Value> = rows.iter().map(stringify_fields).collect();
            let schema = infer_json_schema_from_iterator(stringified.iter().map(Ok))?;
            (schema, stringified)
        }
    };
    let schema = Arc::new(schema);
    let mut decoder = ReaderBuilder::new(schema.clone())
        .with_batch_size(CHUNK_ROWS)
        .build_decoder()?;
    let file = File::create(path)?;
    let props = WriterProperties::builder()
        .set_compression(Compression::ZSTD(ZstdLevel::default()))
        .build();
    let mut writer = ArrowWriter::try_new(file, schema, Some(props))?;
    for chunk in rows.chunks(CHUNK_ROWS) {
        decoder.serialize(chunk)?;
        while let Some(batch) = decoder.flush()? {
            writer.write(&batch)?;
        }
    }
    writer.close()?;
    println!("Wrote {} ({} rows)", path.display(), count);
    Ok(())
}

/// Turns the entities of a map into rows, inserting the map key as the `id` column.
///
/// Each entity must serialize into a JSON object, anything else is wrapped in an object under `value`.
pub fn rows_from_map<'a, T: Serialize + 'a>(
    map: impl Iterator<Item = (&'a GameId, &'a Shared<T>)>,
) -> Vec<Value> {
    map.map(|(id, entity)| {
        let value =
            serde_json::to_value(&*entity.borrow()).expect("entity serialization cannot fail");
        let mut row = match value {
            Value::Object(m) => m,
            other => {
                let mut m = Map::new();
                m.insert("value".to_string(), other);
                m
            }
        };
        row.insert("id".to_string(), Value::from(*id));
        Value::Object(row)
    })
    .collect()
}
