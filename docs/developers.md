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

Before tagging a release, add the page keys of the new pages to [`front/releases.yaml`](../front/releases.yaml) under the new version, otherwise the demo keeps showing them as "In development".

## Demo site

The demo is served on GitHub Pages. The "Demo site (GitHub Pages)" workflow rebuilds it on every push to `main`, or by hand from Actions > Demo site (GitHub Pages) > Run workflow.

The game files never go online, only the generated images and the extracted data. Everything in the save becomes public.

To change the demo data:

1. Extract the CK3 and EU4 sample campaigns with the launcher (same campaign for both).
2. Export the site: `chronique.exe --export-site <dir>`.
3. Make the bundle: `python tools/prepare_demo_bundle.py <dir>`. It writes `demo-data.zip`.
4. Upload `demo-data.zip` so it is served at `https://minio.lab.sspcloud.fr/lgaliana/data/chronique/demo-data.zip`, overwriting the previous file. This is the `DEMO_DATA_URL` in `.github/workflows/pages.yml`.
5. Rerun the workflow from the Actions tab.

One-time setup: in the repository settings, Pages > Source = "GitHub Actions".
