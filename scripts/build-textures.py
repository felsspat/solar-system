#!/usr/bin/env python3
"""Builds public/textures/: two sizes of every real surface map (small loads at once, large when you come close).

Runs once by hand in WSL (needs Pillow), the result is in git and is served by GitHub Pages with the site:
    wsl -e python3 /mnt/c/<path>/solar-system/scripts/build-textures.py

Sources (see CREDITS.md), nothing is painted:
  - Solar System Scope (CC BY 4.0), downloaded once into .cache/textures/ (8k where they offer it)
  - the USGS/NASA mosaics of moons and dwarf planets as space-engine prepared them (../space-engine/godot/assets/sol/hd,
    made by its tools/make-moons.py from public-domain mosaics; gaps no probe saw are filled from elsewhere on the body)
"""
import os
import sys
import urllib.request

from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, ".cache", "textures")
OUT = os.path.join(ROOT, "public", "textures")
SPACE = os.path.join(ROOT, "..", "space-engine", "godot", "assets", "sol")
SSS = "https://www.solarsystemscope.com/textures/download/"
SMALL = 1024
LARGE = 8192

# texture id → (source, kind). Source: "sss:<file>" (Solar System Scope) or "space:<path below sol/>".
MAPS = {
    "sun": "sss:8k_sun.jpg",
    "mercury": "space:hd/mercury.jpg",
    "venus": "sss:8k_venus_surface.jpg",
    "venus-atmosphere": "space:hd/venus_atmosphere.jpg",
    "earth": "sss:8k_earth_daymap.jpg",
    "earth-night": "sss:8k_earth_nightmap.jpg",
    "earth-clouds": "sss:8k_earth_clouds.jpg",
    "moon": "sss:8k_moon.jpg",
    "mars": "sss:8k_mars.jpg",
    "jupiter": "sss:8k_jupiter.jpg",
    "saturn": "sss:8k_saturn.jpg",
    "saturn-rings": "sss:8k_saturn_ring_alpha.png",
    "uranus": "sss:2k_uranus.jpg",
    "neptune": "sss:2k_neptune.jpg",
    "milky-way": "sss:8k_stars_milky_way.jpg",
    **{m: f"space:hd/{m}.jpg" for m in ["io", "europa", "ganymede", "callisto", "mimas", "enceladus", "tethys", "dione",
                                         "rhea", "titan", "iapetus", "triton", "pluto", "charon", "ceres", "vesta"]},
}


def source(spec):
    where, name = spec.split(":", 1)
    if where == "space":
        return os.path.join(SPACE, name)
    path = os.path.join(CACHE, name)
    if not os.path.exists(path):
        os.makedirs(CACHE, exist_ok=True)
        print("fetching", name)
        req = urllib.request.Request(SSS + name, headers={"User-Agent": "solar-system-viewer-texture-build/0.1"})
        with urllib.request.urlopen(req) as r, open(path + ".part", "wb") as f:
            f.write(r.read())
        os.replace(path + ".part", path)
    return path


def save(img, path, width):
    if img.width > width:
        img = img.resize((width, width // 2) if img.height * 2 == img.width else (width, round(img.height * width / img.width)),
                         Image.LANCZOS)
    if path.endswith(".png"):
        img.save(path, optimize=True)
    else:
        img.convert("RGB").save(path, quality=86, optimize=True, progressive=True)
    return img.size


def main():
    only = set(sys.argv[1:])
    os.makedirs(OUT, exist_ok=True)
    for tid, spec in MAPS.items():
        if only and tid not in only:
            continue
        img = Image.open(source(spec))
        ext = ".png" if spec.endswith(".png") else ".jpg"
        if ext == ".jpg" and img.mode not in ("RGB", "L"):
            img = img.convert("RGB")
        small = save(img, os.path.join(OUT, f"{tid}-small{ext}"), SMALL)
        large = save(img, os.path.join(OUT, f"{tid}{ext}"), LARGE)
        print(f"{tid}: {img.size} -> {small}, {large}")


if __name__ == "__main__":
    main()
