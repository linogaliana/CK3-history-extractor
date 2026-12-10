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

Pour produire une version statique, voir la section 6.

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

## 5. Avatars

Les portraits des personnages sont des avatars stylisés : le jeu dessine les portraits en 3D et ceux-ci ne figurent pas dans la sauvegarde. Les couleurs de la peau, des cheveux et des yeux sont en revanche lues dans l'ADN de chaque personnage. Une seule fois, depuis la racine du dépôt, convertir les palettes de couleurs du jeu en PNG :

```sh
python tools/export_portrait_palettes.py --game-path "<chemin du dossier game de CK3>"
```

Les palettes (`hair_palette.png`, `skin_palette.png`, `eye_palette.png`) sont écrites dans `front/public/portraits/`, ignoré par Git. Sans ces fichiers, les avatars s'affichent avec des couleurs neutres.

## 6. Version statique (publication)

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
