#!/usr/bin/env python3
"""Build the local Nordschleife station table and Eifel height field (NumPy, Pillow, utm)."""

import argparse
import hashlib
import json
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image
import utm

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".asset-cache" / "nordschleife"
SOURCE = ROOT / "scripts" / "nordschleife-osm.json"
OUTPUT = ROOT / "src" / "track"
OSM = "https://api.openstreetmap.org/api/0.6/relation/38566/full.json"
DGM = "https://geobasis-rlp.de/data/dgm1/current/tif"
CREDIT = "© GeoBasis-DE / LVermGeoRP 2026, dl-de/by-2-0, www.lvermgeo.rlp.de [Daten bearbeitet]"
LENGTH = 20832
STEP = 8
EAST, NORTH = 355000, 5580000


def download(url):
    request = urllib.request.Request(url, headers={"User-Agent": "RieshapeRacing-TrackBuilder/1.0"})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read()


def export(path, metadata, field, rows):
    header = json.dumps(metadata, ensure_ascii=False, indent=2)[:-2]
    lines = (json.dumps(row, ensure_ascii=False, separators=(",", ":")) for row in rows)
    path.write_text(header + f',\n  "{field}": [\n    ' + ",\n    ".join(lines) + "\n  ]\n}\n", encoding="utf-8")


def snapshot(data):
    objects = data["elements"]
    ways = {w["id"]: w for w in objects if w["type"] == "way"}
    nodes = {n["id"]: n for n in objects if n["type"] == "node"}
    relation = next(r for r in objects if r["type"] == "relation" and r["id"] == 38566)
    ordered, rows = [], []
    for member in relation["members"]:
        way = ways[member["ref"]]
        ids, tags = way["nodes"], way["tags"]
        if (ordered and ids[0] != ordered[-1]) or tags.get("oneway") != "yes":
            raise ValueError(f"Discontinuous or reversed way {way['id']}")
        ordered.extend(ids[1:] if ordered else ids)
        rows.append(dict(id=way["id"], name=tags.get("name"), width=float(tags["width"]),
                         bridge=tags.get("bridge") == "yes",
                         points=[[n["lat"], n["lon"]] for n in map(nodes.get, ids[:-1])]))
    if ordered[0] != ordered[-1] or len(set(ordered)) != len(ordered) - 1:
        raise ValueError("Expected one closed lap with no branches")
    export(SOURCE, dict(source=OSM, version=relation["version"], date=relation["timestamp"],
                        credit="© OpenStreetMap contributors, https://www.openstreetmap.org/copyright",
                        license="https://opendatacommons.org/licenses/odbl/1-0/",
                        start=ordered.index(65385934)), "ways", rows)


def ground():
    # Tiled DGM1, UTM 32N. Keep the 1 m samples for the road, only 40 m for distant hills.
    raster = np.empty((7000, 8000), dtype=np.float32)
    CACHE.mkdir(parents=True, exist_ok=True)
    for east in range(351, 359):
        for north in range(5577, 5584):
            name = f"dgm1_32_{east}_{north}_1_rp_2025.tif"
            path = CACHE / name
            if not path.exists():
                print(f"Downloading {name}", flush=True)
                path.write_bytes(download(f"{DGM}/{name}"))
            with Image.open(path) as tile:
                if (tile.size != (1000, 1000) or tile.tag_v2[33550][:2] != (1, 1)
                        or tile.tag_v2[33922][3:5] != (east * 1000, north * 1000 + 1000)):
                    raise ValueError(f"Unexpected GeoTIFF alignment: {name}")
                i, j = 1000 * (5583 - north), 1000 * (east - 351)
                raster[i:i + 1000, j:j + 1000] = np.asarray(tile)
    if not np.all((raster > 150) & (raster < 800)):
        raise ValueError("Missing or invalid DGM1 elevations")
    return raster


def smooth(a, sigma):
    radius = int(3 * sigma)
    weights = np.exp(-0.5 * (np.arange(-radius, radius + 1) / sigma) ** 2)
    return np.convolve(np.pad(a, radius, mode="wrap"), weights / weights.sum(), mode="valid")


def sample(raster, x, z):
    u, v = x + 3999.5, z + 3999.5
    i, j = v.astype(int), u.astype(int)
    dx, dz = u - j, v - i
    return ((1 - dz) * ((1 - dx) * raster[i, j] + dx * raster[i, j + 1])
            + dz * ((1 - dx) * raster[i + 1, j] + dx * raster[i + 1, j + 1]))


def runtime_line(b):
    # Same periodic 2 m Catmull-Rom samples as Track, including the last interval before T13.
    a, c, d = (np.roll(b, shift, axis=0) for shift in (1, -1, -2))
    t = np.arange(0, 1, 2 / STEP)[:, None, None]
    line = b + 0.5 * t * (c - a + t * (2*a - 5*b + 4*c - d + t * (3*(b - c) + d - a)))
    return line.transpose(1, 0, 2).reshape(-1, 3)


def validate_alignment(points, line):
    x, _, z = line.T
    dx, dz = np.roll(x, -1) - x, np.roll(z, -1) - z
    length2 = dx**2 + dz**2
    if not np.all(length2 > 0):
        raise ValueError("Degenerate segment in the exported centre line")
    positions, errors = [], []
    for east, south in points:
        rx, rz = east - x, south - z
        t = np.clip((rx * dx + rz * dz) / length2, 0, 1)
        distance2 = (rx - t * dx)**2 + (rz - t * dz)**2
        i = distance2.argmin()
        positions.append(i + t[i])
        errors.append(np.sqrt(distance2[i]))
    # A backwards step would require another lap to visit the points in source order.
    steps = np.diff(positions, append=positions[0]) % len(line)
    if not np.all(steps > 0) or not np.isclose(steps.sum(), len(line)):
        raise ValueError("Exported centre line no longer follows the OSM route in order")
    median, p95, worst = np.percentile(errors, [50, 95, 100])
    print(f"{len(points)} OSM points: median {median:.3f} m, p95 {p95:.3f} m, max {worst:.3f} m")
    if worst >= 5:
        raise ValueError("Exported centre line deviates by at least 5 m from an OSM point")


def stations(source, raster):
    ways, start = source["ways"], source["start"]
    coords = np.array([p for w in ways for p in w["points"]])
    ids = np.roll(np.repeat(np.arange(len(ways)), [len(w["points"]) for w in ways]), -start)
    lat, lon = np.roll(coords, -start, axis=0).T
    east, north, zone, _ = utm.from_latlon(lat, lon)
    xy = np.array([east - EAST, NORTH - north]).T
    if zone != 32 or np.abs(xy).max() > 3300 or ways[ids[0]]["name"] != "T13":
        raise ValueError("Unexpected circuit bounds or timing line")

    # Chord-length Hermite interpolation: the OSM chords vary from 0.5 to over 500 m.
    chord = np.roll(xy, -1, axis=0) - xy
    length = np.linalg.norm(chord, axis=1)
    if length.min() < 0.1 or abs(length.sum() - LENGTH) > 100:
        raise ValueError("Invalid or incomplete centre line")
    direction = chord / length[:, None]
    tangent = (direction + np.roll(direction, 1, axis=0)) / 2
    distance = np.r_[0, length.cumsum()]
    along = np.arange(LENGTH) * distance[-1] / LENGTH
    i = distance.searchsorted(along, side="right") - 1
    t = ((along - distance[i]) / length[i])[:, None]
    dense = (xy[i] + t**2 * (3 - 2 * t) * chord[i] + t * (1 - t) * length[i, None] *
             ((1 - t) * tangent[i] - t * tangent[(i + 1) % len(xy)]))
    x, z = (smooth(a, 4) for a in dense.T)
    widths = np.array([w["width"] for w in ways])[ids[i]]
    if widths.min() < 6 or widths.max() > 15:
        raise ValueError("Implausible road width")

    # The DGM describes the valley floor underneath bridges, not their decks.
    bridge = np.array([w["bridge"] for w in ways])[ids[i]]
    deck = np.convolve(bridge, np.ones(19), mode="same") > 0
    def bridged(heights):
        heights[deck] = np.interp(along[deck], along[~deck], heights[~deck])
        return heights

    y = smooth(bridged(sample(raster, x, z)), 5)
    heading = np.arctan2(np.gradient(x), np.gradient(z))
    dx, dz = 2 * np.cos(heading), -2 * np.sin(heading)
    slope = bridged((sample(raster, x + dx, z + dz) - sample(raster, x - dx, z - dz)) / 4)
    bank = smooth(np.clip(slope, -0.09, 0.09), 10)
    width = smooth(widths, 14)
    path = np.column_stack((x, y, z))
    arc = np.r_[0, np.linalg.norm(np.roll(path, -1, axis=0) - path, axis=1).cumsum()]
    print(f"Survey: {arc[-1]:.2f} m, {y.min():.2f}–{y.max():.2f} m, "
          f"grades {np.gradient(y).min():.2%} to {np.gradient(y).max():.2%}")
    if abs(arc[-1] - LENGTH) > 60 or not 280 < np.ptp(y) < 320:
        raise ValueError("Length or elevation span outside tolerance")
    arc *= LENGTH / arc[-1]
    names = {"Exmühle": "Ex-Mühle", "Karussell": "Caracciola-Karussell", "Mini-Karussell": "Kleines Karussell"}
    sections = []
    for k in np.r_[0, np.flatnonzero(np.diff(ids[i])) + 1]:
        name = ways[ids[i[k]]]["name"]
        if not name or name == "Nürburgring Nordschleife" or (sections and sections[-1]["name"] == name):
            continue
        sections.append(dict(s=round(arc[k]), name=names.get(name, name)))
    samples = np.arange(0, LENGTH, STEP)
    table = np.column_stack([np.interp(samples, arc, np.r_[a, a[0]]) for a in (x, y, z, width, bank)])
    # Match the length of the runtime 2 m Catmull-Rom polyline, without scaling elevations.
    line = runtime_line(table[:, :3])
    diff = np.roll(line, -1, axis=0) - line
    scale = LENGTH / np.linalg.norm(diff, axis=1).sum()
    table[:, [0, 2]] *= scale
    bridges = [round(arc[k]) for k in np.flatnonzero(bridge & ~np.roll(bridge, 1))]
    rows = np.rint(table * [1000, 1000, 1000, 100, 1000]).astype(int)
    validate_alignment(xy, runtime_line(rows[:, :3] / 1000))
    return rows.tolist(), sections, bridges, round(scale, 9)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--import-osm", help="OSM full relation JSON path, or 'latest' to update the snapshot")
    args = parser.parse_args()
    if args.import_osm:
        snapshot(json.loads(download(OSM) if args.import_osm == "latest" else Path(args.import_osm).read_bytes()))
    source = json.loads(SOURCE.read_bytes())
    raster = ground()
    rows, sections, bridges, scale = stations(source, raster)
    version = hashlib.sha256(json.dumps([rows, sections, bridges]).encode()).hexdigest()[:12]
    export(OUTPUT / "nordschleife.json",
           dict(revision=version, source=OSM, osmVersion=source["version"], license=source["license"],
                credit=[source["credit"], CREDIT], origin=[EAST, NORTH], length=LENGTH, step=STEP,
                columns=["east_mm", "elevation_mm", "south_mm", "width_cm", "crossfall_permille"],
                horizontalScale=scale, bridges=bridges, sections=sections), "samples", rows)
    heights = np.rint(raster[20::40, 20::40] * 10).astype(int)
    export(OUTPUT / "eifel.json", dict(credit=CREDIT, west=-3979.5*scale, top=-3979.5*scale, step=40*scale),
           "decimetres", heights.tolist())
    print(f"Exported {len(rows)} stations, {len(sections)} sections, revision {version}")


if __name__ == "__main__":
    main()
