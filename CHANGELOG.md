# Changelog

What changed in each release of Chronique. Downloads are on the [releases page](https://github.com/linogaliana/CK3-history-extractor/releases).

New pages only appear after you extract your saves again from the Settings page: older extractions do not contain their data.

## Unreleased

### New pages

- **Knightly accolades (CK3).** A list of every accolade of the campaign, sortable by glory and filterable by attribute, and an article per accolade: its attributes, its liege, the current knight, the designated successor and every knight who held it, with dates. Character pages get a "Distinctions" section.
- **Epidemics (CK3).** A list of the epidemics the save remembers (only the recent ones are kept by the game), and an article per epidemic: type, intensity, origin, a map of its spread coloured by date of infection, the provinces it reached and the characters it infected.
- **Holy Roman Empire (EU4).** The current emperor, the electors, the list of every emperor since the first election with the length of each reign, and the years each country held the crown.

### Improvements

- **Great powers (EU4).** The ranking of the great powers at the top of the Rankings page, and the rank on the page of each great power.
- **Province history (EU4).** Province pages tell their history: changes of culture and religion, buildings built and destroyed, development, renaming, entry into the Holy Roman Empire. A "Notable people" section lists the advisors born there.
- **Faster start.** The database engine and the game data now load in parallel, and a message shows while the engine starts.
- **Demo.** Faster loading, a custom address (chronique.linogaliana.fr), and a badge next to each page title with the release in which the page appeared.

## v0.1.4 (2026-12-13)

### New

- **Demo site.** A public demo built from a sample CK3 campaign and a sample EU4 campaign, with a welcome dialog and examples of AI biographies.
- **Installation page.** Step-by-step instructions for each system, with the Windows SmartScreen warning explained.
- **macOS and Linux builds**, next to the Windows one. The folder picker works on macOS and Linux, Linux save folders are found, and a path can be typed when the picker is not available.
- **EU4 ruler pages**, with personality, culture, religion and an introduction, and an AI biography.
- **EU4 country histories written by AI**, using diplomacy, economy and trade, and maps of the country's territory at several dates.
- **CK3 government.** Character pages show the form of government, the laws, the council and the line of succession.
- **CK3 dynasty lands**, a map of the lands of the dynasty with when and how they were acquired.
- **CK3 chronicle:** captivities of rulers, house rivalries and feuds.

### Improvements

- The dynasty tree has an indented outline view that can be folded.
- Rulers' succession labels are punctuated according to the language.
- The AI provider settings preselect a model from the provider's address.

### Fixes

- A failed extraction no longer leaves an empty campaign in the launcher.

## v0.1.3 (2026-12-12)

### Improvements

- The Ironman warning in Settings links to a detailed explanation of how to turn an Ironman save into a text save.
- The SSPCloud AI provider preselects a default model when the saved one is not available.
- The release zip is attached to a release created from the GitHub web interface.

### Fixes

- Width of the folder tables in Settings.

## v0.1.2 (2026-12-12)

### New

- **AI biographies.** Chronique can write the biography of a character from the facts of the game, with the AI provider of your choice. The API key stays in your browser. A connection test checks the provider settings.
- **French and English.** The site and the extracted data exist in both languages, with a FR/EN switch.
- **EU4 peace treaties.** The war pages show the clauses of the peace that ended the war.

### Improvements

- The launcher page is now called Settings, opened with the gear in the header. Campaigns are shown in a table, folders can be chosen with the system's folder picker, and a warning explains that Ironman saves cannot be read.
- The cause of death of characters is fully translated.
- Default title names follow the extraction language.

### Privacy

- Player account names are never exported, nor shown on the site.

### License

- Chronique is now released under the PolyForm Noncommercial 1.0.0 license. The MIT notice of the upstream project is kept.

## v0.1.1 (2026-12-12)

### New

- **Chronique launcher.** A single program, `chronique.exe`, opens the wiki in your browser. Its Saves page finds your game installs and saves, extracts them in the background and builds the maps, coats of arms and flags from your game files. No Python is needed any more.
- **EU4 chronicle** of the country played.
- **CK3 character pages** show a map of the titles held, by rank.

### Improvements

- The Wars page has a sortable column with the total losses of EU4 wars.
- Chronicle tables can be filtered. CK3 wars show their start and end.
- Saves from newer game versions are read more tolerantly: unreadable parts are skipped and reported instead of stopping the extraction.

### Fixes

- Binary (Ironman) saves are detected and stop the extraction with a clear message.

## v0.1.0 (2026-12-12)

### New

- **Europa Universalis IV.** A new extractor reads EU4 saves. The wiki gets an EU4 portal and pages for countries, rulers, provinces, wars and battles, a political map, a diplomatic map, diplomacy and rankings.
- **Both games in one wiki.** CK3 and EU4 campaigns are served side by side, with a shared search, a shared wars page and common pages linking a CK3 realm or dynasty to its EU4 successor. Medallions show which game feeds each page.

## v0.0.1 (2026-12-11)

First release of Chronique, a fork of [CK3-history-extractor](https://github.com/TCA166/CK3-history-extractor) by TCA166 that turns a Crusader Kings III save into a Wikipedia-style wiki in the browser.

- Pages for characters, titles, dynasties, houses and the lineage of the player's rulers, with coats of arms and Wikipedia-style infoboxes.
- Dynasty family tree and dynasty chronicle with a timeline of reigns.
- Interactive world map, a map of the evolution of realms over time, and locator maps in the infoboxes.
- Search across characters, titles and dynasties.
- The data is extracted to Parquet files and read in the browser with DuckDB-WASM.
