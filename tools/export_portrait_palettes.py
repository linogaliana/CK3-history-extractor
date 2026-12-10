"""Convert the Crusader Kings 3 portrait colour palettes from DDS to PNG.

The game stores the colour palettes used to tint character portraits (hair,
skin and eyes) as DDS files. The front-end cannot read those, so this script
converts them to PNG files that the browser can sample on a canvas.

Sources (inside the game folder):
    gfx/portraits/hair_palette.dds -> <out>/hair_palette.png
    gfx/portraits/skin_palette.dds -> <out>/skin_palette.png
    gfx/portraits/eye_palette.dds  -> <out>/eye_palette.png

Each palette is converted to RGB and keeps its original size (no resizing).

Files whose PNG already exists and is newer than the DDS are skipped, so
rerunning the script is fast. Use --force to convert everything again.

Usage (from the repository root):
    python tools/export_portrait_palettes.py --game-path "C:/Program Files (x86)/Steam/steamapps/common/Crusader Kings III/game"

Requires Pillow (pip install pillow).
"""

import argparse
import sys
from pathlib import Path

from PIL import Image

PALETTES = ["hair_palette", "skin_palette", "eye_palette"]


def convert_one(src, dst):
    """Convert one DDS palette to a PNG file. Raises an exception on failure."""
    with Image.open(src) as img:
        rgb = img.convert("RGB")
        dst.parent.mkdir(parents=True, exist_ok=True)
        rgb.save(dst, optimize=True)


def is_up_to_date(src, dst):
    """True when the PNG exists and is newer than its DDS source."""
    return dst.exists() and dst.stat().st_mtime > src.stat().st_mtime


def main():
    parser = argparse.ArgumentParser(
        description="Convert CK3 portrait colour palettes from DDS to PNG."
    )
    parser.add_argument(
        "--game-path",
        required=True,
        help="CK3 'game' folder, e.g. "
        '"C:/Program Files (x86)/Steam/steamapps/common/Crusader Kings III/game"',
    )
    parser.add_argument(
        "--out",
        default="front/public/portraits",
        help="output folder (default: front/public/portraits)",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="convert every file again, even if the PNG is up to date",
    )
    args = parser.parse_args()

    game_dir = Path(args.game_path)
    out_dir = Path(args.out)
    src_dir = game_dir / "gfx" / "portraits"

    if not game_dir.is_dir():
        print(f"error: game folder not found: {game_dir}", file=sys.stderr)
        return 1

    print(f"Source: {src_dir}")
    print(f"Output: {out_dir}")

    converted = skipped = failed = 0
    for name in PALETTES:
        src = src_dir / f"{name}.dds"
        dst = out_dir / f"{name}.png"

        if not src.is_file():
            failed += 1
            print(f"warning: palette not found: {src}", file=sys.stderr)
            continue

        if not args.force and is_up_to_date(src, dst):
            skipped += 1
            continue

        try:
            convert_one(src, dst)
            converted += 1
        except Exception as exc:  # keep going on a bad palette
            failed += 1
            print(f"warning: cannot convert {src.name}: {exc}", file=sys.stderr)

    print()
    print("Summary:")
    print(f"  portraits: {converted} converted, {skipped} skipped, {failed} failed")

    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
