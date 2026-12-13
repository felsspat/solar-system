#!/usr/bin/env python3
"""Builds public/textures/mars/: sharper pictures of the ground where the Mars rovers are, several sizes per place.

Runs once by hand in WSL (needs Pillow and numpy; loads only the parts it needs of the huge files, by range requests):
    wsl -e python3 /mnt/c/<path>/solar-system/scripts/build-mars-sites.py [site ...]

Sources, all public domain (see CREDITS.md):
  - CTX mosaic of Mars' equatorial region, 6 m per pixel (Robbins, Kirchoff & Hoover 2023), with its smaller copies
  - HiRISE mosaics of Gale and of the land west of Jezero, 25 cm per pixel (USGS/NASA), averaged to 1 m around the two active rovers
The pictures are black and white: the colour and the brightness over large distances come from the global map, the
detail from the pictures. Each size takes its large-scale brightness from the next coarser one, so the edges fit.
"""
import json
import math
import os
import struct
import sys
import io
import urllib.request
import zlib
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, ".cache", "mars-sites")
OUT = os.path.join(ROOT, "public", "textures", "mars")
BASE = "https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/"
CTX = BASE + "Mars/Mars_MRO_CTX_Equi_Mosaics_Robbins/6mpp/MC%02d_6mpp.16bit.tif"
R = 3396190.0  # the sphere the mosaics are projected on, m
DEG = math.pi / 180 * R  # metres per degree
NODATA = -32768  # some empty parts hold 0 instead (the ground itself is far below)

# Rover id → HiRISE mosaic around its present place, if there is one.
HIRISE = {
    "rover-curiosity": "MSL_Gale_Orthophoto_Mosaic_25cm_v3.tif",
}
# Perseverance has left the mosaic of Jezero. The one west of it exists only inside a zip file: where its data start in there.
MSR = (BASE + "Mars/MSR_TRN_HiRISE_soc_003_USGS_release_aug2024/MSR_TRN_HiRISE_soc_003_USGS_release_aug2024_mosaics.zip", 836483598)


def read(url, start, size):
    req = urllib.request.Request(url, headers={"Range": f"bytes={start}-{start + size - 1}",
                                               "User-Agent": "solar-system-viewer-texture-build/0.1"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                if r.status != 206:
                    raise RuntimeError("no range answer")  # never load 270 GB by mistake
                return r.read()
        except OSError:
            if attempt == 3:
                raise


class BigTiff:
    """Just enough of BigTIFF (little endian) to read parts of these files."""
    TYPES = {1: "B", 3: "H", 4: "I", 12: "d", 16: "Q"}

    def __init__(self, url):
        self.url, self.levels = url, []
        head = read(url, 0, 16)
        assert head[:4] == b"II\x2b\x00", "not a little endian BigTIFF"
        off = struct.unpack("<Q", head[8:])[0]
        while off:
            d = read(url, off, 4096)
            n = struct.unpack("<Q", d[:8])[0]
            tags = {}
            for k in range(n):
                tag, kind, count = struct.unpack("<HHQ", d[8 + 20 * k:20 + 20 * k])
                raw = d[20 + 20 * k:28 + 20 * k]
                if kind not in self.TYPES:
                    continue
                size = struct.calcsize(self.TYPES[kind]) * count
                tags[tag] = (kind, count, raw if size <= 8 else struct.unpack("<Q", raw)[0])
            self.levels.append(tags)
            off = struct.unpack("<Q", d[8 + 20 * n:16 + 20 * n])[0]
        scale, tie = self.get(0, 33550, 0, 2), self.get(0, 33922, 0, 6)
        self.res, self.x0, self.y0 = scale[0], tie[3], tie[4]

    def get(self, level, tag, start=0, count=1):
        kind, _, where = self.levels[level][tag]
        f = self.TYPES[kind]
        size = struct.calcsize(f)
        raw = where[start * size:(start + count) * size] if isinstance(where, bytes) else read(self.url, where + start * size, count * size)
        return struct.unpack(f"<{count}{f}", raw)

    def tiles(self, level, x, y, w, h):
        """A part of a level as floats, NaN where nothing is."""
        width, height = self.get(level, 256)[0], self.get(level, 257)[0]
        t = self.get(level, 322)[0]
        across = -(-width // t)
        differences = 317 in self.levels[level] and self.get(level, 317)[0] == 2
        out = np.full((h, w), np.nan, np.float32)
        if x >= width or y >= height or x + w <= 0 or y + h <= 0:
            return out
        cols = range(max(0, x) // t, min(width - 1, x + w - 1) // t + 1)
        jobs = []
        for row in range(max(0, y) // t, min(height - 1, y + h - 1) // t + 1):
            first = row * across + cols[0]
            offs, sizes = self.get(level, 324, first, len(cols)), self.get(level, 325, first, len(cols))
            jobs += [(row, c, o, s) for c, o, s in zip(cols, offs, sizes) if s]

        def load(job):
            row, col, o, s = job
            a = np.frombuffer(zlib.decompress(read(self.url, o, s)), "<u2").reshape(t, t)
            if differences:  # each pixel is stored as the difference to its left neighbour
                a = np.cumsum(a, axis=1, dtype=np.uint16)
            a = a.astype(np.int16)
            a = np.where((a == NODATA) | (a == 0), np.nan, a.astype(np.float32))
            ty, tx = row * t - y, col * t - x
            y0, y1, x0, x1 = max(0, ty), min(h, ty + t), max(0, tx), min(w, tx + t)
            out[y0:y1, x0:x1] = a[y0 - ty:y1 - ty, x0 - tx:x1 - tx]
        with ThreadPoolExecutor(8) as pool:
            list(pool.map(load, jobs))
        return out

    def rows(self, x, y, size, step):
        """size × size pixels, each the mean of step columns and two of the step rows (8 bit, one row per strip)."""
        offs = self.get(0, 273, y, size * step)
        width = self.get(0, 256)[0]
        a, b = max(0, x), min(width, x + size * step)
        picks = [r * step + k for r in range(size) for k in (0, step // 2)]

        def load(r):
            line = np.full(size * step, np.nan, np.float32)
            v = np.frombuffer(read(self.url, offs[r] + a, b - a), np.uint8).astype(np.float32)
            line[a - x:b - x] = np.where(v == 0, np.nan, v)
            return line.reshape(size, step).mean(axis=1)
        with ThreadPoolExecutor(12) as pool:
            lines = np.array(list(pool.map(load, picks)))
        return lines.reshape(size, 2, size).mean(axis=1)


def blur(a, sigma):
    """Nearly Gaussian (three box filters), edges repeated."""
    r = max(1, round(sigma))
    for _ in range(3):
        for axis in (0, 1):
            pad = [(0, 0), (0, 0)]
            pad[axis] = (r + 1, r)
            c = np.cumsum(np.pad(a, pad, mode="edge"), axis=axis, dtype=np.float64)
            n = a.shape[axis]
            a = (np.take(c, range(2 * r + 1, 2 * r + 1 + n), axis) - np.take(c, range(0, n), axis)) / (2 * r + 1)
    return a


def detail(a, sigma, strength):
    """The picture without its large-scale brightness, scaled to a spread of `strength`, 0 where nothing is."""
    ok = np.isfinite(a)
    w = blur(ok.astype(np.float64), sigma)
    low = blur(np.where(ok, a, 0), sigma) / np.maximum(w, 1e-3)
    d = np.where(ok, a - low, 0)
    d /= max(1e-6, np.std(d[ok]))
    return np.tanh(d * strength / 0.6) * 0.6 * np.where(ok, np.clip(w * 2 - 1, 0, 1), 0)


def part(image, box, n):
    """Cuts a box (in pixels, may be fractional) out of an RGB float picture, enlarged to n × n."""
    return np.stack([np.asarray(Image.fromarray(image[..., c].astype(np.float32)).resize((n, n), Image.BICUBIC, box=box)) for c in range(3)], axis=-1)


def zipped(lon, lat, size, step):
    """size × size pixels, each the mean of step × step, from the LZW tiles of the mosaic in the zip file. A zip file has to be
    unpacked from its start, so this streams up to 2 GB through and keeps only the tiles it needs."""
    url, at = MSR
    n, e = struct.unpack("<HH", read(url, at + 26, 4))
    req = urllib.request.Request(url, headers={"Range": f"bytes={at + 30 + n + e}-", "User-Agent": "solar-system-viewer-texture-build/0.1"})
    with urllib.request.urlopen(req, timeout=60) as r:
        unpack = zlib.decompressobj(-15)
        head = b""
        while len(head) < 4280000:  # header and tile tables
            head += unpack.decompress(r.read(1 << 20))
        tags = {}
        for k in range(struct.unpack("<Q", head[16:24])[0]):
            tag, kind, count, value = struct.unpack("<HHQQ", head[24 + 20 * k:44 + 20 * k])
            tags[tag] = (kind, count, value)
        numbers = lambda t: np.frombuffer(head, {4: "<u4", 16: "<u8"}[tags[t][0]], tags[t][1], tags[t][2])
        offs, sizes = numbers(324), numbers(325)
        x0, y0 = struct.unpack("<6d", head[tags[33922][2]:tags[33922][2] + 48])[3:5]
        width, t = tags[256][2] & 0xffffffff, 256
        across = -(-width // t)
        x, y = round((lon * DEG - x0) / 0.25) - size * step // 2, round((y0 - lat * DEG) / 0.25) - size * step // 2
        assert x >= 0 and y >= 0, "outside the mosaic"
        out = np.full((size * step, size * step), 0, np.uint8)
        want = sorted((int(offs[j * across + i]), int(sizes[j * across + i]), i * t - x, j * t - y)
                      for j in range(y // t, (y + size * step - 1) // t + 1) for i in range(x // t, min(across, (x + size * step - 1) // t + 1)))
        have, start = head, 0  # unpacked bytes and where they start
        for off, length, tx, ty in want:
            while start + len(have) < off + length:
                if off > start + len(have):
                    start, have = start + len(have), b""
                raw = r.read(1 << 20)
                assert raw, "the file ended early"
                have += unpack.decompress(raw)
            have, start = (have[off - start:], off) if off > start else (have, start)
            if not length:
                continue
            # One tile as a TIFF of its own, which Pillow can read.
            entries = [(256, t), (257, t), (258, 8), (259, 5), (262, 1), (273, 122), (277, 1), (278, t), (279, length)]
            tiff = b"II*\0\x08\0\0\0" + struct.pack("<H", len(entries)) + b"".join(struct.pack("<HHII", a, 4, 1, b) for a, b in entries) + b"\0" * 4
            tile = np.asarray(Image.open(io.BytesIO(tiff + have[off - start:off - start + length])))
            a, b, c, d = max(0, ty), min(out.shape[0], ty + t), max(0, tx), min(out.shape[1], tx + t)
            out[a:b, c:d] = tile[a - ty:b - ty, c - tx:d - tx]
    f = np.where(out == 0, np.nan, out.astype(np.float32))
    return f.reshape(size, step, size, step).mean(axis=(1, 3))


def ctx(lon, lat, level, n):
    """n × n pixels around a place from each sheet of the mosaic (45° × 30°) that reaches into it. Kept apart: the sheets
    differ in brightness, which detail() takes out of each."""
    res = 6.0 * 2 ** level
    half = n / 2 * res / DEG
    out = []
    for north in {lat + half > 0, lat - half > 0}:
        for at in {(e + 180) % 360 // 45 for e in (lon - half, lon + half)}:
            tif = SHEETS.setdefault((north, at), None) or BigTiff(CTX % ((8 if north else 16) + int(at)))
            SHEETS[north, at] = tif
            middle = -180 + 45 * ((at + 4) % 8) + 22.5  # of the sheet, in its own count (degrees from 180°)
            x180 = (lon - 180 - middle + 180) % 360 - 180 + middle
            out.append(tif.tiles(level, round((x180 * DEG - tif.x0) / res) - n // 2, round((tif.y0 - lat * DEG) / res) - n // 2, n, n))
    return np.array(out)


SHEETS = {}


def cached(name, make):
    path = os.path.join(CACHE, name + ".npy")
    if not os.path.exists(path):
        np.save(path, make())
    return np.load(path)


def main():
    os.makedirs(CACHE, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    rovers = json.load(open(os.path.join(ROOT, "public", "data", "rovers.json"), encoding="utf-8"))["rovers"]
    world = np.asarray(Image.open(os.path.join(ROOT, "public", "textures", "mars.jpg")).convert("RGB")).astype(np.float32)
    index = os.path.join(ROOT, "src", "data", "mars-sites.json")
    sites = {}
    if os.path.exists(index):
        sites = {s["id"]: s for s in json.load(open(index, encoding="utf-8"))}
    for r in rovers:
        if r["kind"] != "rover" or (sys.argv[1:] and r["id"] not in sys.argv[1:]):
            continue
        short = r["id"].replace("rover-", "")
        track = r.get("track") or [r["lon"], r["lat"]]
        lon, lat = (min(track[::2]) + max(track[::2])) / 2, (min(track[1::2]) + max(track[1::2])) / 2
        before, views = world, []
        # The global map: left edge 180° west, top 90° north.
        place = (-180 * DEG, 90 * DEG, 360 * DEG / world.shape[1])
        for k, (level, n) in enumerate([(5, 2048), (2, 2048), (0, 3072 if r.get("track") else 2048), (None, 3072)]):
            if level is None:
                if r["id"] not in HIRISE and r["id"] != "rover-perseverance":
                    continue
                lon, lat = r["lon"], r["lat"]
                if short == "perseverance":
                    hi = cached(f"{short}-msr-{lon:.4f}-{lat:.4f}", lambda: zipped(lon, lat, n, 4))
                else:
                    hi = cached(f"{short}-hirise-{lon:.4f}-{lat:.4f}", lambda: (lambda t: t.rows(round((lon * DEG - t.x0) / t.res) - 2 * n, round((t.y0 - lat * DEG) / t.res) - 2 * n, n, 4))(BigTiff(BASE + HIRISE[r["id"]])))
                a, res = hi[None], 1.0
            else:
                res = 6.0 * 2 ** level
                if level == 0 and (max(track[1::2]) - min(track[1::2])) * DEG > 15000:
                    lon, lat = r["lon"], r["lat"]  # a path too long for one picture: where it ends
                a = cached(f"{short}-sheets{level}-{lon:.3f}-{lat:.3f}", lambda: ctx(lon, lat, level, n))
            east = (lon + 180) % 360 - 180
            left, top = east * DEG - n / 2 * res, lat * DEG + n / 2 * res
            ratio = place[2] / res
            box = ((left - place[0]) / place[2], (place[1] - top) / place[2])
            base = part(before, (*box, box[0] + n / ratio, box[1] + n / ratio), n)
            # Colour: the coarser picture, softened. Brightness: the picture itself, but for what is larger than an eighth of it.
            # The widest view keeps the global map as it is and only adds what is finer than that.
            wide = k == 0
            fine = sum(detail(s, ratio * 1.5 if wide else n / 8, 0.15 if wide else 0.2) for s in a if np.isfinite(s).any())
            a = np.where(np.isfinite(a).any(axis=0), 1, np.nan)
            soft = base if wide else np.stack([blur(base[..., c], n / 8) for c in range(3)], axis=-1)
            seen = np.clip(blur(np.isfinite(a).astype(np.float64), 8) * 2 - 1, 0, 1)[..., None]
            image = np.clip(soft * (1 + fine)[..., None] * seen + base * (1 - seen), 0, 255)
            name = f"{short}-{k + 1}.jpg"
            Image.fromarray(image.astype(np.uint8)).save(os.path.join(OUT, name), quality=82, optimize=True, progressive=True)
            half = n / 2 * res / DEG
            views.append({"file": name, "lon": round(east, 6), "lat": round(lat, 6), "half": round(half, 6), "metres": res, "from": "ctx" if level is not None else "hirise"})
            print(name, f"{os.path.getsize(os.path.join(OUT, name)) / 1e6:.1f} MB", f"empty {np.mean(~np.isfinite(a)):.1%}", flush=True)
            before, place = image, (left, top, res)
        sites[r["id"]] = {"id": r["id"], "views": views}
    with open(index, "w", encoding="utf-8", newline="\n") as f:
        json.dump([sites[r["id"]] for r in rovers if r["id"] in sites], f, indent=1)
        f.write("\n")


if __name__ == "__main__":
    main()
