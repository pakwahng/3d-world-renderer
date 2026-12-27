# 3D World Renderer

Real cities you can fly over, drive through and walk around, in a browser. Melbourne CBD is the first.

Live at [info.pak.id.au/3d-world-renderer](https://info.pak.id.au/3d-world-renderer/).

## How it works

The site is plain files: no build step and no server. GitHub Pages serves this repository's `main` branch as it is.

| Folder | What is in it |
| --- | --- |
| `index.html`, `app/` | The viewer: tile streaming, streets, and the fly, drive and walk modes |
| `cities/<id>/` | One city's data, already converted for the web |
| `tools/` | The Python scripts that turn public data into `cities/<id>/` |
| `vendor/` | three.js and fonts, so nothing loads from another site |

To run it on your own computer, serve the folder and open the address it prints:

```
python3 -m http.server 8000
```

Links can open at a spot: `?mode=drive&at=x,z,heading`, in metres from the city centre (east, south) and degrees.

## Where Melbourne comes from

| Layer | Source | Licence |
| --- | --- | --- |
| Buildings, terrain, river | City of Melbourne 3D Textured Mesh, May 2018 | CC BY 4.0 |
| Road, footpath, kerb and laneway surfaces | City of Melbourne Road Segments with Surface Type | CC BY 4.0 |
| Straight wall lines, shopfront and awning outlines, buildings finished after the scan, and walls you can't walk through | City of Melbourne 2023 Building Footprints | CC BY 4.0 |
| Where each tree stands and what kind it is | City of Melbourne Urban Forest | CC BY 4.0 |
| Street and building names, tram lines, water | OpenStreetMap contributors through Overture Maps, 2026-12-16 release | ODbL |

The council data was cropped, compressed and combined. Within about 250 m of the viewer the scan's own road surface, with its frozen traffic, is replaced by the surveyed paving, and three more things change:

- Walls that sagged in the scan are moved on to the surveyed wall lines (`tools/tidy.py`). Their pictures are still the scan's.
- Trees are cleared from the scan and drawn again at their surveyed spots, at the height and spread the scan measured (`tools/trees.py`, `app/trees.js`). Trees planted since the scan are drawn small.
- Awnings are drawn where the scan shows one (`tools/extras.py`). The shops under them, and the facades of towers finished after 2018, are invented, because no open data shows them.

## Rebuilding Melbourne's data

This needs Python 3.11 or later, about 10 GB of disk and [gltfpack](https://github.com/zeux/meshoptimizer/releases) at `work/gp/gltfpack`. Run from the top of the repository. Baking takes about an hour on four cores.

```
pip install -r tools/requirements.txt
python tools/fetch_overture.py 144.936,-37.832,144.992,-37.798 work/raw
python tools/fetch_melbourne.py
python tools/scan_heights.py
python tools/ground.py
python tools/street_surface.py
python tools/trees.py
python tools/newer.py
python tools/bake_tiles.py
python tools/extras.py
python tools/index_city.py
```

## Adding a city

The viewer opens `cities/<id>/` with `?city=<id>`. The download and bake scripts are specific to Melbourne, because each council publishes different data. A city with an open textured mesh can follow the same steps; one without needs its buildings raised from footprints and heights instead.
