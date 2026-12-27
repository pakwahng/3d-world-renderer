"""Step 2. Download the City of Melbourne open data the bake needs.

The 2018 textured mesh is one 10 GB zip. It is read over HTTP range requests,
so only the tiles and levels of detail that get used are downloaded (about 2.5 GB).
"""
import io
import os
import pathlib
import re
import urllib.parse
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor

WORK = pathlib.Path(os.environ.get("CITY_WORK", "work"))
MESH = "https://opendatasoft-s3.s3.ap-southeast-2.amazonaws.com/attachments/3DTexturedMesh/CoM_3D_Mesh_2018_OBJ.zip"
API = "https://data.melbourne.vic.gov.au/api/explore/v2.1/catalog/datasets/"
AREA = "in_bbox(geo_point_2d,-37.835,144.925,-37.795,145.0)"
TREES = "latitude>-37.8310 and latitude<-37.8030 and longitude>144.944 and longitude<144.982"
EXPORTS = [
    ("2023-building-footprints/exports/geojson", AREA, "fp.geojson"),
    ("road-segments-with-surface-type/exports/geojson", AREA, "rs.geojson"),
    ("trees-with-species-and-dimensions-urban-forest/exports/json", TREES, "trees.json"),
]


class RemoteFile(io.RawIOBase):
    def __init__(self, url):
        self.url, self.at = url, 0
        head = urllib.request.Request(url, method="HEAD")
        self.size = int(urllib.request.urlopen(head).headers["Content-Length"])

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.at

    def seek(self, offset, whence=0):
        self.at = offset + (0, self.at, self.size)[whence]
        return self.at

    def readinto(self, buffer):
        end = min(self.at + len(buffer), self.size)
        if end <= self.at:
            return 0
        req = urllib.request.Request(self.url, headers={"Range": f"bytes={self.at}-{end - 1}"})
        data = urllib.request.urlopen(req).read()
        buffer[: len(data)] = data
        self.at += len(data)
        return len(data)


def open_zip():
    return zipfile.ZipFile(io.BufferedReader(RemoteFile(MESH), 1 << 22))


def wanted(name):
    m = re.search(r"Tile_\+(\d+)_\+(\d+)_L(\d+)(_\d+)?\.(obj|jpg)$", name)
    if not m:
        return False
    x, y, level = map(int, m.group(1, 2, 3))
    return (
        level == 16
        or (level == 18 and 11 <= x <= 20 and 7 <= y <= 15)
        or (level == 20 and 13 <= x <= 17 and 9 <= y <= 13)
    )


def save(names):
    archive = open_zip()
    for name in names:
        path = WORK / "m18" / os.path.basename(name)
        if not path.exists():
            part = path.with_suffix(".part")
            part.write_bytes(archive.read(name))
            part.rename(path)


def main():
    (WORK / "m18").mkdir(parents=True, exist_ok=True)
    for path, where, out in EXPORTS:
        url = API + path + "?" + urllib.parse.urlencode({"where": where})
        urllib.request.urlretrieve(url, WORK / out)
    names = [n for n in open_zip().namelist() if wanted(n)]
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(save, [names[i::6] for i in range(6)]))


if __name__ == "__main__":
    main()
