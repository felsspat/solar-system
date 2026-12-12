// Camera around the focus point (which is always the render origin): drag turns, wheel and pinch zoom by factors,
// so one gesture works from a metre to thousands of light years.
import { PerspectiveCamera, Vector3 } from 'three';
import type { V3 } from '../astro/math';

const toward = (yaw: number, pitch: number): V3 => [Math.cos(pitch) * Math.cos(yaw), Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch)];
/** Yaw and pitch of a direction in space. */
export const anglesOf = (v: V3): [number, number] => [Math.atan2(v[1], v[0]), Math.asin(Math.max(-1, Math.min(1, v[2] / Math.hypot(...v))))];

export class OrbitCamera {
  /** Angle around the ecliptic north pole and height above the ecliptic, radians. */
  yaw = -Math.PI / 2;
  pitch = 0.35;
  distance = 1e9;
  minDistance = 1;
  maxDistance = 1e18;
  private goalDistance = this.distance;
  private goalYaw = this.yaw;
  private goalPitch = this.pitch;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  /** Radians per dragged pixel. */
  turnRate = 0.005;
  /** Factor for turning sideways; the sky view, seen from inside, turns the other way and faster high up. */
  sideways = 1;
  /** Free: only smooths the values; the sky view places the camera itself. */
  free = false;
  /** Pixels moved since the pointer went down (tells a click from a drag). */
  dragged = 0;

  constructor(private camera: PerspectiveCamera, el: HTMLElement) {
    el.addEventListener('pointerdown', e => {
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      // A second finger is never a click, however little it moves.
      this.dragged = this.pointers.size > 1 ? Infinity : 0;
      this.pinch = 0;
    });
    el.addEventListener('pointermove', e => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      this.dragged += Math.abs(dx) + Math.abs(dy);
      if (this.pointers.size === 1) {
        this.goalYaw -= dx * this.turnRate * this.sideways;
        this.goalPitch = Math.max(-1.55, Math.min(1.55, this.goalPitch + dy * this.turnRate));
      } else if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pinch > 0) this.zoomBy(this.pinch / d);
        this.pinch = d;
      }
    });
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      this.pinch = 0;
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', e => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 500 : 1;
      this.zoomBy(Math.exp(e.deltaY * unit * 0.0015));
    }, { passive: false });
  }

  /** Turns by angles (the keyboard). */
  turnBy(yaw: number, pitch: number) {
    // From the ground one turns the head by a share of what is in view.
    const k = this.free ? Math.min(1, this.distance / 60) : 1, [y, p] = this.goalAngles;
    this.turnTo(y + (this.free ? -1 : 1) * yaw * k, p + pitch * k);
  }

  zoomBy(f: number) {
    this.goalDistance = Math.max(this.minDistance, Math.min(this.maxDistance, this.goalDistance * f));
  }

  /** Jumps (no easing) to a distance, e.g. during a flight. */
  setDistance(d: number) {
    this.distance = this.goalDistance = Math.max(this.minDistance, Math.min(this.maxDistance, d));
  }

  setAngles(yaw: number, pitch: number) {
    this.yaw = this.goalYaw = yaw;
    this.pitch = this.goalPitch = Math.max(-1.55, Math.min(1.55, pitch));
  }

  /** Turns smoothly towards a direction (the shorter way round). */
  turnTo(yaw: number, pitch: number) {
    this.goalYaw = this.yaw + ((((yaw - this.yaw) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
    this.goalPitch = Math.max(-1.55, Math.min(1.55, pitch));
  }

  /** Directions from the point looked at to the camera, in space (ecliptic): now, and where it is turning to. */
  get direction(): V3 {
    return toward(this.yaw, this.pitch);
  }
  get goalAngles(): [number, number] {
    return [this.goalYaw, this.goalPitch];
  }
  get goalDirection(): V3 {
    return toward(this.goalYaw, this.goalPitch);
  }

  /** Turns both along, e.g. with the planet under a rover. */
  carry(turn: (v: V3) => V3) {
    const now = turn(this.direction), goal = turn(this.goalDirection);
    this.setAngles(...anglesOf(now));
    this.turnTo(...anglesOf(goal));
  }

  get targetDistance() {
    return this.goalDistance;
  }

  update(dt: number) {
    const k = 1 - Math.exp(-dt * 12);
    this.goalDistance = Math.max(this.minDistance, Math.min(this.maxDistance, this.goalDistance));
    this.distance = Math.exp(Math.log(this.distance) + (Math.log(this.goalDistance) - Math.log(this.distance)) * k);
    this.yaw += (this.goalYaw - this.yaw) * k;
    this.pitch += (this.goalPitch - this.pitch) * k;
    if (this.free) return;
    const cp = Math.cos(this.pitch);
    // three coordinates: y is ecliptic north.
    this.camera.position.set(cp * Math.cos(this.yaw), Math.sin(this.pitch), -cp * Math.sin(this.yaw)).multiplyScalar(this.distance);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(new Vector3(0, 0, 0));
    // Near plane scales with the distance: the log depth buffer copes with the rest.
    this.camera.near = Math.max(1e-6, this.distance * 1e-4);
    this.camera.far = 1e21;
    this.camera.updateProjectionMatrix();
  }
}
