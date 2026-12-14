# TODO

## Visualisations

- [ ] Reproduce the visualisations of the upstream project and add them to the frontend (`front/`):
  - Dynasty lineage graph ([`line.svg`](https://tca166.github.io/CK3-history-extractor/TCA166's%20history/line.svg)). The upstream Rust implementation is in `crates/ck3/src/display/graph.rs`.
  - Title/realm timeline ([`timeline.html`](https://tca166.github.io/CK3-history-extractor/TCA166's%20history/timeline.html)). The upstream Rust implementation is in `crates/ck3/src/display/timeline.rs` and `crates/ck3/templates/timelineTemplate.html`.

## Encyclopedia: save data not used yet

Ideas found by reading a CK3 save (1.14, 1452) and an EU4 save (1.37, 1821). Each item names the save block the data comes from.

### CK3

- [ ] Regional struggles (`struggle_manager`): phases and every dated catalyst with the character who caused it. A timeline of the struggle and a list of who moved it forward.
- [ ] Holy orders (`holy_orders`): faith, title, baronies held, employer. A page per order, linked from the faith pages.
- [ ] Legacy of the player's rulers (`played_character.legacy`): score, prestige, piety, dread, tyranny, lifestyle, wars won/lost, activities hosted. A table comparing reigns, richer than `lineage.parquet`.
- [ ] Character page additions:
  - regencies and diarchies (`diarchies`: regent, mandate, date);
  - court positions (`court_positions`: champion, antiquarian, hermit… with hire date);
  - secrets (`secrets`: type, owner, who knows them), maybe behind a spoiler toggle.
- [ ] Current politics of a title: factions and their power (`faction_manager`), schemes (`schemes`).
- [ ] Counties (`county_manager`): development, control, timed modifiers (e.g. "shattered by plague") on the map and county pages.
- [ ] Epidemics: animate the spread on the map (month slider) instead of a static map colored by date.
- [ ] Legends (`legends`) and great holy wars (`religion.great_holy_wars`): empty in the sample save, test with another campaign.

### EU4

- [ ] Generals and admirals (`leader` entries of the country histories: fire, shock, manoeuvre, siege): a page per leader with their career and battles.
- [ ] World chronicle (`flags`: about 90 dated global events, e.g. Columbus, the Reformation, the Dutch revolt): a timeline on the EU4 portal.
- [ ] Great projects (`great_projects`: Suez, Panama and Kiel canals with province and date built).
- [ ] Revolution (`revolution`: date, targets) and rebellions (`rebel_faction`: type, name, culture, religion, leader).
- [ ] Country page: national ideas chosen (`active_idea_groups`), completed missions (`completed_missions`), dated decisions and name changes (`history`: `decision`, `changed_country_name_from`), institution origins (`institution_origin`).
- [ ] Maps of the spread of cultures and religions over time, from `province_history.parquet`.

### Both games

- [ ] A unified world timeline: CK3 epidemics, struggles and accolades, then EU4 flags, HRE, revolution and great projects.
