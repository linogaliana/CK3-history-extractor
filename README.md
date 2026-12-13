# Chronique: wikipedia from your CK3 & EU4 games

[![Demo](https://img.shields.io/badge/demo-online-3366cc?style=flat-square)](https://linogaliana.github.io/CK3-history-extractor/)
[![Release](https://img.shields.io/github/v/release/linogaliana/CK3-history-extractor?style=flat-square&color=3366cc&label=release)](https://github.com/linogaliana/CK3-history-extractor/releases/latest)
![Platforms](https://img.shields.io/badge/platforms-Windows%20%C2%B7%20macOS%20%C2%B7%20Linux-54595d?style=flat-square)
![Games](https://img.shields.io/badge/games-CK3%20%C2%B7%20EU4-54595d?style=flat-square)

> [!NOTE]
> Work in progress, under active development. Expect bugs and changes. Bugs and ideas are welcome in the [issues](https://github.com/linogaliana/CK3-history-extractor/issues/new/choose).

Chronique turns your Crusader Kings III and Europa Universalis IV histories into a small wiki of your campaign: rulers, characters, dynasties, titles, wars and maps, all linked together. If you have played both games, the two campaigns end up in the same wiki, so a dynasty can be followed from 1066 to 1821.

![Home page](docs/screenshots/home.png)
*Home page of a campaign wiki.*

| | |
| --- | --- |
| ![Line of rulers](docs/screenshots/lineage.png)<br>*Line of rulers of a CK3 title.* | ![Dynasty chronicle](docs/screenshots/dynasty-chronicle.png)<br>*Chronicle of a dynasty.* |
| ![EU4 political map](docs/screenshots/eu4-map.png)<br>*EU4 political map.* | ![EU4 war](docs/screenshots/eu4-war.png)<br>*An EU4 war.* |

## Getting started

> [!TIP]
> **Want to look before installing?** The [demo instance](https://linogaliana.github.io/CK3-history-extractor/) shows the wiki of a sample CK3 and EU4 campaign. Its [Installation page](https://linogaliana.github.io/CK3-history-extractor/#/installation) explains step by step how to run Chronique on your own saves.

<details>
<summary><b>Install on your computer (Windows)</b></summary>

<br>

1. Download the zip for your system from the [latest release](https://github.com/linogaliana/CK3-history-extractor/releases/latest) and unzip it: `Chronique-<version>-windows-x64.zip`, `Chronique-<version>-macos-arm64.zip` for Apple silicon Macs, or `Chronique-<version>-linux-x64.zip`.
2. Run `chronique.exe` on Windows, or `./chronique` on macOS and Linux. It opens in your browser. On macOS, first remove the quarantine flag once with `xattr -dr com.apple.quarantine <unzipped folder>`, otherwise macOS refuses to open the unsigned programs.
3. On the Settings page, pick a save. Chronique extracts it and builds the maps and coats of arms from your game files.

The macOS and Linux builds are new and little tested. The [Installation page](https://linogaliana.github.io/CK3-history-extractor/#/installation) of the demo gives more details.

Everything is kept in `Documents\Chronique\` on Windows, and in `~/Documents/Chronique/` on macOS and Linux.

</details>

<br>

The site is available in French and English, following your browser's language.

For fun, it can also write character biographies with an AI provider of your choice (your API key stays in your browser): the facts about the character or country are given as context, so each biography is personal.

**Ironman saves don't work.** Only text saves can be read. For CK3, start the game with `-debug_mode`, load the save and let a month pass: it will be saved again as text. For EU4, play without Ironman. See the [Installation page](https://linogaliana.github.io/CK3-history-extractor/#/installation) for details.

To share your wiki, `chronique --export-site <folder>` (`chronique.exe` on Windows) writes a static copy you can host anywhere. It contains your save's data, so only publish it if you are fine with that.

## For developers

The extractors are written in Rust (`crates/`), and the site is plain JavaScript reading Parquet files with DuckDB-WASM (`front/`). See [docs/developers.md](docs/developers.md) for building, the command-line extractors and the release process, and [front/README.md](front/README.md) for the web site.

## Credits and license

Based on [CK3-history-extractor](https://github.com/TCA166/CK3-history-extractor) by TCA166, released under the MIT license (notice kept in [license-upstream-MIT.txt](license-upstream-MIT.txt)).

Chronique is released under the [PolyForm Noncommercial 1.0.0](license.txt) license: you may use, modify and share it for any noncommercial purpose. Commercial use is not permitted without the author's agreement.
