import { describe, expect, it } from 'vitest';
import { content, seas, view } from '../../src/content';
import { averageFace, faceRow } from '../../src/sim/coast';
import { NX, SEA, TICKS_PER_SECOND, Z0 } from '../../src/sim/constants';
import { createResonance, resetResonance, stepResonance } from '../../src/sim/resonance';
import { Sim } from '../../src/sim/sim';
import { createState } from '../../src/sim/state';
import { randomInput } from './random-input';
import { withPull } from './ten-minutes';

const HOLD = { held: true, moveX: 0, moveZ: 0 };
const at = (x: number, z: number) => z * NX + x;

/** Spec 3.3. */
const TABLE = [
  { metres: 360, slosh: 2.3, layers: [[80, 1], [100, 1.9], [100, 3.6], [80, 7]] },
  { metres: 450, slosh: 2.6, layers: [[100, 13], [120, 25], [130, 47], [100, 90]] },
  { metres: 600, slosh: 1.7, layers: [[130, 170], [160, 320], [160, 610], [150, 1150]] },
];

describe('the three seas', () => {
  it('have the lengths and layers of the spec, and a new game begins in the first', () => {
    expect(seas).toHaveLength(3);
    expect(content).toBe(seas[0]);
    seas.forEach(({ layers }, k) => {
      const { metres, layers: rows } = TABLE[k]!;
      expect(layers.list.map((layer) => [layer.metres, layer.hardness])).toEqual(rows);
      expect(layers.list.reduce((sum, layer) => sum + layer.metres, 0)).toBe(metres);
    });
  });

  /** The slosh time at a column in seconds, as the game itself measures it from the bed. */
  const sloshAt = (sea: number, seed: number, columns: readonly number[]): number[] => {
    const numbers = seas[sea]!;
    const { world } = createState(numbers, seed);
    return columns.map((x) => {
      const resonance = createResonance();
      resetResonance(resonance, numbers.resonance);
      // It eases toward the new value, so ask many times.
      for (let k = 0; k < 60; k++) {
        const tick = k * numbers.resonance.slosh.everyTicks + 1;
        stepResonance(resonance, world, x, tick, numbers.resonance);
      }
      return resonance.slosh / TICKS_PER_SECOND;
    });
  };

  it.each([0, 1, 2])('sea %i: the shape of its bed gives its slosh time, within 10%', (sea) => {
    const columns = Array.from({ length: NX }, (_, x) => x);
    const times = [0, 1, 2, 3, 4, 5].flatMap((seed) => sloshAt(sea, seed, columns));
    const mean = times.reduce((sum, time) => sum + time, 0) / times.length;
    console.log(
      `sea ${sea + 1}: T ${mean.toFixed(2)} s on average, ` +
        `${Math.min(...times).toFixed(2)} to ${Math.max(...times).toFixed(2)} from column to column`,
    );
    expect(Math.abs(mean / TABLE[sea]!.slosh - 1)).toBeLessThan(0.1);
    // The rhythm window is the same in every sea.
    expect(seas[sea]!.resonance).toBe(content.resonance);
  });

  it.each([0, 1, 2])('sea %i: the game finds that time by itself', (sea) => {
    const numbers = seas[sea]!;
    const sim = new Sim(numbers, createState(numbers, 1));
    for (let t = 0; t < 1200; t++) sim.step(HOLD, []);
    expect(sim.state.resonance.slosh / TICKS_PER_SECOND).toBeCloseTo(sloshAt(sea, 1, [NX / 2])[0]!, 1);
  });

  it('have a plain slope, a sand bar halfway in, and a deep basin', () => {
    /** Height of the bed along z, averaged along the coast. */
    const profile = (sea: number): number[] => {
      const { floor } = createState(seas[sea]!, 1).world;
      return Array.from({ length: Z0 }, (_, z) =>
        floor.slice(at(0, z), at(0, z + 1)).reduce((sum, v) => sum + v, 0) / NX);
    };
    const [slope, bar, basin] = [profile(0), profile(1), profile(2)] as [number[], number[], number[]];
    for (let z = 10; z < 45; z++) expect(slope[z + 5]).toBeGreaterThan(slope[z]!);
    expect(bar[26]).toBeGreaterThan(bar[8]! + 3);
    expect(bar[26]).toBeGreaterThan(bar[42]!);
    expect(basin[26]).toBeLessThan(slope[26]! - 8);
  });

  it.each([1, 2])('sea %i holds still water, and no number breaks in a minute of play', (sea) => {
    const numbers = seas[sea]!;
    // Without the swell of the second sea, which never lets it lie still. See swell.test.ts.
    const calm = new Sim({ ...numbers, moon: withPull(0).moon, swell: null }, createState(numbers, 2));
    const before = calm.state.world.water.slice();
    for (let t = 0; t < 300; t++) calm.step(HOLD, []);
    expect(calm.state.world.water).toEqual(before);

    const sim = new Sim(numbers, createState(numbers, 2));
    const input = randomInput(2);
    for (let t = 0; t < 3600; t++) sim.step(input(sim.state.moon, t), []);
    let still = 0;
    let water = 0;
    for (const [name, array] of Object.entries(sim.state.world) as [string, Float32Array][]) {
      expect(array.every((v) => Number.isFinite(v)), name).toBe(true);
    }
    sim.state.world.water.forEach((depth, i) => {
      water += depth;
      still += Math.max(0, SEA - sim.state.world.bed[i]!);
    });
    expect(Math.abs(water / still - 1)).toBeLessThan(0.03);
  });

  it('give each layer a colour that the one before it does not have', () => {
    for (const { layers, cloud } of view.seas) {
      const colours = layers.map(({ colour }) => colour);
      for (const colour of [...layers.flatMap((l) => [l.colour, l.band, l.light]), cloud]) {
        expect(colour).toHaveLength(3);
        for (const part of colour) expect(part >= 0 && part <= 1).toBe(true);
      }
      for (let k = 1; k < colours.length; k++) {
        const apart = Math.hypot(...colours[k]!.map((part, c) => part - colours[k - 1]![c]!));
        expect(apart, `${layers.length} layers, ${k}`).toBeGreaterThan(0.2);
      }
    }
    // The first chalk looks as it does in the prototype.
    expect(view.seas[0]!.layers[0]).toMatchObject({
      colour: [0.82, 0.76, 0.77], band: [0.56, 0.46, 0.57], light: [0.66, 0.62, 0.86],
    });
  });
});

describe('a new layer', () => {
  /** A coast 5 rows before the second layer, where a cove 10 rows ahead has been dug. */
  const withCove = () => {
    const state = createState(content, 1, 2 * 80 - 5);
    const { rock, floor, health } = state.world;
    for (let x = 0; x < NX; x++) {
      const end = Z0 + (x >= 100 && x < 130 ? 10 : 0);
      for (let i = at(x, 0); i < at(x, end); i += NX) {
        rock[i] = floor[i]!;
        health[i] = 0;
      }
    }
    return state;
  };

  it('is on the face of a cove 10 rows ahead, and nowhere else', () => {
    const { world } = withCove();
    for (let x = 0; x < NX; x++) {
      // The cliff line of a new coast wanders, so look only at what stands at the front.
      const z = faceRow(world, x);
      const isCove = x >= 100 && x < 130;
      if (isCove || z <= Z0 + 2) expect(world.rockType[at(x, z)], `column ${x}`).toBe(isCove ? 1 : 0);
    }
  });

  it('is announced when the average face enters it, and not when a cove does', () => {
    const numbers = withPull(0);
    const state = withCove();
    const sim = new Sim(numbers, state);
    const seen: number[] = [];
    const play = (): void => {
      for (let t = 0; t < 30; t++) {
        for (const event of sim.step(HOLD, [])) if (event.type === 'layer') seen.push(event.layer);
      }
    };
    play();
    expect(state.layer).toBe(0);
    expect(seen).toEqual([]);
    const { rock, floor, health } = state.world;
    for (let i = 0; i < at(0, Z0 + 5); i++) {
      rock[i] = floor[i]!;
      health[i] = 0;
    }
    expect(state.offset + averageFace(state.world) - Z0).toBeGreaterThan(160);
    play();
    expect(seen).toEqual([1]);
  });
});
