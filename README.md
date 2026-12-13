# Chronique: wikipedia from your CK3 & EU4 games

[![GitHub Downloads (all assets, all releases)](https://img.shields.io/github/downloads/TCA166/CK3-history-extractor/total)](https://github.com/TCA166/CK3-history-extractor/releases/latest)
[![Example](https://img.shields.io/badge/GitHub_Pages-Output_Example-fuchsia)](https://tca166.github.io/CK3-history-extractor/TCA166's%20history/index.html)
[![Rust Documentation](https://img.shields.io/badge/GitHub_Pages-Documentation-blue)](https://tca166.github.io/CK3-history-extractor/ck3_history_extractor)
[![Tests](https://github.com/TCA166/CK3-history-extractor/actions/workflows/rust.yml/badge.svg)](https://github.com/TCA166/CK3-history-extractor/actions/workflows/rust.yml)

> [!NOTE]
> Work in progress, under active development. Expect bugs and changes. Bugs and ideas are welcome in the [issues](https://github.com/linogaliana/CK3-history-extractor/issues/new/choose).

Chronique turns your Crusader Kings III and Europa Universalis IV histories into a small wiki of your campaign: rulers, characters, dynasties, titles, wars and maps, all linked together. If you have played both games, the two campaigns end up in the same wiki, so a dynasty can be followed from 1066 to 1821.

![Home page](docs/screenshots/home.png)

| | |
| --- | --- |
| ![Line of rulers](docs/screenshots/lineage.png) | ![Dynasty chronicle](docs/screenshots/dynasty-chronicle.png) |
| ![EU4 political map](docs/screenshots/eu4-map.png) | ![EU4 war](docs/screenshots/eu4-war.png) |

## Getting started

1. Download the zip for your system from the [latest release](https://github.com/linogaliana/CK3-history-extractor/releases/latest) and unzip it: `Chronique-<version>-windows-x64.zip`, `Chronique-<version>-macos-arm64.zip` for Apple silicon Macs, or `Chronique-<version>-linux-x64.zip`.
2. Run `chronique.exe` on Windows, or `./chronique` on macOS and Linux. It opens in your browser. On macOS, first remove the quarantine flag once with `xattr -dr com.apple.quarantine <unzipped folder>`, otherwise macOS refuses to open the unsigned programs.
3. On the Settings page, pick a save. Chronique extracts it and builds the maps and coats of arms from your game files.

The macOS and Linux builds are new and little tested.

Everything is kept in `Documents\Chronique\` on Windows, and in `~/Documents/Chronique/` on macOS and Linux. The site is available in French and English, and can write character biographies with an AI provider of your choice (your API key stays in your browser).

**Ironman saves don't work.** Only text saves can be read. For CK3, start the game with `-debug_mode`, load the save and let a month pass: it will be saved again as text. For EU4, play without Ironman.

To share your wiki, `chronique --export-site <folder>` (`chronique.exe` on Windows) writes a static copy you can host anywhere. It contains your save's data, so only publish it if you are fine with that.

## For developers

The extractors are written in Rust (`crates/`), and the site is plain JavaScript reading Parquet files with DuckDB-WASM (`front/`). See [docs/developers.md](docs/developers.md) for building, the command-line extractors and the release process, and [front/README.md](front/README.md) for the web site.

## Credits and license

Based on [CK3-history-extractor](https://github.com/TCA166/CK3-history-extractor) by TCA166, released under the MIT license (notice kept in [license-upstream-MIT.txt](license-upstream-MIT.txt)).

Chronique is released under the [PolyForm Noncommercial 1.0.0](license.txt) license: you may use, modify and share it for any noncommercial purpose. Commercial use is not permitted without the author's agreement.
