"""The nucleus of comet 67P/Churyumov-Gerasimenko as Rosetta measured it: how it turned (src/data/nuclei.json), its shape
(.cache/models/67p.obj, made into public/models/67p.glb by build-models.py) and places for the tests (tests/nucleus-check.json).

Once by hand, in WSL with spiceypy and numpy:  python3 -I scripts/build-nucleus.py
Source: ESA's SPICE kernels for Rosetta (naif.jpl.nasa.gov/pub/naif/ROSETTA), shape "OSPCLPS" (OSIRIS pictures; Jorda et al. 2016).
The three orientation files are those of which Horizons' path of Rosetta is made, so probe and surface fit together.
"""
import json
import math
import os
import urllib.parse
import urllib.request

import numpy as np
import spiceypy as sp

ROOT = os.getcwd()
CACHE = os.path.join(ROOT, '.cache', 'rosetta')
BASE = 'https://naif.jpl.nasa.gov/pub/naif/'
R = 'ROSETTA/kernels/'
SHAPE = 'ROS_CG_K050_OSPCLPS_U_V2.BDS'
TURN = [('CATT_DV_117_02_______00186.BC', '2014-01-02', '2015-03-01'), ('CATT_DV_180_01_______00255.BC', '2015-03-01', '2015-12-31'),
        ('CATT_DV_257_03_______00344.BC', '2015-12-31', '2016-10-03')]
FRAME, STEP, BASE_RATE = '67P/C-G_CK', 4, 700.0


def kernel(path):
    os.makedirs(CACHE, exist_ok=True)
    file = os.path.join(CACHE, path.split('/')[-1])
    if not os.path.exists(file):
        urllib.request.urlretrieve(BASE + path, file)
    return file


for k in ('generic_kernels/lsk/naif0012.tls', R + 'fk/ROS_V38.TF', R + 'sclk/ROS_160929_STEP.TSC'):
    sp.furnsh(kernel(k))
day = lambda iso: sp.str2et(iso + ' TDB') / 86400  # days since J2000, TDB
files = [(kernel(R + 'ck/' + ('' if '257_03' in f else 'former_versions/') + f), day(a), day(b)) for f, a, b in TURN]
loaded = None


def matrix(d):
    """Axes of the nucleus (columns) in the Earth's equator of J2000."""
    global loaded
    file = next((f for f, a, b in files if a <= d < b), files[-1][0])
    if file != loaded:
        if loaded:
            sp.unload(loaded)
        sp.furnsh(file)
        loaded = file
    return np.array(sp.pxform(FRAME, 'J2000', d * 86400))


first, last = files[0][1], files[-1][2]
days = np.arange(first, last, STEP)
poles = np.array([matrix(d)[:, 2] for d in days])
pole = poles.mean(0)
pole /= np.linalg.norm(pole)
print('pole wanders by up to', round(max(math.degrees(math.acos(min(1, p @ pole))) for p in poles), 2), 'degrees')
ra, dec = math.degrees(math.atan2(pole[1], pole[0])), math.degrees(math.asin(pole[2]))
# As the IAU counts: from the node on the Earth's equator to the prime meridian.
node = np.array([-math.sin(math.radians(ra)), math.cos(math.radians(ra)), 0])
side = np.cross(pole, node)


def angle(d):
    x = matrix(d)[:, 0]
    return math.degrees(math.atan2(x @ side, x @ node))


# Unwrapped with the rate of the moment, kept as what is left beside BASE_RATE degrees a day.
w, left = [], None
for d in days:
    a = angle(d)
    if left is not None:
        rate = (angle(d + 0.02) - a) % 360 / 0.02
        guess = w[-1] + (rate + last_rate) / 2 * STEP
        a += 360 * round((guess - a) / 360)
        assert abs(a - guess) < 60, (d, a - guess)
    last_rate = (angle(d + 0.02) - angle(d)) % 360 / 0.02
    left = a
    w.append(a)
w = np.array(w)
rest = w - BASE_RATE * (days - days[0])
out = {'churyumov-gerasimenko': {'model': '67p', 'mb': 0.2, 'pole': [round(ra, 3), round(dec, 3)], 'from': float(days[0]), 'step': STEP, 'rate': BASE_RATE, 'angles': [round(float(x), 2) for x in rest]}}
with open(os.path.join(ROOT, 'src/data/nuclei.json'), 'w', encoding='utf-8', newline='\n') as f:
    f.write(json.dumps(out) + '\n')
print('pole', ra, dec, 'period then', [round(360 / ((w[k + 1] - w[k]) / STEP) * 24, 3) for k in (0, 60, 120, 150, 180, 240)], len(w))

# Shape.
h = sp.dasopr(kernel(R + 'dsk/' + SHAPE))
seg = sp.dlabfs(h)
nv, np_ = sp.dskz02(h, seg)
v = np.array(sp.dskv02(h, seg, 1, nv))
p = np.array(sp.dskp02(h, seg, 1, np_))
os.makedirs(os.path.join(ROOT, '.cache', 'models'), exist_ok=True)
with open(os.path.join(ROOT, '.cache', 'models', '67p.obj'), 'w') as f:
    f.writelines(f'v {a:.6f} {b:.6f} {c:.6f}\n' for a, b, c in v)
    f.writelines(f'f {a} {b} {c}\n' for a, b, c in p)
volume = np.einsum('ij,ij->i', v[p[:, 0] - 1], np.cross(v[p[:, 1] - 1], v[p[:, 2] - 1])).sum() / 6
print('shape', nv, 'points', np_, 'plates', 'size', np.round(v.max(0) - v.min(0), 2), 'km, volume', round(volume, 2), 'km³')


def surface(direction):
    """How far the surface is from the centre that way (outermost), km."""
    a, b, c = (v[p[:, k] - 1] for k in range(3))
    e1, e2 = b - a, c - a
    q = np.cross(direction, e2)
    det = np.einsum('ij,ij->i', e1, q)
    s = -a
    u = np.einsum('ij,ij->i', s, q) / det
    r = np.cross(s, e1)
    t = r @ direction / det
    far = np.einsum('ij,ij->i', e2, r) / det
    hit = (u >= 0) & (t >= 0) & (u + t <= 1) & (far > 0)
    return float(far[hit].max())


# Rosetta's last places (Horizons): the surface has to be there when it touched down.
url = 'https://ssd.jpl.nasa.gov/api/horizons.api?' + urllib.parse.urlencode({'format': 'text', 'COMMAND': "'-226'", 'EPHEM_TYPE': "'VECTORS'", 'CENTER': "'500@1000012'",
    'START_TIME': "'2016-09-30 08:40'", 'STOP_TIME': "'2016-09-30 10:41'", 'STEP_SIZE': "'1 m'", 'VEC_TABLE': "'1'", 'CSV_FORMAT': "'YES'", 'REF_PLANE': "'FRAME'", 'OBJ_DATA': "'NO'"})
text = os.path.join(CACHE, 'landing.txt')
if not os.path.exists(text):
    urllib.request.urlretrieve(url, text)
rows = [r.split(',') for r in open(text).read().split('$$SOE')[1].split('$$EOE')[0].strip().splitlines()]
for r in rows[::20] + rows[-3:]:
    d, x = float(r[0]) - 2451545, np.array([float(c) for c in r[2:5]])
    q = matrix(d).T @ x
    n = np.linalg.norm(q)
    print(r[1].strip(), 'distance', round(n, 3), 'km, above the surface', round((n - surface(q / n)) * 1000), 'm; latitude', round(math.degrees(math.asin(q[2] / n)), 1), 'longitude', round(math.degrees(math.atan2(q[1], q[0])), 1))
check = {'landing': {'jd': float(rows[-1][0]), 'place': [round(float(c), 4) for c in q]}, 'axes': [[round(float(d), 4), *[round(float(c), 5) for c in matrix(d)[:, 0]], *[round(float(c), 5) for c in matrix(d)[:, 2]]] for d in np.linspace(first + 1, last - 1, 40)]}
with open(os.path.join(ROOT, 'tests/nucleus-check.json'), 'w', encoding='utf-8', newline='\n') as f:
    f.write(json.dumps(check) + '\n')
