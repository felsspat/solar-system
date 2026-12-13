#!/usr/bin/env python3
"""Builds public/textures/moon/: sharper pictures of the ground where Apollo landed, four sizes per place.

Runs once by hand in WSL (needs Pillow and numpy; loads only the parts it needs of the huge files, by range requests):
    wsl -e python3 /mnt/c/<path>/solar-system/scripts/build-moon-sites.py [site ...]

Sources, NASA/GSFC/Arizona State University (see CREDITS.md):
  - Wide angle camera mosaic of the whole Moon, 100 m per pixel (USGS copy)
  - Narrow angle camera: mosaics of the regions (5 m), and orthophotos of the landing places (50 or 60 cm), LROC RDR archive
Places: src/data/apollo.json. Colour and large-scale brightness come from the global map, as for Mars (build-mars-sites.py).
"""
import importlib.util
import json
import math
import os
import re
import struct
import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("mars", os.path.join(ROOT, "scripts", "build-mars-sites.py"))
mars = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mars)
read, blur, detail, part = mars.read, mars.blur, mars.detail, mars.part

CACHE = os.path.join(ROOT, ".cache", "moon-sites")
OUT = os.path.join(ROOT, "public", "textures", "moon")
DEG = math.pi / 180 * 1737400.0  # metres per degree
WAC = "https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Lunar_LRO_LROC-WAC_Mosaic_global_100m_June2013.tif"
NAC = "https://pds.lroc.im-ldi.com/data/LRO-L-LROC-5-RDR-V1.0/LROLRC_2001/DATA/"
# Mission → mosaic of the region, orthophoto of the place.
FILES = {
    "11": ("APOLLO11HIA/NAC_ROI_APOLLO11HIA_E010N0234_5M", "APOLLO11/NAC_DTM_APOLLO11_M150361817_50CM"),
    "12": ("APOLLO12LOA/NAC_ROI_APOLLO12LOA_E024S3368_5M", "APOLLO12/NAC_DTM_APOLLO12_M120005333_50CM"),
    "14": ("APOLLO14LOB/NAC_ROI_APOLLO14LOB_E037S3425_5M", "APOLLO14/NAC_DTM_APOLLO14_M150633128_50CM"),
    "15": ("APOLLO15LOB/NAC_ROI_APOLLO15LOB_E259N0038_5M", "APOLLO15/NAC_DTM_APOLLO15_M111571816_50CM"),
    "16": ("APOLLO16LOA/NAC_ROI_APOLLO16LOA_E090S0155_5M", "APOLLO16_2/NAC_DTM_APOLLO16_2_M152770233_50CM"),
    "17": ("APOLLO17LOB/NAC_ROI_APOLLO17LOB_E206N0304_5M", "APOLLO17_1/NAC_DTM_APOLLO17_1_M134985003_60CM"),
}


class Pds:
    """A picture of the archive: a text label, then plain rows of numbers."""
    def __init__(self, url):
        self.url = url
        label = read(url, 0, 16000).decode("latin1")

        def text(key):
            return re.search(r"^\s*" + re.escape(key) + r"\s*=\s*([^\r\n]+)", label, re.M).group(1).strip()

        def number(key):
            return float(text(key).split("<")[0].strip("( ,"))
        self.lines, self.width, self.bits = int(number("LINES")), int(number("LINE_SAMPLES")), int(number("SAMPLE_BITS"))
        self.kind = {16: "i2", 32: "f4"}[self.bits]
        if "UNSIGNED" in text("SAMPLE_TYPE"):
            self.kind = "u2"
        self.kind = (">" if "MSB" in text("SAMPLE_TYPE") else "<") + self.kind
        at = text("^IMAGE")
        self.start = int(at.split("<")[0]) - 1 if "BYTES" in at else (int(at) - 1) * int(number("RECORD_BYTES"))
        self.res, self.x0, self.y0 = number("MAP_SCALE"), number("SAMPLE_PROJECTION_OFFSET"), number("LINE_PROJECTION_OFFSET")
        self.lat, self.lon = number("CENTER_LATITUDE"), number("CENTER_LONGITUDE")

    def around(self, lon, lat, n, metres):
        """n × n points, `metres` apart, around a place (NaN where nothing is), each the mean of what lies in it."""
        # This projection is squeezed by the cosine of its own latitude, ours by that of the place.
        step = metres / self.res
        x = self.x0 + (((lon - self.lon + 180) % 360) - 180) * DEG * math.cos(math.radians(self.lat)) / self.res
        y = self.y0 - lat * DEG / self.res
        stretch = math.cos(math.radians(self.lat)) / math.cos(math.radians(lat))
        half = math.ceil(n / 2 * step) + 4
        top, bottom = max(0, round(y) - half), min(self.lines, round(y) + half)
        size = self.bits // 8
        raw = read(self.url, self.start + top * self.width * size, (bottom - top) * self.width * size)
        a = np.frombuffer(raw, self.kind).reshape(bottom - top, self.width).astype(np.float32)
        a = np.where((a < -30000) | (a == 0) | ~np.isfinite(a) | (a >= 65535), np.nan, a)
        ok = np.isfinite(a)
        box = (x - n / 2 * step * stretch, y - top - n / 2 * step, x + n / 2 * step * stretch, y - top + n / 2 * step)
        pad = [max(0, math.ceil(-box[1])), max(0, math.ceil(box[3] - a.shape[0])), max(0, math.ceil(-box[0])), max(0, math.ceil(box[2] - a.shape[1]))]
        shape = ((pad[0], pad[1]), (pad[2], pad[3]))
        box = (box[0] + pad[2], box[1] + pad[0], box[2] + pad[2], box[3] + pad[0])

        def scaled(v):
            return np.asarray(Image.fromarray(np.pad(v, shape).astype(np.float32)).resize((n, n), Image.BOX if step > 1.5 else Image.BICUBIC, box=box))
        full, share = scaled(np.where(ok, a, 0)), scaled(ok.astype(np.float32))
        return np.where(share > 0.6, full / np.maximum(share, 0.1), np.nan).astype(np.float32)


def wide(lon, lat, n):
    """n × n pixels of the 100 m map (one uncompressed row per strip)."""
    width = 109164
    first = struct.unpack("<Q", read(WAC, 437048, 8))[0]
    x, y = round((((lon + 180) % 360) / 360) * width) - n // 2, round((90 - lat) * DEG / 100) - n // 2
    assert 0 <= x < width - n, "over the edge of the map"
    with ThreadPoolExecutor(12) as pool:
        rows = list(pool.map(lambda r: np.frombuffer(read(WAC, first + (y + r) * width + x, n), np.uint8), range(n)))
    a = np.array(rows).astype(np.float32)
    # Its rows are as long in degrees as at the equator: to metres on the ground.
    c = math.cos(math.radians(lat))
    squeezed = np.asarray(Image.fromarray(a).resize((n, n), Image.BICUBIC, box=(0, n / 2 - n / 2 * c, n, n / 2 + n / 2 * c)))
    return squeezed


def cached(name, make):
    path = os.path.join(CACHE, name + ".npy")
    if not os.path.exists(path):
        np.save(path, make())
    return np.load(path)


def main():
    os.makedirs(CACHE, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    sites = json.load(open(os.path.join(ROOT, "src", "data", "apollo.json"), encoding="utf-8"))["sites"]
    world = np.asarray(Image.open(os.path.join(ROOT, "public", "textures", "moon.jpg")).convert("RGB")).astype(np.float32)
    index = os.path.join(ROOT, "src", "data", "moon-sites.json")
    done = {s["id"]: s for s in json.load(open(index, encoding="utf-8"))} if os.path.exists(index) else {}
    for site in sites:
        mission = site["mission"]
        if sys.argv[1:] and mission not in sys.argv[1:]:
            continue
        lon, lat = site["lon"], site["lat"]
        c = math.cos(math.radians(lat))
        region, place = (NAC + p for p in (f"BDR/NAC_ROI/{FILES[mission][0]}.IMG", f"SDP/NAC_DTM/{FILES[mission][1]}.IMG"))
        views, before, box = [], None, None
        for k, (metres, n) in enumerate([(100 * c, 2048), (8, 2048), (2, 2048), (0.5, 2400)]):
            name = f"apollo-{mission}-{k + 1}"
            a = cached(name, lambda: wide(lon, lat, n) if k == 0 else Pds(region if k == 1 else place).around(lon, lat, n, metres))
            if k == 0:
                # The global map: left edge 180° west, top 90° north, as many pixels a degree both ways.
                d = world.shape[1] / 360
                w, h = n * metres / (DEG * c) * d, n * metres / DEG * d
                x, y = (lon + 180) * d, (90 - lat) * d
                base, ratio = part(world, (x - w / 2, y - h / 2, x + w / 2, y + h / 2), n), n / h
            else:
                m, size = before.shape[0], n * metres / box
                base, ratio = part(before, (m / 2 - size / 2, m / 2 - size / 2, m / 2 + size / 2, m / 2 + size / 2), n), n / size
            fine = detail(a, ratio * 1.5 if k == 0 else n / 8, 0.15 if k == 0 else 0.24)
            if k == 3:  # the lunar module and its shadow: brighter and darker than any ground
                ok = np.isfinite(a)
                share = blur(ok.astype(np.float64), n / 8)
                low = blur(np.where(ok, a, 0), n / 8) / np.maximum(share, 1e-3)
                fine = np.where(ok & (share > 0.2), np.clip((a / np.maximum(low, 1e-6) - 1) * 1.2, -0.9, 2.6), 0)
            soft = base if k == 0 else np.stack([blur(base[..., i], n / 8) for i in range(3)], axis=-1)
            seen = np.clip(blur(np.isfinite(a).astype(np.float64), 70) * 2 - 1, 0, 1)[..., None]  # soft where the strip of a picture ends
            image = np.clip(soft * (1 + fine)[..., None] * seen + base * (1 - seen), 0, 255)
            file = f"{name}.jpg"
            Image.fromarray(image.astype(np.uint8)).save(os.path.join(OUT, file), quality=80, optimize=True, progressive=True)
            half = n / 2 * metres / DEG
            views.append({"file": file, "lon": lon, "lat": lat, "half": round(half, 7), "halfLon": round(half / c, 7), "metres": round(metres, 2)})
            print(file, f"{os.path.getsize(os.path.join(OUT, file)) / 1e6:.2f} MB", f"empty {np.mean(~np.isfinite(a)):.1%}", flush=True)
            before, box = image, metres  # metres per pixel of the coarser one
        done[site["id"]] = {"id": site["id"], "views": views}
    with open(index, "w", encoding="utf-8", newline="\n") as f:
        json.dump([done[s["id"]] for s in sites if s["id"] in done], f, indent=1)
        f.write("\n")


main()
