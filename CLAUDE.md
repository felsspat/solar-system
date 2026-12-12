# Sonnensystem – Hinweise für Claude

Browser-App zum Anschauen des Sonnensystems **im echten Maßstab** mit echten Daten: Planeten, alle Monde aus den
JPL-Tabellen (≈460), große Asteroiden, Zentauren und TNOs, dazu ≈15 000 Sterne (HYG) und alle bekannten Exoplaneten
(NASA Exoplanet Archive). Jeder Körper ist mit seinem Wikipedia-Artikel verlinkt (deutsch, sonst englisch).
TypeScript + Three.js + Vite, **kein Backend**. Angelegt am 12.12.2026.

## Befehle (Node läuft in WSL, nicht unter Windows! `<pfad>`: Ordner über `solar-system`, siehe `../CLAUDE.md`)

```bash
wsl -e bash -lc "source ~/.nvm/nvm.sh && cd /mnt/c/<pfad>/solar-system && npx tsc --noEmit"
wsl -e bash -lc "source ~/.nvm/nvm.sh && cd /mnt/c/<pfad>/solar-system && npx vitest run"
wsl -e bash -lc "source ~/.nvm/nvm.sh && cd /mnt/c/<pfad>/solar-system && npm run build"
wsl -e bash -lc "source ~/.nvm/nvm.sh && cd /mnt/c/<pfad>/solar-system && npx vite --host --port 5199 --strictPort"
```

- **Bild prüfen:** Dev-Server (Port 5199, im Hintergrund laufen lassen) und dann aus Git Bash
  `tools/screenshot.sh .cache/shots/x.png "#body=saturn" "paused=1&dist=400000&pitch=45&yaw=120&orbits=0"`.
  Nutzt das Windows-Chrome headless (echte GPU). Das Playwright-Chromium in WSL startet nicht (fehlende Bibliotheken,
  `sudo` braucht ein Passwort); `tools/screenshot.mjs` ist dafür gedacht, falls die Bibliotheken einmal da sind.
- URL: `#body=<id>`, `#star=<Name>`, `#planet=<Name>`; Query `date=2026-12-12T12:00`, `dist` (km), `yaw`/`pitch` (Grad),
  `paused=1`, Schalter `orbits/labels/moons/small/stars/milkyWay=0|1`.
- Interaktion (Ziehen, Zoomen, Klicken, Flüge) kann ich nicht ausprobieren, nur Standbilder ansehen. Das ehrlich sagen.

## Daten (einmal von Hand erzeugt, Ergebnis im Git)

Die Seite lädt **nie** etwas von NASA/JPL (Wunsch des Nutzers: keine fremden Server belasten). Nur die
Wikipedia-Kurzfassung des gerade gewählten Artikels kommt live von Wikipedia (REST `page/summary`).

- `node scripts/build-data.mjs` → `src/data/bodies.json`: Planeten (JPL „Approximate Positions", Tabelle 1, mit Raten),
  Monde (JPL `sats/elem` + `sats/phys_par`, Bezugsebene: Ekliptik, Laplace-Ebene oder Planetenäquator), Kleinkörper
  (SBDB-Query-API: Durchmesser > 200 km + Liste großer TNOs), Rotation IAU 2015 (fest im Skript), Wikipedia-Titel und
  Größen kleiner Monde (Wikidata P2386).
- `node scripts/build-stars.mjs` → `public/data/stars.json`: HYG v4.1 (sichtbare Sterne bis 6,5 mag, alle bis 20 pc,
  alle Exoplaneten-Wirte), Exoplaneten (`pscomppars`), Wikipedia über **eine** Wikidata-SPARQL-Abfrage (Labels und
  Aliasse, Archiv-Kürzel wie „eps Eri b" werden ausgeschrieben).
- `wsl -e python3 /mnt/c/.../scripts/build-textures.py` (mit `MSYS_NO_PATHCONV=1` aus Git Bash) → `public/textures/`:
  je Karte `<id>-small.jpg` (1024) und `<id>.jpg` (bis 8192). Quellen: Solar System Scope (CC BY 4.0, einmal geladen)
  und die USGS/NASA-Mosaike, die `space-engine` schon aufbereitet hat (`../space-engine/godot/assets/sol/hd`).
  **Nur echte Karten**: die selbst gemalten aus space-engine (Uranus, Neptun, Eris) bleiben draußen; Körper ohne Karte
  sind einfarbig und das Infofenster sagt es.
- Downloads liegen in `.cache/` (nicht im Git). `--fresh` lädt neu. Wikipedia drosselt (429): das Skript wartet.
- `src/data/hypothetical.json` (von Hand, kein Skript): vermutete Planeten (Planet 9, Planet X2) mit Originalarbeiten
  (DOI + arXiv), veröffentlichten Wertebereichen und `assumed` (was die Ansicht erfindet: Ort auf der Bahn, Lage der
  Bahn). Eigene Art `hypothetical`, eigene Farbe, eigener Schalter, Name mit „(?)". Nichts davon als Tatsache zeigen.
- Neue Quelle → `CREDITS.md`, `src/data/sources.json` (Fenster „Quellen und Tests") und Fußzeile (`credits` in
  `locales`) pflegen.
- **Prüfung gegen eine unabhängige Rechnung:** `tests/verify.test.ts` vergleicht mit Astronomy Engine (nur devDependency)
  an 16 Tagen 1950–2050 und schreibt `src/data/verification.json`, das das Fenster anzeigt (`?about=tests`).
  Gelernte Fallen: JPL-Mondzeile gibt den siderischen Monat (Anomalie läuft um die Präzession langsamer); Io, Europa,
  Hyperion haben rückläufige Apsiden (Resonanz); Zeit der Rechnung ist TT (ΔT), nicht UTC. `stars.json` steht wegen HYG unter CC BY-SA 4.0.

- `node scripts/build-constellations.mjs` → `public/data/constellations.json`: Sternbilder aus d3-celestial (BSD-3,
  Lizenztext in CREDITS.md), jeder Linienpunkt einem HYG-Stern mit Helligkeit zugeordnet (Serpens zusammengeführt → 88).

- `node scripts/build-satellites.mjs [--fresh]` → `public/data/spacecraft.json`: Satelliten um die Erde (CelesTrak
  `gp.php?CATNR=…&FORMAT=csv`, **eine Anfrage je Satellit und Update**; CelesTrak sperrt bei wiederholten Downloads (403)
  und nach 50 Fehlern die IP – bei Fehlern nicht neu fragen) und Sonden/Teleskope weit draußen (JPL Horizons, Vektoren
  2020–2035). Liste von Hand im Skript (NORAD-Nummer, erwarteter Name, Art, Wikipedia-Titel, Anzeigename).
  Bahndaten veralten in Wochen: vor einer Veröffentlichung mit `--fresh` erneuern.
- Raumfahrzeuge (`src/astro/spacecraft.ts`): Art `spacecraft`, ohne Kugel und Kepler-Bahn, Ort über `track(days)`:
  SGP4 (satellite.js, nur JS-Teil; `worker.format = 'es'` in vite.config wegen dessen WASM-Worker) → erdfest über GMST →
  unsere IAU-Erde; Sonden Catmull–Rom zwischen Horizons-Punkten. Außerhalb der Daten NaN → `system.known(b)` falsch.
  Werden nach dem Start mit `system.add` angehängt. Tests: `tests/spacecraft.test.ts`.

## Himmel vom Boden (Lichtverschmutzung)

- `src/astro/sky.ts`: Beobachter (WGS84 auf der IAU-Erde), Höhe/Azimut, Schaefer-Modell (1998; Krisciunas & Schaefer
  1991): Himmelshelligkeit aus Grundleuchten, Kunstlicht, Mond, Dämmerung/Tag; Extinktion; Grenzgröße. Kunstlicht =
  Zenit-Messwert (SQM, mag/″²) minus 22,0 mag/″², verteilt wie das natürliche Leuchten. `magnitude.ts`: Planetenhelligkeit.
- `src/view/sky.ts`: CPU rechnet 1×/s eine 96×48-Karte (Farbe + Grenzgröße im Alpha); Sternshader liest sie
  (`setSky`), Himmelsleuchten additiv, Boden zuletzt (transparent, damit er über allem liegt), Sternbildlinien hell nur
  wenn beide Sterne sichtbar. `app.enterSky/leaveSky`; `controls.free` (Ziehen = Blickrichtung, Rad = Blickfeld).
- URL: `?sky=lat,lon,höhe&sqm=19.2&natural=1&look=az,alt,fov&date=…&paused=1`. Tests: `tests/sky.test.ts`.
- **Offen:** Lichtverschmutzungs-Atlas. Falchi 2016 (CC BY-NC 4.0) nur per Antragsformular (2,9 GB); Lorenz 2025 ohne
  Lizenz; VIIRS-Rohdaten (gemeinfrei) nur mit kostenlosem Konto bei EOG/Colorado School of Mines.

## Geplant (auf der Seite sichtbar: `planned` in `src/data/sources.json`)

- Echtzeit-Wetter (Wolken, Blitze, Bewegung der Atmosphäre) über einen **eigenen Server** – erst später: kein bezahlter
  Server derzeit, und Besucher sollen die Server der Anbieter nicht direkt belasten. Nicht vorher im Browser nachbauen.
- Alles auf der Seite muss auf Deutsch **und** Englisch gehen.

## Architektur

- `src/astro/`: reine Rechnung in f64, ohne Three.js (testbar). `orbit.ts` Kepler, Bezugsebenen; `system.ts` Positionen
  (heliozentrisch, Ekliptik J2000, km) und Ausrichtung (IAU-Pol + Nullmeridian, gebundene Monde zeigen zum Planeten);
  Planeten aus Baryzentrums-Tabellen werden um die Monde korrigiert (Erde–Mond, Pluto–Charon). `exo.ts` Exoplaneten.
- `src/view/`: Three.js. **Floating Origin**: das Ziel liegt immer bei (0,0,0), alles wird in f64 relativ dazu gerechnet
  und erst dann f32. Logarithmischer Tiefenpuffer, Kamera-Nahebene skaliert mit dem Abstand. Bahnlinien werden jedes
  Bild neu gebaut, beginnend genau am Körper (dicht am Körper, nach hinten ausblendend).
- Achsen: Ekliptik (x Frühlingspunkt, z Norden) → three (x, z, −y). Kugel-UV: Kartenmitte = Länge 0 auf lokal +x.
- Milchstraße: Karte in galaktischen Koordinaten, **Süden oben** (an den Magellanschen Wolken geprüft).
- Saturnringe unbeleuchtet (Eis streut stark; matt beleuchtet wären sie Ende 2026 fast schwarz, weil die Sonne nach der
  Kantenstellung 2025 flach auf die Ringe scheint).
- Texte `locales/{de,en}.json` (gleiche Schlüssel, Test). Planetennamen deutsch aus dem deutschen Artikel (Erde, Merkur,
  Kallisto), nur wenn er wirklich den Körper meint.

## Git

- Repository seit 12.12.2026, Branch `main`. Autor lokal `felsspat` mit GitHub-noreply-Adresse; **nie den echten
  Namen oder die Gmail-Adresse** in Commits oder Dateien.
- Noch kein Remote. Geplant: GitHub `felsspat/solar-system` mit GitHub Pages (`.github/workflows/pages.yml` testet,
  baut und veröffentlicht `dist/`; Texturen werden mit ausgeliefert, ~80 MB). Vor dem ersten Push fragen.
