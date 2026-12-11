"""Build the static version of the Chronique CK3 site and serve it locally.

Run from anywhere (paths are resolved from this script's location):

    python tools/build_site.py                       # npm run build in front/, then checks
    python tools/build_site.py --skip-build          # only check an existing front/dist/
    python tools/build_site.py --zip chronique.zip   # also write a zip of front/dist/
    python tools/build_site.py --serve               # serve front/dist/ on http://127.0.0.1:8000

The site reads its Parquet files with DuckDB-WASM through HTTP Range requests.
The standard library's http.server does not support them, so --serve uses a
small handler that does.

Standard library only.
"""

import argparse
import functools
import http.server
import json
import os
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
FRONT_DIR = REPO_ROOT / "front"
DIST_DIR = FRONT_DIR / "dist"

# Same lists as TABLES and OPTIONAL_TABLES in front/src/ck3/app.js: keep them in sync.
REQUIRED_TABLES = [
    "characters",
    "titles",
    "dynasties",
    "houses",
    "faiths",
    "cultures",
    "memories",
    "artifacts",
    "traits",
    "meta",
    "players",
    "lineage",
]
# Optional table -> feature lost when it is missing.
OPTIONAL_TABLES = {
    "coats_of_arms": "blasons",
    "colors": "blasons",
    "provinces": "carte",
}
FEATURE_TOOLS = {
    "blasons": "tools/ck3/export_coa_textures.py",
    "carte": "tools/ck3/export_map_assets.py",
}

# EU4 datasets (front/dist/data/eu4/ or a legacy front/dist/data/game.json saying "eu4").
# Same lists as front/src/eu4/app.js: keep them in sync.
EU4_REQUIRED_TABLES = [
    "meta",
    "countries",
    "rulers",
    "provinces",
    "province_owners",
    "wars",
    "war_participants",
    "battles",
]
# Optional asset folder -> feature lost when it is missing.
EU4_ASSET_DIR = "eu4map"

# Games of the site: one folder per game under front/dist/data/ (the legacy layout has no folder).
GAMES = {
    "ck3": {
        "label": "Crusader Kings III",
        "tables": REQUIRED_TABLES,
        "extractor": "ck3_history_extractor.exe <save.ck3> --parquet front/public/data/ck3 --no-interaction",
    },
    "eu4": {
        "label": "Europa Universalis IV",
        "tables": EU4_REQUIRED_TABLES,
        "extractor": "eu4_history_extractor.exe <save.eu4> --parquet front/public/data/eu4 --game-path \"<dossier EU4>\"",
    },
}

# Already-compressed formats: storing them in the zip saves CPU without growing the file.
STORED_SUFFIXES = {".parquet", ".png", ".jpg", ".jpeg"}

CHUNK_SIZE = 1024 * 1024
MB = 1024 * 1024


def run_build():
    """Run `npm run build` in front/. Return False on failure."""
    npm = shutil.which("npm")  # resolves npm.cmd on Windows
    if npm is None:
        print("erreur : npm est introuvable. Installez Node.js (https://nodejs.org) puis relancez.",
              file=sys.stderr)
        return False
    print(f"Build du site (npm run build dans {FRONT_DIR}) ...")
    try:
        result = subprocess.run([npm, "run", "build"], cwd=FRONT_DIR)
    except OSError as err:
        print(f"erreur : impossible de lancer npm : {err}", file=sys.stderr)
        return False
    if result.returncode != 0:
        print(f"erreur : le build a échoué (code {result.returncode}).", file=sys.stderr)
        return False
    return True


def iter_dist_files():
    """Return all files under front/dist/, sorted by path."""
    return sorted(path for path in DIST_DIR.rglob("*") if path.is_file())


def read_game(folder):
    """Return the "game" field of folder/game.json, or None when the file is missing or unreadable."""
    try:
        return json.loads((folder / "game.json").read_text(encoding="utf-8")).get("game")
    except (OSError, ValueError, AttributeError):
        return None


def check_features(folder, game):
    """Warn about optional features missing for one game's dataset in folder. Never blocks."""
    if game == "eu4":
        if not (DIST_DIR / EU4_ASSET_DIR).is_dir():
            print(f"attention : carte indisponible (dossier {EU4_ASSET_DIR}/). "
                  'Lancez python tools/eu4/export_map_assets.py --game-path "<dossier EU4>", '
                  "puis relancez le build.", file=sys.stderr)
        return

    # Features that will not work, grouped by feature name.
    lost = {}
    for table, feature in OPTIONAL_TABLES.items():
        if not (folder / f"{table}.parquet").is_file():
            lost.setdefault(feature, []).append(f"table {table}.parquet")
    if not (DIST_DIR / "coa").is_dir():
        lost.setdefault("blasons", []).append("dossier coa/")
    if not (DIST_DIR / "map").is_dir():
        lost.setdefault("carte", []).append("dossier map/")
    for feature, items in lost.items():
        print(f"attention : {feature} indisponibles ({', '.join(items)}). "
              f"Lancez {FEATURE_TOOLS[feature]} --game-path <dossier game de CK3>, "
              "puis relancez le build.", file=sys.stderr)


def check_game(folder, game):
    """Check the mandatory tables of one game in folder. Return False when some are missing."""
    spec = GAMES[game]
    shown = folder.relative_to(REPO_ROOT).as_posix()
    missing = [t for t in spec["tables"] if not (folder / f"{t}.parquet").is_file()]
    if missing:
        print(f"erreur : {spec['label']} : tables obligatoires absentes de {shown}/ : "
              + ", ".join(missing), file=sys.stderr)
        print(f"Exportez d'abord les données vers front/public/data/{game}, par exemple : "
              f"{spec['extractor']} "
              "(puis relancez le build).", file=sys.stderr)
        return False
    print(f"{spec['label']} ({game}) : tables obligatoires présentes.")
    check_features(folder, game)
    return True


def check_dist():
    """Check that front/dist/ holds a complete site. Return False on a blocking error."""
    if not (DIST_DIR / "index.html").is_file():
        print(f"erreur : {DIST_DIR / 'index.html'} introuvable. "
              "Lancez le build sans --skip-build.", file=sys.stderr)
        return False

    data_dir = DIST_DIR / "data"
    # One folder per game: check each of them.
    game_dirs = [game for game in GAMES if (data_dir / game).is_dir()]
    if game_dirs:
        ok = True
        for game in game_dirs:
            if not check_game(data_dir / game, game):
                ok = False
        return ok

    # Legacy layout: tables directly in front/dist/data/, game given by data/game.json (CK3 by default).
    game = read_game(data_dir)
    if game not in GAMES:
        game = "ck3"
    return check_game(data_dir, game)


def print_summary():
    """Print the total size of front/dist/ and its five largest files."""
    files = iter_dist_files()
    sizes = {path: path.stat().st_size for path in files}
    total = sum(sizes.values())
    print(f"Taille de front/dist/ : {total / MB:.1f} Mo ({len(files)} fichiers)")
    print("Fichiers les plus lourds :")
    for path in sorted(files, key=lambda p: sizes[p], reverse=True)[:5]:
        print(f"  {sizes[path] / MB:8.1f} Mo  {path.relative_to(DIST_DIR).as_posix()}")


def write_zip(zip_path):
    """Write front/dist/ as a zip archive, paths relative to dist. Return False on error."""
    zip_path = zip_path.resolve()
    try:
        zip_path.parent.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(zip_path, "w") as archive:
            for path in iter_dist_files():
                if path.resolve() == zip_path:
                    continue
                compress = (zipfile.ZIP_STORED if path.suffix.lower() in STORED_SUFFIXES
                            else zipfile.ZIP_DEFLATED)
                archive.write(path, path.relative_to(DIST_DIR).as_posix(), compress_type=compress)
    except OSError as err:
        print(f"erreur : impossible d'écrire l'archive {zip_path} : {err}", file=sys.stderr)
        return False
    print(f"Archive écrite : {zip_path} ({zip_path.stat().st_size / MB:.1f} Mo)")
    return True


class RangeRequestHandler(http.server.SimpleHTTPRequestHandler):
    """Static file handler with single-range HTTP Range support (needed by DuckDB-WASM)."""

    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".wasm": "application/wasm",
        ".parquet": "application/octet-stream",
        ".js": "text/javascript",
        ".mjs": "text/javascript",
    }

    # Bytes left to send for the current response; None means the whole file.
    _remaining = None

    def parse_range(self, size):
        """Return (start, end), inclusive, for a satisfiable single range.

        Return None when the whole file must be sent (no header, multiple ranges,
        or a malformed header, which is ignored). Raise ValueError when the range
        cannot be satisfied.
        """
        header = self.headers.get("Range")
        if not header or not header.startswith("bytes="):
            return None
        spec = header[len("bytes="):].strip()
        if "," in spec:  # multiple ranges are not supported: serve the full file
            return None
        match = re.fullmatch(r"(\d*)-(\d*)", spec)
        if not match or (not match.group(1) and not match.group(2)):
            return None
        first, last = match.groups()
        if not first:  # suffix range: the last N bytes
            length = int(last)
            if length == 0 or size == 0:
                raise ValueError("empty suffix range")
            return max(size - length, 0), size - 1
        start = int(first)
        end = int(last) if last else size - 1
        if start >= size or end < start:
            raise ValueError("range out of bounds")
        return start, min(end, size - 1)

    def send_head(self):
        path = self.translate_path(self.path)
        if os.path.isdir(path):
            # Directories: listing or index.html redirect, handled by the base class.
            return super().send_head()

        self._remaining = None
        try:
            f = open(path, "rb")
        except OSError:
            self.send_error(http.HTTPStatus.NOT_FOUND, "File not found")
            return None

        try:
            stat = os.fstat(f.fileno())
            size = stat.st_size
            try:
                byte_range = self.parse_range(size)
            except ValueError:
                f.close()
                self.send_response(http.HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return None

            if byte_range is None:
                self.send_response(http.HTTPStatus.OK)
                self.send_header("Content-Length", str(size))
            else:
                start, end = byte_range
                length = end - start + 1
                self.send_response(http.HTTPStatus.PARTIAL_CONTENT)
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
                self.send_header("Content-Length", str(length))
                f.seek(start)
                self._remaining = length

            self.send_header("Content-type", self.guess_type(path))
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Last-Modified", self.date_time_string(stat.st_mtime))
            self.end_headers()
            return f
        except Exception:
            f.close()
            raise

    def copyfile(self, source, outputfile):
        """Stream the body in chunks, limited to the requested range when there is one."""
        try:
            if self._remaining is None:
                shutil.copyfileobj(source, outputfile, CHUNK_SIZE)
                return
            remaining = self._remaining
            while remaining > 0:
                chunk = source.read(min(CHUNK_SIZE, remaining))
                if not chunk:
                    break
                outputfile.write(chunk)
                remaining -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            # The client stopped reading (e.g. a cancelled range request): not an error.
            pass


def serve(host, port):
    """Serve front/dist/ until Ctrl+C. Return an exit code."""
    handler = functools.partial(RangeRequestHandler, directory=str(DIST_DIR))
    try:
        server = http.server.ThreadingHTTPServer((host, port), handler)
    except OSError as err:
        print(f"erreur : impossible d'écouter sur {host}:{port} ({err}). "
              "Essayez un autre --port.", file=sys.stderr)
        return 1
    print(f"Site disponible sur http://{host}:{port}/  (Ctrl+C pour arrêter)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServeur arrêté.")
    finally:
        server.server_close()
    return 0


def main():
    parser = argparse.ArgumentParser(
        description="Construire la version statique du site (front/dist/) et la servir localement."
    )
    parser.add_argument(
        "--skip-build",
        action="store_true",
        help="ne pas lancer npm run build ; vérifier front/dist/ tel quel",
    )
    parser.add_argument(
        "--zip",
        metavar="PATH",
        help="écrire une archive zip du contenu de front/dist/ (ex. chronique.zip)",
    )
    parser.add_argument(
        "--serve",
        action="store_true",
        help="servir front/dist/ en HTTP (avec les requêtes Range) après le build",
    )
    parser.add_argument(
        "--host",
        default="127.0.0.1",
        help="adresse d'écoute du serveur (défaut : 127.0.0.1)",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=8000,
        help="port du serveur (défaut : 8000)",
    )
    args = parser.parse_args()

    if not args.skip_build and not run_build():
        return 1
    if not check_dist():
        return 1

    # Written after the build: Vite empties dist/ when it builds.
    (DIST_DIR / ".nojekyll").touch()

    print()
    print_summary()

    if args.zip and not write_zip(Path(args.zip)):
        return 1

    if args.serve:
        print()
        return serve(args.host, args.port)
    return 0


if __name__ == "__main__":
    sys.exit(main())
