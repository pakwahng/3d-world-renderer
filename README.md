# 3D World Renderer

Real cities you can fly over, drive through and walk around, in a browser. Melbourne CBD is the first.

Live at [info.pak.id.au/3d-world-renderer](https://info.pak.id.au/3d-world-renderer/).

## How it works

The site is plain files: no build step and no server. GitHub Pages serves this repository's `main` branch as it is.

| Folder | What is in it |
| --- | --- |
| `index.html`, `app/` | The viewer. `drawn.js`, `facade.js` and `crowns.js` make the buildings and trees, `street.js` the paving and the ground, `suburbs.js` and `suburbs-worker.js` everything outside the centre, `houses.js` Doncaster's detailed houses, and `modes.js` flying, driving and walking |
| `cities/<id>/` | One city's data, already converted for the web |
| `tools/` | The Python scripts that turn public data into `cities/<id>/` |
| `vendor/` | three.js and fonts, so nothing loads from another site |

To run it on your own computer, serve the folder and open the address it prints:

```
python3 -m http.server 8000
```

Links can open at a spot: `?mode=drive&at=x,z,heading`, in metres from the city centre (east, south) and degrees.

## How the city is drawn

The city is built from flat-coloured shapes with sun and shadow:

- Every building is raised from its surveyed roof outlines (`tools/draw_city.py`). Wall, glass and roof colours are sampled from the scan (`tools/drawn_colours.py`), and the windows are typical patterns, not the real ones.
- The 2,822 street fronts on Flinders Street, Flinders Lane, Collins, Little Collins, Bourke, Little Bourke, Lonsdale, Little Lonsdale, La Trobe, Spencer, King, William, Queen, Elizabeth, Swanston, Russell, Exhibition and Spring Streets, on A'Beckett and Franklin Streets north of them, and on Therry, Victoria and Peel Streets around Queen Victoria Market, and on Bowen, Russell, Mackenzie, Exhibition and Victoria Streets east of Swanston Street, and on Spencer, King, Jeffcott, Batman and Dudley Streets west of Flagstaff Gardens, are described one by one in `tools/melbourne_fronts.py`, read by eye from the scan. To correct one, edit its line and run `tools/draw_city.py` again.
- The station, St Paul's, Federation Square, the Town Hall tower and a few other towers are modelled in `cities/melbourne/landmarks.js`, with the trams, lamps, signals and road lines.

### The suburbs

Everything outside the paved centre, out to 20 km, comes from open map data in 1 km squares (`tools/suburbs.py`). Each square has three levels of detail, and `app/suburbs.js` picks one by distance:

| Level | Shown | What is in it |
| --- | --- | --- |
| `near/` | within about 600 m | Every outline with a pitched roof and windows, roads with verges and lines, bridges, trees, and the walls you can't walk through |
| `mid/` | to about 2.6 km | One plain box per building, fewer trees, and a painted ground picture |
| `far/` | beyond that | Street blocks melted into single shapes, loaded 4 km at a time as far as the haze lets you see |

Phones use shorter distances. A level is freed again once you are well past the distance it loaded at. The detailed street fronts in the centre are built and freed the same way, by the block.

Heights come from the map, the council's survey, the number of storeys, or (for large buildings) the satellite height model. The other 23% are typical heights. Roof and wall colours are invented, and so are trees where none are mapped.

#### Doncaster, in detail

Doncaster is drawn more closely than the other suburbs. `tools/doncaster.py` adds to the squares that `suburbs.py` made: which wall of each house faces the street, where its garage, drive and front fence go, gardens, and shop names from the map. `app/houses.js` turns that into walls with cut-in windows, one front door a house, tiled roofs, balconies and shopfronts, 200 m at a time, when you are within about 340 m (230 m on phones), and frees them again when you leave.

- Houses face the street in their address, from the national address file. The addresses themselves are not stored on the site.
- Storeys come from the map where it records them. Elsewhere only a satellite height over 5.4 m counts as two, because lower ones do not tell one storey from two. Some two storey houses are therefore drawn with one.
- A few houses follow street photos instead: `tools/doncaster_homes.py` lists their storeys, colours, roofs, garages and carports. Add a line there to correct another house, then run `tools/doncaster.py`.
- 46 larger buildings, such as Westfield and the Doncaster Hill towers, are described by hand in `tools/doncaster_marks.py`, read by eye from four aerial photos taken by Bob Tan in April 2023 (Wikimedia Commons, CC BY 4.0). To correct one, edit its line and run `tools/doncaster.py` again.
- The other 7,700 or so stand on their mapped outlines at their mapped heights. Everything else about them is typical of the area, not the real thing.

### The photo scan it is drawn from

Until 29/12/2026 the site also offered the council's 2018 textured mesh as a second look. It took about 560 MB, so it was removed. The scan is still the reference for storeys, windows and colours, and there are two ways to see it:

- The council's download, which `tools/fetch_melbourne.py` reads, has the full-quality original.
- Commit `7c4333a` has the last viewer that shows it. Run `git worktree add ../scan 7c4333a`, serve that folder and open it with `?look=scan`.

## Where Melbourne comes from

| Layer | Source | Licence |
| --- | --- | --- |
| Building colours, heights of the ground, trees and awnings, and the reference for the street fronts | City of Melbourne 3D Textured Mesh, May 2018 | CC BY 4.0 |
| Road, footpath, kerb and laneway surfaces | City of Melbourne Road Segments with Surface Type | CC BY 4.0 |
| Building outlines and roof heights, awning lines, and walls you can't walk through | City of Melbourne 2023 Building Footprints | CC BY 4.0 |
| Where each tree stands and what kind it is | City of Melbourne Urban Forest | CC BY 4.0 |
| Street and building names, tram lines, water | OpenStreetMap contributors through Overture Maps, 2026-12-16 release | ODbL |
| Which street each Doncaster house faces | G-NAF © Geoscape Australia, through Overture Maps addresses, 2026-12-16 release | Open G-NAF End User Licence Agreement |
| Some of Doncaster's houses | Mapillary street photos by mander, May 2022, used as a reference | CC BY-SA 4.0 |
| Shop names, and the reference for Doncaster's larger buildings | Overture Maps places, 2026-12-16 release; aerial photos by Bob Tan, April 2023 | CDLA Permissive 2.0; CC BY 4.0 |
| Ground heights, wherever it reaches | Geoscience Australia, Digital Elevation Model of Australia derived from LiDAR, 5 metre grid | CC BY 4.0 |
| Ground heights where the laser survey stops | State of Victoria (Department of Transport and Planning), Vicmap Elevation 1 to 5 metre contours | CC BY 4.0 |
| Ground heights where neither reaches | Copernicus DEM GLO-30, fitted to the council's ground levels | Copernicus licence, credit required |

The council data was cropped, simplified and combined:

- Trees stand at their surveyed spots, at the height and spread the scan measured (`tools/trees.py`). Trees planted since the scan are drawn small.
- Awnings are drawn where the scan shows one (`tools/extras.py`). The shops under them are invented, because no open data shows them. Each shop takes about 11 metres of a front and has one way in; a lobby has one about every 40 metres (`tenants` in `app/facade.js`).

## Rebuilding Melbourne's data

This needs Python 3.11 or later and about 10 GB of disk. Run from the top of the repository.

```
pip install -r tools/requirements.txt
python tools/fetch_overture.py 144.936,-37.832,144.992,-37.798 work/raw
python tools/fetch_melbourne.py
python tools/scan_heights.py
python tools/ground.py
python tools/level.py
python tools/street_surface.py
python tools/trees.py
python tools/newer.py
python tools/extras.py
python tools/drawn_colours.py
python tools/draw_city.py
python tools/index_city.py
python tools/fetch_suburbs.py
python tools/suburbs_land.py 20000
python tools/suburbs.py 20000
python tools/doncaster.py
python tools/level_roads.py
node tools/clear_walls.cjs http://localhost:8000/
python tools/centre_ground.py
python tools/suburbs_heights.py
```

`clear_walls.cjs` needs Playwright and the site being served from this folder. It opens the viewer and clears every solid spot in the centre where nothing is drawn.

The number is the radius in metres. The suburbs steps take about ten minutes once the data is down, and also settle a few walls and trees in `drawn/` onto the ground, so run them after `index_city.py`. To make only a few squares again, name them after the radius: `python tools/suburbs.py 20000 0_0,0_1`. A corner of the centre in Fitzroy is outside the council's survey, so the suburbs draw it (`GAPS` in `tools/suburbs_land.py`, and `gaps` in `city.json`).

### Ground heights

- `suburbs/land.bin` holds the ground outside the centre every 25 metres. Buildings and trees take their height from it in the viewer, so it can change without making the squares again: run `suburbs_land.py`, then `suburbs_heights.py`, which also remakes the bridges (`suburbs/decks.bin`).
- `centre_ground.py` puts the paved centre on the laser survey. The scan had taken roofs, overpasses and railway viaducts for hills. Streets that really are bridges (`RAISED`) become decks with room underneath (`bridges.bin`). Places the survey gets wrong are listed in `KEEP` and `KEEP_STREETS`. Run it once on a fresh build: its input is the ground as `level_roads.py` leaves it. It also reads an older `ground.bin` from git history to find the viaduct's height, so it needs a full clone.

## Adding a city

The viewer opens `cities/<id>/` with `?city=<id>`. The scripts are specific to Melbourne, because each council publishes different data. A city with an open textured mesh can follow the same steps; one without needs its buildings raised from footprints and heights instead.
