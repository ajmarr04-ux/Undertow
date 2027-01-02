import { describe, expect, it } from 'vitest';
import { content, view } from '../../src/content';
import { Camera } from '../../src/render/camera';
import { CUBE_NUMBERS, moonCubes } from '../../src/render/moon-cubes';
import { pathCubeCount, pathCubes, secondCubes } from '../../src/render/second-cubes';
import { MOON_Y, NX } from '../../src/sim/constants';

const look = view.second;
/** How far the cubes reach from the middle along the coast, and how many of them do in the topmost layer. */
const shapeOf = (cubes: Float32Array): { wide: number; top: number } => {
  const places = Array.from({ length: cubes.length / CUBE_NUMBERS }, (_, k) => cubes.subarray(k * CUBE_NUMBERS, (k + 1) * CUBE_NUMBERS));
  const high = Math.max(...places.map(([, y]) => y!));
  return { wide: Math.max(...places.map(([x]) => x!)), top: places.filter(([, y]) => y === high).length };
};

describe('the second moon', () => {
  it('has colours of three numbers', () => {
    for (const colour of [look.colour, look.darkColour, look.lightColour, look.path.colour, look.edited.colour]) {
      expect(colour).toHaveLength(3);
      for (const part of colour) expect(Number.isFinite(part)).toBe(true);
    }
  });

  it('is smaller than the first one, and pointed where that is round', () => {
    const [first, second] = [shapeOf(moonCubes()), shapeOf(secondCubes(look))];
    expect(second.wide).toBeLessThan(first.wide);
    expect(second.top).toBe(1);
    expect(first.top).toBeGreaterThan(5);
  });
});

describe('her circle', () => {
  const out = new Float32Array(pathCubeCount(look) * CUBE_NUMBERS);

  it('is dots that are all alike, the same distance apart, so that nothing in it tells a time', () => {
    for (const editing of [false, true]) {
      const count = pathCubes(look, 100, 58, 30, 12, editing, out);
      const { dots } = editing ? look.edited : look.path;
      expect(count * CUBE_NUMBERS).toBeLessThanOrEqual(out.length);
      const places = Array.from({ length: dots }, (_, k) => out.slice(k * CUBE_NUMBERS, (k + 1) * CUBE_NUMBERS));
      const gaps = places.map(([x, , z], k) => {
        const [nextX, , nextZ] = places[(k + 1) % dots]!;
        return Math.hypot(nextX! - x!, nextZ! - z!);
      });
      for (const gap of gaps) expect(gap).toBeCloseTo(gaps[0]!, 4);
      for (const place of places) {
        expect(Math.hypot(place[0]! - 100, -place[2]! - 30)).toBeCloseTo(12, 4);
        expect([...place.slice(3)]).toEqual([...places[0]!.slice(3)]);
      }
    }
  });

  it('is in the window in every view, when it is before the middle of it', () => {
    for (const [width, height] of [[390, 760], [1280, 800], [844, 390]] as const) {
      for (const name of ['along', 'corner', 'facing']) {
        const camera = new Camera(view.camera, content.moon.range);
        camera.fit(width, height);
        camera.show(name);
        camera.follow(NX / 2);
        const { z, radius } = content.second.orbit.start;
        for (let k = 0; k < 16; k++) {
          const angle = (k / 8) * Math.PI;
          const at = camera.project(NX / 2 + radius * Math.cos(angle), MOON_Y + look.above, z + radius * Math.sin(angle));
          expect(at.x, `${name} ${width}`).toBeGreaterThan(0);
          expect(at.x, `${name} ${width}`).toBeLessThan(width);
          expect(at.y, `${name} ${width}`).toBeGreaterThan(0);
          expect(at.y, `${name} ${width}`).toBeLessThan(height);
        }
      }
    }
  });
});
