import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { G, N, NX, NZ, SEA, WATER_END, Z0 } from '../../src/sim/constants';
import { hashState } from '../../src/sim/hash';
import type { MoonInput } from '../../src/sim/moon';
import { Sim } from '../../src/sim/sim';
import { buildWorld, createState } from '../../src/sim/state';
import { randomInput } from './random-input';
import { expectVolumeHeld, playRandomly, STRONGEST, WIDEST, withPull } from './ten-minutes';

const HOLD: MoonInput = { held: true, moveX: 0, moveZ: 0 };
const LET_GO: MoonInput = { held: false, moveX: 0, moveZ: 0 };

function run(sim: Sim, ticks: number, seed: number): void {
  const input = randomInput(seed);
  for (let t = 0; t < ticks; t++) sim.step(input(sim.state.moon, t), []);
}

describe('water', () => {
  it.each([0, 1, 2])('stays still for 60 s with no pull on it, coast %i', (seed) => {
    const sim = new Sim(withPull(0), createState(content, seed));
    const { water, flowX, flowZ, energy, foam, bed } = sim.state.world;
    const before = water.slice();
    const bedBefore = bed.slice();
    for (let t = 0; t < 3600; t++) sim.step(HOLD, []);
    // Not one bit has moved.
    expect(water).toEqual(before);
    expect(bed).toEqual(bedBefore);
    for (const array of [flowX, flowZ, energy, foam]) {
      expect(array.every((v) => v === 0)).toBe(true);
    }
  });

  describe('in a flat basin', () => {
    /** Seconds after which the crest of a low wave from the near wall passes column or row `at`. */
    function crestTimes(depth: number, axis: 'x' | 'z', at: readonly number[]): number[] {
      const sim = new Sim(withPull(0), createState(content, 1));
      const { floor, rock, bed, health, water } = sim.state.world;
      for (const ground of [floor, rock, bed]) ground.fill(SEA - depth);
      health.fill(0);
      for (let i = 0; i < N; i++) {
        const from = axis === 'x' ? i % NX : Math.floor(i / NX);
        water[i] = depth + 0.2 * Math.exp(-((from / 6) ** 2));
      }
      const places = at.map((p) => (axis === 'x' ? 40 * NX + p : p * NX + NX / 2));
      const heights = places.map((): number[] => []);
      // Stop before the wave comes back from the far wall at row WATER_END.
      const last = Math.floor(((WATER_END - 8) / Math.sqrt(G * depth)) * 60);
      for (let t = 0; t < last; t++) {
        sim.step(HOLD, []);
        places.forEach((i, k) => heights[k]!.push(water[i]!));
      }
      return heights.map((line) => {
        const top = line.indexOf(Math.max(...line));
        expect(top).toBeGreaterThan(0);
        expect(top).toBeLessThan(last - 1);
        const [before, peak, after] = [line[top - 1]!, line[top]!, line[top + 1]!];
        // The top of the curve through these three points lies between two ticks.
        return (top + 1 + (before - after) / (2 * (before - 2 * peak + after))) / 60;
      });
    }

    it.each(
      ([4, 8, 12, 16, 22] as const).flatMap((d) => [[d, 'x'], [d, 'z']] as [number, 'x' | 'z'][]),
    )('a wave travels at the square root of G x depth: %i deep, along %s', (depth, axis) => {
      const [near, far] = crestTimes(depth, axis, [25, 60]) as [number, number];
      const ratio = (60 - 25) / (far - near) / Math.sqrt(G * depth);
      expect(Math.abs(ratio - 1)).toBeLessThan(0.08);
    });
  });

  // The wide moon moves more water than the 10-minute runs do. See docs/decisions.md, 1.3.
  it('has no NaN and keeps its volume at the strongest pull with the widest moon', () => {
    const played = playRandomly(withPull(STRONGEST, WIDEST), 2, 1);
    expectVolumeHeld('strongest pull, widest moon', played);
    expect(played.least).toBeLessThan(played.most);
  });

  it('puts missing water back at 2% a step', () => {
    const sim = new Sim(withPull(0), createState(content, 1));
    const { water } = sim.state.world;
    const missing = () => still - water.reduce((sum, v) => sum + v, 0);
    const still = water.reduce((sum, v) => sum + v, 0);
    for (let i = 0; i < N; i++) if (water[i]! > 0) water[i]! -= 0.5;
    const before = missing();
    sim.step(HOLD, []);
    expect(missing() / before).toBeCloseTo(0.98, 4);
    for (let t = 1; t < 50; t++) sim.step(HOLD, []);
    expect(missing() / before).toBeCloseTo(0.98 ** 50, 3);
  });
});

describe('moon', () => {
  it('starts in the middle and drifts until it is touched, then again 3 s after', () => {
    const { state, step } = play();
    expect(state.moon).toMatchObject({ x: NX / 2, z: 22, speedX: 0, speedZ: 0 });
    step(LET_GO, 60);
    expect(state.moon.z).not.toBe(22);
    step(HOLD, 1);
    const { targetX, targetZ } = state.moon;
    step(HOLD, 300);
    step(LET_GO, 179);
    expect(state.moon).toMatchObject({ targetX, targetZ });
    step(LET_GO, 3);
    expect(state.moon.targetZ).not.toBe(targetZ);
  });

  it('follows its target and never leaves the bay', () => {
    const { state, step } = play();
    step({ held: true, moveX: 40, moveZ: 10 }, 1);
    step(HOLD, 300);
    expect(state.moon.x).toBeCloseTo(NX / 2 + 40, 3);
    expect(state.moon.z).toBeCloseTo(32, 3);
    step({ held: true, moveX: 1e9, moveZ: 1e9 }, 1);
    step(HOLD, 600);
    expect(state.moon.x).toBeCloseTo(NX - 3, 3);
    expect(state.moon.z).toBeCloseTo(Z0 + 8, 3);
    step({ held: true, moveX: -1e9, moveZ: -1e9 }, 1);
    step(HOLD, 600);
    expect(state.moon.x).toBeCloseTo(3, 3);
    expect(state.moon.z).toBeCloseTo(3, 3);
  });

  it('lifts the water under it', () => {
    const { state, step } = play();
    step(HOLD, 1200);
    const at = (x: number, z: number) => state.world.bed[z * NX + x]! + state.world.water[z * NX + x]!;
    expect(at(NX / 2, 22) - at(20, 22)).toBeGreaterThan(3);
  });

  function play() {
    const state = createState(content, 1);
    const sim = new Sim(content, state);
    const step = (input: MoonInput, times: number) => {
      for (let t = 0; t < times; t++) sim.step(input, []);
    };
    return { state, step };
  }
});

describe('Sim', () => {
  it('gives the same state for the same seed and input, and after a rebuild', () => {
    const play = (sim: Sim, input: number) => {
      buildWorld(sim.state, content, 5);
      run(sim, 1500, input);
      return hashState(sim.state);
    };
    const a = new Sim(content, createState(content, 5));
    const b = new Sim(content, createState(content, 9));
    const first = play(a, 1);
    expect(play(b, 1)).toBe(first);
    expect(play(b, 2)).not.toBe(first);
    expect(play(b, 1)).toBe(first);
  });

  it('counts steps, and writes into the arrays it was given', () => {
    const state = createState(content, 1);
    const arrays = Object.values(state.world);
    const sim = new Sim(content, state);
    const events = sim.step(LET_GO, []);
    run(sim, 20, 1);
    expect(sim.state).toBe(state);
    expect(state.tick).toBe(21);
    expect(Object.values(state.world).every((array, k) => array === arrays[k])).toBe(true);
    expect(sim.step(LET_GO, [])).toBe(events);
  });

  it('never wets the rows behind the ones it works out', () => {
    const sim = new Sim(withPull(20), createState(content, 1));
    run(sim, 1500, 4);
    const { water, flowX, flowZ } = sim.state.world;
    for (const array of [water, flowX, flowZ]) {
      expect(array.subarray(WATER_END * NX, NZ * NX).every((v) => v === 0)).toBe(true);
    }
  });
});
