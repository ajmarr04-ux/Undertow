import { describe, expect, it } from 'vitest';
import { content, view } from '../../src/content';
import { Camera } from '../../src/render/camera';
import { MOON_Y, NX, Z0 } from '../../src/sim/constants';

const SIZES = [[390, 760], [1280, 800], [360, 640], [844, 390], [768, 1024]] as const;

const create = (width: number, height: number): Camera => {
  const camera = new Camera(view.camera, content.moon.range);
  camera.fit(width, height);
  return camera;
};

describe('the Corner view', () => {
  it.each(SIZES)('drags the moon exactly as far as its picture moves, at %i x %i', (w, h) => {
    const camera = create(w, h);
    camera.follow(80);
    const moved = new Float64Array(2);
    for (const [x, z, toX, toZ] of [[70, 20, 70, 45], [70, 45, 90, 45], [90, 10, 65, 50]] as const) {
      const from = camera.project(x, MOON_Y, z);
      const to = camera.project(toX, MOON_Y, toZ);
      camera.drag(from.x, from.y, to.x, to.y, moved);
      expect(moved[0]).toBeCloseTo(toX - x, 2);
      expect(moved[1]).toBeCloseTo(toZ - z, 2);
    }
  });

  it('shows the cliff up and to the right of the deep, and the coast running down to the right', () => {
    const camera = create(1280, 800);
    const deep = camera.project(120, MOON_Y, 10);
    const cliff = camera.project(120, MOON_Y, 50);
    const further = camera.project(150, MOON_Y, 10);
    expect(cliff.x).toBeGreaterThan(deep.x);
    expect(cliff.y).toBeLessThan(deep.y);
    expect(further.x).toBeGreaterThan(deep.x);
    expect(further.y).toBeGreaterThan(deep.y);
  });

  it.each(SIZES)('keeps the whole moon in the window wherever it goes, at %i x %i', (w, h) => {
    const camera = create(w, h);
    const { edge, pastCliff } = content.moon.range;
    for (const x of [120, 160, NX - edge, 100, 60, edge]) {
      camera.follow(x);
      for (const z of [edge, 30, Z0 + pastCliff]) {
        for (const side of [-4.4, 4.4]) {
          for (const at of [camera.project(x + side, MOON_Y, z), camera.project(x, MOON_Y + side, z)]) {
            expect(at.x).toBeGreaterThan(0);
            expect(at.x).toBeLessThan(w);
            expect(at.y).toBeGreaterThan(0);
            expect(at.y).toBeLessThan(h);
          }
        }
      }
    }
  });

  it('shows 90 columns, and stands still while the moon is in the middle half of them', () => {
    const camera = create(390, 760);
    expect(view.camera.columns).toBe(90);
    expect(camera.from).toBe(75);
    const still = camera.matrix.slice();
    camera.follow(120 - 22.5);
    camera.follow(120 + 22.5);
    expect(camera.from).toBe(75);
    expect(camera.matrix).toEqual(still);
    camera.follow(150);
    expect(camera.from).toBe(82.5);
    expect(camera.matrix).not.toEqual(still);
    camera.follow(110);
    expect(camera.from).toBe(82.5);
    camera.follow(100);
    expect(camera.from).toBe(77.5);
  });

  it('gives a drag the same length wherever the camera is', () => {
    const camera = create(390, 760);
    const here = new Float64Array(2);
    const there = new Float64Array(2);
    camera.drag(100, 300, 180, 260, here);
    camera.follow(20);
    camera.drag(100, 300, 180, 260, there);
    expect(there[0]).toBeCloseTo(here[0]!, 6);
    expect(there[1]).toBeCloseTo(here[1]!, 6);
  });
});
