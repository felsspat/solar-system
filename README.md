# Solar system – true to scale

A browser app to explore the solar system with real data and real sizes and distances: the Sun, the eight planets,
every moon in JPL's tables, the big asteroids and trans-Neptunian objects, and – zoomed out – the stars around us
with every known exoplanet. Every body links to its Wikipedia article (German or English).

- Eclipses of the Sun and the Moon 1980–2050 with their shadows, from space and from your place; guided tours, each with a quiz, and a flight school for orbits and the way to the Moon.
- On a phone: hold it up to the sky, and the picture shows the stars behind it (compass and motion sensors).
- Positions for any date from JPL orbital elements (planets good to arc minutes, our Moon to 20 arc seconds, other moons to a few degrees).
- The ISS in the sky above your place, the polar lights expected now, real clouds, spots and flares of the Sun, and two bodies side by side to compare.
- Real surface maps where they exist; bodies nobody has mapped are shown plain and the panel says so.
- Stars at their real places and real brightness: fly to Proxima Centauri and the sky changes.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm test
npm run build      # static site in dist/
```

The data files are built once by the scripts in `scripts/` (see `CLAUDE.md`) and are part of the repository; the page
itself never contacts NASA servers.

Code: [MIT](LICENSE). Maps and data by others have their own licences: [CREDITS.md](CREDITS.md).
