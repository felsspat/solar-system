# Sources and licences

## Data

- **Orbits of the planets**: E. M. Standish, "Keplerian Elements for Approximate Positions of the Major Planets",
  NASA/JPL Solar System Dynamics, https://ssd.jpl.nasa.gov/planets/approx_pos.html (public domain).
- **Moons** (mean orbital elements, GM and radii): NASA/JPL Solar System Dynamics, https://ssd.jpl.nasa.gov/sats/elem/ and
  https://ssd.jpl.nasa.gov/sats/phys_par/ (public domain).
- **Asteroids, centaurs and trans-Neptunian objects**: NASA/JPL Small-Body Database, https://ssd-api.jpl.nasa.gov/ (public domain).
- **Planet sizes and masses**: NASA/JPL planetary physical parameters, https://ssd.jpl.nasa.gov/planets/phys_par.html.
- **Orbit of the Moon**: main terms of the lunar theory ELP-2000/82 (M. Chapront-Touzé, J. Chapront, "The lunar ephemeris
  ELP 2000", Astronomy & Astrophysics 124 (1983) 50) as tabulated by J. Meeus, Astronomical Algorithms, 2nd ed. (1998), ch. 47.
- **Rotation of Sun, planets, Moon, Pluto, Ceres, Vesta**: Archinal et al. (2018), "Report of the IAU Working Group on
  Cartographic Coordinates and Rotational Elements: 2015", Celestial Mechanics and Dynamical Astronomy 130:22.
- **Stars** (`public/data/stars.json`): HYG database v4.1, David Nash (astronexus), https://github.com/astronexus/HYG-Database,
  licensed **CC BY-SA 4.0**; `stars.json` is shared under the same licence.
- **Exoplanets**: NASA Exoplanet Archive, Planetary Systems Composite Parameters, https://exoplanetarchive.ipac.caltech.edu/
  (operated by Caltech/IPAC under contract with NASA). This research has made use of the NASA Exoplanet Archive.
- **Links and some sizes of small moons**: Wikipedia (https://www.wikipedia.org/) and Wikidata (https://www.wikidata.org/, CC0).
  Article summaries in the info panel are loaded from Wikipedia when shown (text CC BY-SA 4.0, see the linked article).

- **Time**: leap seconds from IERS Bulletin C; ΔT before 1972 from the polynomial fits of F. Espenak and J. Meeus
  (https://eclipse.gsfc.nasa.gov/SEhelp/deltatpoly2004.html).
- Rings of Jupiter, Uranus and Neptune (`src/data/rings.json`): NASA NSSDC ring fact sheets,
  https://nssdc.gsfc.nasa.gov/planetary/factsheet/ (public domain).

## The sky from the ground

- **Sky brightness, extinction, naked-eye limit**: B. E. Schaefer, "To the Visual Limits", Sky & Telescope 95/5 (1998) 57–60;
  K. Krisciunas, B. E. Schaefer, "A model of the brightness of moonlight", PASP 103 (1991) 1033,
  https://doi.org/10.1086/132921; B. E. Schaefer, "Telescopic limiting magnitudes", PASP 102 (1990) 212. Formulas written
  anew in `src/astro/sky.ts`.
- **Meteor showers** (`src/data/showers.json`): peak, number, radiant, speed from J. Rendtel (ed.), IMO Meteor Shower Calendar 2027,
  International Meteor Organization, https://www.imo.net/files/meteor-shower/cal2027.pdf; rise and fall, drift, period and
  thickness from P. Jenniskens, "Meteor stream activity I", Astronomy & Astrophysics 287 (1994) 990. Figures only.
- **Planet magnitudes**: Explanatory Supplement to the Astronomical Almanac (1992), as given in J. Meeus, Astronomical
  Algorithms, 2nd ed. (1998), ch. 41.
- **Constellation lines and names** (`public/data/constellations.json`, line points matched to HYG stars):
  d3-celestial, https://github.com/ofrohn/d3-celestial, under this licence:

  > Copyright (c) 2015, Olaf Frohn. All rights reserved.
  >
  > Redistribution and use in source and binary forms, with or without modification, are permitted provided that the
  > following conditions are met:
  > 1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following
  >    disclaimer.
  > 2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the
  >    following disclaimer in the documentation and/or other materials provided with the distribution.
  > 3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote
  >    products derived from this software without specific prior written permission.
  >
  > THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES,
  > INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
  > DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
  > SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
  > SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY,
  > WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
  > OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

## Proposed planets (`src/data/hypothetical.json`, written by hand)

- **Planet Nine**: K. Batygin, M. E. Brown (2016), "Evidence for a Distant Giant Planet in the Solar System", AJ 151, 22,
  https://doi.org/10.3847/0004-6256/151/2/22; M. E. Brown, K. Batygin (2021), "The Orbit of Planet Nine", AJ 162, 219,
  https://doi.org/10.3847/1538-3881/ac2056 (size, shape and inclination: median values; orientation: best-fit model).
- **Planet X2**: P. S. Lykawka, P. Bernardinelli, J. Horner (2026), "Signatures of an Earth-class planet in the distant
  Solar system", MNRAS 553, stag2033, https://doi.org/10.1093/mnras/stag2033; P. S. Lykawka, T. Ito (2023), "Is There an
  Earth-like Planet in the Distant Kuiper Belt?", AJ 166, 118, https://doi.org/10.3847/1538-3881/aceaf0.
  The orientation of the orbit is not given in the paper and is chosen freely in the view.

## Maps

- Sun, Mercury, Venus, Earth (day, night, clouds), Moon, Mars, Jupiter, Saturn and its rings, Uranus, Neptune, Milky Way:
  **Solar System Scope** (INOVE), https://www.solarsystemscope.com/textures/, licensed **CC BY 4.0**; resized.
  They are based on NASA imagery.
- Io, Europa, Ganymede, Callisto, Titan, Triton, Pluto, Charon, Vesta: USGS Astrogeology mosaics
  (https://planetarymaps.usgs.gov/mosaic/, public domain). Mimas, Enceladus, Tethys, Dione, Rhea, Iapetus: NASA
  Photojournal PIA18434–PIA18439; Ceres: PIA20354 (NASA/JPL-Caltech). Reprojected to 4096 × 2048 by the sister
  project space-engine (`tools/make-moons.py`); regions no spacecraft has seen are filled from elsewhere on the body.
- Current clouds (made when publishing, `scripts/build-clouds.mjs`): NOAA NESDIS Global Mosaic of Geostationary Satellite Imagery
  (GMGSI), https://registry.opendata.aws/noaa-gmgsi, open to the public for any use (NOAA Open Data Dissemination).
- Polar lights (made when publishing, `scripts/build-aurora.mjs`): NOAA Space Weather Prediction Center, OVATION model and planetary K
  index, https://services.swpc.noaa.gov, public domain.
- Wind (made when publishing, `scripts/build-wind.mjs`): NOAA NCEP, Global Forecast System (GFS), 0.5°,
  https://registry.opendata.aws/noaa-gfs-bdp-pds, public domain (NOAA Open Data Dissemination).
- Lightning (made when publishing, `scripts/build-lightning.mjs`): NOAA, Geostationary Lightning Mapper on GOES-18 and GOES-19,
  https://registry.opendata.aws/noaa-goes, open to the public for any use (NOAA Open Data Dissemination). Europe and Africa: contains
  modified EUMETSAT data, Lightning Imager on Meteosat-12 (EO:EUM:DAT:0691), https://data.eumetsat.int, CC BY 4.0 (selected, reduced,
  brightness adjusted).
- Sunspots and flares (made when publishing, `scripts/build-sun.mjs`): NOAA Space Weather Prediction Center,
  https://services.swpc.noaa.gov/json/, public domain.

## 3D models (`public/models/`, `scripts/build-models.py`)

- ISS (D, IGOAL), Hubble (A), James Webb (B), Voyager (B), Cassini–Huygens (A), Juno (A), Rosetta, OSIRIS-REx: **NASA 3D Resources**, https://github.com/nasa/NASA-3D-Resources, "free and
  without copyright"; reduced, the ISS mirrored back (the file is the wrong way round). No endorsement by NASA is implied.
- Tiangong, Orion: built for this page from published sizes.
- Nucleus of comet 67P/Churyumov–Gerasimenko (`67p.glb`) and its rotation (`src/data/nuclei.json`), made by `scripts/build-nucleus.py`:
  SPICE kernels of ESA's Rosetta mission, https://naif.jpl.nasa.gov/pub/naif/ROSETTA/ (ESA SPICE Service and NAIF/JPL). Shape model from
  pictures of the OSIRIS cameras, stereophotoclinometry by LAM and PSI: L. Jorda et al. (2016), "The global shape, density and rotation of
  Comet 67P/Churyumov-Gerasimenko from preperihelion Rosetta/OSIRIS observations", Icarus 277, 257,
  https://doi.org/10.1016/j.icarus.2016.05.002. Credit: ESA/Rosetta/MPS for OSIRIS Team MPS/UPD/LAM/IAA/SSO/INTA/UPM/DASP/IDA.
- Asteroid Bennu (`bennu.glb`, `public/textures/bennu*.jpg`, `scripts/build-bennu.py`): shape v21 (laser altimeter) and rotation from the SPICE
  kernels of OSIRIS-REx, https://naif.jpl.nasa.gov/pub/naif/ORX/; map: global mosaic of the PolyCam pictures, 5 cm per pixel, USGS
  Astrogeology, C. A. Bennett et al. (2021), "A high-resolution global basemap of (101955) Bennu", Icarus 357, 113690,
  https://doi.org/10.1016/j.icarus.2020.113690. Credit: NASA/Goddard/University of Arizona/CSA. Public domain.
- Decoder for the compressed models (`public/draco/`): Draco, Google, Apache-2.0 (as shipped with three.js).

## Spacecraft (`public/data/spacecraft.json`, `scripts/build-satellites.mjs`)

- Satellite orbital elements (OMM mean elements): CelesTrak, T. S. Kelso, https://celestrak.org/NORAD/elements/ (data of
  the U.S. Space Force). Fetched once a week, one request per satellite, as CelesTrak's usage rules ask.
- Magnetic declination (phone held up to the sky): World Magnetic Model 2025, NOAA NCEI and British Geological Survey, public
  domain, https://www.ncei.noaa.gov/products/world-magnetic-model (`src/data/wmm2025.json`; test values in `tests/wmm2025-check.txt`).
- Brightness of some satellites: Mike McCants, quicksat.mag, https://www.mmccants.org/programs/index.html; Tiangong: Wikipedia.
- Space probes and Webb/Euclid/Roman: JPL Horizons, NASA/JPL Solar System Dynamics, https://ssd.jpl.nasa.gov/horizons/
  (state vectors every 2 days, Parker Solar Probe every 6 hours, Hera at Didymos every 2 hours, 2020–2035).
- Cassini, Juno, Artemis II, Rosetta, OSIRIS-REx (`public/data/missions/`, `scripts/build-missions.mjs`): JPL Horizons.
- Places of the moons (`scripts/fit-moons.mjs`): mean orbits of JPL's table fitted to JPL Horizons, 2000–2031.
- Cloud of asteroids (`public/data/belt.json`, `scripts/build-belt.mjs`): JPL Small-Body Database.
- Comets and interstellar objects (`public/data/comets.json`, `scripts/build-comets.mjs`): JPL Horizons (osculating
  elements, one set per year 1980–2070) and the JPL Small-Body Database (sizes, brightness laws). Shape of the dust tails
  after the model of M. L. Finson and R. F. Probstein (1968). Observed magnitudes of 16 comets: from their Wikipedia articles.
- Didymos and Dimorphos (`src/data/bodies.json`): orbits, sizes and mass from the Hera trajectory in JPL Horizons;
  rotation of Didymos from the JPL Small-Body Database.
- SGP4: satellite.js (MIT), https://github.com/shashwatak/satellite-js, after D. A. Vallado et al. (2006), "Revisiting
  Spacetrack Report #3", AIAA 2006-6753.

## Mars rovers (`public/data/rovers.json`, `scripts/build-rovers.mjs`)

- Curiosity and Perseverance (current place, driven path, distance) and Ingenuity (last stop, flight paths): NASA/JPL-
  Caltech mission maps (MMGIS), https://mars.nasa.gov/mmgis-maps/ (public domain, fetched once per build).
- Paths and last places of Spirit and Opportunity (`scripts/mer-paths.json`): traverses by Tim Parker (NASA/JPL), interpolated
  by the PDS Geosciences Node, https://an.rsl.wustl.edu/mera/AN/pages/mer/mer_traverse.htm.
- Last places of Sojourner and Zhurong: Wikidata (CC0), property P625 on Mars.
- Ground around the rovers (`public/textures/mars/`, `scripts/build-mars-sites.py`), coloured after the global map:
  - CTX, 6 m per pixel: Robbins, S. J., Kirchoff, M. R. and Hoover, R. H. (2023), "Fully controlled 6 meters per pixel
    equatorial mosaic of Mars from Mars Reconnaissance Orbiter Context Camera images, version 1", Earth and Space
    Science 10, e2022EA002443, https://doi.org/10.1029/2022EA002443. NASA/JPL/MSSS, USGS Astrogeology (public domain).
  - HiRISE, 25 cm per pixel, averaged to 1 m: USGS mosaics of Gale (MSL Gale Merged Orthophoto Mosaic) and west of
    Jezero (Mars Sample Return Terrain Relative Navigation, 2024). NASA/JPL/University of Arizona, USGS (public domain).
- Pictures in the rover panel: loaded live from the English Wikipedia article's media list (Wikimedia Commons); each
  picture links to its file page with author and licence.

## Where Apollo landed (`src/data/apollo.json`, `public/textures/moon/`, `scripts/build-moon-sites.py`)

- Places of landers, instruments, lunar rovers and Surveyor 3: R. V. Wagner et al. (2017), "Coordinates of anthropogenic
  features on the Moon", Icarus 283, 92–103; table of 28 July 2016 at lroc.asu.edu.
- Times, crews and moonwalks: R. W. Orloff, "Apollo by the Numbers", NASA SP-2000-4029; samples and distances driven: NSSDC.
- Ground, coloured after the global map: Lunar Reconnaissance Orbiter Camera, NASA/GSFC/Intuitive Machines (until 2024
  Arizona State University). Products of the PDS archive are in the public domain (https://lroc.im-ldi.com/about/terms).
  - Wide angle camera, 100 m per pixel: global mosaic of June 2013, USGS copy.
  - Narrow angle camera: mosaics NAC_ROI_APOLLO… (5 m) and orthophotos NAC_DTM_APOLLO… (50 and 60 cm).

## Software

- three.js (MIT), Vite (MIT), Vitest (MIT), h5wasm (BSD-style, NIST) and sharp (Apache-2.0) for building, TypeScript (Apache-2.0).
- Astronomy Engine, Don Cross (MIT), https://github.com/cosinekitty/astronomy: independent reference in
  `tests/verify.test.ts` only, not shipped with the page.
