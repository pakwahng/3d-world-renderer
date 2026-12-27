"""Download one city's slice of the public Overture Maps dataset.

Step 1. Usage: python tools/fetch_overture.py west,south,east,north work/raw [release]

Overture publishes as Parquet on a public S3 bucket. Row groups are sorted
spatially, so only the few that overlap the city's bounding box are read.
"""
import pathlib
import sys

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import pyarrow.parquet as pq

RELEASE = "2026-12-16.0"
LAYERS = [
    ("buildings", "building"),
    ("buildings", "building_part"),
    ("transportation", "segment"),
    ("base", "water"),
    ("base", "land_use"),
    ("base", "land"),
    ("base", "infrastructure"),
    ("places", "place"),
]


def main():
    west, south, east, north = map(float, sys.argv[1].split(","))
    out = pathlib.Path(sys.argv[2])
    release = sys.argv[3] if len(sys.argv) > 3 else RELEASE
    out.mkdir(parents=True, exist_ok=True)
    s3 = fs.S3FileSystem(anonymous=True, region="us-west-2")
    box = (
        (pc.field("bbox", "xmin") < east)
        & (pc.field("bbox", "xmax") > west)
        & (pc.field("bbox", "ymin") < north)
        & (pc.field("bbox", "ymax") > south)
    )
    for theme, kind in LAYERS:
        path = f"overturemaps-us-west-2/release/{release}/theme={theme}/type={kind}/"
        table = ds.dataset(path, filesystem=s3, format="parquet").to_table(filter=box)
        pq.write_table(table, out / f"{kind}.parquet")
        print(f"{kind}: {table.num_rows} features", flush=True)


if __name__ == "__main__":
    main()
