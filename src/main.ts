import { type RoversFile, apolloBodies, roverBodies } from './astro/rovers';
import apollo from './data/apollo.json';
import sites from './data/mars-sites.json';
import moonSites from './data/moon-sites.json';
import type { Site } from './view/sites';
import { type SpacecraftFile, spacecraftBodies } from './astro/spacecraft';
import { type Body, SolarSystem } from './astro/system';
import bodies from './data/bodies.json';
import hypothetical from './data/hypothetical.json';
import type { BodiesFile, BodyData, StarsFile } from './data/types';
import { unpackCraft, unpackStars } from './data/pack';
import { catchAll, checkWebGl, loadJson } from './errors';
import { type CometsFile, cometBodies } from './astro/comets';
import { Belt, type BeltFile } from './astro/belt';
import { lagrangeBodies } from './astro/lagrange';
import { lang, setLang } from './i18n';
import { type MissionFile, type MissionHead, missionBodies } from './astro/missions';
import missions from './data/missions.json';
import { Aurora, type AuroraFile } from './astro/aurora';
import { Lightning, type LightningFile } from './astro/lightning';
import { Wind, type WindFile } from './astro/wind';
import { installable } from './install';
import { parseHash, Ui } from './ui';
import { SunActivity, type SunFile } from './astro/sun';
import { sub } from './astro/math';
import { altAz, observer } from './astro/sky';
import { daysFromDate } from './astro/time';
import { App, type Settings } from './view/app';
import { loadSkyState } from './skypanel';
import type { Constellation } from './view/sky';

/**
 * Optional view settings in the query string, for shared links and screenshots:
 * ?date=2026-12-12T12:00&dist=40000&yaw=30&pitch=20&paused=1&orbits=0 (dist in km, angles in degrees).
 */
function applyQuery(app: App) {
  const q = new URLSearchParams(location.search);
  const num = (k: string) => (q.has(k) && Number.isFinite(+q.get(k)!) ? +q.get(k)! : null);
  const date = q.get('date');
  if (date && Number.isFinite(Date.parse(date + 'Z'))) app.days = daysFromDate(Date.parse(date + 'Z'));
  if (num('dist') != null) app.controls.setDistance(num('dist')!);
  if (num('yaw') != null) app.controls.setAngles(num('yaw')! * Math.PI / 180, app.controls.pitch);
  if (num('pitch') != null) app.controls.setAngles(app.controls.yaw, num('pitch')! * Math.PI / 180);
  if (q.get('paused') === '1') app.paused = true;
  for (const k of Object.keys(app.settings) as (keyof Settings)[]) if (q.has(k)) app.settings[k] = q.get(k) !== '0';
}

setLang(lang);
catchAll();
if (checkWebGl()) main();

function main() {
  const plain = !location.search && !location.hash;
  // Real bodies plus the proposed planets (shown apart, with their papers).
  // Lagrange points last: their place comes from the planets' orbits, computed before them.
  const system = new SolarSystem([...(bodies as BodiesFile).bodies, ...(hypothetical.bodies as BodyData[]),
    ...lagrangeBodies((bodies as BodiesFile).bodies)]);
  const app = new App(system, document.getElementById('view')!, document.getElementById('labels') as HTMLCanvasElement);
  let cometsIn: (ok: boolean) => void;
  const cometsHere = new Promise<boolean>(r => { cometsIn = r; });
  system.add(missionBodies(missions as MissionHead[], async f => {
    if (f === 'rosetta' && !await cometsHere) return null; // its place is counted from the comet
    return loadJson<MissionFile>(`${import.meta.env.BASE_URL}data/missions/${f}.json`, 'mission');
  }));
  system.add(apolloBodies(apollo.sites));
  app.setSites('moon', moonSites as Site[]);
  const ui = new Ui(app);

  const fromHash = parseHash(app);
  const mission = fromHash?.type === 'body' ? fromHash.body.craft?.mission : undefined;
  if (fromHash && !mission) app.setFocus(fromHash, true);
  applyQuery(app);
  if (mission) void mission.load().then(ok => {
    if (!ok) return;
    app.setFocus(fromHash!, true);
    applyQuery(app);
    const { body } = fromHash as { body: Body };
    if (new URLSearchParams(location.search).has('model')) void app.showModel(body, () => {}, true).then(() => { applyQuery(app); ui.showInfo(); });
  });
  ui.renderAll();
  // The sky from a place: ?sky=lat,lon[,height]&sqm=19.5&natural=1&look=az,alt,fov
  const skyQuery = new URLSearchParams(location.search);
  loadJson<{ constellations: Constellation[] }>(`${import.meta.env.BASE_URL}data/constellations.json`, 'constellations')
    .then(d => {
      if (!d) return;
      app.setConstellations(d.constellations);
      const q = skyQuery.get('sky');
      if (!q) return;
      const [lat, lon, height] = q.split(',').map(Number);
      const state = loadSkyState();
      if (Number.isFinite(lat) && Number.isFinite(lon)) state.place = { lat, lon, height: Number.isFinite(height) ? height : 0 };
      if (skyQuery.has('sqm')) state.sqm = +skyQuery.get('sqm')!;
      state.natural = skyQuery.get('natural') === '1';
      const look = skyQuery.get('look') ?? '180,30,70';
      let [az, alt, fov] = look.split(',').map(Number);
      if (look === 'sun') {
        // Wherever it is then, near enough to see an eclipse.
        system.update(app.days);
        const o = observer(system, state.place);
        ({ az, alt } = altAz(o, sub([0, 0, 0], o.pos)));
        fov = 3;
      }
      ui.sky.open(state, { az, alt, fov });
      // &find=jupiter: an arrow leads there. Stars, constellations and the ISS are loaded a little later: tried for ten seconds.
      const find = skyQuery.get('find');
      let tries = 0;
      const lead = () => { if (find && app.sky && !app.guideTo && !ui.way.start(find, false) && ++tries < 20) setTimeout(lead, 500); };
      lead();
    });
  // ?you=mars: you on other worlds.
  const you = new URLSearchParams(location.search).get('you');
  if (you) ui.you.open(you);
  const about = new URLSearchParams(location.search).get('about');
  if (about) ui.about.open(about === '1' ? undefined : about);
  app.start();
  // ?events=1 opens the list, ?event=<key> goes to one of them (once its body is loaded).
  let event = new URLSearchParams(location.search).get('event');
  const openEvent = () => {
    // &from=space: an eclipse from outside instead of from the ground.
    if (event && ui.events.goTo(event, new URLSearchParams(location.search).get('from') === 'space')) event = null;
    ui.events.refresh();
    ui.tonight.refresh();
  };
  if (new URLSearchParams(location.search).has('events')) ui.events.open();
  // ?tonight=1: what is to be seen tonight; with a date instead of 1: in that night.
  const tonight = new URLSearchParams(location.search).get('tonight');
  if (tonight) ui.tonight.open(/^\d{4}-/.test(tonight) ? daysFromDate(Date.parse(/T.*(Z|[+-]\d\d:\d\d)$/.test(tonight) ? tonight : `${tonight.slice(0, 10)}T${tonight.slice(11) || '12:00'}Z`)) : null);
  if (event && /^(shower|conjunction|opposition|elongation|solar|lunar)/.test(event)) setTimeout(openEvent);

  // ?tour=<id>&stop=<n>: starts a guided tour.
  const tour = new URLSearchParams(location.search).get('tour');
  if (tour) ui.tours.start(tour, Number(new URLSearchParams(location.search).get('stop') ?? 1), true);
  // &quiz=1: its questions at once.
  if (tour && new URLSearchParams(location.search).get('quiz') === '1') ui.tours.ask();

  // Stars and exoplanets (2–3 MB) come after the first picture.
  loadJson<StarsFile>(`${import.meta.env.BASE_URL}data/stars.json`, 'stars')
    .then(packed => {
      if (!packed) return;
      const data = unpackStars(packed as never) as unknown as StarsFile;
      app.setStars(data.stars);
      ui.renderTree();
      if (!fromHash) {
        // Only stars and exoplanets needed this file; other late targets focus themselves when they load.
        const t = parseHash(app);
        if (t && t.type !== 'body') {
          app.setFocus(t, true);
          applyQuery(app);
        }
      }
    });

  // Satellites and probes (built once by scripts/build-satellites.mjs; the page asks no one else).
  loadJson<SpacecraftFile>(`${import.meta.env.BASE_URL}data/spacecraft.json`, 'spacecraft')
    .then(packed => {
      if (!packed) return;
      const data = unpackCraft(packed as never) as unknown as SpacecraftFile;
      system.add(spacecraftBodies(data));
      openEvent();
      app.spacecraftFetched = data.fetched;
      ui.renderTree();
      const t = parseHash(app);
      if (t && t.type === 'body' && t.body.kind === 'spacecraft') {
        app.setFocus(t, true);
        applyQuery(app); // dist/yaw/pitch from the address still count for a target that came later
        // ?model=1: straight to its 3D model.
        if (new URLSearchParams(location.search).has('model')) void app.showModel(t.body, () => {}, true).then(() => { applyQuery(app); ui.showInfo(); });
      }
    });

  // Comets and interstellar visitors (scripts/build-comets.mjs).
  loadJson<CometsFile>(`${import.meta.env.BASE_URL}data/comets.json`, 'comets')
    .then(data => {
      if (!data) return cometsIn(false);
      system.add(cometBodies(data));
      app.addComets();
      cometsIn(true);
      openEvent();
      ui.renderTree();
      const t = parseHash(app);
      if (t && t.type === 'body' && t.body.comet) {
        app.setFocus(t, true);
        applyQuery(app);
      }
    });

  // The cloud of asteroids (scripts/build-belt.mjs).
  loadJson<BeltFile>(`${import.meta.env.BASE_URL}data/belt.json`, 'belt')
    .then(data => {
      if (data) app.setBelt(new Belt(data, system.get('jupiter')!.orbit!));
    });

  // The real clouds (scripts/build-clouds.mjs, made anew with the site every few hours). Without them, e.g. while developing,
  // the general cloud map stays, and the info panel says which one it is: no message needed.
  // Asked again every hour, for pages left open.
  const loadClouds = () => fetch(`${import.meta.env.BASE_URL}data/clouds.json`, { cache: 'no-cache' })
    .then(r => r.json())
    .then((c: { time: string; frames?: string[] }) => {
      const data = `${import.meta.env.BASE_URL}data/`, days = (s: string) => daysFromDate(Date.parse(s));
      app.setClouds(`${data}clouds.jpg?${encodeURIComponent(c.time)}`, days(c.time));
      // 2026-12-12T15:00:00.000Z → clouds/2026-12-12-15.jpg; loaded only when someone wants to see them move.
      const known = app.cloudHours.length > 1;
      if (!app.cloudsPlaying) app.cloudHours = (c.frames ?? []).map(s => ({ url: `${data}clouds/${s.slice(0, 13).replace('T', '-')}.jpg`, time: days(s) }));
      if (!known && new URLSearchParams(location.search).has('clouds')) void app.playClouds(() => {}).then(() => ui.showInfo());
      if (!known && app.cloudHours.length > 1 && app.focus.type === 'body' && app.focus.body.id === 'earth') ui.showInfo();
    })
    .catch(() => {
      console.info('no current clouds');
      app.noClouds();
    });
  void loadClouds();
  setInterval(loadClouds, 3600e3);

  // Spots and flares of the Sun (scripts/build-sun.mjs), as new as the clouds and as dispensable.
  const loadSun = () => fetch(`${import.meta.env.BASE_URL}data/sun.json`, { cache: 'no-cache' })
    .then(r => r.json())
    .then((file: SunFile) => {
      if (app.flarePlaying) return;
      const first = !app.sun, start = new URLSearchParams(location.search).get('flare');
      app.setSun(new SunActivity(file));
      if (first && start != null && app.sun!.best) app.playFlare(app.sun!.best, Math.min(1, Math.max(0, +start || 0)), true);
      else if (first && app.focus.type === 'body' && app.focus.body.id === 'sun') ui.showInfo();
    })
    .catch(() => console.info('no reports about the Sun'));
  void loadSun();
  setInterval(loadSun, 3600e3);

  // The polar lights (scripts/build-aurora.mjs).
  const loadAurora = () => fetch(`${import.meta.env.BASE_URL}data/aurora.json`, { cache: 'no-cache' })
    .then(r => r.json())
    .then((file: AuroraFile) => {
      const first = !app.aurora;
      app.setAurora(new Aurora(file));
      if (!first) return;
      if (new URLSearchParams(location.search).has('aurora')) app.showAurora();
      if (app.focus.type === 'body' && app.focus.body.id === 'earth') ui.showInfo();
    })
    .catch(() => console.info('no polar lights'));
  void loadAurora();
  setInterval(loadAurora, 3600e3);

  // Lightning (scripts/build-lightning.mjs, about 1 MB): only when the Earth comes into view.
  const loadLightning = () => fetch(`${import.meta.env.BASE_URL}data/lightning.json`, { cache: 'no-cache' })
    .then(r => r.json())
    .then((file: LightningFile) => {
      const first = !app.lightning, data = new Lightning(file);
      if (data.to === app.lightning?.to) return;
      app.setLightning(data);
      if (!first) return;
      if (new URLSearchParams(location.search).has('lightning')) app.showLightning(true);
      if (app.focus.type === 'body' && app.focus.body.id === 'earth') ui.showInfo();
    })
    .catch(() => console.info('no lightning'));
  const nearEarth = () => {
    setInterval(loadLightning, 3600e3);
    return loadLightning();
  };
  if (new URLSearchParams(location.search).has('lightning')) void nearEarth();
  else app.onEarthNear = nearEarth;

  // The wind (scripts/build-wind.mjs, about 0.4 MB): only when it is switched on and the Earth is near.
  const loadWind = () => fetch(`${import.meta.env.BASE_URL}data/wind.json`, { cache: 'no-cache' })
    .then(r => r.json())
    .then((file: WindFile) => {
      const first = !app.wind, data = new Wind(file);
      if (data.time === app.wind?.time) return;
      app.setWind(data);
      if (first && app.focus.type === 'body' && app.focus.body.id === 'earth') ui.showInfo();
    })
    .catch(() => {
      console.info('no wind');
      ui.noWind();
    });
  app.onWindWanted = () => {
    setInterval(loadWind, 3600e3);
    return loadWind();
  };

  // ?compare=earth,jupiter: two bodies side by side. Someone who comes without any address is welcomed.
  const pair = new URLSearchParams(location.search).get('compare');
  if (pair) ui.compare.open(...(pair.split(',').slice(0, 2) as [string, string]));
  ui.welcome.first(plain);
  void installable(document.getElementById('side')!);

  // Rovers on Mars (scripts/build-rovers.mjs) with their driven paths.
  loadJson<RoversFile>(`${import.meta.env.BASE_URL}data/rovers.json`, 'rovers')
    .then(data => {
      if (!data) return;
      system.add(roverBodies(data));
      app.setRoverTracks(data.rovers);
      app.setSites('mars', sites as Site[]);
      ui.renderTree();
      const t = parseHash(app);
      if (t && t.type === 'body' && t.body.parent === 'mars' && t.body.kind === 'spacecraft') {
        app.setFocus(t, true);
        applyQuery(app);
      }
    });

  window.addEventListener('hashchange', () => {
    const t = parseHash(app);
    if (t) app.setFocus(t);
  });

  if (import.meta.env.DEV) (window as unknown as { app: App }).app = app;
}
