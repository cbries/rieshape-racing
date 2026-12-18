#!/usr/bin/env python3
"""Fetch and cache the small CC0 material and HDRI maps shipped with Rieshape Racing."""

from __future__ import annotations

import hashlib
import json
import re
import tempfile
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "public" / "assets"
CACHE = ROOT / ".asset-cache"
API = "https://ambientcg.com/api/v2/full_json"
MATERIALS = {
    "Asphalt024A": ("asphalt", "https://ambientcg.com/a/Asphalt024A"),
    "Gravel023": ("gravel", "https://ambientcg.com/a/Gravel023"),
    "Grass001": ("grass", "https://ambientcg.com/a/Grass001"),
}
MAPS = {
    "Color": "color",
    "NormalGL": "normal",
    "Roughness": "roughness",
    "AmbientOcclusion": "ao",
}
POLYHAVEN = "https://api.polyhaven.com"
HDRI = "kloofendal_48d_partly_cloudy"
HDRI_MD5 = "ee096fe9e26ce29d8f110b5ba0579011"


def fetch(url: str, expected_md5: str | None = None) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "ApexRidge-AssetPipeline/1.0"})
    with urllib.request.urlopen(request, timeout=90) as response:
        data = response.read()
    if expected_md5 and hashlib.md5(data, usedforsecurity=False).hexdigest() != expected_md5:
        raise ValueError(f"Poly Haven HDRI checksum mismatch: {url}")
    return data


def fetch_json(url: str) -> dict:
    return json.loads(fetch(url))


def cached_zip(filename: str, url: str, expected_size: int) -> tuple[Path, str]:
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / filename
    data = path.read_bytes() if path.exists() else b""
    if len(data) != expected_size:
        data = fetch(url)
        if len(data) != expected_size:
            raise ValueError(f"Unexpected download size for {filename}: {len(data)}")
        with tempfile.NamedTemporaryFile(dir=CACHE, delete=False) as temporary:
            temporary.write(data)
            temporary_path = Path(temporary.name)
        temporary_path.replace(path)
    return path, hashlib.sha256(data).hexdigest()


def material_entries() -> list[dict]:
    entries = []
    for asset_id, (stem, source_url) in MATERIALS.items():
        response = fetch_json(f"{API}?id={asset_id}&include=downloadData&limit=1")
        asset = next((item for item in response["foundAssets"] if item["assetId"] == asset_id), None)
        if not asset:
            raise ValueError(f"ambientCG did not return asset {asset_id}")
        downloads = asset["downloadFolders"]["default"]["downloadFiletypeCategories"]["zip"]["downloads"]
        archive = next(item for item in downloads if item["attribute"] == "1K-JPG")
        package, package_hash = cached_zip(
            archive["fileName"], archive["fullDownloadPath"], archive["size"]
        )
        selected = {}
        with zipfile.ZipFile(package) as zipped:
            for item in zipped.infolist():
                for source_map, output_map in MAPS.items():
                    if re.search(rf"_{source_map}\.jpg$", item.filename, re.IGNORECASE):
                        if item.file_size > 5_000_000 or Path(item.filename).name != item.filename:
                            raise ValueError(f"Unexpected map file in {archive['fileName']}")
                        selected[output_map] = zipped.read(item)
                        break
        if "color" not in selected or "normal" not in selected or "roughness" not in selected:
            raise ValueError(f"Incomplete 1K PBR maps for {asset_id}: {sorted(selected)}")

        maps = []
        folder = OUTPUT / "materials"
        folder.mkdir(parents=True, exist_ok=True)
        for map_name, data in selected.items():
            path = folder / f"{stem}-{map_name}.jpg"
            if not path.exists() or path.read_bytes() != data:
                path.write_bytes(data)
            maps.append({
                "map": map_name,
                "file": path.relative_to(ROOT).as_posix(),
                "bytes": len(data),
                "sha256": hashlib.sha256(data).hexdigest(),
                "modified": "Original 1K JPG PBR map; used locally without external requests.",
            })
        entries.append({
            "id": asset_id,
            "title": asset["displayName"],
            "source": "ambientCG",
            "sourceUrl": source_url,
            "author": "ambientCG",
            "license": "CC0 1.0 Universal",
            "licenseUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
            "package": archive["fileName"],
            "packageUrl": archive["fullDownloadPath"],
            "packageBytes": archive["size"],
            "packageSha256": package_hash,
            "maps": maps,
        })
    return entries


def hdri_entry() -> dict:
    files = fetch_json(f"{POLYHAVEN}/files/{HDRI}")
    info = fetch_json(f"{POLYHAVEN}/info/{HDRI}")
    source_file = files["hdri"]["1k"]["hdr"]
    data = fetch(source_file["url"], HDRI_MD5)
    path = OUTPUT / "hdri" / f"{HDRI}_1k.hdr"
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists() or hashlib.sha256(path.read_bytes()).digest() != hashlib.sha256(data).digest():
        path.write_bytes(data)
    return {
        "id": HDRI,
        "title": info["name"],
        "source": "Poly Haven",
        "sourceUrl": f"https://polyhaven.com/a/{HDRI}",
        "author": ", ".join(info["authors"]),
        "license": "CC0",
        "licenseUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
        "downloadUrl": source_file["url"],
        "downloadBytes": source_file["size"],
        "downloadMd5": HDRI_MD5,
        "file": path.relative_to(ROOT).as_posix(),
        "bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "modified": "Original 1K Radiance HDR; color and light are handled by Three.js.",
    }


if __name__ == "__main__":
    manifest = {
        "version": 1,
        "description": "Locally bundled, CC0 racing-surface PBR materials and reflection HDRI.",
        "materials": material_entries(),
        "hdri": hdri_entry(),
    }
    manifest_path = OUTPUT / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    total = sum(item["bytes"] for material in manifest["materials"] for item in material["maps"])
    total += manifest["hdri"]["bytes"]
    print(f"Verified {sum(len(m['maps']) for m in manifest['materials']) + 1} CC0 files ({total:,} bytes).")
    print(f"Manifest: {manifest_path.relative_to(ROOT)}")
