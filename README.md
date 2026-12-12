# CK3-history-extractor

[![GitHub Downloads (all assets, all releases)](https://img.shields.io/github/downloads/TCA166/CK3-history-extractor/total)](https://github.com/TCA166/CK3-history-extractor/releases/latest)
[![Example](https://img.shields.io/badge/GitHub_Pages-Output_Example-fuchsia)](https://tca166.github.io/CK3-history-extractor/TCA166's%20history/index.html)
[![Rust Documentation](https://img.shields.io/badge/GitHub_Pages-Documentation-blue)](https://tca166.github.io/CK3-history-extractor/ck3_history_extractor)
[![Tests](https://github.com/TCA166/CK3-history-extractor/actions/workflows/rust.yml/badge.svg)](https://github.com/TCA166/CK3-history-extractor/actions/workflows/rust.yml)

A program for generating a wikipedia of your CK3 playthrough.
It goes through the lineage of every player in the save file and extracts data about every character, title, religion, culture, etc. it encounters.
It even renders cool graphs that depict your history.
You can preview how you can expect the result to look like in your browser [here](https://tca166.github.io/CK3-history-extractor/TCA166's%20history/index.html)

## Chronique launcher (recommended)

Chronique is a local launcher that runs everything from one window: it reads your saves, extracts them and shows the encyclopedia in your browser. No Python and no command line are needed.

1. Download `Chronique-<version>-windows-x64.zip` from the [latest release](https://github.com/TCA166/CK3-history-extractor/releases/latest) and unzip it anywhere.
2. Double-click `chronique.exe`. Your browser opens on `http://127.0.0.1:8642/`.
3. Go to the **Settings** (Paramètres) page and pick a save file (CK3 or EU4). Chronique runs the extraction, then builds the coats of arms, the map and the flags from your game installation.
4. Your data is stored in `Documents\Chronique\`: settings in `chronique.json`, one folder per campaign under `campagnes\`, and the images generated from the game under `assets\`. Close the Chronique window to stop it.

Steam installs and save folders are detected automatically. Both can be changed from the Settings page, and you can switch between campaigns there.

Each save is extracted twice, once with French and once with English names, into `campagnes\<nom>\data\fr\` and `data\en\`, which roughly doubles the extraction time. The site has a FR/EN switch in its header.

AI-generated biographies are stored in `campagnes/<nom>/data/bios/` and exported with the site.

Only text saves are supported. Ironman (binary) saves are refused with an explanation: convert the save as described in [De-iron-manning your save file](#de-iron-manning-your-save-file), or play a non-ironman game.

### Publishing a static copy

`chronique.exe --export-site <dir>` writes a static copy of the site, with the active campaign's data and images, that you can upload to any static host (see [front/README.md](front/README.md)).

> **Privacy:** the exported folder contains the data of your save (characters, dynasties, events). Publishing it makes that data public. Only publish it if you are comfortable with that.

### Command line options

```sh
chronique [--port <n>] [--home <dir>] [--site <dir>] [--no-open] [--export-site <dir>]
```

- `--port <n>`: preferred port of the local server (default 8642; the following ports are tried if it is busy).
- `--home <dir>`: data folder (default `Documents\Chronique`).
- `--site <dir>`: web site folder to serve (default: the `site\` folder next to the executable).
- `--no-open`: do not open the browser at startup.
- `--export-site <dir>`: export the static site and the active campaign's data to `<dir>`, then exit.

### Building the release package

From the repository root:

```sh
python tools/package_release.py
```

This runs `npm ci` (if needed) and `npm run build` in `front/`, then `cargo build --release --workspace`. It writes `release/Chronique/` and `release/Chronique-<version>-<platform>.zip`. Options: `--skip-build` (package existing builds only), `--target-dir`, `--out` and `--cargo-toolchain` (for example `+stable-x86_64-pc-windows-msvc`). The personal folders `front/public/{data,coa,map,eu4map,eu4flags}` are never copied into the package. Pushing a `chronique-v*` tag runs the `Chronique release` workflow, which attaches the zip to a GitHub release.

## Repository layout

- `crates/paradox_core/` - shared Paradox save-file parsing, localization and Parquet export, independent of any game.
- `crates/ck3/` - the CK3 extractor binary (`ck3_history_extractor`), with its HTML templates in `crates/ck3/templates/`.
- `crates/eu4/` - Europa Universalis IV extractor (`eu4_history_extractor`).
- `crates/chronique/` - the Chronique launcher (`chronique`): local server, web site, save selection and extraction.
- `front/src/core/` - generic front-end code (DuckDB access, UI helpers, search).
- `front/src/ck3/` - CK3-specific front-end code and views.
- `tools/` - build and publishing scripts (`tools/build_site.py`, and `tools/package_release.py` for the Chronique release zip).
- `tools/ck3/` - CK3 asset exporters (coats of arms, map).
- `tools/eu4/` - EU4 map and flag exporters.

## Web front-end

The `front/` directory holds a static site that reads the extracted Parquet tables in the browser with DuckDB-WASM, one folder per game under `front/public/data/`.
See [front/README.md](front/README.md) for how to export the data, build the map assets and run or publish the site.

## Usage

First you will need to decide what version of the program you want to use.
There are three potential versions of the program:

- **Release** - Every now and then I release a new GitHub release that has compiled binaries attached.
    You can simply download those binaries and use them.
    For those unfamiliar with GitHub **[go here](https://github.com/TCA166/CK3-history-extractor/releases/latest)** and this is the version you should honestly use.
- **Dev** - You can also just compile the program from source on your machine of choice. If you have no clue how the rust compilation system works just try running:

    ```sh
    make dependencies
    make cargo
    cp target/release/ck3_history_extractor ./ck3_history_extractor
    ```

- **Legacy** - a Python based script developed way back with no support, but you can access it [here](https://github.com/TCA166/CK3-history-extractor/releases/tag/v1)

After making your choice go find your save file in the format the program accepts.

### Obtaining the save file

In order to use any version of the program you are going to need a text based unzipped CK3 save file.
You can find your save files in your documents directory in ```%USERPROFILE%\Documents\Paradox Interactive\Crusader Kings III\save games\```.
If you are running the game with the default settings chances are the save file is compressed and if the save was for an iron-man run then the save file is saved in their internal binary format.
You will need to convert the save file to the text format if that's the case.

#### De-iron-manning your save file

1. Backup your iron-man save file
2. Run the game in [debug mode](https://ck3.paradoxwikis.com/Console_commands#Enabling_debug_mode) (add -debug_mode to launch options)
3. Load the iron-man save file and let the game run for a month so that it saves the file in debug mode
4. Congrats! your save file in the save file folder is now no longer binary encoded

If you want to make sure that's actually the case, open the file in a text editor and see if you can see any gibberish or weird symbols.
If the save file has no gibberish(non ASCII characters) that means that the save file is ready to go.

The tools detect binary saves and stop with an explanatory message instead of failing obscurely; EU4 ironman saves are not supported, so play a non-ironman game to use them.

#### Save file compression

The save file *may* be compressed.
This is no issue for the program however, it should automatically detect that and decompress the savefile.
A problem however, might arise if the compressed save file was also then iron-man encoded.
In such a case you will need to follow the steps laid out [in the previous section](#de-iron-manning-your-save-file).

### Running the program

You can run the program from the command line or just by double clicking it.
If you ran it with no arguments it will ask you for the path to the file and for the path to the game.
Within the console interface the program should automatically pre-enter the save file path and game path.
You can modify this pre-entered path of course and on some systems this feature might not function.
**It is very important that game path provided points to the ```/game``` subdirectory in your ```Crusader Kings III folder```**.
Otherwise you will receive errors when providing the path.
For users familiar with console environments here are details on that interface:

```sh
./ck3_history_extractor <save file path> <arg1> <arg2> ...
```

And here are the arguments that the utility accepts as of right now:

1. ```--internal``` forces the utility to use the internal templates.
2. ```--depth %d``` sets the maximum depth of the data to retrieve in the save file. The characters you played have depth=0, their relatives have depth=1 and so on.
3. ```--game-path %s``` shows the program where to find your ck3 localization data so that the pages can be completely accurate. Assuming you have the game installed via Steam you can do the following ```--game-path "*YOUR STEAM PATH*/steamapps/common/Crusader Kings III/game"```.
4. ```--no-vis``` disables all forms of visualization within the output
5. ```--language``` toggles which localization files shall be used if the game path is provided
6. ```--output %s``` changes where the output folder will be located
7. ```--include %s``` provides the program with a list of mod directories that the program should retrieve data from. These have higher priority than the game path
8. ```--dump``` makes the tool dump all the extracted data into a json file
9. ```--no-interaction``` disables automatic output opening and exit prompt
10. ```--json-only``` only parses the save file and writes the extracted data to a single JSON file named `ck3_extract.json`, placed in the `--output` directory or the current directory if no output path is given. No HTML is rendered, and no graphs, maps or browser windows are produced. The file has two top-level keys: `players` (the player objects) and `game_state` (the parsed game state). It is meant for external frontends.
11. ```--parquet %s``` writes the extracted data as Parquet files into the given directory (created if missing), one file per entity table, for DuckDB / DuckDB-WASM frontends. Like `--json-only` it skips HTML rendering, and it can be combined with `--json-only` to write both. The files are `characters.parquet`, `titles.parquet`, `faiths.parquet`, `cultures.parquet`, `dynasties.parquet`, `memories.parquet`, `artifacts.parquet`, `traits.parquet`, `players.parquet`, `lineage.parquet`, `active_wars.parquet`, `active_war_participants.parquet`, `active_war_battles.parquet` and `meta.parquet`. Shallow references to other entities become `{id, name}` structs, and deeply nested fields are stored as JSON strings. The files can be queried directly with DuckDB / DuckDB-WASM, for example: `SELECT name, birth FROM 'characters.parquet' WHERE house.id = 5117`. A `game.json` file (`{"game":"ck3"}`) is written alongside them so the web front-end knows which game the folder belongs to.
12. ```--help``` provides a detailed breakdown of the CLI interface

## Mod support

This program should work just fine on modded save files.
Some specific aspects may be represented inaccurately to the in game state, but that can be alleviated with providing the tool with the paths to the mods using the ```include``` argument.
Now naturally very invasive mods allowing for individual country de jure drift, or using weird non standard title naming schemes might break the tool.
If that occurs please do let me know and I shall see what I can do.

### Load order

Internally all provides paths (those added via include and game-path) are handled in the same way.
Iteratively these paths are searched for localization and a valid map definition, with the first path provided being searched almost last.
Once a valid map definition is found this definition is used and is expected to be entirely valid.
The game path is loaded last.

## Output example

You can find output examples in the [examples](examples/) directory.
Just unzip the files contained within and witness the glory of my dynasty!
Additionally I simply deployed the result to GitHub pages meaning you can preview the result [here](https://tca166.github.io/CK3-history-extractor/TCA166's%20history/index.html).

## Other similar tools

- [CK2-history-extractor](https://github.com/TCA166/CK2-history-extractor) is a tool like this for CK2

## Problems

If you encounter any problems please do let me know.
The best way to do that is by creating a new issue on GitHub, this will let me track them better.
This also applies to feature suggestions and general feedback.

## Features

- Each in game entity will get it's own HTML page with data and links to other related entities. Characters will link to their Faith, Culture etc...
- Faith and Culture pages will display graphs showing the amount of deaths of their members through time, which allows for rough tracking of trends within your game
- Dynasty pages will display family trees
- Titles will display de facto maps of their extent if applicable and the game path is provided
- A timeline page with a graphic will display the lifespans of empires and notable events like conquests and falls of notable cities
- A timelapse gif will show the de jure growth of the importance of your line

## Development status

The tool has been rewritten using Rust.
Currently I'm working on new features and bugfixes.
Be sure to star this repository or watch it to get regular updates regarding the process.
If you want to contribute feel free to do so!
Plenty of things to be done, just read [this](./CONTRIBUTING.md).

## License

This work is licensed under the MIT license.
The text of the license is fairly self explanatory, you can find it [here](./license.txt)
