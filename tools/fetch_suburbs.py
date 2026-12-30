"""Suburbs, step 0. Download the map, the ground heights and the council's outlines for a box 20 km around the city.

Usage: python tools/fetch_suburbs.py   (about 500 MB into $CITY_WORK/suburbs)
"""
import os
import pathlib
import subprocess
import sys
import urllib.request

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import pyarrow.parquet as pq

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


if __name__ == "__main__":
    main()
