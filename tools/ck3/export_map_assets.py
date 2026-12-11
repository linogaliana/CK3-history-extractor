"""Build the web assets of the Crusader Kings 3 world map.

The game ships its map as several large files. The front-end cannot read
those, so this script turns them into a few images and a JSON file that the
"Carte" page draws on top of each other:

    map_data/provinces.png        -> <out>/provinces.png   (province id per pixel)
    map_data/definition.csv       -> <out>/provinces.json  (province names)
    map_data/default.map          -> <out>/provinces.json  (province kinds)
    gfx/map/terrain/colormap.dds  -> <out>/terrain.jpg     (terrain colours)
    map_data/heightmap.png        -> <out>/terrain.jpg     (relief shading)
    map_data/rivers.png           -> <out>/terrain.jpg     (rivers and water)

Every file uses the same grid: --width x --width/2 pixels (4608 x 2304 by
default, half the resolution of the game's province map).

Usage (from the repository root):
    python tools/ck3/export_map_assets.py --game-path "C:/Program Files (x86)/Steam/steamapps/common/Crusader Kings III/game"

Requires Pillow and numpy (pip install pillow numpy).
"""

import argparse
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

# The province map is about 85 million pixels: well above Pillow's safety limit.
Image.MAX_IMAGE_PIXELS = None

SOURCE_WIDTH = 9216  # width of map_data/provinces.png and map_data/rivers.png
SOURCE_HEIGHT = SOURCE_WIDTH // 2
ID_SPACE = 1 << 16  # province ids fit in 16 bits
COLOUR_SPACE = 1 << 24  # packed r<<16 | g<<8 | b fits in 24 bits

WATER_COLOR = np.array([0x2B, 0x4A, 0x5E], dtype=np.float32)
RIVER_COLOR = np.array([0x3D, 0x6E, 0x8C], dtype=np.float32)
WATER_BLEND = 0.75  # share of the flat water colour over water terrain
RIVER_MAX_INDEX = 254  # palette indices below this are river pixels
HILLSHADE_Z = 60.0  # vertical exaggeration applied to normalised heights
LIGHT_AZIMUTH = 315.0  # compass degrees: light comes from the north-west
LIGHT_ALTITUDE = 45.0  # degrees above the horizon

# default.map classes -> kind written in provinces.json.
KIND_BY_CLASS = {
    "sea_zones": "sea",
    "impassable_seas": "sea",
    "lakes": "lake",
    "impassable_mountains": "impassable",
    "river_provinces": "river",
}

CLASS_PATTERN = re.compile(r"(\w+)\s*=\s*(RANGE|LIST)\s*\{([^}]*)\}", re.IGNORECASE)


def read_text(path):
    """Read a text file: UTF-8 (with or without BOM), else Latin-1."""
    raw = path.read_bytes()
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode("latin-1")


def parse_definitions(path):
    """Return ({(r, g, b): id}, {id: name}) from definition.csv.

    Lines are `id;r;g;b;name;x;`. Malformed lines are skipped.
    """
    colours = {}
    names = {}
    for line in read_text(path).splitlines():
        fields = line.split(";")
        if len(fields) < 5:
            continue
        try:
            pid = int(fields[0])
            rgb = tuple(int(value) for value in fields[1:4])
        except ValueError:
            continue
        if not 0 <= pid < ID_SPACE or any(not 0 <= v <= 255 for v in rgb):
            continue
        colours.setdefault(rgb, pid)
        names[pid] = fields[4].strip()
    return colours, names


def parse_default_map(path):
    """Return {id: kind} for the province classes listed in default.map."""
    # Strip comments line by line, then join so that blocks may span lines.
    text = "\n".join(line.split("#", 1)[0] for line in read_text(path).splitlines())
    kinds = {}
    for match in CLASS_PATTERN.finditer(text):
        kind = KIND_BY_CLASS.get(match.group(1).lower())
        if kind is None:
            continue
        numbers = [int(n) for n in re.findall(r"-?\d+", match.group(3))]
        if match.group(2).upper() == "RANGE":
            ids = []
            for i in range(0, len(numbers) - 1, 2):
                ids.extend(range(numbers[i], numbers[i + 1] + 1))
        else:
            ids = numbers
        for pid in ids:
            if 0 <= pid < ID_SPACE:
                kinds[pid] = kind
    return kinds


def build_province_ids(provinces_png, colours, factor):
    """Return the province id raster (uint16), nearest-downscaled by `factor`."""
    with Image.open(provinces_png) as img:
        rgb = np.asarray(img.convert("RGB"))
    print(f"  provinces.png: {rgb.shape[1]}x{rgb.shape[0]}")

    keys = rgb[..., 0].astype(np.uint32) << 16
    keys |= rgb[..., 1].astype(np.uint32) << 8
    keys |= rgb[..., 2]
    del rgb

    # Dense colour -> id table: 2**24 entries of uint16 (32 MB). Unknown colours stay 0.
    lut = np.zeros(COLOUR_SPACE, dtype=np.uint16)
    for (r, g, b), pid in colours.items():
        lut[(r << 16) | (g << 8) | b] = pid
    ids = lut[keys]
    del keys, lut

    return np.ascontiguousarray(ids[::factor, ::factor])


def compute_centroids(ids):
    """Return (pixel counts, x sums, y sums) per province id, in output pixels."""
    flat = ids.ravel()
    counts = np.bincount(flat, minlength=ID_SPACE)
    rows, cols = np.indices(ids.shape, dtype=np.float32)
    # +0.5 puts the centroid at the centre of the pixel.
    sum_x = np.bincount(flat, weights=cols.ravel() + 0.5, minlength=ID_SPACE)
    sum_y = np.bincount(flat, weights=rows.ravel() + 0.5, minlength=ID_SPACE)
    del rows, cols
    return counts, sum_x, sum_y


def load_heightmap(path, width, height):
    """Return the heightmap as float32 in 0..1, block-averaged to (height, width)."""
    with Image.open(path) as img:
        raw = np.asarray(img)
    if raw.ndim != 2:
        raise ValueError(f"heightmap is not a greyscale image: {path}")
    factor = raw.shape[1] // width
    if raw.shape != (height * factor, width * factor):
        raise ValueError(f"heightmap size {raw.shape} does not match the output grid")
    small = raw.reshape(height, factor, width, factor).mean(axis=(1, 3), dtype=np.float32)
    del raw
    return small / 65535.0


def hillshade(height_map):
    """Return the shade (0..1) of a heightmap normalised to 0..1."""
    d_east = np.gradient(height_map, axis=1) * HILLSHADE_Z
    d_south = np.gradient(height_map, axis=0) * HILLSHADE_Z
    d_north = -d_south

    slope = np.arctan(np.hypot(d_east, d_north))
    aspect = np.arctan2(d_north, d_east)

    zenith = np.radians(90.0 - LIGHT_ALTITUDE)
    # Compass azimuth (0 = north, clockwise) -> maths angle (0 = east, counter-clockwise).
    azimuth = np.radians(90.0 - LIGHT_AZIMUTH)
    shade = np.cos(zenith) * np.cos(slope) + np.sin(zenith) * np.sin(slope) * np.cos(
        azimuth - aspect
    )
    return np.clip(shade, 0.0, 1.0).astype(np.float32)


def build_terrain(colormap_dds, height_map, water_mask, river_mask, width, height):
    """Return the RGB uint8 terrain background."""
    with Image.open(colormap_dds) as img:
        resized = img.convert("RGB").resize((width, height), Image.LANCZOS)
        cmap = np.asarray(resized, dtype=np.float32)
    del resized

    shade = hillshade(height_map)
    terrain = cmap * (0.75 + 0.25 * shade)[..., None]
    del cmap, shade

    water = water_mask[..., None]
    terrain = np.where(
        water, (1.0 - WATER_BLEND) * terrain + WATER_BLEND * WATER_COLOR, terrain
    )
    terrain = np.where(river_mask[..., None], RIVER_COLOR, terrain)
    return np.clip(terrain + 0.5, 0, 255).astype(np.uint8)


def print_river_histogram(indices):
    """Print the six most frequent palette indices, to check the river threshold."""
    hist = np.bincount(indices.ravel(), minlength=256)
    total = hist.sum()
    print("  most frequent palette indices in rivers.png:")
    for index in np.argsort(hist)[::-1][:6]:
        share = 100.0 * hist[index] / total
        print(f"    index {int(index):3d}: {int(hist[index])} pixels ({share:.2f}%)")


def export_map(game_dir, out_dir, width, height):
    map_dir = game_dir / "map_data"
    colormap = game_dir / "gfx" / "map" / "terrain" / "colormap.dds"
    factor = SOURCE_WIDTH // width
    out_dir.mkdir(parents=True, exist_ok=True)

    print("[1/6] Reading definitions")
    colours, names = parse_definitions(map_dir / "definition.csv")
    kinds = parse_default_map(map_dir / "default.map")
    print(f"  {len(colours)} colours, {len(kinds)} classified provinces")

    print("[2/6] Province ids and centroids")
    ids = build_province_ids(map_dir / "provinces.png", colours, factor)
    if ids.shape != (height, width):
        raise ValueError(f"province raster is {ids.shape}, expected {(height, width)}")
    counts, sum_x, sum_y = compute_centroids(ids)

    provinces = {}
    kind_counts = {}
    for pid in np.flatnonzero(counts).tolist():
        if pid == 0:
            continue
        kind = kinds.get(pid, "land")
        n = int(counts[pid])
        provinces[str(pid)] = {
            "name": names.get(pid, ""),
            "kind": kind,
            "x": round(float(sum_x[pid]) / n, 1),
            "y": round(float(sum_y[pid]) / n, 1),
        }
        kind_counts[kind] = kind_counts.get(kind, 0) + 1
    del counts, sum_x, sum_y

    packed = np.zeros((height, width, 3), dtype=np.uint8)
    packed[..., 0] = ids & 255
    packed[..., 1] = ids >> 8
    provinces_png = out_dir / "provinces.png"
    Image.fromarray(packed).save(provinces_png, optimize=True)
    del packed

    provinces_json = out_dir / "provinces.json"
    payload = {"width": width, "height": height, "provinces": provinces}
    with open(provinces_json, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
    print(f"  {len(provinces)} provinces written")

    print("[3/6] Water and rivers")
    water_lut = np.zeros(ID_SPACE, dtype=bool)
    for pid, kind in kinds.items():
        if kind in ("sea", "lake"):
            water_lut[pid] = True
    water_mask = water_lut[ids]
    del water_lut, ids

    with Image.open(map_dir / "rivers.png") as img:
        rivers = np.asarray(img)
    if rivers.shape != (SOURCE_HEIGHT, SOURCE_WIDTH):
        raise ValueError(f"rivers.png is {rivers.shape}, expected {(SOURCE_HEIGHT, SOURCE_WIDTH)}")
    if rivers.ndim != 2:
        raise ValueError("rivers.png is not a palette image")
    rivers = rivers[::factor, ::factor]
    print_river_histogram(rivers)
    river_mask = rivers < RIVER_MAX_INDEX
    print(f"  river pixels: {int(river_mask.sum())}")
    del rivers

    print("[4/6] Heightmap and terrain colours")
    height_map = load_heightmap(map_dir / "heightmap.png", width, height)

    print("[5/6] Terrain background")
    terrain = build_terrain(colormap, height_map, water_mask, river_mask, width, height)
    del height_map, water_mask, river_mask

    print("[6/6] Writing files")
    terrain_jpg = out_dir / "terrain.jpg"
    Image.fromarray(terrain).save(terrain_jpg, "JPEG", quality=85, optimize=True)
    del terrain

    return {
        "provinces.png": provinces_png,
        "provinces.json": provinces_json,
        "terrain.jpg": terrain_jpg,
    }, kind_counts


def main():
    parser = argparse.ArgumentParser(
        description="Build the web assets of the CK3 world map."
    )
    parser.add_argument(
        "--game-path",
        required=True,
        help="CK3 'game' folder, e.g. "
        '"C:/Program Files (x86)/Steam/steamapps/common/Crusader Kings III/game"',
    )
    parser.add_argument(
        "--out",
        default="front/public/map",
        help="output folder (default: front/public/map)",
    )
    parser.add_argument(
        "--width",
        type=int,
        default=4608,
        help="width of the output images in pixels; the height is half of it "
        "(default: 4608). Must divide 9216.",
    )
    args = parser.parse_args()

    game_dir = Path(args.game_path)
    out_dir = Path(args.out)
    width = args.width
    height = width // 2

    if not game_dir.is_dir():
        print(f"error: game folder not found: {game_dir}", file=sys.stderr)
        return 1
    if width <= 0 or SOURCE_WIDTH % width != 0:
        print(f"error: --width must divide {SOURCE_WIDTH}", file=sys.stderr)
        return 1

    required = [
        game_dir / "map_data" / "definition.csv",
        game_dir / "map_data" / "default.map",
        game_dir / "map_data" / "provinces.png",
        game_dir / "map_data" / "rivers.png",
        game_dir / "map_data" / "heightmap.png",
        game_dir / "gfx" / "map" / "terrain" / "colormap.dds",
    ]
    missing = [path for path in required if not path.is_file()]
    if missing:
        for path in missing:
            print(f"error: file not found: {path}", file=sys.stderr)
        return 1

    print(f"Source: {game_dir}")
    print(f"Output: {out_dir} ({width}x{height})")

    written, kind_counts = export_map(game_dir, out_dir, width, height)

    print()
    print("Summary:")
    for name, path in written.items():
        size_mb = path.stat().st_size / (1024 * 1024)
        print(f"  {path} ({size_mb:.1f} MB)")
    print("  provinces per kind:")
    for kind in sorted(kind_counts):
        print(f"    {kind}: {kind_counts[kind]}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
