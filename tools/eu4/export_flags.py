"""Build the country flag icons of the Europa Universalis IV web chronicle.

The game ships one flag per country tag as a TGA image (128 x 128). The
front-end only needs small icons, so this script converts each flag to a
128 x 128 PNG and writes an index of the tags that have a flag:

    <game>/gfx/flags/<TAG>.tga   -> <out>/<TAG>.png   (RGBA, 128 x 128)
    written tags                 -> <out>/index.json  (sorted list of tags)

Files that cannot be read are skipped with a warning.

Usage (from the repository root):
    python tools/eu4/export_flags.py --game-path "C:/Program Files (x86)/Steam/steamapps/common/Europa Universalis IV"

Requires Pillow (pip install pillow).
"""

import argparse
import json
import sys
from pathlib import Path

from PIL import Image

ICON_SIZE = 128
REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUT = REPO_ROOT / "front" / "public" / "eu4flags"


def export_flags(flags_dir, out_dir):
    """Write one PNG per readable TGA flag and return the sorted list of written tags."""
    out_dir.mkdir(parents=True, exist_ok=True)
    tags = []
    for source in sorted(flags_dir.glob("*.tga")):
        tag = source.stem
        try:
            with Image.open(source) as img:
                icon = img.convert("RGBA").resize((ICON_SIZE, ICON_SIZE), Image.LANCZOS)
            icon.save(out_dir / f"{tag}.png", optimize=True)
        except (OSError, ValueError) as error:
            print(f"  warning: skipped {source.name}: {error}", file=sys.stderr)
            continue
        tags.append(tag)
    tags.sort()

    index_path = out_dir / "index.json"
    with open(index_path, "w", encoding="utf-8") as handle:
        json.dump(tags, handle, ensure_ascii=False, separators=(",", ":"))
    return tags, index_path


def main():
    parser = argparse.ArgumentParser(
        description="Build the country flag icons of the EU4 chronicle."
    )
    parser.add_argument(
        "--game-path",
        required=True,
        help="EU4 install folder, e.g. "
        '"C:/Program Files (x86)/Steam/steamapps/common/Europa Universalis IV"',
    )
    parser.add_argument(
        "--out",
        default=None,
        help="output folder (default: front/public/eu4flags, relative to the repository root)",
    )
    args = parser.parse_args()

    game_dir = Path(args.game_path)
    out_dir = Path(args.out) if args.out else DEFAULT_OUT
    flags_dir = game_dir / "gfx" / "flags"

    if not game_dir.is_dir():
        print(f"error: game folder not found: {game_dir}", file=sys.stderr)
        return 1
    if not flags_dir.is_dir():
        print(f"error: flags folder not found: {flags_dir}", file=sys.stderr)
        return 1

    print(f"Source: {flags_dir}")
    print(f"Output: {out_dir}")

    tags, index_path = export_flags(flags_dir, out_dir)

    print()
    print("Summary:")
    print(f"  {len(tags)} flags written to {out_dir}")
    print(f"  index: {index_path}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
