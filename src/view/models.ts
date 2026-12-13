// 3D models of spacecraft (scripts/build-models.py), in true size; loaded when someone wants to see one, kept afterwards.
import { Color, Group, Mesh, type MeshStandardMaterial, type Object3D, Vector3 } from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { type Attitude, facing, flying, pointing, sunlight, wingAngles } from '../astro/attitude';
import { type V3, add, cross, dot, length, normalize, scale, sub } from '../astro/math';
import type { Body, SolarSystem } from '../astro/system';
import { daysFromDate } from '../astro/time';
import { flybyNow } from '../targets';
import { relative } from './convert';

export interface CraftModel {
  file: 'iss' | 'tiangong' | 'hubble' | 'webb' | 'voyager' | 'cassini' | 'juno' | 'orion' | 'rosetta' | 'osiris-rex';
  /** Largest size, metres. */
  metres: number;
  /** Download, MB. */
  mb: number;
}
export const CRAFT_MODELS: Record<string, CraftModel> = {
  'sat-25544': { file: 'iss', metres: 109, mb: 6.5 },
  'sat-48274': { file: 'tiangong', metres: 56, mb: 0.1 },
  'sat-20580': { file: 'hubble', metres: 13.3, mb: 0.3 },
  'sc-170': { file: 'webb', metres: 21, mb: 1 },
  'sc-31': { file: 'voyager', metres: 16, mb: 0.2 },
  'sc-32': { file: 'voyager', metres: 16, mb: 0.2 },
  'sc-82': { file: 'cassini', metres: 18, mb: 0.3 },
  'sc-61': { file: 'juno', metres: 22, mb: 0.8 },
  'sc-226': { file: 'rosetta', metres: 32, mb: 0.4 },
  'sc-64': { file: 'osiris-rex', metres: 6.2, mb: 0.9 },
  'sc-1024': { file: 'orion', metres: 19, mb: 0.1 },
};
/** Loads a model (public/models/<file>.glb). */
export async function loadModel(file: string, progress?: (bytes: number) => void): Promise<Group> {
  const draco = new DRACOLoader().setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
  try {
    return (await new GLTFLoader().setDRACOLoader(draco).loadAsync(`${import.meta.env.BASE_URL}models/${file}.glb`, e => progress?.(e.loaded))).scene;
  } finally {
    draco.dispose();
  }
}
/** A good distance to look from, km. */
export const modelDistance = (m: CraftModel) => (m.metres * 1.5) / 1000;
/** Light of the model's own colour on the side away from the Sun: else half of it would be plain black. */
const FILL = 0.07, FILL_SHADOW = 0.2;

export class ModelView {
  readonly group = new Group();
  loaded = false;
  private loading: Promise<boolean> | null = null;
  /** Not asked for again by itself after an error (only by the button). */
  failed = false;
  private wings: { node: Object3D; truss: boolean; cells: 'pY' | 'mY' | 'pZ' }[] = [];
  private materials: { m: MeshStandardMaterial; color: Color }[] = [];
  private lit = -1;
  /** Parts there only until a day (Huygens on Cassini, Philae on Rosetta, the capsule of OSIRIS-REx). */
  private leaving: { node: Object3D; until: number }[] = [];
  private spin = 0;
  private days = NaN;

  constructor(readonly body: Body, readonly model: CraftModel) {
    this.group.visible = false;
    this.group.scale.setScalar(0.001);
    this.group.matrixAutoUpdate = false;
  }

  /** false when it could not be loaded (it can be tried again). */
  load(progress?: (share: number) => void): Promise<boolean> {
    return this.loading ??= this.fetch(progress);
  }
  private async fetch(progress?: (share: number) => void): Promise<boolean> {
    this.failed = false;
    try {
      const scene = await loadModel(this.model.file, bytes => progress?.(Math.min(1, bytes / (this.model.mb * 1e6))));
      const seen = new Set<MeshStandardMaterial>();
      scene.traverse(o => {
        if (o.name.startsWith('alpha_')) this.wings.push({ node: o, truss: true, cells: 'pZ' });
        if (o.name.startsWith('beta_')) this.wings.push({ node: o, truss: false, cells: o.name.split('_')[1] as 'pY' });
        if (o.name.startsWith('until_')) this.leaving.push({ node: o, until: daysFromDate(Date.parse(`${o.name.slice(6, 16)}T${o.name.slice(17, 19) || '02'}:${o.name.slice(19, 21) || '00'}Z`)) });
        if (!(o instanceof Mesh)) return;
        for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as MeshStandardMaterial[]) seen.add(m);
      });
      for (const m of seen) {
        m.emissiveMap = m.map;
        this.materials.push({ m, color: m.color.clone() });
      }
      this.group.add(scene);
      this.loaded = true;
      return true;
    } catch (e) {
      console.warn('model', this.model.file, e);
      this.failed = true;
      this.loading = null;
      return false;
    }
  }

  /** The way it lies, its wings and the light on it. visible: near enough to be seen. */
  update(system: SolarSystem, origin: V3, visible: boolean) {
    this.group.visible = visible && this.loaded;
    if (!this.group.visible) return;
    const att = attitude(this.body, this.model, system);
    const pos = system.pos[this.body.index], at = relative(pos, origin);
    const cols = att.map(v => new Vector3(v[0], v[2], -v[1]));
    const m = this.group.matrix.makeBasis(cols[0], cols[1], cols[2]);
    m.scale(new Vector3(0.001, 0.001, 0.001)).setPosition(at);
    this.group.matrixWorldNeedsUpdate = true;
    const toSun = normalize(scale(pos, -1));
    const sun: V3 = [dot(toSun, att[0]), dot(toSun, att[1]), dot(toSun, att[2])];
    for (const l of this.leaving) l.node.visible = system.days < l.until;
    if (this.model.file === 'juno') {
      // Twice a minute; in a time-lapse it would only flicker.
      const s = (system.days - this.days) * 86400;
      if (Math.abs(s) < 5) this.spin = (this.spin + (s * 2 * Math.PI) / 30) % (2 * Math.PI);
      this.group.children[0].rotation.y = this.spin;
      this.days = system.days;
    }
    for (const w of this.wings) {
      const a = wingAngles(sun, w.cells);
      if (w.truss) w.node.rotation.z = a.truss;
      else w.node.rotation.x = a.length;
    }
    const parent = this.body.parentBody;
    const lit = parent?.id === 'earth' ? sunlight(system.rel[this.body.index], scale(system.pos[parent.index], -1)) : 1;
    if (lit !== this.lit) {
      for (const x of this.materials) {
        x.m.color.copy(x.color).multiplyScalar(lit);
        x.m.emissive.copy(x.color).multiplyScalar(FILL_SHADOW + (FILL - FILL_SHADOW) * lit);
      }
    }
    this.lit = lit;
  }
}

/** Which way a model lies now. */
export function attitude(b: Body, model: CraftModel, system: SolarSystem): Attitude {
  const pos = system.pos[b.index], earth = system.pos[system.get('earth')!.index];
  if (model.file === 'rosetta' || model.file === 'osiris-rex') {
    const fly = flybyNow(b, system.days);
    return facing(fly?.orbit ? sub(pos, system.pos[system.get(fly.body!)!.index]) : scale(pos, -1), scale(pos, -1));
  }
  if (model.file !== 'iss' && model.file !== 'tiangong') return pointing(model.file, scale(pos, -1), sub(earth, pos));
  const rel = system.rel[b.index], before = b.craft!.revolution!(system.days, system);
  // The way it came from a moment ago (10 s), in axes that do not turn with the Earth.
  const dt = 10 / 86400;
  const was = before && before.path.at(system.days - dt);
  const q: V3 = was ? add(add(scale(before.axes[0], was[0]), scale(before.axes[1], was[1])), scale(before.axes[2], was[2])) : cross([0, 0, 1], rel);
  return flying(rel, was ? sub(rel, q) : q);
}

/** From where to look: the sunlit side, a little from above (stations: from outside, with the Earth below). */
export function bestSide(b: Body, model: CraftModel, system: SolarSystem): V3 {
  const att = attitude(b, model, system), sun = normalize(scale(system.pos[b.index], -1));
  if (model.file === 'iss' || model.file === 'tiangong') return normalize(add(add(scale(att[1], 0.75), scale(att[0], 0.7)), scale(sun, 0.6)));
  // Webb: the mirror's side, half from the Sun's side; Rosetta: not along its wings; the others: obliquely.
  const best = model.file === 'rosetta' || model.file === 'osiris-rex' ? normalize(add(add(scale(att[0], 0.5), scale(att[2], 0.35)), sun)) : normalize(add(add(scale(att[2], model.file === 'webb' ? 0.9 : 0.7), scale(att[0], 0.5)), scale(sun, model.file === 'webb' ? -0.25 : 0.6)));
  // A mission close to its planet, on the day side: the planet's edge runs behind it.
  const fly = b.craft?.mission && flybyNow(b, system.days), planet = fly && system.get(fly.body!);
  if (planet) {
    const rel = sub(system.pos[b.index], system.pos[planet.index]), out = normalize(rel), far = length(rel);
    if (far < (planet.comet || planet.shape ? 40 : 12) * planet.radius! && dot(out, sun) > -0.2) {
      const edge = Math.asin(Math.min(1, planet.radius! / far)), aside = normalize(sub(best, scale(out, dot(best, out))));
      return add(scale(out, Math.cos(edge)), scale(aside, Math.sin(edge)));
    }
  }
  return best;
}
