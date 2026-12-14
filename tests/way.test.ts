import { describe, expect, it } from 'vitest';
import { lookOf } from '../src/astro/compass';
import { enu, levelLook, nextUp, wayTo } from '../src/astro/way';

const turn = (from: [number, number], to: [number, number]) => wayTo(levelLook(...from), enu(...to));
describe('The way to something in the sky', () => {
  it('points up, right, down, left', () => {
    expect(turn([20, 180], [40, 180])).toMatchObject({ off: expect.closeTo(20, 6) });
    expect(turn([20, 180], [40, 180]).turn % 360).toBeCloseTo(0, 5);
    expect(turn([0, 180], [0, 200]).turn).toBeCloseTo(90, 5); // west is right of south
    expect(turn([40, 90], [20, 90]).turn).toBeCloseTo(180, 5);
    expect(turn([0, 10], [0, 350]).turn).toBeCloseTo(270, 5);
  });
  it('right there: nothing to turn', () => expect(turn([33, 77], [33, 77]).off).toBeCloseTo(0, 4));
  it('behind: turn on the spot, not over the head', () => {
    for (const [az, side] of [[170, 90], [190, 270], [80, 90], [280, 270]]) {
      const w = turn([10, 0], [50, az]);
      expect(Math.abs(w.turn - side), `az ${az}`).toBeLessThan(1);
    }
  });
  it('a phone held askew: the arrow turns against it', () => {
    // Upright, looking north to the horizon: then rolled by 30° to the right (its left edge up).
    const up = lookOf(0, 90, 0, 0);
    expect(wayTo(up, enu(30, 0)).turn % 360).toBeCloseTo(0, 5);
    const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
    const rolled = { forward: up.forward, up: [s, 0, c] as [number, number, number] };
    expect(wayTo(rolled, enu(30, 0)).turn).toBeCloseTo(330, 5);
  });
  it('finds when something rises', () => {
    const alt = (d: number) => 30 * Math.sin(2 * Math.PI * (d - 0.25)); // up from 0.25 to 0.75
    expect(nextUp(alt, 0)!).toBeCloseTo(0.25, 4);
    expect(nextUp(alt, 0.8)!).toBeCloseTo(1.25, 4);
    expect(nextUp(() => -5, 0)).toBeNull();
  });
});
