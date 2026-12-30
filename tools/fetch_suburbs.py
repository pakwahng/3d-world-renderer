"""Suburbs, step 0. Download the map, the ground heights and the council's outlines for a box 20 km around the city.

Usage: python tools/fetch_suburbs.py   (about 500 MB into $CITY_WORK/suburbs)
"""
import concurrent.futures
import gzip
import io
import json
import os
import pathlib
import subprocess
import sys
import time
import urllib.request

import numpy as np
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import pyarrow.parquet as pq
import tifffile

from fetch_overture import RELEASE

BOX = (144.735, -38.002, 145.199, -37.635)
OUT = pathlib.Path(os.environ.get("CITY_WORK", "work")) / "suburbs"
API = "https://data.melbourne.vic.gov.au/api/explore/v2.1/catalog/datasets/"
DEM = "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_S{0}_00_E{1}_00_DEM/Copernicus_DSM_COG_10_S{0}_00_E{1}_00_DEM.tif"
FILES = {
    "fp.geojson": API + "2023-building-footprints/exports/geojson",
    "trees.json": API + "trees-with-species-and-dimensions-urban-forest/exports/json?select=latitude,longitude,genus,diameter_breast_height",
    "cop.tif": DEM.format(38, 144),
    "cop39.tif": DEM.format(39, 144),
    "cop145.tif": DEM.format(38, 145),
    "cop39145.tif": DEM.format(39, 145),
}

# Geoscience Australia's 5 m ground heights from laser surveys: buildings, bridges and trees already taken out
LIDAR = ("https://services.ga.gov.au/gis/services/DEM_LiDAR_5m_2025/MapServer/WCSServer?service=WCS&version=1.0.0&request=GetCoverage"
         "&coverage=1&crs=EPSG:4283&bbox={},{},{},{}&width=800&height=800&format=GeoTIFF")
LIDAR_BOX = (144.71, -38.01, 145.23, -37.61)
TILE = 0.04


def lidar():
    """A grid of squares joined into one file, 20,000 points to a degree, north at the top."""
    west, south, east, north = LIDAR_BOX
    cols, rows = round((east - west) / TILE), round((north - south) / TILE)

    def one(at):
        r, c = at
        x, y = west + c * TILE, north - (r + 1) * TILE
        for wait in (2, 8, 20, 0):
            try:
                with urllib.request.urlopen(LIDAR.format(*(round(v, 4) for v in (x, y, x + TILE, y + TILE))), timeout=120) as f:
                    return r, c, tifffile.imread(io.BytesIO(f.read()))
            except Exception:
                if not wait:
                    raise
                time.sleep(wait)

    out = np.full((rows * 800, cols * 800), np.nan, "f4")
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        for r, c, a in pool.map(one, [(r, c) for r in range(rows) for c in range(cols)]):
            out[r * 800:(r + 1) * 800, c * 800:(c + 1) * 800] = np.where((np.abs(a) < 2000) & (a != 0), a, np.nan)      # exactly 0 is "not surveyed"
    np.savez_compressed(OUT / "lidar.npz", z=out, west=west, north=north, each=1 / 20000)


# Victoria's official contours, 1 to 5 m apart, for the parts of Melbourne that the laser survey left out
CONTOURS = ("https://opendata.maps.vic.gov.au/geoserver/wfs?service=WFS&version=2.0.0&request=GetFeature&outputFormat=application/json"
            "&typeNames=open-data-platform:el_contour_1to5m&bbox={},{},{},{},urn:ogc:def:crs:EPSG::4283")


def contours():
    """Points along the lines, each with its height: longitude, latitude, metres."""
    west, south, east, north = LIDAR_BOX
    gap = np.isnan(np.load(OUT / "lidar.npz")["z"])
    rows, cols = gap.shape[0] // 400, gap.shape[1] // 400
    todo = [(r, c) for r in range(rows) for c in range(cols) if gap[r * 400:(r + 1) * 400, c * 400:(c + 1) * 400].mean() > .01]

    def one(at):
        r, c = at
        y, x = north - (r + 1) * .02, west + c * .02
        for wait in (3, 10, 30, 0):
            try:
                ask = urllib.request.Request(CONTOURS.format(*(round(v, 4) for v in (y, x, y + .02, x + .02))), headers={"Accept-Encoding": "gzip"})
                with urllib.request.urlopen(ask, timeout=120) as f:
                    b = f.read()
                lines = json.loads(gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b)["features"]
                break
            except Exception:
                if not wait:
                    raise
                time.sleep(wait)
        out = []
        for q in lines:
            g, z = q["geometry"], q["properties"]["altitude"]
            for line in [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]:
                p = np.array(line)[:, :2]
                n = np.maximum(np.ceil(np.abs(np.diff(p, axis=0)).max(1) / .0001).astype(int), 1)      # a point at least every 10 m
                k = np.repeat(np.arange(len(n)), n)
                t = (np.arange(len(k)) - np.repeat(np.cumsum(n) - n, n)) / n[k]
                p = p[k] + (p[k + 1] - p[k]) * t[:, None]
                p = p[(p[:, 0] >= x) & (p[:, 0] < x + .02) & (p[:, 1] >= y) & (p[:, 1] < y + .02)]
                out.append(np.c_[p, np.full(len(p), z)])
        return np.vstack(out) if out else np.zeros((0, 3))

    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        got = np.vstack(list(pool.map(one, todo)))
    np.savez_compressed(OUT / "contours.npz", p=got)
    print("contour squares", len(todo), "points", len(got))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    here = pathlib.Path(__file__).parent
    subprocess.run([sys.executable, here / "fetch_overture.py", ",".join(map(str, BOX)), OUT], check=True)
    west, south, east, north = BOX
    f = pc.field
    box = (f("bbox", "xmin") < east) & (f("bbox", "xmax") > west) & (f("bbox", "ymin") < north) & (f("bbox", "ymax") > south)
    s3 = fs.S3FileSystem(anonymous=True, region="us-west-2")
    path = f"overturemaps-us-west-2/release/{RELEASE}/theme=divisions/type=division_area/"
    pq.write_table(ds.dataset(path, filesystem=s3, format="parquet").to_table(filter=box), OUT / "division_area.parquet")
    # address points round Doncaster, used to turn each house to the street in its address
    near = (f("bbox", "xmin") < 145.16) & (f("bbox", "xmax") > 145.09) & (f("bbox", "ymin") < -37.765) & (f("bbox", "ymax") > -37.81)
    path = f"overturemaps-us-west-2/release/{RELEASE}/theme=addresses/type=address/"
    pq.write_table(ds.dataset(path, filesystem=s3, format="parquet").to_table(filter=near), OUT / "address.parquet")
    for name, url in FILES.items():
        urllib.request.urlretrieve(url, OUT / name)
    lidar()
    contours()


if __name__ == "__main__":
    main()
