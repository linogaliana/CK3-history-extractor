# Chronique: CK3 & EU4 history extractor

[![GitHub Downloads (all assets, all releases)](https://img.shields.io/github/downloads/TCA166/CK3-history-extractor/total)](https://github.com/TCA166/CK3-history-extractor/releases/latest)
[![Example](https://img.shields.io/badge/GitHub_Pages-Output_Example-fuchsia)](https://tca166.github.io/CK3-history-extractor/TCA166's%20history/index.html)
[![Rust Documentation](https://img.shields.io/badge/GitHub_Pages-Documentation-blue)](https://tca166.github.io/CK3-history-extractor/ck3_history_extractor)
[![Tests](https://github.com/TCA166/CK3-history-extractor/actions/workflows/rust.yml/badge.svg)](https://github.com/TCA166/CK3-history-extractor/actions/workflows/rust.yml)

> [!NOTE]
> **Work in progress.** Chronique is under active development: features, pages and file formats still change often, and you may run into bugs. Please report bugs and share ideas in the [issues](https://github.com/linogaliana/CK3-history-extractor/issues/new/choose).

Chronique turns your **Crusader Kings III** and **Europa Universalis IV** save files into a wiki-style encyclopedia of your playthrough. You get your line of rulers, the characters, dynasties, titles, wars and maps, all linked together and readable in your browser.

When both games are present, Chronique merges them into one encyclopedia. A CK3 kingdom and the EU4 country of the same name share a page, so a dynasty's story can run from 1066 to 1821.

![Home page of the encyclopedia](docs/screenshots/home.png)

## Contents

- [Chronique: CK3 \& EU4 history extractor](#chronique-ck3--eu4-history-extractor)
  - [Contents](#contents)
  - [Screenshots](#screenshots)
  - [Features](#features)
  - [Quick start: the Chronique launcher](#quick-start-the-chronique-launcher)
    - [Publishing a static copy](#publishing-a-static-copy)
    - [Launcher options](#launcher-options)
  - [Save files](#save-files)
    - [De-ironmanning a CK3 save](#de-ironmanning-a-ck3-save)
  - [Command-line extractors](#command-line-extractors)
    - [CK3: `ck3_history_extractor`](#ck3-ck3_history_extractor)
    - [EU4: `eu4_history_extractor`](#eu4-eu4_history_extractor)
  - [Mod support](#mod-support)
  - [Development](#development)
    - [Repository layout](#repository-layout)
    - [Building](#building)
    - [Release package](#release-package)
  - [Credits and license](#credits-and-license)

## Screenshots

The screenshots below show the French version of the site. A FR/EN switch in the header changes the language.

| Line of rulers (CK3) | Dynasty chronicle (CK3) |
| --- | --- |
| ![Line of rulers with coat of arms, infobox and de jure map](docs/screenshots/lineage.png) | ![Timeline of reigns, realm size, titles, wars and battles](docs/screenshots/dynasty-chronicle.png) |
| **Political map with a timeline slider (EU4)** | **War page with its battle map (EU4)** |
| ![EU4 political map in 1821](docs/screenshots/eu4-map.png) | ![War page with infobox and battle map](docs/screenshots/eu4-war.png) |

The shared pages link the two games. Here, France lists its rulers from both CK3 and EU4 in one table:

![Shared page for France, with CK3 and EU4 rulers](docs/screenshots/shared-page.png)

## Features

**Crusader Kings III**

- The line of rulers of the player's house, with their reigns, spouses and a family tree.
- One page per character, house, dynasty and title, with coats of arms drawn from the game's own textures.
- A dynasty chronicle: a timeline of reigns, realm size, titles gained and lost, wars and battles, and a map of each reign.
- Political, cultural and religious maps, de jure maps, and the evolution of the map over time.
- Wars with their participants and battles.

**Europa Universalis IV**

- A portal for the player's country, its rulers and its chronicle.
- Pages for every country, province and war. Wars include a battle map and the clauses of the peace treaty.
- A political map with a year slider and playback, and a diplomacy mode.
- Diplomacy and rankings pages.

**Both games**

- Shared pages for states and dynasties that exist in both games, matched by name (see [front/README.md](front/README.md#6-wiki-combiné-ck3-et-eu4) for how to fix a match).
- Search across the whole encyclopedia.
- French and English names, with a FR/EN switch.
- Optional AI-written character biographies. The browser calls the AI provider directly (OpenAI, Anthropic, Mistral, SSPCloud or any OpenAI-compatible address). The access token stays in your browser.
- Player names are never shown on the site.

## Quick start: the Chronique launcher

Chronique is a local launcher that does everything from one window. It reads your saves, extracts them and shows the encyclopedia in your browser. You do not need Python or the command line.

1. Download `Chronique-<version>-windows-x64.zip` from the [latest release](https://github.com/linogaliana/CK3-history-extractor/releases/latest) and unzip it anywhere.
2. Double-click `chronique.exe`. Your browser opens on `http://127.0.0.1:8642/`.
3. Open the **Settings** page (Paramètres, the gear icon in the header) and pick a save file (CK3 or EU4). Chronique runs the extraction, then builds the coats of arms, the map and the flags from your game installation.
4. Close the Chronique window to stop it.

Chronique detects Steam installs and save folders automatically. You can change both on the Settings page, with a native folder picker. You can also switch between campaigns there and set up the AI provider for biographies.

**Where your data goes.** Everything is stored in `Documents\Chronique\`:

- `chronique.json`: the settings.
- `campagnes\<name>\`: one folder per campaign. Each save is extracted twice, with French and English names, into `data\fr\` and `data\en\`, so extraction takes about twice as long. AI biographies are stored in `data\bios\`.
- `assets\`: the images generated from your game installation.

**Ironman saves.** Only text saves are supported. Chronique refuses Ironman (binary) saves and explains why. For CK3, convert the save as described in [De-ironmanning a CK3 save](#de-ironmanning-a-ck3-save). For EU4, play a non-Ironman game.

### Publishing a static copy

`chronique.exe --export-site <dir>` writes a static copy of the site, with the active campaign's data and images. You can upload it to any static host that supports HTTP `Range` requests, such as GitHub Pages, Netlify or nginx (see [front/README.md](front/README.md)).

> **Privacy:** the exported folder contains the data of your save (characters, dynasties, events) and your AI biographies. Publishing it makes that data public.

### Launcher options

```sh
chronique [--port <n>] [--home <dir>] [--site <dir>] [--no-open] [--export-site <dir>]
```

- `--port <n>`: preferred port of the local server (default 8642). If it is busy, Chronique tries the next ports.
- `--home <dir>`: data folder (default `Documents\Chronique`).
- `--site <dir>`: web site folder to serve (default: the `site\` folder next to the executable).
- `--no-open`: do not open the browser at startup.
- `--export-site <dir>`: export the static site and the active campaign's data to `<dir>`, then exit.

## Save files

CK3 saves are in `%USERPROFILE%\Documents\Paradox Interactive\Crusader Kings III\save games\`, and EU4 saves are in `%USERPROFILE%\Documents\Paradox Interactive\Europa Universalis IV\save games\`. Chronique finds both folders on its own.

Compressed saves are fine: the tools detect and decompress them. Binary (Ironman) saves are not. The tools stop with a message instead of failing.

### De-ironmanning a CK3 save

1. Back up your Ironman save file.
2. Run the game in [debug mode](https://ck3.paradoxwikis.com/Console_commands#Enabling_debug_mode) (add `-debug_mode` to the launch options).
3. Load the Ironman save and let the game run for a month, so that it saves the file in debug mode.
4. The save in the save folder is now a text save.

To check, open the file in a text editor. A text save shows readable text with no strange symbols.

## Command-line extractors

The launcher runs two command-line extractors, which you can also use on their own. Build them from source (see [Development](#development)) or take them from the release zip.

### CK3: `ck3_history_extractor`

```sh
ck3_history_extractor <save file> [options]
```

With no arguments, it asks for the save file and the game path. The game path must point to the `game` subfolder of your Crusader Kings III install, for example `".../steamapps/common/Crusader Kings III/game"`.

Main options:

- `--parquet <dir>`: write the data as Parquet tables for the web site (one file per table, plus a `game.json` file). No HTML is rendered.
- `--json-only`: write all the data to a single `ck3_extract.json` file, for other front ends. No HTML is rendered.
- `--game-path <dir>`: load the game's localization and map, so that names and maps are accurate.
- `--language <name>`: language of the localization files when a game path is given.
- `--include <dirs>`: mod folders to read before the game path.
- `--depth <n>`: how far from the players to extract. Played characters have depth 0, their relatives depth 1, and so on.
- `--output <dir>`: where to write the output.
- `--no-interaction`: do not open the output or wait for a key at the end.
- `--help`: all options.

Without `--parquet` or `--json-only`, the extractor writes the original static HTML wiki from the upstream project, with its graphs, family trees and maps (options `--internal`, `--no-vis` and `--dump` apply to it). The [examples](examples/) folder holds an archive of that output.

### EU4: `eu4_history_extractor`

```sh
eu4_history_extractor <save file> --parquet <dir> --game-path "<EU4 install folder>" [--language english]
```

Names are in French by default. Use `--language english` for English names.

## Mod support

Modded CK3 saves should work. Some details may differ from the game when the mods are not loaded. Pass the mod folders with `--include` to fix that. Mods that change title naming or de jure drift in unusual ways may break the tool. If that happens, please open an issue.

The paths given with `--include` and `--game-path` are searched in order for localization and a map definition. The first valid map definition found is used, and the game path is loaded last.

## Development

### Repository layout

- `crates/paradox_core/`: shared save parsing, localization and Parquet export, independent of any game.
- `crates/ck3/`: the CK3 extractor (`ck3_history_extractor`), with its HTML templates in `crates/ck3/templates/`.
- `crates/eu4/`: the EU4 extractor (`eu4_history_extractor`).
- `crates/chronique/`: the Chronique launcher (`chronique`): local server, settings page, save selection and extraction.
- `front/`: the static web site (Vite and DuckDB-WASM). `front/src/core/` is shared, and `front/src/ck3/` and `front/src/eu4/` hold each game's views.
- `tools/`: build and publishing scripts (`build_site.py`, `package_release.py`), and asset exporters for CK3 (coats of arms, map) and EU4 (map, flags).

### Building

On Windows, use the MSVC toolchain:

```sh
cargo +stable-x86_64-pc-windows-msvc build --release --workspace
```

To work on the web site without the launcher, export the data with the extractors, build the map and image assets, then run `npm run dev` in `front/`. See [front/README.md](front/README.md) for each step.

### Release package

From the repository root:

```sh
python tools/package_release.py
```

This runs `npm ci` (if needed) and `npm run build` in `front/`, then `cargo build --release --workspace`. It writes `release/Chronique/` and `release/Chronique-<version>-<platform>.zip`. Options: `--skip-build` (package existing builds only), `--target-dir`, `--out` and `--cargo-toolchain` (for example `+stable-x86_64-pc-windows-msvc`). The personal folders `front/public/{data,coa,map,eu4map,eu4flags}` are never copied into the package.

Pushing a `v*` tag runs the `Chronique release` workflow, which attaches the zip to a GitHub release.

Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits and license

Chronique builds on [CK3-history-extractor](https://github.com/TCA166/CK3-history-extractor) by TCA166, who also wrote [CK2-history-extractor](https://github.com/TCA166/CK2-history-extractor).

Found a bug or have an idea? Please [open an issue](https://github.com/linogaliana/CK3-history-extractor/issues).

This work is licensed under the MIT license. See [license.txt](license.txt).
