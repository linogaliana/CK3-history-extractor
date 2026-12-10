# Chronique CK3 — front-end

Site statique qui présente l'histoire d'une partie de Crusader Kings 3 (lignée, personnages, titres,
dynasties) à partir des fichiers Parquet produits par l'extracteur. Les données sont lues directement
dans le navigateur grâce à DuckDB-WASM.

## 1. Générer les données

Depuis la racine du dépôt, compiler l'extracteur puis exporter les données de votre sauvegarde :

```sh
cargo +stable-x86_64-pc-windows-msvc build --release
ck3_history_extractor.exe <save.ck3> --parquet front/public/data --no-interaction
```

Le dossier `front/public/data/` est ignoré par Git : les données ne sont jamais versionnées.

## 2. Lancer le site

```sh
cd front
npm install
npm run dev
```

Puis ouvrir l'adresse affichée par Vite (par défaut `http://localhost:5173`).

Pour produire une version statique : `npm run build` (résultat dans `front/dist/`).

## 3. Blasons

Les blasons sont dessinés à partir des textures du jeu. Une seule fois, depuis la racine du dépôt, convertir les textures DDS du jeu en PNG :

```sh
python tools/export_coa_textures.py --game-path "<chemin du dossier game de CK3>"
```

Par exemple : `--game-path "C:/Program Files (x86)/Steam/steamapps/common/Crusader Kings III/game"`.

Les images sont extraites de votre installation du jeu et ne sont pas versionnées : elles sont écrites dans `front/public/coa/`, ignoré par Git.

## 4. Carte

La carte du monde est construite à partir des fichiers de cartes du jeu. Une seule fois, depuis la racine du dépôt :

```sh
python tools/export_map_assets.py --game-path "<chemin du dossier game de CK3>"
```

Les fichiers (`provinces.png`, `provinces.json`, `terrain.jpg`) sont écrits dans `front/public/map/`, ignoré par Git.
