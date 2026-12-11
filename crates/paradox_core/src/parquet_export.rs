//! Parquet export of the extracted entities, meant for DuckDB / DuckDB-WASM frontends.
//!
//! The export is generic: every entity is serialized with its [serde::Serialize] implementation
//! into a [serde_json::Value] row, the rows are normalized into a shape that Arrow can infer a
//! schema from, and then arrow-json decodes them into record batches which are written with the
//! parquet [ArrowWriter]. This way no per-struct Arrow schema has to be maintained.

use std::{
    collections::{HashMap, HashSet},
    error::Error,
    fs::File,
    path::Path,
    sync::Arc,
};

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

/// The kind of a scalar JSON value, used to detect columns and arrays with mixed element types.
#[derive(PartialEq, Eq, Hash)]
enum ScalarKind {
    Bool,
    Number,
    Text,
}

/// The representation a top-level column is written with.
enum ColumnShape {
    /// The values are kept as they are.
    Keep,
    /// The values are converted to text with [as_text].
    Text,
    /// The column is removed from all rows.
    Drop,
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

/// The values of one top-level column across all rows, summarized by the shapes they have.
#[derive(Default)]
struct ColumnStats {
    /// Kinds of the top-level scalar values.
    scalars: HashSet<ScalarKind>,
    /// Whether top-level shallow references occur.
    refs: bool,
    /// Whether top-level objects that are not shallow references occur.
    objects: bool,
    /// Whether top-level arrays occur, empty or not.
    arrays: bool,
    /// Kinds of the non-null scalar elements of all top-level arrays.
    elem_scalars: HashSet<ScalarKind>,
    /// Whether shallow references occur as elements of top-level arrays.
    elem_refs: bool,
    /// Whether elements of any other kind (nested arrays or objects) occur in top-level arrays.
    elem_other: bool,
}

impl ColumnStats {
    /// Records one top-level value of the column. Null values are ignored.
    fn observe(&mut self, v: &Value) {
        match v {
            Value::Array(items) => {
                self.arrays = true;
                for item in items {
                    self.observe_element(item);
                }
            }
            Value::Object(_) if is_ref(v) => self.refs = true,
            Value::Object(_) => self.objects = true,
            other => {
                if let Some(kind) = scalar_kind(other) {
                    self.scalars.insert(kind);
                }
            }
        }
    }

    /// Records one element of a top-level array. Null elements are ignored.
    fn observe_element(&mut self, v: &Value) {
        match v {
            Value::Object(_) if is_ref(v) => self.elem_refs = true,
            Value::Array(_) | Value::Object(_) => self.elem_other = true,
            other => {
                if let Some(kind) = scalar_kind(other) {
                    self.elem_scalars.insert(kind);
                }
            }
        }
    }

    /// Decides the [ColumnShape] of the column from everything observed so far.
    ///
    /// A column is kept if all its non-null values fit one shape: scalars of one kind, shallow
    /// references, or arrays of one scalar kind or of references. Anything else is stringified.
    fn shape(&self) -> ColumnShape {
        let categories = usize::from(!self.scalars.is_empty())
            + usize::from(self.refs)
            + usize::from(self.objects)
            + usize::from(self.arrays);
        if categories == 0 {
            return ColumnShape::Drop;
        }
        if categories > 1 || self.scalars.len() > 1 || self.objects {
            return ColumnShape::Text;
        }
        if !self.arrays {
            return ColumnShape::Keep;
        }
        let has_elems = !self.elem_scalars.is_empty() || self.elem_refs || self.elem_other;
        if !has_elems {
            // Only empty arrays: the element type cannot be inferred.
            return ColumnShape::Drop;
        }
        let elem_categories = usize::from(!self.elem_scalars.is_empty()) + usize::from(self.elem_refs);
        if self.elem_other || elem_categories > 1 || self.elem_scalars.len() > 1 {
            ColumnShape::Text
        } else {
            ColumnShape::Keep
        }
    }
}

/// Classifies every top-level column (the union of keys over all rows) across all rows.
///
/// The `id` column is always kept. Missing and null values are compatible with every shape.
fn classify_columns(rows: &[Value]) -> HashMap<String, ColumnShape> {
    let mut stats: HashMap<&str, ColumnStats> = HashMap::new();
    for row in rows {
        if let Value::Object(m) = row {
            for (k, v) in m {
                stats.entry(k.as_str()).or_default().observe(v);
            }
        }
    }
    stats
        .into_iter()
        .map(|(name, s)| {
            let shape = if name == "id" {
                ColumnShape::Keep
            } else {
                s.shape()
            };
            (name.to_string(), shape)
        })
        .collect()
}

/// Rewrites every row according to the column shapes: text columns are converted with [as_text],
/// dropped columns are removed from the rows and all other values are kept.
fn apply_shapes(rows: Vec<Value>, shapes: &HashMap<String, ColumnShape>) -> Vec<Value> {
    rows.into_iter()
        .map(|row| match row {
            Value::Object(m) => Value::Object(
                m.into_iter()
                    .filter_map(|(k, v)| match shapes.get(&k) {
                        Some(ColumnShape::Drop) => None,
                        Some(ColumnShape::Text) => Some((k, as_text(v))),
                        Some(ColumnShape::Keep) | None => Some((k, v)),
                    })
                    .collect(),
            ),
            other => other,
        })
        .collect()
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
/// Rows are normalized first (see [normalize]), then every column gets one shape across all rows
/// (see [classify_columns] and [apply_shapes]), then the schema is inferred from them.
/// If inference fails, all non-id fields are retried as text. Nothing is written if `rows` is empty.
pub fn write_table(path: &Path, rows: Vec<Value>) -> Result<(), Box<dyn Error>> {
    if rows.is_empty() {
        return Ok(());
    }
    let count = rows.len();
    let rows: Vec<Value> = rows.into_iter().map(normalize).collect();
    let shapes = classify_columns(&rows);
    let rows = apply_shapes(rows, &shapes);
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
        decoder
            .serialize(chunk)
            .map_err(|e| -> Box<dyn Error> { format!("{}: {}", path.display(), e).into() })?;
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
