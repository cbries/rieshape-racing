#!/usr/bin/env python3
"""Export a local Monaco centre line from OSM relation 148194."""

import hashlib
import json
import math
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "src" / "track" / "monaco.json"
RELATION = 148194
LENGTH = 3337
STEP = 2
START = 4937755860
URL = f"https://api.openstreetmap.org/api/0.6/relation/{RELATION}/full.json"

# Circuit order, with reverse traversals where the OSM road geometry is opposite
# to race direction. The start/finish way is split at its tagged timing-line node.
# Larger single-vertex turns are junction artefacts; tighter bends would fold the inner barrier.
MAX_VERTEX_TURN = 60
MIN_RADIUS = 9.0
WIDTH_RAMP = 16
ROUTE = [
    (166399479, False, "Start/Ziel"),
    (1453878835, False, "Sainte-Dévote"),
    (1081401616, False, None),
    (157719644, False, "Beau Rivage"),
    (254596486, False, None),
    (1551240829, False, "Massenet"),
    (161775592, False, None),
    (1082515450, True, None),
    (161752645, True, None),
    (4229658, True, "Casino Square"),
    (4230009, False, "Mirabeau Haute"),
    (4230006, False, None),
    (434567309, False, None),
    (166399501, False, "Fairmont Hairpin"),
    (568187257, True, None),
    (4230007, True, "Mirabeau Bas"),
    (1148675745, False, None),
    (1470365906, False, None),
    (1470365907, False, "Portier"),
    (1148199871, False, "Tunnel"),
    (41929969, True, None),
    (4230891, True, None),
    (1230247123, True, "Nouvelle Chicane"),
    (160004393, True, None),
    (4229536, True, None),
    (1451501763, True, None),
    (348019480, True, None),
    (1081401613, False, "Tabac"),
    (485746484, True, None),
    (503475642, False, None),
    (1081401614, False, "Piscine"),
    (214636589, False, None),
    (1081401615, False, "La Rascasse"),
    (39839529, True, "Antony Noghès"),
    (1081401617, False, None),
    (168681959, False, None),
    (60767229, False, None),
    (4226740, False, None),
    (1019174508, False, None),
    (166399479, False, None),
]

# These heights are a documented visual approximation; the OSM relation has no DEM.
# They follow published circuit figures: about 43 m between the harbour and Casino Square
# and no gradient much steeper than 12 %.
HEIGHTS = {
    "Start/Ziel": 3,
    "Sainte-Dévote": 9,
    "Beau Rivage": 25,
    "Massenet": 43,
    "Casino Square": 46,
    "Mirabeau Haute": 44,
    "Fairmont Hairpin": 30,
    "Mirabeau Bas": 18,
    "Portier": 13,
    "Tunnel": 12,
    "Nouvelle Chicane": 8,
    "Tabac": 5,
    "Piscine": 4,
    "La Rascasse": 3,
    "Antony Noghès": 3,
}


def fetch():
    request = urllib.request.Request(URL, headers={"User-Agent": "RieshapeRacing-TrackBuilder/1.0"})
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.load(response)


def distance(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def smooth_line(points, spacing=1.0):
    """Centripetal-style Hermite interpolation, resampled by local chord length."""
    cumulative = [0.0]
    for i, point in enumerate(points):
        cumulative.append(cumulative[-1] + distance(point, points[(i + 1) % len(points)]))
    total = cumulative[-1]
    tangents = []
    for i, point in enumerate(points):
        previous = points[i - 1]
        following = points[(i + 1) % len(points)]
        span = cumulative[i + 1] - cumulative[i - 1] if i else (
            cumulative[1] + total - cumulative[-2])
        tangents.append(((following[0] - previous[0]) / span, (following[1] - previous[1]) / span))
    dense = []
    for i, start in enumerate(points):
        end = points[(i + 1) % len(points)]
        chord = cumulative[i + 1] - cumulative[i]
        count = max(2, math.ceil(chord / spacing))
        for j in range(count):
            t = j / count
            t2, t3 = t * t, t * t * t
            h00, h10 = 2 * t3 - 3 * t2 + 1, t3 - 2 * t2 + t
            h01, h11 = -2 * t3 + 3 * t2, t3 - t2
            x = h00 * start[0] + h10 * chord * tangents[i][0] + h01 * end[0] + h11 * chord * tangents[(i + 1) % len(points)][0]
            z = h00 * start[1] + h10 * chord * tangents[i][1] + h01 * end[1] + h11 * chord * tangents[(i + 1) % len(points)][1]
            dense.append((x, z))
    dense.append(dense[0])
    arc = [0.0]
    for a, b in zip(dense, dense[1:]):
        arc.append(arc[-1] + distance(a, b))
    return dense, arc


def turn(a, b, c):
    first = math.atan2(b[0] - a[0], b[1] - a[1])
    second = math.atan2(c[0] - b[0], c[1] - b[1])
    return (second - first + 3 * math.pi) % (2 * math.pi) - math.pi


def despike(route, limit=math.radians(MAX_VERTEX_TURN)):
    """Drop single OSM vertices that fold the line back, such as offset junction nodes between ways."""
    while len(route) > 3:
        turns = [(abs(turn(route[i - 1], route[i], route[i + 1])), i) for i in range(1, len(route) - 1)]
        worst, index = max(turns)
        if worst <= limit:
            return
        del route[index]


def radius(a, b, c):
    cross = abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
    return distance(a, b) * distance(b, c) * distance(a, c) / (2 * cross) if cross > 1e-9 else math.inf


def relax(line, minimum=MIN_RADIUS, reach=3):
    """Locally smooth the closed dense line until no bend is tighter than the inner barrier allows."""
    points = [list(point) for point in line[:-1]]
    n = len(points)
    for _ in range(2000):
        tight = [i for i in range(n) if radius(points[i - reach], points[i], points[(i + reach) % n]) < minimum]
        if not tight:
            break
        moved = {}
        for i in tight:
            for k in range(i - 2 * reach, i + 2 * reach + 1):
                j = k % n
                a, b = points[j - 1], points[(j + 1) % n]
                moved[j] = (points[j][0] + 0.25 * (a[0] + b[0] - 2 * points[j][0]),
                            points[j][1] + 0.25 * (a[1] + b[1] - 2 * points[j][1]))
        for j, point in moved.items():
            points[j] = list(point)
    else:
        raise ValueError(f"Could not relax the Monaco line to a {minimum} m minimum radius")
    dense = [tuple(point) for point in points] + [tuple(points[0])]
    arc = [0.0]
    for a, b in zip(dense, dense[1:]):
        arc.append(arc[-1] + distance(a, b))
    return dense, arc


def point_at(line, arc, station):
    index = min(len(arc) - 2, max(0, next((i - 1 for i, value in enumerate(arc) if value >= station), len(arc) - 2)))
    span = arc[index + 1] - arc[index]
    t = (station - arc[index]) / span if span else 0
    return (line[index][0] + t * (line[index + 1][0] - line[index][0]),
            line[index][1] + t * (line[index + 1][1] - line[index][1]))


def main():
    data = fetch()
    relation = next(item for item in data["elements"] if item["type"] == "relation" and item["id"] == RELATION)
    if relation["tags"].get("length") != str(LENGTH):
        raise ValueError("OSM relation length no longer matches the 2026 circuit distance")
    ways = {item["id"]: item for item in data["elements"] if item["type"] == "way"}
    nodes = {item["id"]: item for item in data["elements"] if item["type"] == "node"}
    start = nodes[START]
    start_way = ways[166399479]
    split = start_way["nodes"].index(START)
    origin_lat, origin_lon = start["lat"], start["lon"]
    x_scale = 111320 * math.cos(math.radians(origin_lat))

    def local(node_id):
        node = nodes[node_id]
        return ((node["lon"] - origin_lon) * x_scale, (origin_lat - node["lat"]) * 110540)

    route, sections, tunnel_start, tunnel_end = [], [], None, None
    for way_id, reverse, name in ROUTE:
        way = ways[way_id]
        ids = way["nodes"]
        if way_id == 166399479:
            ids = ids[split:] if not route else ids[:split + 1]
        if reverse:
            ids = list(reversed(ids))
        segment = [local(node_id) for node_id in ids]
        if not route:
            route.extend(segment)
        else:
            gap = distance(route[-1], segment[0])
            if gap > 30:
                raise ValueError(f"Unexpected {gap:.1f} m gap before OSM way {way_id}")
            if gap > 0.5:
                route.append(segment[0])
            route.extend(segment[1:])
            despike(route)
        if name:
            sections.append({"name": name, "station": sum(distance(a, b) for a, b in zip(route, route[1:]))})
        if way_id == 1148199871:
            tunnel_start = sections[-1]["station"]
        if way_id == 4230891:
            tunnel_end = sum(distance(a, b) for a, b in zip(route, route[1:]))

    if distance(route[0], route[-1]) > 0.05:
        raise ValueError("The assembled Monaco lap does not close at its start/finish point")
    line, arc = relax(smooth_line(route)[0])
    source_length = arc[-1]
    scale = LENGTH / source_length
    if not 0.85 <= scale <= 1.15:
        raise ValueError(f"OSM route geometry is {source_length:.1f} m; refusing scale {scale:.3f}")

    sections = [{"name": section["name"], "s": round(section["station"] * scale)} for section in sections]
    sections[0]["s"] = 0
    anchors = sorted((section["s"], HEIGHTS[section["name"]]) for section in sections)
    anchors.append((LENGTH, anchors[0][1]))
    slopes = [(b_y - a_y) / max(1, b_s - a_s) for (a_s, a_y), (b_s, b_y) in zip(anchors, anchors[1:])]
    tangents = [0.0] * len(anchors)
    for i in range(1, len(anchors) - 1):
        before, after = slopes[i - 1], slopes[i]
        if before * after > 0:
            h0, h1 = anchors[i][0] - anchors[i - 1][0], anchors[i + 1][0] - anchors[i][0]
            w0, w1 = 2 * h1 + h0, h1 + 2 * h0
            tangents[i] = (w0 + w1) / (w0 / before + w1 / after)

    def height(station):
        # Monotone cubic Hermite interpolation keeps climbs and descents continuous without overshoot.
        for i, ((a_s, a_y), (b_s, b_y)) in enumerate(zip(anchors, anchors[1:])):
            if station <= b_s:
                span = max(1, b_s - a_s)
                t = (station - a_s) / span
                return ((2 * t ** 3 - 3 * t ** 2 + 1) * a_y + (t ** 3 - 2 * t ** 2 + t) * span * tangents[i]
                        + (-2 * t ** 3 + 3 * t ** 2) * b_y + (t ** 3 - t ** 2) * span * tangents[i + 1])
        return anchors[-1][1]

    stations = list(range(0, LENGTH, STEP))
    rows = []
    narrow_from = next(section["s"] for section in sections if section["name"] == "Fairmont Hairpin")
    narrow_to = next(section["s"] for section in sections if section["name"] == "Mirabeau Bas")
    for station in stations:
        x, z = point_at(line, arc, station / scale)
        x *= scale
        z *= scale
        inside = min(station - narrow_from, narrow_to - station) / WIDTH_RAMP
        width = 4.3 - 0.45 * min(1, max(0, inside + 0.5))
        rows.append([round(x * 1000), round(height(station) * 1000), round(z * 1000), round(width * 100)])

    for section in sections:
        if section["name"] == "Tunnel":
            section["s"] = round(tunnel_start * scale)
        if section["name"] == "Nouvelle Chicane":
            section["s"] = round(tunnel_end * scale)
    version = hashlib.sha256(json.dumps([rows, sections], separators=(",", ":")).encode()).hexdigest()[:12]
    output = {
        "revision": version,
        "source": URL,
        "relation": RELATION,
        "osmVersion": relation["version"],
        "license": "https://opendatacommons.org/licenses/odbl/1-0/",
        "credit": "© OpenStreetMap contributors, https://www.openstreetmap.org/copyright",
        "origin": [origin_lat, origin_lon],
        "length": LENGTH,
        "step": STEP,
        "columns": ["east_mm", "elevation_mm", "south_mm", "half_width_cm"],
        "elevationNote": "Approximate visual profile; OSM relation 148194 contains no elevation data.",
        "horizontalScale": round(scale, 9),
        "tunnel": [round(tunnel_start * scale), round(tunnel_end * scale)],
        "sections": sections,
        "samples": rows,
    }
    header = json.dumps({key: value for key, value in output.items() if key != "samples"},
                        ensure_ascii=False, indent=2)[:-2]
    samples = (json.dumps(row, separators=(",", ":")) for row in rows)
    OUTPUT.write_text(header + ',\n  "samples": [\n    ' + ",\n    ".join(samples) + "\n  ]\n}\n",
                      encoding="utf-8")
    print(f"OSM relation {RELATION} v{relation['version']}: {source_length:.1f} m source, scale {scale:.4f}")
    print(f"Exported {len(rows)} stations and {len(sections)} section markers to {OUTPUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
