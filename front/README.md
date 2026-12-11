# Chronique CK3 — front-end

Site statique qui présente l'histoire d'une partie de Crusader Kings 3 (lignée, personnages, titres,
dynasties) ou d'Europa Universalis IV (pays, dirigeants, provinces, guerres) à partir des fichiers Parquet produits par les extracteurs. Les données sont lues directement
dans le navigateur grâce à DuckDB-WASM.

## 1. Générer les données

Depuis la racine du dépôt, compiler les extracteurs puis exporter les données de vos sauvegardes. Chaque jeu a son propre dossier, lu côte à côte ; un sélecteur de jeu apparaît dans l'en-tête lorsque plusieurs jeux sont présents :

```sh
cargo +stable-x86_64-pc-windows-msvc build --release -p ck3_history_extractor
cargo +stable-x86_64-pc-windows-msvc build --release -p eu4_history_extractor

ck3_history_extractor.exe <save.ck3> --parquet front/public/data/ck3 --no-interaction
eu4_history_extractor.exe <save.eu4> --parquet front/public/data/eu4 --game-path "<dossier d'installation d'EU4>"
```

- CK3 : `--parquet front/public/data/ck3` écrit les tables Parquet et un fichier `game.json` (`{"game":"ck3"}`) qui indique au site à quel jeu appartiennent les données.
- EU4 : les noms sont en français par défaut ; utiliser `--language english` pour les noms anglais.
- L'ancienne disposition (tables directement dans `front/public/data/`) fonctionne toujours pour un seul jeu.
- Le toolchain `windows-gnu` par défaut peut manquer de `dlltool` ; sur cette installation, utiliser `cargo +stable-x86_64-pc-windows-msvc` comme ci-dessus.

Le dossier `front/public/data/` est ignoré par Git : les données ne sont jamais versionnées.

## 2. Lancer le site

```sh
cd front
npm install
npm run dev
```

Puis ouvrir l'adresse affichée par Vite (par défaut `http://localhost:5173`).

Pour produire une version statique, voir la section 5.

## 3. Blasons

Les blasons sont dessinés à partir des textures du jeu. Une seule fois, depuis la racine du dépôt, convertir les textures DDS du jeu en PNG :

```sh
python tools/ck3/export_coa_textures.py --game-path "<chemin du dossier game de CK3>"
```

Par exemple : `--game-path "C:/Program Files (x86)/Steam/steamapps/common/Crusader Kings III/game"`.

Les images sont extraites de votre installation du jeu et ne sont pas versionnées : elles sont écrites dans `front/public/coa/`, ignoré par Git.

## 4. Carte

La carte du monde est construite à partir des fichiers de cartes du jeu. Une seule fois, depuis la racine du dépôt :

```sh
python tools/ck3/export_map_assets.py --game-path "<chemin du dossier game de CK3>"
```

Les fichiers (`provinces.png`, `provinces.json`, `terrain.jpg`) sont écrits dans `front/public/map/`, ignoré par Git.

Pour Europa Universalis IV, la carte se génère de la même façon (`front/public/eu4map/`, ignoré par Git) :

```sh
python tools/eu4/export_map_assets.py --game-path "<dossier d'installation d'EU4>"
```

## 5. Version statique (publication)

Le site se compile en fichiers statiques dans `front/dist/`. Depuis la racine du dépôt :

```sh
python tools/build_site.py
```

Ce script lance `npm run build`, vérifie que les données et les blasons ou la carte sont présents, puis affiche la taille du résultat.

Pour tester le résultat en local :

```sh
python tools/build_site.py --serve
```

puis ouvrir `http://127.0.0.1:8000`. Ce serveur gère les requêtes HTTP `Range` nécessaires à la lecture des fichiers Parquet ; `python -m http.server` ne les gère pas.

Pour produire une archive zip du site :

```sh
python tools/build_site.py --zip chronique.zip
```

Pour publier, copier le contenu de `front/dist/` sur un hébergement statique qui supporte les requêtes HTTP `Range` : GitHub Pages, Netlify, un serveur nginx, etc. Ouvrir `index.html` directement depuis le disque (`file://`) ne fonctionne pas.

**Attention :** publier ce dossier rend publiques les données de votre sauvegarde (personnages, dynasties, événements, etc.). Ne publiez que si vous en êtes d'accord.
