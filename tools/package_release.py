"""Build the Chronique release package (launcher, extractors and web site) as a zip.

Run from anywhere (paths are resolved from this script's location):

    python tools/package_release.py                        # npm + cargo build, then package
    python tools/package_release.py --skip-build           # only package existing builds
    python tools/package_release.py --cargo-toolchain +stable-x86_64-pc-windows-msvc
    python tools/package_release.py --target-dir D:/cargo-target --out D:/release

The package is written to <out>/Chronique/ and zipped to
<out>/Chronique-<version>-<platform>.zip, where <platform> is windows-x64,
macos-arm64 or linux-x64 (see platform_name()).

front/public/{data,coa,map,eu4map,eu4flags} hold the developer's own save data and
game images. Vite copies front/public/ into front/dist/, so those top-level folders
are left out of the package.

Standard library only.
"""

import argparse
import os
import platform
import re
import shutil
import subprocess
import sys
import time
import zipfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
FRONT_DIR = REPO_ROOT / "front"
DIST_DIR = FRONT_DIR / "dist"
CHRONIQUE_CARGO_TOML = REPO_ROOT / "crates" / "chronique" / "Cargo.toml"
LICENSE_FILE = REPO_ROOT / "license.txt"
UPSTREAM_LICENSE_FILE = REPO_ROOT / "license-upstream-MIT.txt"

IS_WINDOWS = os.name == "nt"
EXE_SUFFIX = ".exe" if IS_WINDOWS else ""
PACKAGE_DIR_NAME = "Chronique"
BINARIES = ["chronique", "ck3_history_extractor", "eu4_history_extractor"]

# Top-level entries of front/dist/ that come from front/public/ and hold personal data.
PERSONAL_DIRS = ["data", "coa", "map", "eu4map", "eu4flags"]

def lisezmoi():
    """Return the LISEZMOI text for the platform this script runs on."""
    if IS_WINDOWS:
        launch = "1. Double-cliquez sur chronique.exe."
        window = "la fenetre de Chronique"
        command = "chronique.exe"
        data_dir = "Documents\\Chronique"
        sep = "\\"
        stop = "7. Pour arreter Chronique, fermez sa fenetre."
    else:
        window = "le terminal"
        command = "./chronique"
        data_dir = "~/Documents/Chronique"
        sep = "/"
        stop = "7. Pour arreter Chronique, fermez le terminal ou appuyez sur Ctrl+C."
        if sys.platform == "darwin":
            launch = (
                "1. macOS bloque les applications non signees. Une seule fois, ouvrez le\n"
                "   Terminal, tapez xattr -dr com.apple.quarantine  puis faites glisser ce dossier\n"
                "   dans la fenetre et appuyez sur Entree. Double-cliquez ensuite sur chronique."
            )
        else:
            launch = (
                "1. Dans un terminal ouvert dans ce dossier, lancez ./chronique (si besoin, rendez\n"
                "   les programmes executables : chmod +x chronique ck3_history_extractor\n"
                "   eu4_history_extractor)."
            )

    return f"""\
CHRONIQUE - encyclopedie de vos parties CK3 et EU4

{launch}
2. Votre navigateur s'ouvre sur http://127.0.0.1:8642/ (si ce port est pris,
   l'adresse exacte est affichee dans {window}).
3. Allez sur la page "Sauvegardes".
4. Choisissez votre sauvegarde (CK3 ou EU4) : Chronique lance l'extraction,
   puis cree les blasons, la carte et les drapeaux a partir de votre installation
   du jeu. Les dossiers Steam et de sauvegardes sont detectes automatiquement ;
   vous pouvez les changer depuis la page "Sauvegardes".
5. Vos donnees sont enregistrees dans {data_dir} (parametres
   chronique.json, dossier campagnes{sep} et dossier assets{sep}).
6. Les sauvegardes ironman (format binaire) ne sont pas prises en charge :
   Chronique le signale. Solution : convertir la sauvegarde en texte (voir la
   section "De-iron-manning" du README du depot), ou jouer une partie non ironman.
{stop}

Confidentialite : la commande "{command} --export-site <dossier>" cree une
copie statique du site avec les donnees de la campagne active (personnages,
dynasties, evenements). Ne publiez ce dossier que si vous etes d'accord pour
rendre ces donnees publiques.
"""


def platform_name():
    if IS_WINDOWS:
        return "windows-x64"
    machine = platform.machine().lower()
    if sys.platform == "darwin":
        return "macos-arm64" if machine in ("arm64", "aarch64") else "macos-x64"
    if sys.platform.startswith("linux"):
        return "linux-x64" if machine in ("x86_64", "amd64") else f"linux-{machine}"
    return sys.platform


def fail(message):
    print(f"Erreur : {message}", file=sys.stderr)
    sys.exit(1)


def run(command, cwd):
    print(f"> {subprocess.list2cmdline(command)}  (dans {cwd})", flush=True)
    if IS_WINDOWS:
        # npm is a .cmd shim on Windows, which only runs through the shell.
        result = subprocess.run(subprocess.list2cmdline(command), cwd=cwd, shell=True)
    else:
        result = subprocess.run(command, cwd=cwd)
    if result.returncode != 0:
        fail(f"la commande a echoue (code {result.returncode}) : {subprocess.list2cmdline(command)}")


def build(target_dir, toolchain):
    if not (FRONT_DIR / "node_modules").is_dir():
        run(["npm", "ci"], FRONT_DIR)
    run(["npm", "run", "build"], FRONT_DIR)

    cargo = ["cargo"]
    if toolchain:
        cargo.append(toolchain)
    cargo += ["build", "--release", "--workspace", "--target-dir", str(target_dir)]
    run(cargo, REPO_ROOT)


def check_inputs(target_dir):
    index = DIST_DIR / "index.html"
    if not index.is_file():
        fail(f"{index} est introuvable : lancez le script sans --skip-build, ou executez "
             "'npm run build' dans front/.")
    for name in BINARIES:
        binary = target_dir / "release" / (name + EXE_SUFFIX)
        if not binary.is_file():
            fail(f"binaire introuvable : {binary} (lancez le script sans --skip-build, ou "
                 "executez 'cargo build --release --workspace').")


def read_version():
    text = CHRONIQUE_CARGO_TOML.read_text(encoding="utf-8")
    match = re.search(r'^version\s*=\s*"([^"]+)"', text, re.MULTILINE)
    if not match:
        fail(f"version introuvable dans {CHRONIQUE_CARGO_TOML}")
    return match.group(1)


def copy_site(destination):
    """Copy front/dist/ to destination, leaving out the personal top-level folders."""
    destination.mkdir(parents=True)
    excluded = []
    for entry in sorted(DIST_DIR.iterdir()):
        if entry.name in PERSONAL_DIRS:
            excluded.append(entry.name)
            continue
        target = destination / entry.name
        if entry.is_dir():
            shutil.copytree(entry, target)
        else:
            shutil.copy2(entry, target)
    if excluded:
        print("Exclu du site (donnees personnelles) : " + ", ".join(excluded))
    else:
        print("Aucun dossier personnel present dans front/dist/.")


def write_zip(package_dir, zip_path):
    """Zip package_dir. Binaries get mode 755 and other files 644, so they stay executable on Unix."""
    if zip_path.exists():
        zip_path.unlink()
    binary_names = {name + EXE_SUFFIX for name in BINARIES}
    with zipfile.ZipFile(zip_path, "w") as archive:
        for path in sorted(package_dir.rglob("*")):
            if not path.is_file():
                continue
            arcname = path.relative_to(package_dir.parent).as_posix()
            info = zipfile.ZipInfo(arcname, date_time=time.localtime(path.stat().st_mtime)[:6])
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3  # Unix
            is_binary = path.parent == package_dir and path.name in binary_names
            info.external_attr = (0o100755 if is_binary else 0o100644) << 16
            archive.writestr(info, path.read_bytes())


def main():
    parser = argparse.ArgumentParser(description="Build the Chronique release zip.")
    parser.add_argument("--skip-build", action="store_true",
                        help="do not run npm or cargo; package existing builds")
    parser.add_argument("--target-dir", type=Path, default=REPO_ROOT / "target",
                        help="cargo target directory (default: <repo>/target)")
    parser.add_argument("--out", type=Path, default=REPO_ROOT / "release",
                        help="output directory (default: <repo>/release)")
    parser.add_argument("--cargo-toolchain", default=None,
                        help='optional rustup toolchain, e.g. "+stable-x86_64-pc-windows-msvc"')
    args = parser.parse_args()

    target_dir = args.target_dir.resolve()
    out = args.out.resolve()

    if not args.skip_build:
        build(target_dir, args.cargo_toolchain)
    check_inputs(target_dir)
    version = read_version()

    package_dir = out / PACKAGE_DIR_NAME
    if package_dir.exists():
        shutil.rmtree(package_dir)
    package_dir.mkdir(parents=True)

    copy_site(package_dir / "site")
    for name in BINARIES:
        shutil.copy2(target_dir / "release" / (name + EXE_SUFFIX), package_dir / (name + EXE_SUFFIX))
    shutil.copy2(LICENSE_FILE, package_dir / "license.txt")
    shutil.copy2(UPSTREAM_LICENSE_FILE, package_dir / "license-upstream-MIT.txt")
    (package_dir / "LISEZMOI.txt").write_text(lisezmoi(), encoding="utf-8")

    zip_path = out / f"Chronique-{version}-{platform_name()}.zip"
    write_zip(package_dir, zip_path)
    size_mb = zip_path.stat().st_size / (1024 * 1024)
    print(f"Paquet ecrit : {zip_path}")
    print(f"Taille : {size_mb:.1f} Mo")


if __name__ == "__main__":
    main()
