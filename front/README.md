# Chronique CK3 — front-end

Site statique qui présente l'histoire d'une partie de Crusader Kings 3 (lignée, personnages, titres,
dynasties) ou d'Europa Universalis IV (pays, dirigeants, provinces, guerres) à partir des fichiers Parquet produits par les extracteurs. Les données sont lues directement
dans le navigateur grâce à DuckDB-WASM.

## 0. Le plus simple : Chronique

Pour un usage courant, utilisez le lanceur **chronique.exe** (voir la section « Getting started » du README principal). Il fait automatiquement les étapes 1, 3 et 4 de ce document (extraction des données, blasons, carte et drapeaux) depuis la page « Paramètres » du site, sans Python ni ligne de commande.

Les sections suivantes restent utiles pour le développement. Les scripts Python de `tools/` sont conservés pour le développement ; les utilisateurs finaux n'en ont plus besoin.

## 1. Générer les données

Depuis la racine du dépôt, compiler les extracteurs puis exporter les données de vos sauvegardes. Chaque jeu a son propre dossier ; lorsque les deux sont présents, le site les réunit dans une même encyclopédie (voir plus bas) :

```sh
cargo +stable-x86_64-pc-windows-msvc build --release -p ck3_history_extractor
cargo +stable-x86_64-pc-windows-msvc build --release -p eu4_history_extractor

ck3_history_extractor.exe <save.ck3> --parquet front/public/data/ck3 --no-interaction
eu4_history_extractor.exe <save.eu4> --parquet front/public/data/eu4 --game-path "<dossier d'installation d'EU4>"
```

- CK3 : `--parquet front/public/data/ck3` écrit les tables Parquet et un fichier `game.json` (`{"game":"ck3"}`) qui indique au site à quel jeu appartiennent les données.
- EU4 : les noms sont en français par défaut ; utiliser `--language english` pour les noms anglais.
- L'ancienne disposition (tables directement dans `front/public/data/`) fonctionne toujours pour un seul jeu.

**Site bilingue (français / anglais).** Les données se rangent par langue : `front/public/data/fr/<jeu>/` et `front/public/data/en/<jeu>/`. Extraire deux fois la même sauvegarde, avec `--language french` puis `--language english`, vers ces deux dossiers. Le site cherche d'abord les données dans la langue courante, puis dans l'autre, puis dans l'ancien dossier `data/<jeu>/`. L'interrupteur **FR / EN** de l'en-tête choisit la langue (il est mémorisé dans le navigateur).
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

Les drapeaux des pays EU4 se génèrent de la même façon (`front/public/eu4flags/`, ignoré par Git) : 128 × 128 px en PNG, plus un `index.json` listant les balises disponibles. Les pays sans drapeau affichent leur couleur de carte.

```sh
python tools/eu4/export_flags.py --game-path "<dossier d'installation d'EU4>"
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

### Version de démonstration

Compiler avec la variable `VITE_DEMO=1` produit la version de démonstration, depuis `front/` :

```sh
VITE_DEMO=1 npm run build
```

Le site est le même, avec en plus une fenêtre de présentation affichée à la première visite et un lien « À propos de cette démo » dans la barre latérale. C’est cette version que le workflow GitHub Pages publie.

## 6. Wiki combiné (CK3 et EU4)

Quand les données des deux jeux sont présentes (`front/public/data/ck3/` et `front/public/data/eu4/`), le site les charge ensemble : il n’y a plus de sélecteur de jeu. Chaque page affiche en haut à droite un médaillon par jeu qui l’alimente (couronne rouge pour CK3, caravelle bleue pour EU4), et la page d’accueil présente les deux jeux.

Les **pages communes** relient des éléments de même nom :

- **Pays (états)** : un royaume, un empire ou un duché de CK3 et le pays EU4 du même nom. Route `#/etat/<TAG>`, index sur `#/etats`.
- **Dynasties** : une maison ou une dynastie de CK3 et la dynastie EU4 du même nom. Route `#/dynastie/h<id maison>` ou `#/dynastie/d<id dynastie>`.

Les noms sont comparés sans accents, sans casse et sans particule initiale (« de », « de la », « von », « van », « d’ », etc.) : « de Valois » et « Valois » correspondent. Une correspondance erronée ou manquante se corrige dans `front/public/data/correspondances.json`, qui n’est pas versionné et est optionnel. Il contient deux tables :

- `etats` : associe un tag EU4 à une clé de titre CK3 (forcer la correspondance) ou à `null` (supprimer la correspondance automatique) ;
- `dynasties` : associe un nom de dynastie EU4 à un nom de maison ou de dynastie CK3 (ou à `null` pour la supprimer).

Exemple :

```json
{
  "etats": {
    "FRA": "k_france",
    "XYZ": null
  },
  "dynasties": {
    "de Valois": "Valois",
    "Foo": null
  }
}
```

Les corrections prévalent sur les correspondances automatiques. Un fichier absent ou invalide est ignoré ; le site fonctionne alors sans corrections. Les clés inconnues sont ignorées. La page `#/etats` liste toutes les pages communes.
