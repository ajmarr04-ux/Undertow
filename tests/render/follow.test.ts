import { describe, expect, it } from 'vitest';
import { content, view } from '../../src/content';
import { Camera } from '../../src/render/camera';
import { MOON_Y, NX, Z0 } from '../../src/sim/constants';

const SIZES = [[390, 760], [402, 874], [1280, 800], [360, 640], [844, 390], [768, 1024]] as const;
const VIEWS = ['along', 'corner', 'facing'] as const;
const EVERY = SIZES.flatMap(([w, h]) => VIEWS.map((name) => [name, w, h] as const));
const { edge, pastCliff } = content.moon.range;
/** Half of the middle half of 90 columns. */
const STILL = 22.5;

const create = (name: string, width: number, height: number): Camera => {
  const camera = new Camera(view.camera, content.moon.range);
  camera.fit(width, height);
  camera.show(name);
  return camera;
};

const expectMoonInWindow = (camera: Camera, x: number, w: number, h: number): void => {
  for (const row of [edge, 30, Z0 + pastCliff]) {
    for (const side of [-4.4, 4.4]) {
      for (const at of [camera.project(x + side, MOON_Y, row), camera.project(x, MOON_Y + side, row)]) {
        expect(at.x, `${x}, ${row}`).toBeGreaterThan(0);
        expect(at.x, `${x}, ${row}`).toBeLessThan(w);
        expect(at.y, `${x}, ${row}`).toBeGreaterThan(0);
        expect(at.y, `${x}, ${row}`).toBeLessThan(h);
      }
    }
  }
};

describe('the camera along the coast', () => {
  it.each(EVERY)('%s: stands still while the moon is in the middle half, at %i x %i', (name, w, h) => {
    const camera = create(name, w, h);
    // Wherever it stands, at the ends too, and whichever way the moon came.
    for (const stop of [120, 60, 20, edge, 30, 120, 180, 225, NX - edge, 200]) {
      camera.follow(stop);
      const { middle } = camera;
      const still = camera.matrix.slice();
      for (let x = Math.max(edge, middle - STILL); x <= Math.min(NX - edge, middle + STILL); x++) {
        camera.follow(x);
        expect(camera.matrix).toEqual(still);
      }
      camera.follow(stop);
      expect(camera.middle).toBe(middle);
    }
  });

  it.each(EVERY)('%s: slows down evenly toward an end and keeps the moon in the window, at %i x %i', (name, w, h) => {
    for (const side of [-1, 1]) {
      const camera = create(name, w, h);
      const end = side < 0 ? edge : NX - edge;
      const there = create(name, w, h);
      there.follow(end);
      /** How many columns before the moon the camera stops. */
      const short = Math.abs(there.middle - end) - STILL;
      let share = 1;
      let last = camera.middle;
      for (let x = NX / 2 + side * STILL; (end - x) * side >= 0; x += side / 4) {
        camera.follow(x);
        expectMoonInWindow(camera, x, w, h);
        // How far the camera goes for each column that the moon does.
        const now = ((camera.middle - last) * side) / (1 / 4);
        last = camera.middle;
        if (x === NX / 2 + side * STILL) continue;
        expect(now).toBeLessThanOrEqual(share + 1e-9);
        // No sudden stop, where there is room to stop before the moon does.
        if (short > 1) expect(share - now).toBeLessThan(0.15);
        share = now;
      }
      if (short > 1) expect(share).toBeLessThan(0.05);
      // It never shows more beyond the end of the coast than it must.
      expect(Math.abs(camera.middle - end)).toBeGreaterThanOrEqual(STILL);
      expect(Math.abs(camera.middle - end)).toBeLessThanOrEqual(45 - edge);
    }
  });

  it.each(EVERY)('%s: does not mind a moon a hair past the end, at %i x %i', (name, w, h) => {
    for (const [end, past] of [[edge, edge - 0.01], [NX - edge, NX - edge + 0.01]] as const) {
      const camera = create(name, w, h);
      camera.follow(end);
      const { middle } = camera;
      camera.follow(past);
      expect(Math.abs(camera.middle - middle)).toBeLessThan(0.02);
      expectMoonInWindow(camera, past, w, h);
    }
  });

  it('has room for a soft end in every view but Facing on tall windows', () => {
    for (const [name, w, h] of EVERY) {
      for (const end of [edge, NX - edge]) {
        const camera = create(name, w, h);
        camera.follow(end);
        const short = Math.abs(camera.middle - end) - STILL;
        if (name === 'facing' && w < h) expect(short).toBeCloseTo(0, 6);
        else expect(short, `${name}, ${w} x ${h}`).toBeGreaterThan(3);
      }
    }
  });

  it.each(SIZES)('stands in the same place at an end whichever view it came from, at %i x %i', (w, h) => {
    for (const x of [edge, 20, NX - 20, NX - edge]) {
      for (const [name, side] of [['along', 1], ['corner', -1], ['corner', 1], ['facing', -1]] as const) {
        const camera = create(name, w, h);
        camera.follow(x);
        camera.turn(side, false);
        let last = camera.middle;
        for (let t = 0; t < 27; t++) {
          camera.step();
          camera.follow(x);
          expectMoonInWindow(camera, x, w, h);
          expect(Math.abs(camera.middle - last)).toBeLessThan(5);
          last = camera.middle;
        }
        if (x !== edge && x !== NX - edge) continue;
        const there = create(camera.view, w, h);
        there.follow(x);
        expect(camera.middle).toBeCloseTo(there.middle, 6);
      }
    }
  });
});
