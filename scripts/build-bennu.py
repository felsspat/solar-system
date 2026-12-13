"""Asteroid Bennu as OSIRIS-REx measured it: its shape (.cache/models/bennu.obj, made into public/models/bennu.glb by build-models.py),
its map (public/textures/bennu.jpg and bennu-small.jpg) and places for the tests (tests/bennu-check.json).

Once by hand, in WSL with spiceypy, numpy and Pillow:  python3 -I scripts/build-bennu.py
Sources: the mission's SPICE kernels (naif.jpl.nasa.gov/pub/naif/ORX): shape v21 from the laser altimeter, a point every 3 m; axis and rotation
(bennu_v17.tpc, the same numbers as in build-data.mjs). Map: USGS, 5 cm per pixel (Bennett et al. 2021), longitude 180° in the middle.
"""
import json
import math
import os
import urllib.parse
import urllib.request

import numpy as np
import spiceypy as sp
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ROOT = os.getcwd()
CACHE = os.path.join(ROOT, '.cache', 'bennu')
NAIF = 'https://naif.jpl.nasa.gov/pub/naif/'
SHAPE = 'ORX/kernels/dsk/bennu_g_03250mm_alt_obj_0000n00000_v021.bds'
MAP = 'https://planetarymaps.usgs.gov/mosaic/Bennu/Bennu_global_FB34_FB56_ShapeV28_GndControl_MinnaertPhase30_PAN_8bit.tif'  # 490 MB
TOUCH = '2020-10-20 21:49:50'  # UTC, at the spacecraft (Lauretta et al. 2022)


def fetch(url, name=None):
    os.makedirs(CACHE, exist_ok=True)
    file = os.path.join(CACHE, name or url.split('/')[-1])
    if not os.path.exists(file):
        urllib.request.urlretrieve(url, file)
    return file


sp.furnsh(fetch(NAIF + 'generic_kernels/lsk/naif0012.tls'))
sp.furnsh(fetch(NAIF + 'ORX/kernels/pck/bennu_v17.tpc'))


def matrix(et):
    """Axes of Bennu (columns) in the Earth's equator of J2000, from the numbers of the mission."""
    ra, dec, w = (sp.bodvcd(2101955, n, 3)[1] for n in ('POLE_RA', 'POLE_DEC', 'PM'))
    d = et / 86400
    a, b, c = math.radians(ra[0]), math.radians(dec[0]), math.radians((w[0] + w[1] * d + w[2] * d * d) % 360)
    z = np.array([math.cos(b) * math.cos(a), math.cos(b) * math.sin(a), math.sin(b)])
    node = np.array([-math.sin(a), math.cos(a), 0])
    x = node * math.cos(c) + np.cross(z, node) * math.sin(c)
    return np.array([x, np.cross(z, x), z]).T


# Shape.
h = sp.dasopr(fetch(NAIF + SHAPE))
seg = sp.dlabfs(h)
nv, np_ = sp.dskz02(h, seg)
v = np.vstack([np.array(sp.dskv02(h, seg, k, min(5000, nv - k + 1))) for k in range(1, nv + 1, 5000)])
p = np.vstack([np.array(sp.dskp02(h, seg, k, min(5000, np_ - k + 1))) for k in range(1, np_ + 1, 5000)])
os.makedirs(os.path.join(ROOT, '.cache', 'models'), exist_ok=True)
with open(os.path.join(ROOT, '.cache', 'models', 'bennu.obj'), 'w') as f:
    f.writelines(f'v {a:.7f} {b:.7f} {c:.7f}\n' for a, b, c in v)
    f.writelines(f'f {a} {b} {c}\n' for a, b, c in p)
volume = np.einsum('ij,ij->i', v[p[:, 0] - 1], np.cross(v[p[:, 1] - 1], v[p[:, 2] - 1])).sum() / 6
print('shape', nv, 'points', np_, 'plates, size', np.round((v.max(0) - v.min(0)) * 1000), 'm, mean radius', round((volume * 3 / 4 / math.pi) ** (1 / 3) * 1000, 1), 'm, farthest', round(np.linalg.norm(v, axis=1).max() * 1000, 1), 'm')


def surface(direction):
    """How far the surface is from the centre that way, km."""
    a, b, c = (v[p[:, k] - 1] for k in range(3))
    e1, e2 = b - a, c - a
    q = np.cross(direction, e2)
    det = np.einsum('ij,ij->i', e1, q)
    u = np.einsum('ij,ij->i', -a, q) / det
    r = np.cross(-a, e1)
    t = r @ direction / det
    far = np.einsum('ij,ij->i', e2, r) / det
    return float(far[(u >= 0) & (t >= 0) & (u + t <= 1) & (far > 0)].max())


# The probe's path at the touch (Horizons): it has to be on the ground, at the place called Nightingale (56° N, 42° E).
url = 'https://ssd.jpl.nasa.gov/api/horizons.api?' + urllib.parse.urlencode({'format': 'text', 'COMMAND': "'-64'", 'EPHEM_TYPE': "'VECTORS'", 'CENTER': "'500@2101955'",
    'START_TIME': "'2020-10-20 21:30:59'", 'STOP_TIME': "'2020-10-20 22:00:59'", 'STEP_SIZE': "'180'", 'VEC_TABLE': "'1'", 'CSV_FORMAT': "'YES'", 'REF_PLANE': "'FRAME'", 'OBJ_DATA': "'NO'"})
text = open(fetch(url, 'touch.txt')).read()
assert '$$SOE' in text, text[:500]
low = None
for r in (r.split(',') for r in text.split('$$SOE')[1].split('$$EOE')[0].strip().splitlines()):
    et = (float(r[0]) - 2451545) * 86400
    q = matrix(et).T @ np.array([float(c) for c in r[2:5]])
    n = np.linalg.norm(q)
    above = (n - surface(q / n)) * 1000
    if low is None or above < low[0]:
        low = (above, sp.et2utc(et, 'C', 0), math.degrees(math.asin(q[2] / n)), math.degrees(math.atan2(q[1], q[0])), n, float(r[0]), q)
print('lowest: %.1f m above the ground at %s UTC; latitude %.2f, longitude %.2f' % low[:4], '; the touch was', TOUCH)
check = {'touch': {'jd': low[5], 'place': [round(float(c), 5) for c in low[6]]}, 'axes': []}
for year in (2016, 2019, 2020, 2021, 2026, 2030):
    et = sp.str2et(f'{year}-05-05 06:00 TDB')
    m = matrix(et)
    check['axes'].append([et / 86400, *(round(float(c), 6) for c in (*m[:, 0], *m[:, 2]))])
with open(os.path.join(ROOT, 'tests/bennu-check.json'), 'w', encoding='utf-8', newline='\n') as f:
    f.write(json.dumps(check) + '\n')

# Map.
img = Image.open(fetch(MAP, 'map.tif'))
print('map', img.size, img.mode)
for name, width, quality in (('bennu', 8192, 62), ('bennu-small', 1024, 85)):
    out = os.path.join(ROOT, 'public', 'textures', name + '.jpg')
    img.resize((width, width // 2), Image.BOX).convert('L').save(out, quality=quality, optimize=True)
    print(name, os.path.getsize(out))
