"""Convert the Crusader Kings 3 coat of arms textures from DDS to PNG.

The game ships its coat of arms pattern and emblem textures as DDS files
(DXT1/DXT5). The front-end cannot read those, so this script converts them to
PNG files that the browser can draw on a canvas.

Sources (inside the game folder):
    gfx/coat_of_arms/patterns/*.dds        -> <out>/patterns/<stem>.png
    gfx/coat_of_arms/colored_emblems/*.dds -> <out>/emblems/<stem>.png

Each image is decoded to RGBA with its channels kept exactly as stored in the
DDS (no recoloring, no premultiplication). Images larger than --size are
resized to --size x --size with Lanczos resampling.

Files whose PNG already exists and is newer than the DDS are skipped, so
rerunning the script is fast. Use --force to convert everything again.

Usage (from the repository root):
    python tools/ck3/export_coa_textures.py --game-path "C:/Program Files (x86)/Steam/steamapps/common/Crusader Kings III/game"

Requires Pillow (pip install pillow).
"""

import argparse
import sys
from pathlib import Path

from PIL import Image

# Game sub-folder -> output sub-folder.
FOLDERS = {
    "patterns": "patterns",
    "colored_emblems": "emblems",
}


def convert_one(src, dst, size):
    """Convert one DDS file to a PNG file. Raises an exception on failure."""
    with Image.open(src) as img:
        rgba = img.convert("RGBA")
        if rgba.width > size or rgba.height > size:
            rgba = rgba.resize((size, size), Image.LANCZOS)
        dst.parent.mkdir(parents=True, exist_ok=True)
        rgba.save(dst, optimize=True)


def is_up_to_date(src, dst):
    """True when the PNG exists and is newer than its DDS source."""
    return dst.exists() and dst.stat().st_mtime > src.stat().st_mtime


def export_folder(game_dir, out_dir, game_folder, out_folder, size, force):
    """Convert every DDS of one folder. Returns (converted, skipped, failed)."""
    src_dir = game_dir / "gfx" / "coat_of_arms" / game_folder
    dst_dir = out_dir / out_folder
    converted = skipped = failed = 0

    if not src_dir.is_dir():
        print(f"warning: folder not found: {src_dir}", file=sys.stderr)
        return converted, skipped, failed

    for src in sorted(src_dir.iterdir()):
        if src.suffix.lower() != ".dds" or not src.is_file():
            continue
        dst = dst_dir / (src.stem + ".png")

        if not force and is_up_to_date(src, dst):
            skipped += 1
            continue

        try:
            convert_one(src, dst, size)
            converted += 1
        except Exception as exc:  # keep going on a bad texture
            failed += 1
            print(f"warning: cannot convert {src.name}: {exc}", file=sys.stderr)

    return converted, skipped, failed


def main():
    parser = argparse.ArgumentParser(
        description="Convert CK3 coat of arms DDS textures to PNG."
    )
    parser.add_argument(
        "--game-path",
        required=True,
        help="CK3 'game' folder, e.g. "
        '"C:/Program Files (x86)/Steam/steamapps/common/Crusader Kings III/game"',
    )
    parser.add_argument(
        "--out",
        default="front/public/coa",
        help="output folder (default: front/public/coa)",
    )
    parser.add_argument(
        "--size",
        type=int,
        default=256,
        help="maximum width and height of the PNG files (default: 256)",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="convert every file again, even if the PNG is up to date",
    )
    args = parser.parse_args()

    game_dir = Path(args.game_path)
    out_dir = Path(args.out)

    if not game_dir.is_dir():
        print(f"error: game folder not found: {game_dir}", file=sys.stderr)
        return 1

    print(f"Source: {game_dir}")
    print(f"Output: {out_dir}")

    summary = []
    for game_folder, out_folder in FOLDERS.items():
        counts = export_folder(
            game_dir, out_dir, game_folder, out_folder, args.size, args.force
        )
        summary.append((out_folder, counts))

    print()
    print("Summary:")
    for out_folder, (converted, skipped, failed) in summary:
        print(
            f"  {out_folder}: {converted} converted, "
            f"{skipped} skipped, {failed} failed"
        )

    return 0


if __name__ == "__main__":
    sys.exit(main())
