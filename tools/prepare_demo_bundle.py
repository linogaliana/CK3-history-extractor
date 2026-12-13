"""Zip the data and images of an exported Chronique site for the demo.

The demo site is built by the "Demo site (GitHub Pages)" workflow. That workflow
downloads demo-data.zip from https://minio.lab.sspcloud.fr/lgaliana/data/chronique/demo-data.zip
(DEMO_DATA_URL in .github/workflows/pages.yml) and unzips it into front/dist/,
next to the built front. This script produces that zip from the output of
`chronique.exe --export-site <dir>`.

Usage (from anywhere; the export dir is the only required argument):

    python tools/prepare_demo_bundle.py <export dir>
    python tools/prepare_demo_bundle.py <export dir> --out demo-data.zip

The zip holds only the top-level folders data/, coa/, map/, eu4map/ and
eu4flags/ (those that exist), with paths relative to the export dir. Anything
named .tmp-* is skipped.

Once the zip is uploaded, the content is public: everything in the save that
ends up in data/ becomes readable by anyone. The zip must be uploaded so that
it is served at https://minio.lab.sspcloud.fr/lgaliana/data/chronique/demo-data.zip
(the URL the workflow downloads), then the Demo site workflow is rerun.

Standard library only.
"""

import argparse
import os
import sys
import zipfile
from pathlib import Path

TOP_FOLDERS = ["data", "coa", "map", "eu4map", "eu4flags"]
TMP_PREFIX = ".tmp-"
PAGES_FILE_LIMIT = 100 * 1024 * 1024  # GitHub Pages: 100 MB per file
PAGES_SITE_LIMIT = 900 * 1024 * 1024  # GitHub Pages: 1 GB per site, with some margin
MB = 1024 * 1024


def fail(message):
    print(f"error: {message}", file=sys.stderr)
    sys.exit(1)


def is_tmp(name):
    return name.startswith(TMP_PREFIX)


def collect_files(folder):
    """Return the files below folder, skipping .tmp-* files and folders."""
    files = []
    for root, dirs, names in os.walk(folder):
        dirs[:] = sorted(d for d in dirs if not is_tmp(d))
        for name in sorted(names):
            if not is_tmp(name):
                files.append(Path(root) / name)
    return files


def has_game_json(data_dir):
    for _root, dirs, names in os.walk(data_dir):
        dirs[:] = [d for d in dirs if not is_tmp(d)]
        if "game.json" in names:
            return True
    return False


def main():
    parser = argparse.ArgumentParser(
        description="Zip data/, coa/, map/, eu4map/ and eu4flags/ from a Chronique site export for the demo."
    )
    parser.add_argument("export_dir", help="directory written by chronique.exe --export-site")
    parser.add_argument("--out", default="demo-data.zip", help="output zip file (default: demo-data.zip)")
    args = parser.parse_args()

    export_dir = Path(args.export_dir).resolve()
    if not export_dir.is_dir():
        fail(f"export directory not found: {export_dir}")

    data_dir = export_dir / "data"
    if not data_dir.is_dir():
        fail(f"no data/ folder in {export_dir}: run chronique.exe --export-site on a campaign first")
    if not has_game_json(data_dir):
        fail(f"no game.json found below {data_dir}: the extracted campaign data is missing")

    included = []  # (folder name, list of files)
    for name in TOP_FOLDERS:
        folder = export_dir / name
        if folder.is_dir():
            included.append((name, collect_files(folder)))

    total_size = 0
    print(f"Export: {export_dir}")
    for name, files in included:
        size = sum(f.stat().st_size for f in files)
        total_size += size
        print(f"  {name}/: {len(files)} files, {size / MB:.1f} MB")
        for f in files:
            if f.stat().st_size > PAGES_FILE_LIMIT:
                print(
                    f"warning: {f.relative_to(export_dir).as_posix()} is over 100 MB "
                    "(GitHub Pages limit per file)",
                    file=sys.stderr,
                )
    if total_size > PAGES_SITE_LIMIT:
        print(
            f"warning: uncompressed content is {total_size / MB:.0f} MB, over 900 MB "
            "(GitHub Pages site limit is 1 GB)",
            file=sys.stderr,
        )

    out_path = Path(args.out).resolve()
    with zipfile.ZipFile(out_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for _name, files in included:
            for f in files:
                archive.write(f, arcname=f.relative_to(export_dir).as_posix())

    print(f"Wrote {out_path} ({out_path.stat().st_size / MB:.1f} MB)")
    print()
    print("Reminder: once deployed, this content is public. Everything in the save")
    print("that ends up in data/ becomes readable by anyone who visits the demo site.")
    print()
    print("Next step: upload the zip so that it is served at")
    print("    https://minio.lab.sspcloud.fr/lgaliana/data/chronique/demo-data.zip")
    print("(the URL the workflow downloads, DEMO_DATA_URL in .github/workflows/pages.yml).")
    print("Then rerun the Demo site workflow from the Actions tab.")


if __name__ == "__main__":
    main()
