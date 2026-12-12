// The phone held up to the sky: compass and motion sensors of the browser → where it points. Nothing leaves the phone.
import { type Look, blend, declination, lookOf, turned } from './astro/compass';
import type { Place } from './astro/sky';

type OrientationEvent = DeviceOrientationEvent & { webkitCompassHeading?: number; webkitCompassAccuracy?: number };

/** Phones and tablets: a notebook with a touch screen has no compass worth the name, but says so only when asked. */
export const mayHaveCompass = () => 'DeviceOrientationEvent' in window && window.matchMedia('(pointer: coarse)').matches;

export class Compass {
  /** Where the phone points, from true north; null while nothing (or no north) is known. */
  look: Look | null = null;
  /** iPhone: the angles count from any direction; to the compass heading it is this much (degrees). */
  private north: number | null = null;
  private last = 0;
  private lock: { release(): Promise<void> } | null = null;
  private on = false;

  constructor(private place: () => Place, private year: () => number) {}

  /** Must be called from a tap: the iPhone asks for permission. Resolves when the first direction is known. */
  async start(): Promise<'ok' | 'denied' | 'none'> {
    const E = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
    if (!E) return 'none';
    if (E.requestPermission) {
      const answer = await E.requestPermission().catch(() => 'denied');
      if (answer !== 'granted') return 'denied';
    }
    this.stop();
    this.on = true;
    window.addEventListener('deviceorientationabsolute', this.listen as EventListener);
    window.addEventListener('deviceorientation', this.listen as EventListener);
    document.addEventListener('visibilitychange', this.awake);
    void this.awake();
    for (let k = 0; k < 30 && this.on && !this.last; k++) await new Promise(r => setTimeout(r, 100));
    // Angles come; north perhaps later (iPhone held upright from the start).
    if (this.last) return 'ok';
    this.stop();
    return 'none';
  }

  stop() {
    this.on = false;
    window.removeEventListener('deviceorientationabsolute', this.listen as EventListener);
    window.removeEventListener('deviceorientation', this.listen as EventListener);
    document.removeEventListener('visibilitychange', this.awake);
    void this.lock?.release().catch(() => {});
    this.lock = null;
    this.look = null;
    this.north = null;
    this.last = 0;
  }

  /** The screen must not go dark while nobody touches it. */
  private awake = async () => {
    if (document.hidden || !this.on) return;
    try {
      const lock = await (navigator as unknown as { wakeLock?: { request(t: string): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen');
      if (this.on) this.lock = lock ?? null;
      else await lock?.release();
    } catch { /* not allowed (battery low): then it goes dark */ }
  };

  private listen = (e: OrientationEvent) => {
    const { alpha, beta, gamma } = e;
    if (alpha == null || beta == null || gamma == null) return;
    const now = performance.now();
    let north = 0;
    if (e.webkitCompassHeading != null) {
      // The heading is that of the phone's top, which is north of "alpha = 0" by −alpha as long as the top does not lean
      // over backwards. So it is read only while the phone is held like a map; after that the gyroscope keeps the direction.
      const good = (e.webkitCompassAccuracy ?? 0) >= 0 && Math.abs(beta) < 65;
      if (good) {
        const found = e.webkitCompassHeading + alpha;
        const off = this.north == null ? 0 : ((((found - this.north) % 360) + 540) % 360) - 180;
        this.north = this.north == null ? found : this.north + off * 0.05;
      }
      if (this.north == null) {
        this.last = now;
        return;
      }
      north = this.north;
    } else if (e.type !== 'deviceorientationabsolute' && !e.absolute) return; // counts from anywhere
    const p = this.place();
    const angle = window.screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0;
    const raw = turned(lookOf(alpha, beta, gamma, angle), north + declination(p.lat, p.lon, p.height, this.year()));
    const dt = now - this.last;
    this.look = this.look ? blend(this.look, raw, 1 - Math.exp(-Math.max(dt, 1) / 90)) : raw;
    this.last = now;
  };
}
