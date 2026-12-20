#!/usr/bin/env python3
"""Export the Monaco city scenery around the circuit from OpenStreetMap.

Buildings, coastline, harbour structures, streets, green areas, pools and trees
come from OSM through the Overpass API. OSM has no terrain model, so the relief
is a documented visual approximation built from the circuit heights and the
distance to the sea. Missing building heights use deterministic defaults based
on the footprint, and a few landmarks with incomplete tags get explicit heights.
"""

import argparse
import hashlib
import json
import math
import sys
import time
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TRACK = ROOT / "src" / "track" / "monaco.json"
OUTPUT = ROOT / "src" / "track" / "monaco-city.json"
AGENT = "RieshapeRacing-TrackBuilder/1.0"
CITY = "43.7240,7.4100,43.7500,7.4420"
COAST = "43.7200,7.4050,43.7540,7.4470"
QUERY = f"""[out:json][timeout:240];
(
  way["building"]({CITY});
  relation["building"]({CITY});
  way["building:part"]({CITY});
  way["natural"="coastline"]({COAST});
  way["man_made"~"^(pier|breakwater|quay|groyne)$"]({CITY});
  relation["man_made"~"^(pier|breakwater)$"]({CITY});
  way["leisure"~"^(park|garden|swimming_pool|marina|pitch|playground)$"]({CITY});
  relation["leisure"~"^(park|garden|marina)$"]({CITY});
  way["landuse"]({CITY});
  way["natural"~"^(water|wood|scrub|cliff|bare_rock|beach|tree_row)$"]({CITY});
  way["highway"]({CITY});
  node["natural"="tree"]({CITY});
);
out geom;"""
MIRRORS = (
    "https://overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
)

# Local metres: x points east, z points south, origin at the start/finish line.
AREA = (-540, -1180, 1260, 820)
FINE = (-560, -1200, 1280, 840)
FINE_SEED = (1200, 760)
COARSE = (-1340, -2140, 2100, 1700)
COARSE_CELL = 10
COARSE_SEED = (2000, 1600)
RELIEF_STEP = 20
OUTER_STEP = 40
ROCHER_TOP = 58.0
# Monaco-Ville plateau traced from the OSM cliff ways 104864936, 690653926,
# 688652250 and 690653924. Soft edges are the ramps towards La Condamine.
ROCHER = [
    (-304, 378, 0), (-273, 394, 0), (-245, 404, 0), (-179, 421, 0), (-137, 442, 0), (-114, 468, 0),
    (-108, 490, 0), (-92, 502, 0), (-63, 556, 0), (-47, 555, 0), (-18, 529, 0), (-4, 527, 0), (16, 534, 0),
    (39, 547, 0), (69, 599, 0), (80, 607, 0), (102, 606, 0), (126, 619, 0), (217, 621, 0), (239, 615, 0),
    (270, 573, 0), (291, 565, 0), (315, 532, 0), (366, 492, 0), (388, 469, 0), (410, 487, 0), (446, 496, 0),
    (267, 304, 0), (234, 312, 0), (171, 313, 0), (95, 325, 1), (-145, 310, 0), (-167, 302, 0),
    (-184, 303, 0), (-230, 338, 0), (-273, 369, 0), (-283, 367, 0),
]
# Landmarks whose OSM levels describe only a podium or are missing entirely.
LANDMARKS = {
    ("way", 161769674): (19.0, 0),   # Casino de Monte-Carlo, Place du Casino
    ("relation", 8280869): (24.0, 0),  # Hôtel de Paris
    ("relation", 2093796): (30.0, 1),  # Fairmont Monte Carlo above the tunnel
    ("relation", 393226): (19.0, 0),   # Palais princier
    ("way", 362871296): (24.0, 0),     # Cathédrale de Monaco
    ("way", 23715051): (24.0, 0),      # Musée océanographique (base on the cliff)
}
SKIP_HIGHWAYS = {"footway", "path", "steps", "cycleway", "platform", "corridor", "elevator", "raceway",
                 "bridleway", "construction", "proposed", "via_ferrata", "track", "pedestrian", "busway",
                 "bus_stop", "services", "rest_area", "escape", "abandoned", "disused"}
STREET_WIDTH = {"motorway": 12, "trunk": 11, "primary": 11, "secondary": 11, "tertiary": 9,
                "motorway_link": 7, "trunk_link": 7, "primary_link": 7, "secondary_link": 7,
                "tertiary_link": 6.5, "residential": 7, "unclassified": 7, "living_street": 6,
                "service": 4.5, "road": 6}
PALMS = ("phoenix", "washingtonia", "trachycarpus", "chamaerops", "butia", "syagrus", "areca",
         "archontophoenix", "howea", "livistona", "palm", "arecaceae", "dypsis", "brahea")
PINES = ("pinus", "cupressus", "cedrus", "needleleaved", "abies", "taxus")


def unit(*values):
    digest = hashlib.blake2b(repr(values).encode(), digest_size=8).digest()
    return int.from_bytes(digest, "big") / 2 ** 64


def fetch(cache):
    if cache and cache.exists():
        return json.loads(cache.read_text(encoding="utf-8"))
    body = urllib.parse.urlencode({"data": QUERY}).encode()
    for attempt in range(4):
        for url in MIRRORS:
            try:
                request = urllib.request.Request(url, data=body, headers={"User-Agent": AGENT})
                with urllib.request.urlopen(request, timeout=300) as response:
                    raw = response.read()
                data = json.loads(raw)
                if not data.get("elements") or "runtime error" in data.get("remark", ""):
                    raise ValueError(data.get("remark", "empty Overpass response"))
                if cache:
                    cache.write_bytes(raw)
                return data
            except Exception as error:  # Overpass mirrors fail with many transport errors.
                print(f"{url}: {error}", file=sys.stderr)
        time.sleep(20 * (attempt + 1))
    raise SystemExit("Overpass is unavailable; retry later or pass --cache with a saved response")


def number(text):
    if text is None:
        return None
    try:
        return float(str(text).replace(",", ".").replace("m", "").strip().split()[0])
    except (ValueError, IndexError):
        return None


def signed_area(ring):
    return 0.5 * sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1]))


def centroid(ring):
    area = signed_area(ring)
    if abs(area) < 1e-6:
        return (sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring))
    cx = cz = 0.0
    for a, b in zip(ring, ring[1:] + ring[:1]):
        cross = a[0] * b[1] - b[0] * a[1]
        cx += (a[0] + b[0]) * cross
        cz += (a[1] + b[1]) * cross
    return (cx / (6 * area), cz / (6 * area))


def inside(ring, x, z):
    hit = False
    for (ax, az), (bx, bz) in zip(ring, ring[1:] + ring[:1]):
        if (az > z) != (bz > z) and x < ax + (z - az) * (bx - ax) / (bz - az):
            hit = not hit
    return hit


def segment_distance(x, z, ax, az, bx, bz):
    dx, dz = bx - ax, bz - az
    length = dx * dx + dz * dz
    t = 0.0 if length == 0 else max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / length))
    return math.hypot(x - ax - dx * t, z - az - dz * t)


def simplify_indices(points, tolerance, keep=None):
    """Douglas-Peucker on an open polyline; keep marks indices that must survive."""
    if len(points) < 3:
        return list(range(len(points)))
    marks = [False] * len(points)
    marks[0] = marks[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        first, last = stack.pop()
        ax, az = points[first]
        bx, bz = points[last]
        best, index = -1.0, -1
        for i in range(first + 1, last):
            distance = segment_distance(points[i][0], points[i][1], ax, az, bx, bz)
            if keep and keep[i]:
                distance = math.inf
            if distance > best:
                best, index = distance, i
        if index > 0 and best > tolerance:
            marks[index] = True
            stack.extend(((first, index), (index, last)))
    return [i for i, mark in enumerate(marks) if mark]


def simplify(points, tolerance, keep=None):
    return [points[i] for i in simplify_indices(points, tolerance, keep)]


def simplify_ring_indices(ring, tolerance, keep=None):
    if len(ring) < 4:
        return list(range(len(ring)))
    far = max(range(len(ring)), key=lambda i: (ring[i][0] - ring[0][0]) ** 2 + (ring[i][1] - ring[0][1]) ** 2)
    keep = keep or [False] * len(ring)
    first = simplify_indices(ring[:far + 1], tolerance, keep[:far + 1])
    second = simplify_indices(ring[far:] + ring[:1], tolerance, keep[far:] + keep[:1])
    return first[:-1] + [far + i for i in second[:-1]]


def simplify_ring(ring, tolerance, keep=None):
    return [ring[i] for i in simplify_ring_indices(ring, tolerance, keep)]


def self_intersects(ring):
    n = len(ring)
    for i in range(n):
        a, b = ring[i], ring[(i + 1) % n]
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            c, d = ring[j], ring[(j + 1) % n]
            d1 = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
            d2 = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])
            d3 = (d[0] - c[0]) * (a[1] - c[1]) - (d[1] - c[1]) * (a[0] - c[0])
            d4 = (d[0] - c[0]) * (b[1] - c[1]) - (d[1] - c[1]) * (b[0] - c[0])
            if d1 * d2 < 0 and d3 * d4 < 0:
                return True
    return False


def densify(ring, spacing):
    out = []
    for a, b in zip(ring, ring[1:] + ring[:1]):
        count = max(1, math.ceil(math.dist(a, b) / spacing))
        out.extend((a[0] + (b[0] - a[0]) * k / count, a[1] + (b[1] - a[1]) * k / count) for k in range(count))
    return out


def buffer_line(line, width):
    """Turn a pier centre line into a closed outline with mitred joins."""
    half = width / 2
    left, right = [], []
    for i, point in enumerate(line):
        previous = line[max(0, i - 1)]
        following = line[min(len(line) - 1, i + 1)]
        dx, dz = following[0] - previous[0], following[1] - previous[1]
        length = math.hypot(dx, dz) or 1
        nx, nz = dz / length, -dx / length
        left.append((point[0] + nx * half, point[1] + nz * half))
        right.append((point[0] - nx * half, point[1] - nz * half))
    return left + right[::-1]


def encode(points):
    out, px, pz = [], 0, 0
    for x, z in points:
        ix, iz = round(x * 10), round(z * 10)
        if out and ix == px and iz == pz:
            continue
        out += [ix - px, iz - pz]
        px, pz = ix, iz
    return out


def oriented(ring):
    """Rounded ring with positive signed area, i.e. outward normal (dz, -dx)."""
    rounded = []
    for x, z in ring:
        point = (round(x * 10) / 10, round(z * 10) / 10)
        if not rounded or point != rounded[-1]:
            rounded.append(point)
    if len(rounded) > 1 and rounded[0] == rounded[-1]:
        rounded.pop()
    return rounded if signed_area(rounded) > 0 else rounded[::-1]


class Raster:
    def __init__(self, bounds, cell):
        self.x0, self.z0, x1, z1 = bounds
        self.cell = cell
        self.w = round((x1 - self.x0) / cell)
        self.h = round((z1 - self.z0) / cell)
        self.data = bytearray(self.w * self.h)

    def index(self, x, z):
        i = int((x - self.x0) // self.cell)
        j = int((z - self.z0) // self.cell)
        return i, j

    def get(self, x, z, outside=0):
        i, j = self.index(x, z)
        if 0 <= i < self.w and 0 <= j < self.h:
            return self.data[j * self.w + i]
        return outside

    def line(self, points, value=1):
        for (ax, az), (bx, bz) in zip(points, points[1:]):
            steps = int(max(abs(bx - ax), abs(bz - az)) / (self.cell * 0.25)) + 1
            last = None
            for k in range(steps + 1):
                i, j = self.index(ax + (bx - ax) * k / steps, az + (bz - az) * k / steps)
                if last and i != last[0] and j != last[1]:
                    self.mark(last[0], j, value)
                self.mark(i, j, value)
                last = (i, j)

    def mark(self, i, j, value):
        if 0 <= i < self.w and 0 <= j < self.h:
            self.data[j * self.w + i] = value

    def polygon(self, ring, value=1):
        """Scanline fill of cell centres inside the ring."""
        zs = [p[1] for p in ring]
        j0 = max(0, int((min(zs) - self.z0) / self.cell) - 1)
        j1 = min(self.h - 1, int((max(zs) - self.z0) / self.cell) + 1)
        edges = list(zip(ring, ring[1:] + ring[:1]))
        fill = bytes([value])
        for j in range(j0, j1 + 1):
            z = self.z0 + (j + 0.5) * self.cell
            crossings = sorted(ax + (z - az) * (bx - ax) / (bz - az)
                               for (ax, az), (bx, bz) in edges if (az > z) != (bz > z))
            for a, b in zip(crossings[::2], crossings[1::2]):
                i0 = max(0, math.ceil((a - self.x0) / self.cell - 0.5))
                i1 = min(self.w - 1, math.floor((b - self.x0) / self.cell - 0.5))
                if i1 >= i0:
                    row = j * self.w
                    self.data[row + i0:row + i1 + 1] = fill * (i1 - i0 + 1)

    def thick(self, points, width, value=1):
        half = width / 2
        for (ax, az), (bx, bz) in zip(points, points[1:]):
            i0, j0 = self.index(min(ax, bx) - half, min(az, bz) - half)
            i1, j1 = self.index(max(ax, bx) + half, max(az, bz) + half)
            for j in range(max(0, j0), min(self.h - 1, j1) + 1):
                z = self.z0 + (j + 0.5) * self.cell
                row = j * self.w
                for i in range(max(0, i0), min(self.w - 1, i1) + 1):
                    if segment_distance(self.x0 + (i + 0.5) * self.cell, z, ax, az, bx, bz) <= half:
                        self.data[row + i] = value


def wet(raster, data, x, z):
    i, j = raster.index(x, z)
    return 0 <= i < raster.w and 0 <= j < raster.h and data[j * raster.w + i] == 1


def flood(barrier, seed):
    w, h = barrier.w, barrier.h
    wall = barrier.data
    filled = bytearray(w * h)
    stack = [barrier.index(*seed)]
    while stack:
        i, j = stack.pop()
        row = j * w
        if filled[row + i] or wall[row + i]:
            continue
        a = i
        while a > 0 and not wall[row + a - 1] and not filled[row + a - 1]:
            a -= 1
        b = i
        while b < w - 1 and not wall[row + b + 1] and not filled[row + b + 1]:
            b += 1
        filled[row + a:row + b + 1] = b"\x01" * (b - a + 1)
        for jj in (j - 1, j + 1):
            if 0 <= jj < h:
                other = jj * w
                open_span = False
                for ii in range(a, b + 1):
                    free = not wall[other + ii] and not filled[other + ii]
                    if free and not open_span:
                        stack.append((ii, jj))
                    open_span = free
    return filled


def chamfer(source, w, h, cell):
    """Approximate Euclidean distance (metres) to the nearest source cell."""
    big = 1e9
    dist = [0.0 if value else big for value in source]
    straight, diagonal = cell, cell * math.sqrt(2)
    for j in range(h):
        row = j * w
        for i in range(w):
            k = row + i
            best = dist[k]
            if best == 0:
                continue
            if i > 0 and dist[k - 1] + straight < best:
                best = dist[k - 1] + straight
            if j > 0:
                up = k - w
                if dist[up] + straight < best:
                    best = dist[up] + straight
                if i > 0 and dist[up - 1] + diagonal < best:
                    best = dist[up - 1] + diagonal
                if i < w - 1 and dist[up + 1] + diagonal < best:
                    best = dist[up + 1] + diagonal
            dist[k] = best
    for j in range(h - 1, -1, -1):
        row = j * w
        for i in range(w - 1, -1, -1):
            k = row + i
            best = dist[k]
            if best == 0:
                continue
            if i < w - 1 and dist[k + 1] + straight < best:
                best = dist[k + 1] + straight
            if j < h - 1:
                down = k + w
                if dist[down] + straight < best:
                    best = dist[down] + straight
                if i < w - 1 and dist[down + 1] + diagonal < best:
                    best = dist[down + 1] + diagonal
                if i > 0 and dist[down - 1] + diagonal < best:
                    best = dist[down - 1] + diagonal
            dist[k] = best
    return dist


def trace(water, w, h):
    """Directed cell-edge outlines of the water cells, water on the (dz, -dx) side."""
    def wet(i, j):
        return 0 <= i < w and 0 <= j < h and water[j * w + i]

    outgoing = defaultdict(list)
    for j in range(h):
        row = j * w
        for i in range(w):
            if not water[row + i]:
                continue
            if not wet(i, j - 1):
                outgoing[(i + 1, j)].append((i, j))
            if not wet(i, j + 1):
                outgoing[(i, j + 1)].append((i + 1, j + 1))
            if not wet(i - 1, j):
                outgoing[(i, j)].append((i, j + 1))
            if not wet(i + 1, j):
                outgoing[(i + 1, j + 1)].append((i + 1, j))
    rings = []
    while outgoing:
        start = next(iter(outgoing))
        ring = [start]
        previous, current = None, start
        while True:
            options = outgoing[current]
            if len(options) == 1 or previous is None:
                following = options.pop()
            else:
                dx, dz = current[0] - previous[0], current[1] - previous[1]
                turn = (dz, -dx)
                choice = next((k for k, o in enumerate(options)
                               if (o[0] - current[0], o[1] - current[1]) == turn), 0)
                following = options.pop(choice)
            if not options:
                del outgoing[current]
            previous, current = current, following
            if current == start:
                break
            ring.append(current)
        rings.append(ring)
    return rings


class Circuit:
    def __init__(self, data):
        rows = data["samples"]
        self.n = len(rows)
        self.step = data["length"] / self.n
        self.length = data["length"]
        self.x = [row[0] / 1000 for row in rows]
        self.y = [row[1] / 1000 for row in rows]
        self.z = [row[2] / 1000 for row in rows]
        self.rail = [row[3] / 100 + 1.35 for row in rows]
        self.tunnel = tuple(data["tunnel"])
        self.cell = 20.0
        self.grid = defaultdict(list)
        for k in range(self.n):
            l = (k + 1) % self.n
            for i in range(math.floor(min(self.x[k], self.x[l]) / self.cell),
                           math.floor(max(self.x[k], self.x[l]) / self.cell) + 1):
                for j in range(math.floor(min(self.z[k], self.z[l]) / self.cell),
                               math.floor(max(self.z[k], self.z[l]) / self.cell) + 1):
                    self.grid[(i, j)].append(k)

    def in_tunnel(self, s):
        return self.tunnel[0] <= s <= self.tunnel[1]

    def segment(self, k, x, z):
        l = (k + 1) % self.n
        ax, az = self.x[k], self.z[k]
        dx, dz = self.x[l] - ax, self.z[l] - az
        length = math.hypot(dx, dz) or 1e-9
        t = max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / (length * length)))
        px, pz = ax + dx * t, az + dz * t
        return {
            "d": math.hypot(x - px, z - pz),
            "s": (k + t) * self.step,
            "lateral": ((x - ax) * dz - (z - az) * dx) / length,
            "y": self.y[k] + (self.y[l] - self.y[k]) * t,
            "rail": self.rail[k] + (self.rail[l] - self.rail[k]) * t,
            "foot": (px, pz),
            "left": (dz / length, -dx / length),
            "k": k,
        }

    def nearest(self, x, z, radius=60.0):
        reach = int(radius // self.cell) + 1
        ci, cj = math.floor(x / self.cell), math.floor(z / self.cell)
        best = None
        seen = set()
        for i in range(ci - reach, ci + reach + 1):
            for j in range(cj - reach, cj + reach + 1):
                for k in self.grid.get((i, j), ()):
                    if k in seen:
                        continue
                    seen.add(k)
                    hit = self.segment(k, x, z)
                    if hit["d"] <= radius and (best is None or hit["d"] < best["d"]):
                        best = hit
        return best

    def distance(self, x, z, radius=60.0):
        hit = self.nearest(x, z, radius)
        return hit["d"] if hit else math.inf


class City:
    def __init__(self, data, circuit, project):
        self.circuit = circuit
        self.project = project
        self.ways, self.relations, self.trees = [], [], []
        for element in data["elements"]:
            tags = element.get("tags", {})
            if element["type"] == "node":
                if tags.get("natural") == "tree":
                    self.trees.append((project(element["lat"], element["lon"]), tags, element["id"]))
            elif element["type"] == "way" and element.get("geometry"):
                points = [project(p["lat"], p["lon"]) for p in element["geometry"]]
                closed = element["geometry"][0] == element["geometry"][-1] and len(points) > 3
                self.ways.append({"id": element["id"], "tags": tags, "points": points, "closed": closed,
                                  "kind": "way"})
            elif element["type"] == "relation":
                outer = [m["geometry"] for m in element.get("members", [])
                         if m.get("type") == "way" and m.get("geometry") and m.get("role", "outer") in ("outer", "outline", "")]
                rings = [[project(lat, lon) for lat, lon in ring] for ring in assemble(outer)]
                if rings:
                    self.relations.append({"id": element["id"], "tags": tags, "rings": rings, "kind": "relation"})

    def areas(self, test):
        for way in self.ways:
            if way["closed"] and test(way["tags"]):
                yield way, way["points"][:-1]
        for relation in self.relations:
            if test(relation["tags"]):
                for ring in relation["rings"]:
                    yield relation, ring


def assemble(chains):
    """Join multipolygon member ways (lat/lon dictionaries) into closed rings."""
    pending = [[(p["lat"], p["lon"]) for p in chain] for chain in chains if len(chain) >= 2]
    rings = []
    while pending:
        current = pending.pop()
        while current[0] != current[-1]:
            for index, other in enumerate(pending):
                if current[-1] == other[0]:
                    current = current + other[1:]
                elif current[-1] == other[-1]:
                    current = current + other[-2::-1]
                elif current[0] == other[-1]:
                    current = other + current[1:]
                elif current[0] == other[0]:
                    current = other[::-1] + current[1:]
                else:
                    continue
                pending.pop(index)
                break
            else:
                break
        if current[0] == current[-1] and len(current) > 3:
            rings.append(current[:-1])
    return rings


def sea(city):
    coast = [way["points"] for way in city.ways if way["tags"].get("natural") == "coastline"]
    fine = Raster(FINE, 1)
    for line in coast:
        fine.line(line)
    water = flood(fine, FINE_SEED)
    coarse = Raster(COARSE, COARSE_CELL)
    for line in coast:
        coarse.line(line)
    coarse_water = flood(coarse, COARSE_SEED)
    if sum(water) < 0.2 * len(water) or sum(coarse_water) < 0.2 * len(coarse_water):
        raise ValueError("The coastline flood fill did not find the sea; check the coastline ways")
    rings = []
    for ring in trace(water, fine.w, fine.h):
        n = len(ring)
        # Midpoints of the unit cell edges remove the raster staircase before simplification.
        points = [(fine.x0 + (ring[k][0] + ring[(k + 1) % n][0]) / 2,
                   fine.z0 + (ring[k][1] + ring[(k + 1) % n][1]) / 2) for k in range(n)]
        points = simplify_ring(points, 0.9)
        if len(points) >= 3 and abs(signed_area(points)) >= 30:
            rings.append(points)
    return fine, water, coarse, coarse_water, rings


def downsample(raster, data, factor):
    w, h = raster.w // factor, raster.h // factor
    out = bytearray(w * h)
    need = factor * factor // 2
    for j in range(h):
        for i in range(w):
            count = 0
            for jj in range(j * factor, j * factor + factor):
                row = jj * raster.w
                count += sum(data[row + i * factor:row + i * factor + factor])
            out[j * w + i] = 1 if count >= need else 0
    return out, w, h


def relief(circuit, fine, water, coarse, coarse_water):
    small, sw, sh = downsample(fine, water, 4)
    near_sea = chamfer(small, sw, sh, 4)
    far_sea = chamfer(coarse_water, coarse.w, coarse.h, coarse.cell)
    samples = [(circuit.x[k], circuit.z[k], circuit.y[k]) for k in range(0, circuit.n, 4)]

    def height(x, z):
        i, j = int((x - fine.x0) // 4), int((z - fine.z0) // 4)
        if 0 <= i < sw and 0 <= j < sh:
            dw = near_sea[j * sw + i]
        else:
            ci, cj = coarse.index(x, z)
            ci, cj = min(coarse.w - 1, max(0, ci)), min(coarse.h - 1, max(0, cj))
            dw = far_sea[cj * coarse.w + ci]
        ramp = min(230.0, 1.6 + 0.04 * dw + 0.00035 * dw * dw)
        total = weight = 0.0
        closest = math.inf
        for sx, sz, sy in samples:
            d2 = (x - sx) ** 2 + (z - sz) ** 2
            closest = min(closest, d2)
            w = (d2 + 900.0) ** -1.5
            total += w * sy
            weight += w
        blend = math.exp(-closest / 8100.0)
        return ramp + (total / weight - ramp) * blend

    def grid(bounds, step, mark_sea):
        x0, z0, x1, z1 = bounds
        cols, rows = round((x1 - x0) / step) + 1, round((z1 - z0) / step) + 1
        values = []
        for j in range(rows):
            for i in range(cols):
                x, z = x0 + i * step, z0 + j * step
                if mark_sea and wet(coarse, coarse_water, x, z):
                    values.append(-30)
                else:
                    values.append(round(height(x, z) * 10))
        return {"origin": [x0, z0], "step": step, "size": [cols, rows], "dm": values}

    return grid(AREA, RELIEF_STEP, False), grid(COARSE, OUTER_STEP, True)


def building_parts(city):
    parts = []
    for way in city.ways:
        tags = way["tags"]
        if "building:part" not in tags or not way["closed"]:
            continue
        height = number(tags.get("height"))
        if height is None and number(tags.get("building:levels")) is not None:
            height = number(tags["building:levels"]) * 3.1 + 1.5
        if height:
            parts.append((centroid(way["points"][:-1]), height))
    return parts


def default_height(tags, area, key):
    kind = tags.get("building", "yes")
    r = unit("height", key)
    if kind in ("garage", "garages", "shed", "kiosk", "hut", "carport", "service", "toilets", "cabin"):
        return 3.2 + r * 1.5
    if kind in ("church", "chapel", "cathedral"):
        return 14 + r * 6
    if kind == "construction":
        return 7 + r * 6
    if area < 50:
        levels = 2 + int(r * 3)
    elif area < 150:
        levels = 3 + int(r * 4)
    elif area < 2500:
        levels = 5 + int(r * 7)
    else:
        levels = 3 + int(r * 4)
    return levels * 3.1 + 1.5


def style_for(tags, height, area, cx, cz, key):
    kind = tags.get("building", "yes")
    name = tags.get("name", "").lower()
    r = unit("style", key)
    on_rock = inside([(x, z) for x, z, _ in ROCHER], cx, cz)
    if kind in ("hotel", "church", "chapel", "cathedral", "castle", "public", "civic", "government", "museum",
                "palace", "train_station", "courthouse") or "historic" in tags or tags.get("tourism") == "museum":
        return 0
    if on_rock:
        return 3 if r < 0.75 else 0
    if kind in ("office", "commercial") and height > 18:
        return 2
    if height >= 50:
        return 2 if r < 0.3 else 1
    if height >= 26:
        return 1 if r < 0.75 else 2
    near_casino = math.hypot(cx - 560, cz + 470) < 260
    if (near_casino and r < 0.55) or ("villa" in name or "palais" in name) and height < 30 and r < 0.6:
        return 0
    return 3 if r < 0.8 else 0


def buildings(city, circuit, fine, water):
    parts = building_parts(city)
    out, lifts, underpasses, footprints = [], [], [], []
    stats = defaultdict(int)
    for element, ring in city.areas(lambda tags: "building" in tags and "building:part" not in tags):
        tags = element["tags"]
        key = (element["kind"], element["id"])
        if tags.get("building") in ("roof", "no", "ruins") or number(tags.get("layer")) and number(tags["layer"]) < 0:
            stats["skipped tags"] += 1
            continue
        if tags.get("location") in ("underground", "indoor") or tags.get("building") == "underground":
            stats["skipped tags"] += 1
            continue
        ring = oriented(ring)
        if len(ring) < 3:
            continue
        area = signed_area(ring)
        cx, cz = centroid(ring)
        x0, z0, x1, z1 = AREA
        if not (x0 + 4 < cx < x1 - 4 and z0 + 4 < cz < z1 - 4) or area < 12:
            stats["outside"] += 1
            continue
        if sum(wet(fine, water, x, z) for x, z in ring) > 0.6 * len(ring):
            stats["in sea"] += 1
            continue
        reach = circuit.distance(cx, cz, 900) - math.sqrt(area)
        if reach > 800:
            stats["far"] += 1
            continue
        height = number(tags.get("height"))
        if height is None and number(tags.get("building:levels")) is not None:
            height = number(tags["building:levels"]) * 3.1 + 1.5 + 2.6 * (number(tags.get("roof:levels")) or 0)
        if height is None:
            contained = [h for (px, pz), h in parts if inside(ring, px, pz)]
            height = max(contained) if contained else default_height(tags, area, key)
        style = None
        if key in LANDMARKS:
            height, style = LANDMARKS[key]
        height = max(3.0, min(height, 200.0))
        if style is None:
            style = style_for(tags, height, area, cx, cz, key)
        tint = int(unit("tint", key) * 8)
        tolerance = 0.35 if reach < 60 else 0.8 if reach < 400 else 1.5
        vertex_lifts, span = {}, None
        if reach < 45:
            ring, vertex_lifts, span, ok = corridor(ring, circuit, tolerance)
            if not ok:
                stats["corridor drop"] += 1
                continue
            stats["corridor"] += 1
        else:
            simplified = simplify_ring(ring, tolerance)
            if len(simplified) >= 3 and abs(signed_area(simplified)) > 0.6 * area:
                ring = simplified
        ring = oriented(ring) if not vertex_lifts else ring
        if len(ring) < 3 or signed_area(ring) < 12:
            continue
        index = len(out)
        for vertex, bottom in sorted(vertex_lifts.items()):
            lifts += [index, vertex, round(bottom * 10)]
        if span:
            underpasses += [math.floor(span[0] * 10), math.ceil(span[1] * 10)]
        out.append([round(height * 10), style * 8 + tint] + encode(ring))
        footprints.append(ring)
        stats[f"style {style}"] += 1
    return out, lifts, underpasses, footprints, stats


def corridor(ring, circuit, tolerance):
    """Keep buildings out of the racing corridor, or lift them where the road passes below."""
    dense = densify(ring, 2.0)
    hits = [circuit.nearest(x, z, 70) for x, z in dense]
    xs, zs = [p[0] for p in ring], [p[1] for p in ring]
    box = (min(xs) - 8, min(zs) - 8, max(xs) + 8, max(zs) + 8)
    spans, wide = [], []
    for k in range(circuit.n):
        if not (box[0] <= circuit.x[k] <= box[2] and box[1] <= circuit.z[k] <= box[3]):
            continue
        l, p = (k + 1) % circuit.n, (k - 1) % circuit.n
        dx, dz = circuit.x[l] - circuit.x[p], circuit.z[l] - circuit.z[p]
        norm = math.hypot(dx, dz) or 1
        nx, nz = -dz / norm, dx / norm
        hit = [inside(ring, circuit.x[k] + nx * f * circuit.rail[k], circuit.z[k] + nz * f * circuit.rail[k])
               for f in (-1, -0.5, 0, 0.5, 1)]
        if hit[2]:
            spans.append(k * circuit.step)
        if any(hit) and not circuit.in_tunnel(k * circuit.step):
            wide.append(k * circuit.step)
    open_spans = [s for s in spans if not circuit.in_tunnel(s)]
    lifted, points = {}, []
    for index, ((x, z), hit) in enumerate(zip(dense, hits)):
        if hit is None:
            points.append((x, z))
            continue
        lateral, rail = abs(hit["lateral"]), hit["rail"]
        if circuit.in_tunnel(hit["s"]) and lateral < 7.9:
            lifted[len(points)] = hit["y"] + 6.9
            points.append((x, z))
        elif spans and open_spans and lateral < rail + 1.3:
            lifted[len(points)] = hit["y"] + 6.8
            points.append((x, z))
        elif not spans and lateral < rail + 2.9 and hit["d"] < rail + 2.9:
            side = 1 if hit["lateral"] >= 0 else -1
            target = rail + 2.9
            points.append((hit["foot"][0] + hit["left"][0] * side * target,
                           hit["foot"][1] + hit["left"][1] * side * target))
        else:
            points.append((x, z))
    # The centreline decides whether a house spans the road; the full carriageway sets the underpass length.
    span = (min(wide) - 2, max(wide) + 2) if open_spans else None
    original = signed_area(ring)
    if lifted:
        keep = [i in lifted or (i - 1) % len(points) in lifted or (i + 1) % len(points) in lifted
                for i in range(len(points))]
        result, mapping = [], {}
        for index in simplify_ring_indices(points, tolerance, keep):
            point = (round(points[index][0] * 10) / 10, round(points[index][1] * 10) / 10)
            if result and point == result[-1]:
                if index in lifted:
                    mapping[len(result) - 1] = min(mapping.get(len(result) - 1, math.inf), lifted[index])
                continue
            if index in lifted:
                mapping[len(result)] = lifted[index]
            result.append(point)
        if len(result) > 1 and result[0] == result[-1]:
            if len(result) - 1 in mapping:
                mapping[0] = min(mapping.get(0, math.inf), mapping.pop(len(result) - 1))
            result.pop()
        area = signed_area(result) if len(result) >= 3 else 0
        ok = area >= 20 and area >= 0.35 * original and not self_intersects(result)
        return result, mapping, span, ok
    simplified = oriented(simplify_ring(points, tolerance))
    area = signed_area(simplified) if len(simplified) >= 3 else 0
    ok = area >= 20 and area >= 0.35 * original and not self_intersects(simplified)
    return simplified, {}, span, ok


def piers(city, fine, water):
    out, outlines = [], []
    for way in city.ways:
        tags = way["tags"]
        kind = tags.get("man_made")
        if kind not in ("pier", "breakwater", "quay", "groyne"):
            continue
        floating = tags.get("floating") == "yes"
        if way["closed"]:
            ring = way["points"][:-1]
        else:
            width = number(tags.get("width")) or (2.4 if floating else 6.0 if kind == "breakwater" else 3.0)
            ring = buffer_line(way["points"], width)
        code = 1 if floating else 2 if kind in ("breakwater", "groyne") else 3 if kind == "quay" else 0
        samples = densify(ring, 2.0)
        if sum(wet(fine, water, x, z) for x, z in samples) < 0.25 * len(samples):
            continue
        ring = oriented(simplify_ring(oriented(ring), 0.3))
        if len(ring) >= 3 and signed_area(ring) > 4:
            out.append([code] + encode(ring))
            outlines.append((code, ring, way["points"] if not way["closed"] else None, tags))
    for relation in city.relations:
        if relation["tags"].get("man_made") not in ("pier", "breakwater"):
            continue
        floating = relation["tags"].get("floating") == "yes"
        for ring in relation["rings"]:
            ring = oriented(simplify_ring(oriented(ring), 0.3))
            if len(ring) >= 3:
                code = 1 if floating else 2 if relation["tags"]["man_made"] == "breakwater" else 0
                out.append([code] + encode(ring))
                outlines.append((code, ring, None, relation["tags"]))
    return out, outlines


def boats(city, circuit, fine, water, outlines):
    blocked = Raster(FINE, 1)
    for _, ring, _, _ in outlines:
        blocked.polygon(ring)
    placed = []

    def fits(cx, cz, heading, length, beam):
        fx, fz = math.sin(heading), math.cos(heading)
        rx, rz = fz, -fx
        along, across = max(2, math.ceil((length + 1.5) / 1.5)), max(2, math.ceil(beam + 1.0))
        for a in range(along + 1):
            u = (a / along - 0.5) * (length + 1.5)
            for b in range(across + 1):
                v = (b / across - 0.5) * (beam + 1.0)
                x, z = cx + fx * u + rx * v, cz + fz * u + rz * v
                if not wet(fine, water, x, z) or blocked.get(x, z):
                    return False
        if circuit.distance(cx, cz, length + 20) < length / 2 + 9:
            return False
        return True

    def place(cx, cz, heading, length, beam, kind):
        if not fits(cx, cz, heading, length, beam):
            return False
        fx, fz = math.sin(heading), math.cos(heading)
        rx, rz = fz, -fx
        hl, hb = length / 2 + 0.6, beam / 2 + 0.6
        corners = [(cx + fx * a + rx * b, cz + fz * a + rz * b) for a, b in ((-hl, -hb), (hl, -hb), (hl, hb), (-hl, hb))]
        blocked.polygon(corners)
        placed.append([round(cx * 10), round(cz * 10), round(heading * 100) % 628, round(length * 10), kind])
        return True

    marinas = [ring for element, ring in city.areas(lambda tags: tags.get("leisure") == "marina")]

    def in_marina(x, z):
        return any(inside(ring, x, z) for ring in marinas)

    def berth_length(key, port):
        r = unit("boat", key)
        if port:
            return 12 + 30 * r ** 1.6
        return 8 + 14 * r ** 1.4

    def kind_for(length, key):
        if length >= 28:
            return 1
        return 2 if length < 17 and unit("sail", key) < 0.35 else 0

    # Stern-to berths along pontoons and piers.
    for code, ring, line, tags in outlines:
        if code not in (0, 1):
            continue
        if line is None:
            far = max(((a, b) for a in ring for b in ring), key=lambda pair: math.dist(*pair))
            axis = list(far)
            half = abs(signed_area(ring)) / max(1.0, math.dist(*far)) / 2
        else:
            axis = line
            half = (number(tags.get("width")) or 2.4) / 2
        for a, b in zip(axis, axis[1:]):
            span = math.dist(a, b)
            if span < 6:
                continue
            ux, uz = (b[0] - a[0]) / span, (b[1] - a[1]) / span
            mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            port = in_marina(*mid) and mid[1] < 300 and mid[0] > 0
            for side in (-1, 1):
                nx, nz = uz * side, -ux * side
                cursor = 3.0
                while cursor < span - 3:
                    key = (round(a[0]), round(a[1]), side, round(cursor))
                    length = berth_length(key, port)
                    beam = max(3.0, length * 0.27)
                    t = cursor + beam / 2
                    if t > span - 2:
                        break
                    px, pz = a[0] + ux * t, a[1] + uz * t
                    cx, cz = px + nx * (half + 1.0 + length / 2), pz + nz * (half + 1.0 + length / 2)
                    heading = math.atan2(nx, nz)
                    if not place(cx, cz, heading, length, beam, kind_for(length, key)):
                        length = 9 + 5 * unit("small", key)
                        beam = max(2.8, length * 0.3)
                        cx, cz = px + nx * (half + 1.0 + length / 2), pz + nz * (half + 1.0 + length / 2)
                        place(cx, cz, heading, length, beam, kind_for(length, key))
                    cursor += beam + 1.1
    # Superyachts stern-to along the quays of Port Hercule.
    rings = city.sea_rings
    for ring in rings:
        for a, b in zip(ring, ring[1:] + ring[:1]):
            span = math.dist(a, b)
            if span < 20:
                continue
            ux, uz = (b[0] - a[0]) / span, (b[1] - a[1]) / span
            nx, nz = uz, -ux
            cursor = 6.0
            while cursor < span - 6:
                px, pz = a[0] + ux * cursor, a[1] + uz * cursor
                if not in_marina(px, pz):
                    cursor += 6
                    continue
                key = ("quay", round(px), round(pz))
                port = pz < 300 and px > 0
                length = (26 + 44 * unit("yacht", key) ** 1.5) if port else berth_length(key, False)
                beam = max(3.2, length * 0.2 if length > 30 else length * 0.27)
                t = cursor + beam / 2
                px, pz = a[0] + ux * t, a[1] + uz * t
                cx, cz = px + nx * (length / 2 + 1.2), pz + nz * (length / 2 + 1.2)
                if not place(cx, cz, math.atan2(nx, nz), length, beam, kind_for(length, key)):
                    cursor += 3
                    continue
                cursor += beam + 1.6
    # A few superyachts at anchor outside the harbour.
    for k in range(160):
        if sum(1 for boat in placed if boat[4] == 1 and boat[3] > 400) >= 14:
            break
        x = 380 + unit("anchor-x", k) * 760
        z = -620 + unit("anchor-z", k) * 1100
        if not wet(fine, water, x, z):
            continue
        if any(not wet(fine, water, x + dx, z + dz) for dx in (-90, 0, 90) for dz in (-90, 0, 90)):
            continue
        length = 42 + 50 * unit("anchor-length", k)
        place(x, z, 0.35 + 0.5 * unit("anchor-heading", k), length, length * 0.19, 1)
    return [value for boat in placed for value in boat]


class Blocked:
    """1 m occupancy of buildings, streets, water and the racing corridor."""

    def __init__(self, fine, water, footprints, streets):
        self.raster = Raster(FINE, 1)
        data = self.raster.data
        for k, value in enumerate(water):
            if value:
                data[k] = 1
        for ring in footprints:
            self.raster.polygon(ring)
        for width, line in streets:
            self.raster.thick(line, width + 1.0)

    def free(self, x, z):
        return self.raster.get(x, z, 1) == 0


def streets(city):
    out, lines = [], []
    x0, z0, x1, z1 = AREA
    for way in city.ways:
        tags = way["tags"]
        kind = tags.get("highway")
        if not kind or kind in SKIP_HIGHWAYS or tags.get("area") == "yes":
            continue
        if tags.get("tunnel") in ("yes", "building_passage", "covered") or tags.get("covered") == "yes":
            continue
        if tags.get("bridge") not in (None, "no") or (number(tags.get("layer")) or 0) < 0:
            continue
        width = STREET_WIDTH.get(kind)
        if width is None:
            continue
        if tags.get("service") in ("parking_aisle", "driveway") or tags.get("access") == "private":
            width = 4.0
        line = [p for p in way["points"]]
        if not any(x0 <= x <= x1 and z0 <= z <= z1 for x, z in line):
            continue
        line = simplify(line, 0.6)
        out.append([round(width * 10)] + encode(line))
        lines.append((width, line))
    return out, lines


def green(city, fine, water):
    parks, sand, pools = [], [], []
    park_rings, wood_rings = [], []
    for element, ring in city.areas(lambda tags: tags.get("leisure") in ("park", "garden")
                                    or tags.get("landuse") in ("grass", "recreation_ground", "meadow",
                                                               "village_green", "forest", "flowerbed")
                                    or tags.get("natural") in ("wood", "scrub", "grassland")):
        ring = oriented(simplify_ring(ring, 0.6))
        if len(ring) < 3 or signed_area(ring) < 25:
            continue
        cx, cz = centroid(ring)
        x0, z0, x1, z1 = AREA
        if not (x0 - 200 < cx < x1 + 200 and z0 - 200 < cz < z1 + 200):
            continue
        parks.append(encode(ring))
        tags = element["tags"]
        if tags.get("natural") in ("wood", "scrub") or tags.get("landuse") == "forest":
            wood_rings.append(ring)
        elif tags.get("leisure") in ("park", "garden") or signed_area(ring) > 400:
            park_rings.append(ring)
    for element, ring in city.areas(lambda tags: tags.get("natural") == "beach"):
        ring = oriented(simplify_ring(ring, 0.6))
        if len(ring) >= 3:
            sand.append(encode(ring))
    for element, ring in city.areas(lambda tags: tags.get("leisure") == "swimming_pool"):
        tags = element["tags"]
        if tags.get("indoor") == "yes" or tags.get("location") in ("roof", "indoor", "rooftop") or \
                tags.get("covered") == "yes" or (number(tags.get("level")) or 0) > 0:
            continue
        ring = oriented(simplify_ring(ring, 0.25))
        if len(ring) >= 3 and signed_area(ring) >= 20:
            pools.append(ring)
    return parks, sand, pools, park_rings, wood_rings


def trees(city, circuit, blocked, park_rings, wood_rings, fine, water, footprints):
    out = []
    taken = set()

    def corridor_free(x, z):
        hit = circuit.nearest(x, z, 16)
        return hit is None or abs(hit["lateral"]) > hit["rail"] + 3.6

    def add(x, z, kind):
        cell = (round(x / 3), round(z / 3))
        if cell in taken:
            return
        taken.add(cell)
        out.extend((round(x * 10), round(z * 10), kind))

    x0, z0, x1, z1 = AREA
    for (x, z), tags, key in city.trees:
        if not (x0 < x < x1 and z0 < z < z1):
            continue
        text = " ".join(tags.get(k, "") for k in ("genus", "species", "taxon", "leaf_type", "name", "denotation")).lower()
        if any(word in text for word in PALMS):
            kind = 0
        elif any(word in text for word in PINES):
            kind = 2
        elif "broadleaved" in text:
            kind = 1
        else:
            kind = 0 if unit("palm", key) < 0.5 else 1
        if corridor_free(x, z) and not wet(fine, water, x, z):
            add(x, z, kind)
    building_cells = Raster(FINE, 1)
    for ring in footprints:
        building_cells.polygon(ring)
    for rings, spacing, kinds in ((park_rings, 10.0, (0, 1, 1, 2)), (wood_rings, 7.0, (1, 2, 2, 1))):
        for ring in rings:
            xs, zs = [p[0] for p in ring], [p[1] for p in ring]
            gx = math.floor(min(xs) / spacing)
            while gx * spacing <= max(xs):
                gz = math.floor(min(zs) / spacing)
                while gz * spacing <= max(zs):
                    key = (gx, gz, spacing)
                    x = (gx + 0.15 + 0.7 * unit("tx", key)) * spacing
                    z = (gz + 0.15 + 0.7 * unit("tz", key)) * spacing
                    if inside(ring, x, z) and blocked.free(x, z) and not building_cells.get(x, z) \
                            and corridor_free(x, z):
                        add(x, z, kinds[int(unit("tk", key) * len(kinds))])
                    gz += 1
                gx += 1
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, help="read or write the raw Overpass response here")
    args = parser.parse_args()
    track = json.loads(TRACK.read_text(encoding="utf-8"))
    lat0, lon0 = track["origin"]
    scale = track["horizontalScale"]
    x_scale = 111320 * math.cos(math.radians(lat0))

    def project(lat, lon):
        return ((lon - lon0) * x_scale * scale, (lat0 - lat) * 110540 * scale)

    data = fetch(args.cache)
    circuit = Circuit(track)
    city = City(data, circuit, project)
    fine, water, coarse, coarse_water, sea_rings = sea(city)
    city.sea_rings = sea_rings
    inner, outer = relief(circuit, fine, water, coarse, coarse_water)
    houses, lifts, underpasses, footprints, stats = buildings(city, circuit, fine, water)
    pier_data, outlines = piers(city, fine, water)
    boat_data = boats(city, circuit, fine, water, outlines)
    street_data, street_lines = streets(city)
    parks, sand, pools, park_rings, wood_rings = green(city, fine, water)
    blocked = Blocked(fine, water, footprints, street_lines)
    tree_data = trees(city, circuit, blocked, park_rings, wood_rings, fine, water, footprints)
    pool_data = [encode(ring) for ring in pools
                 if not any(inside(f, *centroid(ring)) for f in footprints
                            if min(p[0] for p in f) <= centroid(ring)[0] <= max(p[0] for p in f))]
    body = {
        "area": list(AREA),
        "relief": inner,
        "hinterland": outer,
        "rocher": {"top": round(ROCHER_TOP * 10), "ring": [value for x, z, soft in ROCHER for value in (x * 10, z * 10, soft)]},
        "sea": [encode(ring) for ring in sea_rings],
        "buildings": houses,
        "lifts": lifts,
        "underpasses": underpasses,
        "piers": pier_data,
        "boats": boat_data,
        "trees": tree_data,
        "streets": street_data,
        "parks": parks,
        "sand": sand,
        "pools": pool_data,
    }
    revision = hashlib.sha256(json.dumps(body, separators=(",", ":")).encode()).hexdigest()[:12]
    header = {
        "revision": revision,
        "source": "Overpass API, OpenStreetMap buildings, coastline, harbour, streets, parks and trees",
        "osmBase": data.get("osm3s", {}).get("timestamp_osm_base"),
        "license": "https://opendatacommons.org/licenses/odbl/1-0/",
        "credit": "© OpenStreetMap contributors, https://www.openstreetmap.org/copyright",
        "trackRevision": track["revision"],
        "origin": track["origin"],
        "horizontalScale": scale,
        "units": "Coordinates and heights in decimetres; rings and lines are delta-encoded.",
        "reliefNote": "Approximate visual relief from circuit heights and distance to the sea; OSM has no terrain model.",
        "heightNote": "Building heights use OSM height or levels; missing values are deterministic estimates.",
    }
    lines = [json.dumps(header, ensure_ascii=False, indent=2)[:-2]]
    for key, value in body.items():
        if isinstance(value, list) and value and isinstance(value[0], list):
            rows = ",\n    ".join(json.dumps(row, separators=(",", ":")) for row in value)
            lines.append(f',\n  "{key}": [\n    {rows}\n  ]')
        else:
            lines.append(f',\n  "{key}": {json.dumps(value, separators=(",", ":"))}')
    OUTPUT.write_text("".join(lines) + "\n}\n", encoding="utf-8")
    size = OUTPUT.stat().st_size
    print(f"OSM base {header['osmBase']}: {len(houses)} buildings, {len(lifts) // 3} lifted vertices, "
          f"{len(underpasses) // 2} underpasses, {len(pier_data)} piers, {len(boat_data) // 5} boats, "
          f"{len(tree_data) // 3} trees, {len(street_data)} streets, {len(parks)} green areas, "
          f"{len(sea_rings)} sea outlines")
    print(", ".join(f"{key}: {value}" for key, value in sorted(stats.items())))
    print(f"Wrote {OUTPUT.relative_to(ROOT)} ({size / 1024:.0f} KiB)")


if __name__ == "__main__":
    main()
