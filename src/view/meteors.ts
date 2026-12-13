// Meteors drawn over the sky, and the stream of dust around the Sun they come from.
import { BufferAttribute, BufferGeometry, Points, PointsMaterial } from 'three';
import { conicPosition } from '../astro/conic';
import { AU_KM, type V3, add, scale } from '../astro/math';
import { type Meteor, type Shower, type ShowerNow, makeMeteor, streamOrbit, thickness, within } from '../astro/meteors';

/** How many times more meteors than real ones, when so wanted: else one would wait a minute for each. */
export const MANY = 60;
/** Never more than this in a second, however fast the time runs. */
const MOST = 2.5, AFTERGLOW = 0.35;

export class MeteorShow {
  private alive: { m: Meteor; age: number }[] = [];

  /** dt: real seconds; speed: how fast the clock runs (0: it rests). */
  update(dt: number, speed: number, many: boolean, showers: ShowerNow[], limitAt: (alt: number, az: number) => number) {
    if (speed === 0) return;
    for (const x of this.alive) x.age += dt;
    this.alive = this.alive.filter(x => x.age < x.m.seconds + AFTERGLOW);
    const each = showers.map(s => (s.rate / 3600) * Math.max(1, Math.abs(speed)) * (many ? MANY : 1)), all = each.reduce((a, b) => a + b, 0);
    const less = all > MOST ? MOST / all : 1;
    showers.forEach((s, k) => {
      if (Math.random() >= each[k] * less * dt) return;
      const m = makeMeteor(s.shower, s, limitAt, Math.random);
      if (m) this.alive.push({ m, age: 0 });
    });
  }

  clear() {
    this.alive = [];
  }

  /** project: km from the eye (east, north, up) → place on the screen. */
  draw(g: CanvasRenderingContext2D, project: (p: V3) => { x: number; y: number } | null) {
    g.save();
    g.lineCap = 'round';
    g.globalCompositeOperation = 'lighter';
    for (const { m, age } of this.alive) {
      const f = Math.min(1, age / m.seconds), back = Math.max(0, f - 0.85);
      const at = (k: number) => project(add(scale(m.from, 1 - k), scale(m.to, k)));
      const head = at(f), tail = at(back);
      if (!head || !tail) continue;
      const fade = age > m.seconds ? 1 - (age - m.seconds) / AFTERGLOW : Math.min(1, 0.4 + f);
      const strong = Math.min(1, 0.65 + m.margin * 0.12) * fade, wide = Math.min(6, 1.8 + m.margin * 0.5);
      const line = g.createLinearGradient(tail.x, tail.y, head.x, head.y);
      line.addColorStop(0, 'rgba(120,200,170,0)');
      line.addColorStop(0.7, `rgba(190,235,220,${strong * 0.7})`);
      line.addColorStop(1, `rgba(255,255,255,${strong})`);
      g.strokeStyle = line;
      g.lineWidth = wide;
      g.beginPath();
      g.moveTo(tail.x, tail.y);
      g.lineTo(head.x, head.y);
      g.stroke();
      if (m.margin < 2 || age > m.seconds) continue;
      // A bright one glows around its head.
      const r = 4 + 3 * m.margin, glow = g.createRadialGradient(head.x, head.y, 0, head.x, head.y, r);
      glow.addColorStop(0, `rgba(230,255,245,${strong * 0.7})`);
      glow.addColorStop(1, 'rgba(160,220,255,0)');
      g.fillStyle = glow;
      g.fillRect(head.x - r, head.y - r, 2 * r, 2 * r);
    }
    g.restore();
  }
}

const COUNT = 7000, FAR = 4.5 * AU_KM;

/** The dust on its orbit, as points: orbit and thickness computed from measured values, the single grains made up. */
export class StreamView {
  readonly points: Points<BufferGeometry, PointsMaterial>;
  readonly conic;
  private offsets: V3[] = [];
  private phase: number[] = [];
  private reach: number;
  private places = new Float32Array(3 * COUNT);
  private done = NaN;

  constructor(readonly shower: Shower, earthAt: (days: number) => V3, days: number) {
    this.conic = streamOrbit(shower, earthAt, days).conic;
    this.reach = within(this.conic, shower.years, FAR);
    const wide = thickness(shower) / 2.5;
    const normal = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
    for (let k = 0; k < COUNT; k++) {
      this.offsets.push([normal() * wide, normal() * wide, normal() * wide]);
      this.phase.push((2 * Math.random() - 1) * this.reach);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(this.places, 3));
    this.points = new Points(geo, new PointsMaterial({ color: 0xffc98a, size: 1.6, sizeAttenuation: false, transparent: true, depthWrite: false }));
    this.points.frustumCulled = false;
  }

  /** pxPerKm: size on the screen, so that a small picture does not turn into a solid band. */
  update(days: number, origin: V3, ratio: number, pxPerKm: number) {
    this.points.material.size = 1.6 * ratio;
    const room = 8 * AU_KM * thickness(this.shower) * pxPerKm ** 2;
    this.points.material.opacity = Math.min(0.6, Math.max(0.1, (0.5 * room) / (COUNT * 1.6 ** 2)));
    // Relative to the Sun: to a hundred kilometres, plenty for dust. Half an hour is less than a pixel.
    this.points.position.set(-origin[0], -origin[2], origin[1]);
    if (Math.abs(days - this.done) < 0.02) return;
    this.done = days;
    const round = 2 * this.reach;
    this.phase.forEach((p, k) => {
      const t = ((((p + days + this.reach) % round) + round) % round) - this.reach;
      const at = add(conicPosition(this.conic, this.conic.tp + t), this.offsets[k]);
      this.places.set([at[0], at[2], -at[1]], 3 * k);
    });
    this.points.geometry.attributes.position.needsUpdate = true;
  }

  free() {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
