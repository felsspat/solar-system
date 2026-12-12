#!/usr/bin/env python3
"""Paths of Spirit and Opportunity → scripts/mer-paths.json, which build-rovers.mjs reads. Both missions are over, so this
ran once by hand (no server is asked again):
    wsl -e python3 scripts/build-mer-paths.py <folder with MERA_traverse.csv and MERB_traverse_5130.csv>
The tables are the traverses by Tim Parker (JPL), corrected with orbital pictures, interpolated by the PDS Geosciences Node
(Washington University in St. Louis): https://an.rsl.wustl.edu/mera/AN/pages/mer/mer_traverse.htm
"""
import csv
import json
import math
import os
import sys

DEG = math.pi / 180 * 3396190.0  # metres per degree on the sphere of the maps
# Spirit: metres in a map with its middle at 175.5° E on the equator (see the .lbl file). Opportunity: metres east and north
# of the landing place in Eagle crater. km: distance driven, NASA's figures.
ROVERS = {"spirit": ("MERA_traverse.csv", 175.5, 0.0, 7.73), "opportunity": ("MERB_traverse_5130.csv", -5.5266, -1.9462, 45.16)}
out = {}
for rover, (name, lon0, lat0, km) in ROVERS.items():
    track, last, way = [], None, 0
    for row in csv.DictReader(open(os.path.join(sys.argv[1], name))):
        x, y = float(row["CORRECTED_X"]), float(row["CORRECTED_Y"])
        if last is None or math.hypot(x - last[0], y - last[1]) >= 30:
            way += math.hypot(x - last[0], y - last[1]) if last else 0
            last = (x, y)
            track += [round(lon0 + x / DEG, 6), round(lat0 + y / DEG, 6)]
    out[rover] = {"lat": round(lat0 + y / DEG, 6), "lon": round(lon0 + x / DEG, 6), "distKm": km, "track": track}
    print(rover, out[rover]["lat"], out[rover]["lon"], len(track) // 2, f"points, {way / 1000:.1f} km along them")
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "mer-paths.json"), "w", newline="\n") as f:
    json.dump(out, f)
    f.write("\n")
