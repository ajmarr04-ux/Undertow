import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { CUBES_PER_CRAB, crabCubes } from '../../src/render/crab-cubes';
import { CUBE_NUMBERS } from '../../src/render/moon-cubes';
import { NX, NZ } from '../../src/sim/constants';
import { DIGS, GOES, LOOKS, PUSHES } from '../../src/sim/crabs';
import { hashState } from '../../src/sim/hash';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';

const { most } = content.crabs;

function played(crabs: number, steps: number): GameState {
  const state = createState(content, 1);
  state.upgrades['crab.count'] = crabs;
  const sim = new Sim(content, state);
  for (let t = 0; t < steps; t++) sim.step({ held: false, moveX: 0, moveZ: 0 }, []);
  return state;
}

/** The cubes as they would be drawn, a list of numbers for each. */
function cubes(state: GameState, scale = 1, still = false): number[][] {
  const out = new Float32Array(most * CUBES_PER_CRAB * CUBE_NUMBERS);
  const count = crabCubes(state, scale, still, out);
  expect(count).toBeLessThanOrEqual(most * CUBES_PER_CRAB);
  return Array.from({ length: count }, (_, k) => [
    ...out.subarray(k * CUBE_NUMBERS, (k + 1) * CUBE_NUMBERS),
  ]);
}

describe('the crabs in the picture', () => {
  it('are none when there are none, and fit in their buffer when there are 24', () => {
    expect(cubes(played(0, 5))).toEqual([]);
    const state = played(most, 400);
    const before = hashState(state);
    const drawn = cubes(state);
    expect(drawn.length).toBeGreaterThan(most * 15);
    for (const [x, , z, size] of drawn) {
      expect(size).toBeGreaterThan(0);
      expect(x).toBeGreaterThan(-5);
      expect(x).toBeLessThan(NX + 5);
      expect(-z!).toBeGreaterThan(-5);
      expect(-z!).toBeLessThan(NZ + 5);
    }
    expect(hashState(state)).toBe(before);
  });

  it('show what a crab carries', () => {
    const state = played(1, 60);
    state.crabs.doing[0] = DIGS;
    state.crabs.load[0] = 0;
    const empty = cubes(state).length;
    state.crabs.load[0] = 6;
    state.crabs.gold[0] = 0;
    expect(cubes(state)).toHaveLength(empty + 1);
    state.crabs.gold[0] = 0.5;
    expect(cubes(state)).toHaveLength(empty + 2);
  });

  it('face where they go', () => {
    const state = played(1, 60);
    const { crabs } = state;
    crabs.doing[0] = LOOKS;
    // Its claws are the cubes that reach out farthest from its middle.
    for (const [headX, headZ] of [[0, -1], [0, 1], [1, 0], [-0.6, 0.8]] as const) {
      [crabs.headX[0], crabs.headZ[0]] = [headX, headZ];
      const out = cubes(state).slice(-13).map(([x, , z]) => (x! - crabs.x[0]!) * headX + (-z! - crabs.z[0]!) * headZ);
      expect(Math.max(...out)).toBeCloseTo(1.6, 3);
      expect(Math.min(...out)).toBeCloseTo(-0.9, 3);
    }
  });

  it('point out the sand in front of one that pushes, where it really lies', () => {
    const state = played(1, 60);
    const { crabs, world } = state;
    const [x, z] = [120, 30];
    world.sand.fill(0);
    Object.assign(crabs.doing, { 0: PUSHES });
    [crabs.x[0], crabs.z[0], crabs.headX[0], crabs.headZ[0]] = [x + 0.5, z + 0.5, 0, -1];
    const bare = cubes(state).length;
    const i = (z - 2) * NX + x;
    world.sand[i] = 3;
    // Behind it and far away there may be more, but that is not what it pushes.
    world.sand[(z + 2) * NX + x] = 3;
    world.sand[(z - 9) * NX + x] = 3;
    const drawn = cubes(state);
    expect(drawn).toHaveLength(bare + 1);
    const top = world.rock[i]! + 3;
    const cube = drawn.find(([cx, , cz]) => cx === x + 0.5 && cz === -(z - 1.5))!;
    expect(cube[1]! + cube[3]! / 2).toBeCloseTo(top, 0);
    crabs.doing[0] = GOES;
    expect(cubes(state)).toHaveLength(bare);
  });

  it('wriggle, but not with reduced motion', () => {
    const state = played(1, 60);
    state.crabs.doing[0] = GOES;
    const [first, stillFirst] = [cubes(state), cubes(state, 1, true)];
    state.tick += 3;
    expect(cubes(state)).not.toEqual(first);
    expect(cubes(state, 1, true)).toEqual(stillFirst);
    // Pointed out, it is larger.
    const largest = (scale: number) => Math.max(...cubes(state, scale).map((cube) => cube[3]!));
    expect(largest(1.35)).toBeGreaterThan(largest(1));
  });
});
