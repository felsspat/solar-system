# Solar system – notes for Claude

Browser app for looking at the solar system **at real scale** with real data: planets, all moons from the JPL tables
(≈460), large asteroids, centaurs and TNOs, plus ≈15,000 stars (HYG) and all known exoplanets (NASA Exoplanet
Archive), satellites, space telescopes, probes and the rovers on Mars. Every body links to its Wikipedia article
(German, else English). TypeScript + Three.js + Vite, **no backend**. Created on 2026-12-12.

## Commands (Node runs in WSL, not under Windows! `<path>`: the folder above `solar-system`, see `../CLAUDE.md`)

```bash
wsl -e bash -lc "source ~/.nvm/nvm.sh && cd /mnt/c/<path>/solar-system && npx tsc --noEmit"
wsl -e bash -lc "source ~/.nvm/nvm.sh && cd /mnt/c/<path>/solar-system && npx vitest run"
wsl -e bash -lc "source ~/.nvm/nvm.sh && cd /mnt/c/<path>/solar-system && npm run build"
wsl -e bash -lc "source ~/.nvm/nvm.sh && cd /mnt/c/<path>/solar-system && npx vite --host --port 5199 --strictPort"
```

- **Check the picture:** dev server (port 5199, keep it running in the background), then from Git Bash
  `tools/screenshot.sh .cache/shots/x.png "#body=saturn" "paused=1&dist=400000&pitch=45&yaw=120&orbits=0"`.
  Uses the Windows Chrome headless (real GPU). Playwright's Chromium in WSL does not start (missing libraries, `sudo`
  needs a password); `tools/screenshot.mjs` is meant for it, should the libraries ever be there.
  Console errors: run that Chrome with `--enable-logging=stderr --v=0 --dump-dom <url>` and grep `CONSOLE`.
- URL: `#body=<id>`, `#star=<name>`, `#planet=<name>`; query `date=2026-12-12T12:00`, `dist` (km), `yaw`/`pitch`
  (degrees), `paused=1`, switches `orbits/labels/moons/small/stars/milkyWay/hypothetical/constellations/spacecraft=0|1`,
  `about=1|tests|limits`.
- I cannot try interaction (dragging, zooming, clicking, flights), only look at still pictures. Say so honestly.

## Data (made once by hand, the result is in git)

The page **never** loads anything from NASA/JPL/CelesTrak (the user's wish: do not load other people's servers). Only
Wikimedia is asked live, and only for what is chosen: the Wikipedia summary (REST `page/summary`) and, for rovers, the
pictures of the article (REST `page/media-list`).

- `node scripts/build-data.mjs` → `src/data/bodies.json`: planets (JPL "Approximate Positions", table 1, with rates),
  moons (JPL `sats/elem` + `sats/phys_par`, reference plane: ecliptic, Laplace plane or planet's equator), small bodies
  (SBDB query API: diameter > 200 km + a list of large TNOs), rotation IAU 2015 (fixed in the script), Wikipedia titles
  and sizes of small moons (Wikidata P2386).
- `node scripts/build-stars.mjs` → `public/data/stars.json`: HYG v4.1 (visible stars to 6.5 mag, all within 20 pc, all
  exoplanet hosts), exoplanets (`pscomppars`), Wikipedia through **one** Wikidata SPARQL query (labels and aliases;
  archive abbreviations like "eps Eri b" are written out).
- `wsl -e python3 /mnt/c/.../scripts/build-textures.py` (with `MSYS_NO_PATHCONV=1` from Git Bash) → `public/textures/`:
  per map `<id>-small.jpg` (1024) and `<id>.jpg` (up to 8192). Sources: Solar System Scope (CC BY 4.0, loaded once) and
  the USGS/NASA mosaics that `space-engine` already prepared (`../space-engine/godot/assets/sol/hd`).
  **Real maps only**: the hand-painted ones from space-engine (Uranus, Neptune, Eris) stay out; bodies without a map are
  plain coloured and the info panel says so.
- Downloads live in `.cache/` (not in git). `--fresh` downloads again. Wikipedia throttles (429): the scripts wait.
  Wikipedia cache keys are a hash of the whole title list.
- `src/data/hypothetical.json` (by hand, no script): proposed planets (Planet Nine, Planet X2) with the original papers
  (DOI + arXiv), published ranges and `assumed` (what the view makes up: place on the orbit, orientation of the orbit).
  Own kind `hypothetical`, own colour, own switch, name with "(?)". Never show any of it as fact.
- Didymos/Dimorphos (`didymos()` in `build-data.mjs`) come from the Hera project's trajectory in Horizons (ids 920065803,
  120065803), so Hera fits them. Dimorphos' osculating elements mislead (they say e ≈ 0.04 with the periapsis running along
  with the moon, because of Didymos' flattening): a circle is fitted to the positions instead (within 1 m).
- The window promises "no cookies, no tracking, no advertising": Wikimedia sends cookies, so load its pictures with
  `crossorigin: 'anonymous'` (fetch does not keep them anyway). Nothing new from other servers without checking this.
- New source → keep `CREDITS.md`, `src/data/sources.json` (window "Quellen und Tests" / "Sources and tests") and the
  footer (`credits` in `locales`) up to date.
- **Check against an independent computation:** `tests/verify.test.ts` compares with Astronomy Engine (devDependency
  only) on 16 days 1950–2050 and writes `src/data/verification.json`, which the window shows (`?about=tests`).
  Lessons learned: the JPL Moon row gives the sidereal month (the anomaly runs slower by the precession); Io, Europa and
  Hyperion have regressing apsides (resonance); the computation's time is TT (ΔT), not UTC. `stars.json` is under
  CC BY-SA 4.0 because of HYG.
- `node scripts/build-constellations.mjs` → `public/data/constellations.json`: constellations from d3-celestial
  (BSD-3, licence text in CREDITS.md), each line point matched to an HYG star with its magnitude (Serpens merged → 88).
- `node scripts/build-satellites.mjs [--fresh]` → `public/data/spacecraft.json`: satellites around the Earth (CelesTrak
  `gp.php?CATNR=…&FORMAT=csv`, **one request per satellite and update**; CelesTrak blocks repeated downloads (403) and
  firewalls the IP after 50 errors – do not ask again after an error) and probes/telescopes far out (JPL Horizons,
  vectors 2020–2035, some from their launch: `SINCE`). The list is by hand in the script (NORAD number, expected name, kind, Wikipedia title, display
  name). Orbit data go stale within weeks: renewed every week, see below. What cannot be
  fetched keeps its old data (exit code 2); after two CelesTrak errors in a row it asks for nothing more.
- `node scripts/build-rovers.mjs [--fresh]` → `public/data/rovers.json`: Curiosity and Perseverance (current place,
  sol, distance and driven path from NASA's MMGIS mission maps, `mars.nasa.gov/mmgis-maps/{MSL,M20}/Layers/json/…`),
  Ingenuity (last stop and flight paths, same source), the rovers that ended (last place from Wikidata P625 on Mars,
  only if Wikidata has exactly one). Mission dates by hand in the script. Paths thinned to one point per 30 m.

- **Weekly refresh:** `.github/workflows/refresh-data.yml` (Mondays, or "Run workflow") runs `build-satellites` and
  `build-rovers` with `--fresh`, then the tests, commits the two files to `main` as github-actions[bot] and publishes
  through `pages.yml`. So `git pull` before working. Tests must not depend on the data's day. Failed sources mark the run
  as failed after publishing the rest.

## Spacecraft and rovers

- `src/astro/spacecraft.ts`: kind `spacecraft`, no sphere and no Kepler orbit, position through `track(days)`: SGP4
  (satellite.js, JS part only; `worker.format = 'es'` in vite.config because of its WASM worker) → Earth-fixed via GMST
  → our IAU Earth; probes Catmull–Rom between Horizons points. A probe that stays at a small
  body (`near`: Hera at Didymos) has that body as parent and a second path relative to it every 2 h; `PathLine` draws
  14 days back, 7 ahead, and choosing it looks from the Sun. JPL publishes Hera's path only some weeks ahead; the
  weekly refresh extends it. Outside the data NaN → `system.known(b)` false.
  `src/astro/paths.ts`: the chosen probe shows its whole path around the Sun; those at Sun–Earth L2 show it in the frame
  that turns with the Earth (else no loop is seen). Tests: `tests/paths.test.ts`.
  A chosen Earth satellite shows its last revolution (`craft.revolution`, SGP4 in its own axes, which do not turn with the Earth).
  Added after start with `system.add` (positions NaN until the next `update`). Tests: `tests/spacecraft.test.ts`.
- `src/astro/rovers.ts`: rovers are `spacecraft` with `craft.rover`, parent `mars`; place = planetocentric lat/east
  lon on Mars' ellipsoid in its IAU frame, unknown before landing. Paths are `Line`s inside the Mars `BodyView.spin`
  (local axes x prime meridian, y north, z = −90° east), 0.3 km above the map. Choosing a rover turns the camera to look
  straight down. Checked by eye: Curiosity's path lies on Mount Sharp in Gale crater. Tests: `tests/rovers.test.ts`.
- Spirit and Opportunity: paths from `scripts/mer-paths.json` (`build-mer-paths.py`, once; Wikidata has their landing places only).
- Sharp ground at the rovers: `scripts/build-mars-sites.py [site …]` (WSL, Pillow + numpy; once by hand) reads only the parts it
  needs of the huge USGS GeoTIFFs by range requests → `public/textures/mars/<rover>-<1…4>.jpg` (192, 24, 6 m CTX; 1 m HiRISE
  around the two active rovers) and `src/data/mars-sites.json`. `src/view/sites.ts` lays them on the sphere as patches with soft
  edges, loaded when near. Lessons: the TIFFs store differences (predictor 2), empty parts are −32768 **or 0**. When an active
  rover has driven more than ~1 km from the middle of its 1 m picture, run the script again (nothing reports it: a failing test
  would block the weekly refresh).
- Labels behind a body that fills much of the view are hidden by a line-of-sight test against the sphere (the flat
  disk estimate is too small up close).

- `src/astro/lagrange.ts`: five points (kind `lagrange`, id `<body>-l1` … `-l5`) for every body whose mass and parent's mass
  are known. Shown for the chosen body always (also when one of its points, or what is there, is chosen); the switch
  `lagrange` (off by default) shows those of all planets with the Sun. Earth, Jupiter and the Moon have texts of their own.
  A chosen point draws the lines between all five (`src/view/lagrange.ts`).
  Checked: Webb, Hektor, Saturn's trojan moons (`tests/lagrange.test.ts`).

## 3D models of spacecraft

- `blender -b --factory-startup -P scripts/build-models.py -- [iss hubble webb voyager tiangong cassini juno orion rosetta osiris_rex nucleus bennu]` (Windows Blender, once by hand) →
  `public/models/*.glb` (Draco; decoder in `public/draco/`). Metres; axes and node names (`alpha_*`, `beta_*` = solar wings): see its head.
  Lessons: NASA's ISS file is mirrored ("JAPAN" backwards); weld points before simplifying, and simplify only small parts (hulls and
  radiators warp). Tiangong and Orion are our own, built in the script. `until_<date>` nodes disappear on that day (Huygens, Philae, OSIRIS-REx' capsule).
- `src/astro/attitude.ts` (pure, tested): stations underside down, wings to the Sun, Earth's shadow; Webb, Voyager, Hubble, Cassini, Juno (spins), Orion by axis, the
  turn around it is assumed (the info panel says so). `src/view/models.ts`: table `CRAFT_MODELS`, loaded on the button or within 5 km.
- `?model=1#body=sat-25544`; pictures of the ISS need `BUDGET=60000 tools/screenshot.sh …`. `tools/touch-test.sh models` tries them all.

## Missions (Cassini, Juno, Artemis II, Rosetta, OSIRIS-REx)

- `node scripts/build-missions.mjs` (once by hand) → `src/data/missions.json` (what they are, in the page), `public/data/missions/*.json` (paths, loaded only
  when chosen or when the clock is within their time), `tests/missions-check.json`. Uneven samples with velocities, Hermite between them (`src/astro/missions.ts`):
  thousands of orbits stay small. The time around the planet is a `Flyby` with `orbit`, so distance, view and line work as for passes.
- A finished mission chosen at another time moves the clock to its `show` time (`app.onJump`, with a message). Each has a tour (`tour` = its id in
  `tours.json`), started by the button in the info panel; `app.pathOf` draws its path during the tour also when a planet is in the middle.
- Juno's predicted path ends in September 2028; run the script again now and then.

- **Rosetta** is counted from the comet (its file waits for `comets.json`), in metres (`unit`). The nucleus: `scripts/build-nucleus.py` (WSL, venv
  `~/.venvs/spice` with spiceypy, `python3 -I`; once by hand) → `src/data/nuclei.json` (axis, angles every 4 days 2014–2016, read by `src/astro/nucleus.ts`),
  `.cache/models/67p.obj` → `build-models.py -- nucleus` → `public/models/67p.glb` (km), which replaces the ball in `BodyView`. Check: at 10:39 UTC
  on 30 Sep 2016 Rosetta is about 10 m above the surface. The orientation files must be those Horizons' path is merged from (117_02, 180_01, 257_03).

- **OSIRIS-REx and Bennu**: `scripts/build-bennu.py` (WSL, venv `~/.venvs/spice`, also needs Pillow; once by hand) → `.cache/models/bennu.obj` →
  `build-models.py -- bennu` → `public/models/bennu.glb` (km, with the map's coordinates) and `public/textures/bennu*.jpg`. `shape` in `bodies.json`:
  a measured shape instead of a ball. `pole.w2`: sunlight turns Bennu faster, 12° by 2026. Its orbit is that of December 2019 (0.2 million km off in
  2026). The stay ends (third entry of `orbit`), the way around the Sun goes on to the end of 2028; Apophis itself is not shown.
  Check: at 21:50 UTC on 20 Oct 2020 the probe is 4.5 m above the ground at 56° N, 42° E (the real site). ARTE's film about it is on YouTube
  only as somebody's private upload: not used.

## Places of the moons

- JPL's table `sats/elem` is not for positions: its period is sidereal for some planets and anomalistic for others, Saturn's angles count from elsewhere, Uranus'
  moons turned backwards. Until 2026-12-12 only Jupiter's were right. `scripts/fit-moons.mjs` fits angles and rates to Horizons (one request
  per moon, 450: about an hour) → `scripts/moon-fits.json`, used by `build-data.mjs`. `tests/moons.test.ts` compares with Horizons.

## Cloud of asteroids

- `node scripts/build-belt.mjs [--fresh]` → `public/data/belt.json` (13 560: main belt and Jupiter trojans with H < 13.5, without
  the named bodies) and `tests/belt-check.json` (Horizons). `src/astro/belt.ts` gives the mean anomalies, the vertex shader in
  `src/view/belt.ts` solves Kepler. Trojans swing harmonically around L4/L5 (on fixed orbits the clouds would drift apart
  within decades). Own switch `belt`.

## Where Apollo landed

- `src/data/apollo.json` (by hand: places of the LROC table, times, crews, `things` around) → bodies of kind `spacecraft` with `craft.apollo`, parent `moon`
  (`apolloBodies` in `rovers.ts`; `onGround(b)` = rover or landing place: view from above, turns with the ground, flights go around).
  `things` are labelled when nearer than 4 km. `tests/apollo.test.ts`: also that the Sun stood 4–16° high at every landing, as NASA planned.
- `scripts/build-moon-sites.py [11 …]` (WSL, Pillow + numpy; once by hand, half an hour, cache `.cache/moon-sites`) → `public/textures/moon/apollo-<n>-<1…4>.jpg`
  (100, 8, 2, 0.5 m) and `src/data/moon-sites.json`; functions shared with `build-mars-sites.py`. Only PDS products (public domain); the "featured" images of
  the LROC website are copyrighted.
- `SitePatch` shines by itself at night when seen from near (Moon and Mars): a night on the Moon lasts two weeks.

## Events

- `src/astro/events.ts` (perihelia, passes and arrivals of probes, planets' meetings/oppositions, Venus) – all computed, nothing typed
  in; window and jumps in `src/eventlist.ts`, also listed in the info panel of comets and probes. `?events=1` opens the list,
  `?event=<key>` goes to one (keys: `SkyEvent.key`). Meetings open the sky at the user's place at the best time (`bestView`).
- Passes: `build-satellites` finds them and stores the path relative to the planet every 5 minutes (`flybys`); `around()` in
  `spacecraft.ts` blends it in. Lucy's asteroids by hand (`ASTEROIDS`). `SINCE`: probes shown from their launch.
- A chosen body can be unknown at a time (probe outside its data): `frame()` then keeps the view. Never let NaN reach the
  camera: it draws everything, at 6 frames per second. SGP4 only ±1 year (slow and meaningless farther off).

## Moon and eclipses

- `src/astro/moon.ts`: our Moon follows a lunar theory (Meeus ch. 47, main terms of ELP-2000/82), not `orbit` (those mean elements
  stay for the facts); the line drawn is the osculating ellipse; pole and meridian with the IAU's periodic terms (libration).
  `SolarSystem` uses it for the id `moon`, within ±3000 years. Within 15″ of Astronomy Engine 1900–2100 (`tests/moon.test.ts`).
- `src/astro/shadow.ts` (covered share of the Sun, Moon in the Earth's shadow), `src/astro/eclipses.ts` (finds them; at a place).
  Geometric places without light time, as the view shows them: up to 1.5 min off. `tests/eclipses.test.ts`.
- Pictures: `castShadow` in `view/bodies.ts` (shader on Earth and Moon). In the sky the covered Sun darkens the sky model.
- `?event=solar-<day>` / `lunar-<day>` (day since J2000, rounded), `&from=space` from outside (e.g. `solar-10075`, 2 Aug 2027).

## Real clouds

- `scripts/build-clouds.mjs` → `public/data/clouds.{jpg,json}`, **not in git**: `pages.yml` makes them at every publishing and every
  three hours (cron). NOAA GMGSI longwave infrared (bucket `noaa-gmgsi-pds`, NetCDF read with h5wasm, written with sharp). Cloud = how
  much colder than the warmest of 8 days at the same hour (cold winter ground is no cloud); beyond 58–70° latitude the general map.
  The page shows them only within a day of the picture (`realCloudsAt`), else `earth-clouds.jpg`; the info panel says which.
- Moving clouds: `public/data/clouds/<hour>.jpg`, one an hour for 24 hours (2048 px, 8 MB), loaded only on the button in the Earth's
  panel. `playClouds` in `app.ts` sets the clock itself (18 s a day, over and over); the view turns with the Earth, the clouds glow a
  little at night. Any other change of time, speed or target ends it.
  `?clouds=1#body=earth` starts it.
- For local pictures run the script once (WSL). Checked: coastlines in the warmest picture lie on the day map.

## The Sun

- `scripts/build-sun.mjs` → `public/data/sun.json` (15 KB, **not in git**, made by `pages.yml` with the clouds): groups of spots and flares of
  the last 30 days from NOAA SWPC. Places are those at 24:00 of the day named; Carrington's longitude = our IAU axes (tested).
- `src/astro/sun.ts` (pure, `tests/sun.test.ts`): groups at a moment, single spots (arrangement made up), look of a flare over time,
  prominences (made up). `src/view/sun.ts`: shaders for surface, threads (prominences, loops, clouds thrown out) and corona, all written as
  display colours, without tone mapping. The map `sun.jpg` is no longer used. The info panel says what is drawn and what is real.
- In the sky from the ground prominences and corona show only in totality (`beyond`): `?sky=25.7,32.64,80&date=2027-08-02T10:05&look=200,82,4`.
- `app.playFlare` / `?flare=0.3#body=sun` (0 … 1: where to start). `play` in `app.ts` is the same player as for the clouds.

## Maps: when they are loaded

- Small map (1024 px) from 1.5 px radius, large one when the small one gets blurred (`sharpNeeded`) or when the body is chosen (`preload`).
  The Earth's general cloud map in full size (9 MB) and `clouds.jpg` only when really shown.

## Found by search engines

- `public/de/` and `public/en/` (by hand, same content, `pages.css`, `pictures/`): pages with text that Google can read, linked from the
  footer; `?lang=de|en` opens the app in that language. Head of `index.html`: description, preview picture, schema.org; `sitemap.xml`.
  New big feature → a line in both pages. `tests/pages.test.ts` checks links and languages.
- Licence pages `de/lizenz/`, `en/license/`: `node scripts/build-license.mjs` after every change of `sources.json` (a test notices). Our code
  is MIT (`LICENSE`, the user's choice), maps and data keep their own licences.
- `robots.txt` counts only at the root of felsspat.github.io, which is not this repository: the sitemap is entered in Google Search Console.

- Topic pages (eclipse of 2027, ISS now, Voyager 1 now): `node scripts/build-topics.mjs` writes `de/<name>/` and `en/<name>/` **in the root**
  (not `public/`), because Vite builds them with `src/topic.ts` (live values, no Three.js). A test notices when they are old and checks the
  eclipse's times. New topic → `TOPICS` there, `sitemap.xml`, links in `public/{de,en}/index.html`, a picture 1200×630.

## Smaller data, installable, keyboard

- `src/data/pack.ts`: `stars.json` and `spacecraft.json` are packed only in `dist/` (plugin in `vite.config.ts`), lossless; git, scripts and
  tests keep the plain form, the app unpacks both. 763 → 613 KB and 1085 → 209 KB gzipped.
- `public/sw.js` (only registered in the build): pages and data newest first, kept copy without a connection; `assets/` from the copy; maps from
  the copy, renewed behind the scenes. Try it with `dist/` served below `/solar-system/`. Change of its rules → raise `KEEP`.
- `src/keys.ts`: keys, names for screen readers, `announce()`. `src/welcome.ts`: window at the first visit without query or hash, later "?".
  New buttons with only a symbol need an `aria-label`.
- `src/share.ts` `viewLink`: link to the view; a place in the sky is rounded to 0.1°. New state worth sharing → there and in `applyQuery`.

## Passes, polar lights, sizes

- `src/astro/passes.ts`: when a satellite is seen (10° up, Sun below −6°, not in the shadow), `src/passlist.ts` shows them (info panel, sky
  panel, topic page). Times shift with the age of the orbit data (weekly).
- `scripts/build-aurora.mjs` → `public/data/aurora.json` (**not in git**, made by `pages.yml`): NOAA's OVATION grid, 1°. `src/view/aurora.ts`
  draws shells; the curtains are made up, brighter than real. Shown within 6 hours of its time. `?aurora=1` flies to where they are likeliest
  at night (`showAurora`); no button for it (the user's wish, 2026-12-15: they are seen anyway).
- `scripts/build-wind.mjs` → `public/data/wind.json` (**not in git**, made by `pages.yml`, 0.7 MB): GFS 10 m wind, 0.5°, of the newest run the forecast hour
  nearest to 1.5 h after building, two range requests by the `.idx` (bucket `noaa-gfs-bdp-pds`). `scripts/grib2.mjs` reads GRIB2 (template 5.3, complex packing
  with second differences; tested with a message packed by hand in `tests/wind.test.ts`); checked 2026-12-15 against Open-Meteo's GFS at 8 places (a few tenths of
  m/s). `src/view/wind.ts`: threads born only in the part in view, moving 100 000 times faster from two Earth radii (slower close up), resting when the clock is paused,
  at most one piece of thread per frame (slow screens: slower air, same length). Switch `wind` (off by default, also the button in the Earth's panel), loaded only when
  on and the Earth is near. `?wind=1`. With the clouds of 24 hours: `public/data/wind-day.gz` (**not in git**, 2.3 MB, raw bytes of 11 grids every 3 h, each from the run
  before it), `WindDay` blends them; loaded only on playing. Vite sends it with `Content-Encoding: gzip`, Pages probably not: `askWindDay` handles both.
- Buttons that load show a turning ring (`busy()` in `ui.ts`, class `.busy`). The welcome window's "Look around myself" is large and sticks to its bottom (the user's wish).
- `scripts/build-lightning.mjs` → `public/data/lightning.json` (**not in git**, made by `pages.yml`): every flash of 20 minutes (8 bytes each) and, as `day`,
  those of 20 s out of every half hour of the last 30 h, spread over it, from GOES-18/19 (GLM, 240 files, 85 MB per run). Each satellite counts on its side of 106° W, else those seen by both count twice. Loaded when the
  Earth is first seen as a disk (`app.onEarthNear`), shown within 6 hours, played at real pace whatever the clock's speed (`src/view/lightning.ts`),
  resting when the clock is paused, and while the clouds of 24 hours play (one button for both, the user's wish) the
  samples in step with them; a view outside the satellites' reach then turns to the storms. Violet by day, else white clouds swallow them. `?lightning=1`. Checked: 92 % lie
  over thick cloud in the GMGSI picture of the same hour (15 % if mirrored). Missing: Asia and Australia (no free source known).
- Europe and Africa: Meteosat-12's Lightning Imager (EUMETSAT, `EO:EUM:DAT:0691`, CC BY 4.0 with attribution), east of 38° W, the same 20 minutes as GOES (about 40 MB; the whole script takes under two minutes).
  `scripts/eumetsat.mjs` logs in with the account's name and password: `.cache/eumetsat.env` here, on GitHub the secrets `EUMETSAT_USER` and `EUMETSAT_PASSWORD`
  (never print them; `refresh-data.yml` hands them on with `secrets: inherit`). API version 2 only: version 1 (key and secret) ends in January 2027. OAuth2 is made for browsers, so the login
  form is filled in as EUMETSAT's `eumdac` 4.0 does; one try per run, so that the account is not locked. Failure → the Americas only (`meteosat` missing in the file, other texts), exit code 2.
  Checked 2026-12-14: 99 % over thick cloud (1 % if mirrored), 23 of 19 437 flashes lonely. Radiance and footprint are scaled to GOES' energy and area by the median flash.
- `src/compare.ts`: two bodies side by side with a renderer of its own, the main picture rests (`app.resting`). `?compare=earth,jupiter`.
- `?sky=…&look=sun` looks at the Sun.

## Pointer, calendar, you on other worlds

- `src/way.ts`: an arrow leads to the Moon, a planet, the ISS, a star or a constellation, also while the view follows the phone. `src/astro/way.ts` (pure,
  `tests/way.test.ts`) gives angle and turn; more than 50° to the side it says "turn on the spot". `app.guideTo` is the goal, `app.onWay` reports every frame.
  **Never the Sun**, and a warning within 20° of it by day. The ISS only from 15 minutes before a pass: the arrow waits where it will appear.
  `?sky=…&find=jupiter` (or `star=Vega`, `con=Ori`, URL-encoded). `#hold` now holds two buttons; the first one (compass) is hidden without sensors.
- `src/ics.ts`: calendar files made in the browser (`calendarButton` in `passlist.ts`; also on the ISS topic page). The user's place is never in the entry. Passes shift with
  the station's orbit, the entry says so.
- `src/you.ts`, `src/astro/worlds.ts` (pure, `tests/worlds.test.ts`): weight, jump (0.4 m on Earth, same push) and age on every body with known mass and size; the
  figures jump in true time and scale. Weight and birthday are neither stored nor put into the link. `?you=mars`.
- `tools/touch-test.sh` goes through all three with made-up sensor data; pictures of windows on the phone: `press=%23hold+button:last-child`.

## Tonight in the sky

- `src/astro/tonight.ts` (pure, `tests/tonight.test.ts` compares with Astronomy Engine): `nightAt` takes the night that is now or the next one, a planet counts as seen when
  it is brighter than the sky model's limit there (so it depends on the user's `sqm`). `src/tonight.ts`: the window, always from the real time.
  `?tonight=1`, or `?tonight=2026-12-27` for another night (then without the ISS).
- Is it cloudy there? `build-clouds.mjs` also writes `clouds.cover.json` (a digit per half degree, up to 58° latitude), read by `src/astro/cover.ts`;
  only with the user's own place and a picture younger than 8 hours. Infrared sees fog and low clouds badly: "clear" is said with that warning.
- Text in the panels on the right at least 14 px (the user found 12–13 too small, 2026-12-13); their width is `--right` in `style.css`.

## Meteor showers

- `src/data/showers.json` (by hand: IMO calendar 2027, Jenniskens 1994) and `src/astro/meteors.ts` (pure, `tests/meteors.test.ts`): numbers by the Sun's longitude, radiant height and
  the sky model's limit. `streamOrbit` computes the dust's orbit from radiant and period; the test compares it with the measured orbits.
- `src/view/meteors.ts`: single meteors on the labels' canvas (made up, but flying through real air away from the radiant), 60 times as many as real ones unless switched off
  in the sky panel (`manyMeteors`); `StreamView`: the dust. Events 2020–2040 only. `?event=shower-gem-9844`, `&from=space` shows the stream.

## Films

- `src/data/videos.json` (by hand): German ARTE, ZDF (Terra X), ARD (tagesschau, Quarks, SWR, Die Maus), English PBS (NOVA, News, Space Time, Terra), BBC, NASA (Roman), official channels only; `for`: ids of bodies and
  spacecraft, `exoplanets` for stars with planets, `tour:<id>` for a tour (folded in its card; English ones, marked, where there are none in German). They play in a window of ours (`youtube-nocookie.com`), but
  only after a warning, for each film anew (the user's wish); before that nothing may be loaded from YouTube, not even a preview picture.
- In German the English films of a body follow in a fold below (`videoBox`), so nothing with films seems to have none.
- ARTE takes films down: `until` is the day from the film's description, after it the link is gone by itself. Now and then
  `node scripts/check-videos.mjs`. As of 2026-12-12 ARTE had nothing on Saturn, Voyager, Uranus or Neptune.
  ZDF, ARD and BBC give no last day. Before adding one look into the watch page (`playableInEmbed`, `availableCountries`): BBC News' "Artemis II: Return to the
  Moon" is blocked in Britain, so it is not in the list. A German film for a tour hides the English ones there: tag only those really about it.
  As of 2026-12-13 nothing official in German on Uranus, Neptune, Juno, Cassini, Rosetta or OSIRIS-REx.

## Camera flights

- `src/astro/arc.ts`: from one rover (or near satellite) to another, or to the planet, the flight goes around the planet, never
  through it (`planetBetween` in `app.ts`). At a rover the view turns with the planet (`turnWithGround`), also when the time jumps.
  `tools/touch-test.sh` measures the camera's height in every frame of the Mars tour.
- Every flight arrives at the day side (`litYaw`): the user took the black night side for the inside of the planet. `pushOut` keeps the
  camera out of what it leaves, reaches, and the planet that belongs to. `tools/touch-test.sh flights`: 400 flights, frame by frame.

## Guided tours

- `src/data/tours.json` (texts in both languages, stops with time, target, distance, direction) and `src/tours.ts`.
  `?tour=voyager|light|eclipses|new-horizons|comets|mars|cassini|juno|rosetta|osiris-rex|artemis-2|orbits|orbits-2|apollo-11|rings|exoplanets&stop=<n>`. `rate` is an index into `RATES` in `ui.ts`: inserting a speed shifts it.
  Numbers in the texts are checked against the data in `tests/tours.test.ts`: extend it for new claims.

- Quiz after the last stop: `src/data/quiz.json` (by hand: five questions per tour, the first answer is the right one, `stop` = where the tour tells it;
  a changed tour text → look at its questions), `src/quiz.ts` (`QuizRun` pure, `tests/quiz.test.ts`). Best results only in `localStorage`, shown as stars in the list of
  tours. `?tour=voyager&stop=9&quiz=1`. New tour → five questions (a test notices).

## Flight school (tour `orbits`)

- `src/astro/flight.ts` (pure, `tests/flight.test.ts` checks every number in the texts): a made-up ship on two-body orbits around the Earth from place and
  velocity (`coast`: universal variable), burns at 2 g; `DEMOS`: the shows as steps (`say` = key `flight.say.*`), `Flight` runs a show or obeys the buttons
  (tank 2 km/s: never enough to escape), `Docking`: the last metres in Hill's equations, in metres. `demo` in a stop of `tours.json`; `fly`: starts at the controls; `terms`: technical terms, folded below the text (the user's wish).
- `src/view/flight.ts`: ship (orion.glb) and station (tiangong.glb, its front port) drawn far too large on the map, in true size while docking. A low orbit seen from
  above would vanish behind the Earth's edge: lines and ship are drawn halfway to the eye, so they lie in front (`nearer`); not in the slanted view of `plane`.
- `app.demo` runs the clock itself, hides real spacecraft and orbits; while docking `anchor` moves the view's middle away from the Earth. `src/flightpanel.ts`: numbers,
  buttons (hold; keys W A S D R F), time slower and faster (`PACES`; also the time bar's buttons and the keys , and .). `tools/touch-test.sh` flies and docks.
- The dev server answered folders of `public/` (`de/`, `en/license/`) with the app; `publicFolders` in `vite.config.ts` mends that. GitHub Pages never had the problem.

## Flight school 2 (tour `orbits-2`): launch, Moon, Jupiter

- `src/astro/trips.ts` (pure, `tests/trips.test.ts` checks every number in the texts): class `Trip` with what there is to see (`picture()`, `values()`, `view`);
  `MoonTrip`: Earth and the real Moon of 1 January 2027 pull together (Runge–Kutta), `ahead()` predicts the way; `FIRE` (place and size of the burn) was found by
  trying, so that it leads around the Moon and home: look for it again if `MOON_DAY` changes. `Launch` flies twice (straight up, tilted), `Swing` passes behind and in
  front of Jupiter (two-body hyperbola). Three stars for little fuel: `MOON_STARS`, `stars` in `DEMOS`.
- `src/view/trips.ts` draws them. When `view.name` changes, the app flies to the new place by itself (`tripLook`). A `LineSegmentsGeometry` never draws more pieces than it
  had at first: `Path.way` makes a new one when a line grows.
- Stops can name places on the ground (`marks`), look from straight above one (`over`) and leave out moons (`moons`: only these).
- Apollo 11: JPL only has the path of the rocket's third stage (`sc-399110`, `build-missions.mjs`), the texts say so.
- Saturn's ring map reaches from 69 678 to 140 978 km (fitted to its edges, tested with Pan in the Encke gap); until 2026-12-13 it was squeezed into 74 658–136 775.

## Phone

- CSS block "Phones" (width ≤ 800 px or height ≤ 500 px): info panel is a strip that opens on a tap (`info-open`), tour card at the
  bottom, `app.setCovered` moves the picture's middle away from panels; upright screens stop farther back (`setFocus`).
- `watchSpeed` lowers the resolution when frames come slower than 35 per second; maps at most 4096 px on touch screens.
- Pictures: `PAGE=tools/phone.html tools/screenshot.sh out.png "#body=earth" "open=info"` (`turned=1` sideways). Touch and computing time per
  frame: `tools/touch-test.sh` (made-up touches, real time, real Chrome; not a real phone).
- Headless screenshots need `preserveDrawingBuffer` (set for "Headless" only); without it Chrome hangs, and a hung one
  blocks the profile `solar-chrome` for the next pictures.

## Comets

- `node scripts/build-comets.mjs [--fresh]` → `public/data/comets.json` (25, with 1I/2I/3I; list by hand in the script) and
  `tests/comets-check.json` (Horizons positions the tests compare with). One osculating element set per year 1980–2070,
  `src/astro/comets.ts` blends the positions of neighbouring sets (one fixed set would drift off after a pass of
  Jupiter). `src/astro/conic.ts`: open and closed orbits by q, e, time of perihelion.
- Tails (`tail()`, `src/view/comets.ts`): dust after Finson–Probstein and plasma along the solar wind are computed; length
  and brightness (`activity()`) are estimates, and the info panel says so. Own kind `comet`, own switch `comets`.
- In the sky from the ground comets brighter than the limit appear with label and tail. JPL's M1/K1 make great comets 2–6 mag
  too faint, so `SEEN` in the script anchors them to an observed magnitude (`cometMagnitude()`).

## Error messages

- `src/errors.ts`: visible messages (German/English) instead of an empty page: `loadJson` for every data file (says
  which data are missing), `checkWebGl` before anything is built, `catchAll` for uncaught errors and rejections. The
  Wikipedia summary and rover pictures say when Wikimedia cannot be reached. `public/404.html` for wrong addresses.
  If the site itself is not deployed yet, GitHub shows its own 404 – nothing of ours can run there.

## Sky from the ground (light pollution)

- `src/astro/sky.ts`: observer (WGS84 on the IAU Earth), altitude/azimuth, Schaefer model (1998; Krisciunas & Schaefer
  1991): sky brightness from airglow, artificial light, Moon, twilight/day; extinction; limiting magnitude. Artificial
  light = zenith reading (SQM, mag/″²) minus 22.0 mag/″², spread like the natural glow. `magnitude.ts`: planet
  magnitudes.
- `src/view/sky.ts`: the CPU computes a 96×48 map once a second (colour + limiting magnitude in alpha); the star shader
  reads it (`setSky`; its `toEnu` uniform must always hold a Matrix3, `null` breaks all rendering), sky glow additive,
  ground last (transparent, so it lies over everything), constellation lines bright only when both stars are visible.
  `app.enterSky/leaveSky`; `controls.free` (drag = view direction, wheel = field of view). Satellites lit by the Sun
  while the sky is dark are labelled (ISS with a magnitude estimate).
- URL: `?sky=lat,lon,height&sqm=19.2&natural=1&look=az,alt,fov&date=…&paused=1`. Tests: `tests/sky.test.ts`.
- Satellites are labelled only when the eye can see them (`satelliteMagnitude`, `stdMag` from McCants, else `USUAL_SATELLITE`).
- **Phone held up to the sky:** `src/astro/compass.ts` (angles → direction; declination, World Magnetic Model 2025, valid to 2030:
  then replace `wmm2025.json` and the test values), `src/compass.ts` (sensors), `app.follow`, button `#hold` in `skypanel.ts`.
  iPhone: `alpha` counts from anywhere; north comes from `webkitCompassHeading`, read only while held like a map (it flips
  when the top leans back). Tested with made-up sensor data only (`tools/touch-test.sh`); needs HTTPS.
- **Open:** light-pollution atlas. Falchi 2016 (CC BY-NC 4.0) only through a request form (2.9 GB); Lorenz 2025 without
  a licence; VIIRS raw data (public domain) only with a free account at EOG/Colorado School of Mines.

## To do (as of 2026-12-12, in the order proposed to the user; not started)

1. **Scheduled runs:** GitHub skips many (2026-12-14: the refresh of 04:23 UTC had not started by 14:08, `pages.yml` ran twice by schedule in a day and a half). Since then
   there are more start times, and a job `due` ends a run that is not needed: `pages.yml` every hour, published when `lightning.json` on the page is older than 160 minutes;
   `refresh-data.yml` six times on Mondays and Tuesdays, only the first one of a week fetches (marked in the Actions cache, also after an error, because of CelesTrak).
   Still to check: that both really come, and the first scheduled refresh (a commit "Refresh satellite, probe and rover data").
2. **Phone:** the user reports (2026-12-12) that Saturn runs smoothly and the Voyager tour is great; the sky view, the menus and holding the phone up to the sky (compass, 2026-12-12) are not reported on yet.

Agreed with the user on 2026-12-13 ("merk dir alles davon als todo"), in this order:

1. Done 2026-12-13, the user has not seen it yet: flight school, part 2 (launch, to the Moon and braking there, swing-by, tasks with stars for
   little fuel) and more tours (Apollo 11, Saturn's rings, exoplanets).
2. Done 2026-12-13, the user has not seen it yet: "Tonight in the sky", a window with the planets to be seen, the Moon, meetings, comets and the ISS.
3. Done 2026-12-13, the user has not seen it yet: meteor showers as events, with their stream and the radiant in the sky.
4. Done 2026-12-13, the user has not seen it yet: the Apollo landing sites on the Moon, like the rovers on Mars.
5. Done 2026-12-13, the user has not seen it yet: a quiz after every tour (for children and schools).
6. Done: Saturn is no problem. 6 ms per frame on 2026-12-13 (the 54 ms were a busy computer), and the user says it runs very smoothly on the phone.
7. Done 2026-12-14 and online: lightning over Europe and Africa (the user has not seen it yet; the film of 24 hours was never watched by me). Real light pollution (see
   "Open" above): only if the licences allow it.
8. The user tries the phone: sky view, menus, compass, steering the ship. Only pictures and made-up touches so far.

9. Done 2026-12-14 and online: pointer in the sky, calendar entries, "You on other worlds". On the user's phone the horizon and the directions of the compass are
   right (2026-12-14). Still open: the arrow against the real Moon or a planet (cloudy for days), and whether the phone opens the calendar file.

Small things:
- The user has not yet reported on fast time-lapse and clicking in the event list (I only see still pictures).
- Tails hidden behind planets: built (depth test), never looked at in a picture.
- Comets without an entry in `SEEN` (9 of 25, all but Swift–Tuttle too faint for the eye anyway) keep JPL's brightness.
- Pluto's south and other unseen regions are filled with ground from elsewhere on the body (`make-moons.py` in space-engine).

## Planned (visible on the page: `planned` in `src/data/sources.json`)

- Lightning over Europe, Africa and Asia (the Americas are done). As with the clouds: a GitHub action fetches once for everyone,
  visitors never load the providers' servers.
- Everything on the page must work in German **and** English. English is the default, German only when the browser is set to German; only the
  button stores a choice (`setLang(l, true)`), `?lang=` does not.

## Architecture

- `src/astro/`: pure computation in f64, without Three.js (testable). `orbit.ts` Kepler, reference planes; `system.ts`
  positions (heliocentric, ecliptic J2000, km) and orientation (IAU pole + prime meridian, locked moons face their
  planet); planets from barycentre tables are corrected for their moons (Earth–Moon, Pluto–Charon). `exo.ts`
  exoplanets.
- `src/view/`: Three.js. **Floating origin**: the target is always at (0,0,0), everything is computed in f64 relative
  to it and only then becomes f32. Logarithmic depth buffer, the camera's near plane scales with the distance. Orbit
  lines are rebuilt every frame, starting exactly at the body (dense near the body, fading out behind).
- Maps: 12 have longitude 180° in the middle (`CENTRE_180` in `view/bodies.ts`, read from the USGS files); a new map: check it.
- Axes: ecliptic (x vernal equinox, z north) → three (x, z, −y). Sphere UV: map centre = longitude 0 on local +x.
- Milky Way: map in galactic coordinates, **south up** (checked against the Magellanic Clouds).
- Saturn's rings unlit (ice scatters strongly; lit as matte they would be almost black at the end of 2026, because after
  the edge-on passage of 2025 the Sun shines flat onto the rings).
- Rings of Jupiter, Uranus and Neptune: `src/data/rings.json` (by hand, NSSDC fact sheets), drawn by one shader
  (`src/view/rings.ts`); places real, brightness lifted on purpose (the info panel says so).
- Texts `locales/{de,en}.json` (same keys, tested). German planet names from the German article (Erde, Merkur,
  Kallisto), only when it really is about the body.

## Git

- Repository since 2026-12-12, branch `main`, remote GitHub `felsspat/solar-system` (public). Author locally
  `felsspat` with the GitHub noreply address; **never the real name or the Gmail address** in commits or files (also
  no local paths with the Windows user name).
- GitHub Pages: `.github/workflows/pages.yml` tests, builds and publishes `dist/` on every push to `main` (textures are
  shipped too, ~85 MB). Pages must be set to "GitHub Actions" in the repository settings.
