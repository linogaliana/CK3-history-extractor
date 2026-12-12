# Developer notes

## Repository layout

- `crates/paradox_core/`: save parsing, localization and Parquet export shared by both games.
- `crates/ck3/`: the CK3 extractor (`ck3_history_extractor`).
- `crates/eu4/`: the EU4 extractor (`eu4_history_extractor`).
- `crates/chronique/`: the launcher (local server, Settings page, extraction jobs).
- `front/`: the web site. See [front/README.md](../front/README.md).
- `tools/`: build scripts and asset exporters (coats of arms, maps, flags).

## Building

On Windows, use the MSVC toolchain:

```sh
cargo +stable-x86_64-pc-windows-msvc build --release --workspace
```

## Command-line extractors

The launcher calls these two programs; you can also run them yourself.

```sh
ck3_history_extractor <save.ck3> --parquet <dir> --game-path "<CK3 install>/game" --no-interaction
eu4_history_extractor <save.eu4> --parquet <dir> --game-path "<EU4 install>" [--language english]
```

Useful CK3 options: `--language`, `--include <mod dirs>` (mods are read before the game), `--depth <n>`, `--json-only` (one JSON file instead of Parquet). Without `--parquet` or `--json-only`, the CK3 extractor still writes the original HTML wiki of the upstream project. Run `--help` for the full list.

EU4 names are in French by default.

## Launcher options

```sh
chronique [--port <n>] [--home <dir>] [--site <dir>] [--no-open] [--export-site <dir>]
```

The default port is 8642 and the default home is `Documents\Chronique`.

## Releases

`python tools/package_release.py` builds the site and the binaries and writes `release/Chronique-<version>-<platform>.zip`. Your own data in `front/public/` is never included. Pushing a `v*` tag runs the release workflow, which attaches the zip to a GitHub release.
