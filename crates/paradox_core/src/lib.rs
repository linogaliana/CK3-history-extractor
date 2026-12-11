//! Game-agnostic core of the CK3 history extractor: save file parsing, localization and Parquet export.

/// Shared type aliases, wrapper traits and helper containers.
pub mod types;

/// Parser for the Paradox save file format.
pub mod parser;

/// Localization lookup for game strings.
pub mod localizer;

/// Export of parsed game objects as Parquet tables.
pub mod parquet_export;
