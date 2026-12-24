import { expect, it } from 'vitest';
import { content } from '../../src/content';
import { stepBed } from '../../src/sim/bed';
import { NX } from '../../src/sim/constants';
import { stepMoon } from '../../src/sim/moon';
import { createState } from '../../src/sim/state';
import { createWaterScratch, stepWater } from '../../src/sim/water';
import { prototypeWater } from './prototype-water';
import { randomInput } from './random-input';
import { expectSame } from './same-array';

// The water alone, on coasts the prototype never had. cliff-prototype.test.ts compares whole steps.
// Chain 24 is the longest streak in the game: 4 steps for each of 6 Resonance levels.
it.each([[0, 1], [0, 2], [24, 3]])(
  'is the prototype step by step: streak %i, input %i',
  (chain, seed) => {
    const { pull } = content.moon;
    const strength = 1 + chain * 0.25 * pull.perMultiplier;
    const { world, moon } = createState(content, seed);
    const scratch = createWaterScratch();
    const old = prototypeWater(world);
    const input = randomInput(seed);
    const pairs = [
      ['rock', old.arrays.rk, world.rock],
      ['bed', old.arrays.b, world.bed],
      ['water', old.arrays.d, world.water],
      ['flowX', old.arrays.u, world.flowX],
      ['flowZ', old.arrays.w, world.flowZ],
      ['energy', old.arrays.e, world.energy],
      ['foam', old.arrays.foam, world.foam],
    ] as const;
    for (let t = 0; t < 3000; t++) {
      // Now and then the ground changes, as it does when the cliff falls and sand piles up.
      if (t % 40 === 0) {
        const i = (10 + ((t * 7) % 50)) * NX + ((t * 13) % NX);
        const [array, amount] = t % 80 ? [world.sand, 1.5] : [world.rock, t % 160 ? 6 : -4];
        const oldArray = t % 80 ? old.arrays.sd : old.arrays.rk;
        array[i]! += amount;
        oldArray[i]! += amount;
      }
      const move = input(moon, t);
      stepMoon(moon, content.moon, move, t + 1);
      stepWater(world, moon, content.water, pull, strength, scratch);
      stepBed(world, content.bed);
      old.step(move, chain);
      if (t % 50 !== 49) continue;
      for (const [name, was, is] of pairs) expectSame(is, was, `${name}, step ${t}`);
      expect([moon.x, moon.z, moon.speedX, moon.speedZ, moon.targetX, moon.targetZ]).toEqual([
        old.moon.x, old.moon.z, old.moon.vx, old.moon.vz, old.moon.tx, old.moon.tz,
      ]);
    }
    expect(Math.max(...world.foam)).toBeGreaterThan(0.3);
  },
);
