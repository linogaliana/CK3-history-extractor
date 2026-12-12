"""Build the web assets of the Europa Universalis IV political map.

The game ships its province map as a bitmap whose colours identify provinces.
The front-end cannot read that file directly, so this script turns it into an
image that stores the province id per pixel, and a JSON file that describes
each province (kind and centroid):

    map/provinces.bmp   -> <out>/provinces.png   (province id per pixel, R + 256 * G)
    map/definition.csv  -> <out>/provinces.json  (colour -> id, kind, centroid)
    map/default.map     -> <out>/provinces.json  (sea and lake provinces)

The output has the same size as provinces.bmp (5632 x 2048 in EU4): no downscale.
Unknown colours get id 0.

Usage (from the repository root):
    python tools/eu4/export_map_assets.py --game-path "C:/Program Files (x86)/Steam/steamapps/common/Europa Universalis IV"

Requires Pillow and numpy (pip install pillow numpy).
"""

import argparse
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

# The province map is about 11.5 million pixels: keep Pillow's decompression-bomb guard off.
Image.MAX_IMAGE_PIXELS = None

ID_SPACE = 1 << 16  # province ids fit in 16 bits (R + 256 * G)
COLOUR_SPACE = 1 << 24  # packed r<<16 | g<<8 | b fits in 24 bits

# default.map blocks -> province kind written in provinces.json.
# Every province not listed in one of these blocks is land.
WATER_BLOCKS = {"sea_starts": "sea", "lakes": "lake"}

BLOCK_PATTERN = re.compile(r"(\w+)\s*=\s*\{([^{}]*)\}")


def read_text(path):
    """Read a text file as Windows-1252, the encoding of the EU4 data files."""
    return path.read_text(encoding="cp1252", errors="replace")


def parse_definitions(path):
    """Return {(r, g, b): id} from definition.csv.

    Lines are `province;red;green;blue;name;x`. The header and malformed lines
    are skipped. When two provinces share a colour, the first one wins.
    """
    colours = {}
    with open(path, encoding="cp1252", errors="replace") as handle:
        for line in handle:
            fields = line.rstrip("\r\n").split(";")
            if len(fields) < 4:
                continue
            try:
                pid = int(fields[0])
                rgb = tuple(int(value) for value in fields[1:4])
            except ValueError:
                continue
            if not 0 <= pid < ID_SPACE or any(not 0 <= v <= 255 for v in rgb):
                continue
            colours.setdefault(rgb, pid)
    return colours


def parse_default_map(path):
    """Return {id: kind} for the sea and lake provinces listed in default.map."""
    # Strip comments line by line, then join so that blocks may span several lines.
    text = "\n".join(line.split("#", 1)[0] for line in read_text(path).splitlines())
    kinds = {}
    for match in BLOCK_PATTERN.finditer(text):
        kind = WATER_BLOCKS.get(match.group(1))
        if kind is None:
            continue
        for number in re.findall(r"\d+", match.group(2)):
            kinds[int(number)] = kind
    return kinds


def build_province_ids(bmp_path, colours):
    """Return the province id raster (uint16) at the full resolution of provinces.bmp."""
    with Image.open(bmp_path) as img:
        rgb = np.asarray(img.convert("RGB"))
    print(f"  provinces.bmp: {rgb.shape[1]}x{rgb.shape[0]}")

    keys = rgb[..., 0].astype(np.uint32) << 16
    keys |= rgb[..., 1].astype(np.uint32) << 8
    keys |= rgb[..., 2].astype(np.uint32)
    del rgb

    # Dense colour -> id table: 2**24 entries of uint16 (32 MB). Unknown colours stay 0.
    lut = np.zeros(COLOUR_SPACE, dtype=np.uint16)
    for (r, g, b), pid in colours.items():
        lut[(r << 16) | (g << 8) | b] = pid
    ids = lut[keys]
    del keys, lut

    return np.ascontiguousarray(ids)


def compute_centroids(ids):
    """Return (pixel counts, x sums, y sums) per province id, in pixels."""
    flat = ids.ravel()
    counts = np.bincount(flat, minlength=ID_SPACE)
    rows, cols = np.indices(ids.shape, dtype=np.float32)
    # +0.5 puts the centroid at the centre of the pixel.
    sum_x = np.bincount(flat, weights=cols.ravel() + 0.5, minlength=ID_SPACE)
    sum_y = np.bincount(flat, weights=rows.ravel() + 0.5, minlength=ID_SPACE)
    del rows, cols
    return counts, sum_x, sum_y


def export_map(game_dir, out_dir):
    map_dir = game_dir / "map"
    out_dir.mkdir(parents=True, exist_ok=True)

    print("[1/4] Reading definitions and default.map")
    colours = parse_definitions(map_dir / "definition.csv")
    kinds = parse_default_map(map_dir / "default.map")
    print(f"  {len(colours)} colours, {len(kinds)} sea and lake provinces listed")

    print("[2/4] Province ids")
    ids = build_province_ids(map_dir / "provinces.bmp", colours)
    height, width = ids.shape
    print(f"  {int(np.count_nonzero(ids))} pixels with a known province colour")

    print("[3/4] Centroids and kinds")
    counts, sum_x, sum_y = compute_centroids(ids)
    provinces = {}
    kind_counts = {}
    for pid in np.flatnonzero(counts).tolist():
        if pid == 0:
            continue
        kind = kinds.get(pid, "land")
        n = int(counts[pid])
        provinces[str(pid)] = {
            "kind": kind,
            "x": round(float(sum_x[pid]) / n, 1),
            "y": round(float(sum_y[pid]) / n, 1),
        }
        kind_counts[kind] = kind_counts.get(kind, 0) + 1
    del counts, sum_x, sum_y

    print("[4/4] Writing files")
    # R + 256 * G is the province id, B is unused, alpha is opaque.
    rgba = np.zeros((height, width, 4), dtype=np.uint8)
    rgba[..., 0] = ids & 255
    rgba[..., 1] = ids >> 8
    rgba[..., 3] = 255
    del ids
    provinces_png = out_dir / "provinces.png"
    Image.fromarray(rgba, "RGBA").save(provinces_png, optimize=True)
    del rgba

    provinces_json = out_dir / "provinces.json"
    payload = {"width": width, "height": height, "provinces": provinces}
    with open(provinces_json, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))

    return {"provinces.png": provinces_png, "provinces.json": provinces_json}, kind_counts, len(provinces)


def main():
    parser = argparse.ArgumentParser(
        description="Build the web assets of the EU4 political map."
    )
    parser.add_argument(
        "--game-path",
        required=True,
        help="EU4 install folder, e.g. "
        '"C:/Program Files (x86)/Steam/steamapps/common/Europa Universalis IV"',
    )
    parser.add_argument(
        "--out",
        default="front/public/eu4map",
        help="output folder (default: front/public/eu4map)",
    )
    args = parser.parse_args()

    game_dir = Path(args.game_path)
    out_dir = Path(args.out)

    if not game_dir.is_dir():
        print(f"error: game folder not found: {game_dir}", file=sys.stderr)
        return 1

    required = [
        game_dir / "map" / "provinces.bmp",
        game_dir / "map" / "definition.csv",
        game_dir / "map" / "default.map",
    ]
    missing = [path for path in required if not path.is_file()]
    if missing:
        for path in missing:
            print(f"error: file not found: {path}", file=sys.stderr)
        return 1

    print(f"Source: {game_dir}")
    print(f"Output: {out_dir}")

    written, kind_counts, total = export_map(game_dir, out_dir)

    print()
    print("Summary:")
    for name, path in written.items():
        size_mb = path.stat().st_size / (1024 * 1024)
        print(f"  {path} ({size_mb:.1f} MB)")
    print(f"  {total} provinces:")
    for kind in sorted(kind_counts):
        print(f"    {kind}: {kind_counts[kind]}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
