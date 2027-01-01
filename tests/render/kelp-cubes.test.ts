import { describe, expect, it } from 'vitest';
import { seas, view } from '../../src/content';
import { kelpCubeCount, kelpCubes, kelpLights } from '../../src/render/kelp-cubes';
import { CUBE_NUMBERS } from '../../src/render/moon-cubes';
import { NX, SEA } from '../../src/sim/constants';
import { plantKelp } from '../../src/sim/kelp';
import { createState, type GameState } from '../../src/sim/state';

const { kelp } = view;
const look = view.effects.kelp;
const out = new Float32Array(kelpCubeCount(kelp) * CUBE_NUMBERS);

function bay(patches: number): GameState {
  const state = createState(seas[1]!, 1);
  for (let k = 0; k < patches; k++) {
    expect(plantKelp(state, { ...kelp, count: kelp.most }, 40 + 25 * k, 40)).toBe(true);
    state.kelp.grown[k] = 1;
  }
  return state;
}

/** Row, height and brightness of each cube. */
const cubes = (state: GameState, still = false): { row: number; x: number; y: number; bright: number }[] => {
  const { onBed } = kelpCubes(state, null, look.above, kelp, kelp, still, out);
  return Array.from({ length: onBed }, (_, k) => {
    const [x, y, z, , r, g, b] = out.subarray(k * CUBE_NUMBERS, (k + 1) * CUBE_NUMBERS);
    return { x: x!, y: y!, row: -z!, bright: r! + g! + b! };
  });
};
const mean = (values: readonly number[]): number => values.reduce((sum, v) => sum + v, 0) / values.length;

describe('the cubes of kelp', () => {
  it('have room for all there can be and one in the hand, whatever bends them', () => {
    const state = bay(kelp.most);
    for (const sway of [-1, 0, 1]) {
      state.kelp.swayX.fill(sway);
      state.kelp.swayZ.fill(-sway);
      const held = { x: 120, z: 30, rest: { x: 120, z: 30 } } as never;
      const { onBed, carried } = kelpCubes(state, held, look.above, kelp, kelp, false, out);
      expect(carried).toBeGreaterThan(0);
      expect((onBed + carried) * CUBE_NUMBERS).toBeLessThanOrEqual(out.length);
      expect(out.every(Number.isFinite)).toBe(true);
    }
  });

  it('stand on the rock and stay under water, and are fewer when it is short', () => {
    const state = bay(1);
    const tall = cubes(state);
    const { x, z } = { x: state.kelp.x[0]!, z: state.kelp.z[0]! };
    for (const { y } of tall) expect(y).toBeLessThan(SEA);
    expect(Math.min(...tall.map(({ y }) => y))).toBeGreaterThan(state.world.rock[z * NX + x]! - 3);
    state.kelp.grown[0] = kelp.grow.left;
    expect(cubes(state).length).toBeLessThan(tall.length / 2);
  });

  it('bend with the water, and move by themselves only when motion is wanted', () => {
    const state = bay(1);
    const middle = (still: boolean): number => mean(cubes(state, still).map(({ x }) => x));
    const upright = middle(true);
    state.tick += 77;
    expect(middle(true)).toBe(upright);
    const moving = middle(false);
    state.tick += 77;
    expect(middle(false)).not.toBe(moving);
    state.kelp.swayX[0] = 1;
    expect(middle(true)).toBeGreaterThan(upright + 0.5);
  });

  it('shine more the more is stored, and most when it is released', () => {
    const state = bay(1);
    const bright = (charge: number, light: number): number => {
      state.kelp.charge[0] = charge;
      state.kelp.light[0] = light;
      return mean(cubes(state, true).map((cube) => cube.bright));
    };
    const each = [bright(0, 0), bright(0.5, 0), bright(1, 0), bright(0, 1)];
    for (let k = 1; k < each.length; k++) expect(each[k]).toBeGreaterThan(each[k - 1]! * 1.05);
  });

  it('light the water softly as they store, and far around as they let go of it', () => {
    const state = bay(2);
    const lamps = new Float32Array(kelp.most * 4);
    expect(kelpLights(state, look, lamps)).toBe(false);
    state.kelp.charge[0] = 1;
    state.kelp.light[1] = 0.5;
    expect(kelpLights(state, look, lamps)).toBe(true);
    const [, , near, soft, , , far, strong] = lamps;
    expect([near, soft]).toEqual([look.near, expect.closeTo(look.stored, 5)]);
    expect(far).toBeGreaterThan(2 * near!);
    expect(strong).toBeGreaterThan(0.5);
  });
});
