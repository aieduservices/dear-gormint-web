"""Check the ward tiles against the source polygons: random points must lie in the same ward in both.

Usage: python check_wards.py --raw <downloads> --out <staging folder> [--n 400]
"""
import argparse
import gzip
import json
import math
import random
import sys
from pathlib import Path

import duckdb
import mapbox_vector_tile as mvt
from pmtiles.reader import MmapSource, Reader

from ward_data import body_aliases, config, wardnum


def inside(x, y, ring):
    odd, j = False, len(ring) - 1
    for i, a in enumerate(ring):
        b = ring[j]
        if (a[1] > y) != (b[1] > y) and x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]:
            odd = not odd
        j = i
    return odd


class Tiles:
    def __init__(self, path):
        self.reader = Reader(MmapSource(open(path, "rb")))
        self.zoom = self.reader.header()["max_zoom"]

    def at(self, lat, lon):
        n = 2 ** self.zoom
        x = (lon + 180) / 360 * n
        y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
        raw = self.reader.get(self.zoom, int(x), int(y))
        if not raw:
            return []
        layer = mvt.decode(gzip.decompress(raw), default_options={"y_coord_down": True})["wards"]
        px, py = x % 1 * layer["extent"], y % 1 * layer["extent"]
        found = []
        for f in layer["features"]:
            g = f["geometry"]
            polygons = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
            if sum(inside(px, py, ring) for polygon in polygons for ring in polygon) % 2:
                found.append(f["properties"]["uid"])
        return found


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--raw", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--n", type=int, default=400)
    a = parser.parse_args()
    lookup = json.loads((a.out / "census-to-lgd.json").read_text(encoding="utf-8")) | body_aliases()
    replaced = {x["body"] for x in config()["fallback"]} | {"276400"} | set(config().get("bodyOnly", {}))
    db = duckdb.connect()
    db.execute("install spatial; load spatial")
    rows = db.execute(
        "select ulbcode, wardcode, st_y(p), st_x(p) from (select ulbcode, wardcode, st_pointonsurface(geometry) p "
        "from read_parquet(?) where ulbcode is not null)", [str(a.raw / "boundaries" / "SBM_Wards.parquet")]).fetchall()
    rows = [(lookup[str(c)], wardnum(w), lat, lon) for c, w, lat, lon in rows if str(c) in lookup and wardnum(w)]
    rows = [r for r in rows if r[0] not in replaced]
    tiles, good, bad = Tiles(a.out / "tiles" / "wards.pmtiles"), 0, []
    for body, ward, lat, lon in random.Random(1).sample(rows, a.n):
        want = f"W{body}-{ward}"
        if want in tiles.at(lat, lon):
            good += 1
        else:
            bad.append((want, round(lat, 5), round(lon, 5), tiles.at(lat, lon)))
    print(f"{good} of {a.n} sampled wards found at their own position")
    for b in bad[:10]:
        print("  ", b)
    return good < a.n * 0.97


if __name__ == "__main__":
    sys.exit(main())
