import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import type { MemoryJob, MemoryResult } from './memory-coast';
import { inThreads } from './threads';

// What a moon that repeats brings in, in whole games on several coasts. Only the water earns: see
// src/sim/memory.ts. Why it may earn up to 80% of good play is in docs/decisions.md, 4.3.

const run = (jobs: MemoryJob[]) => inThreads<MemoryResult>('./memory-coast.ts', jobs);
const COASTS = [0, 1, 2, 3];
/** What the casual player of the balance bot has at 40 minutes, when Tide memory is due. */
const AT_40_MINUTES = {
  'moon.mass': 7, 'moon.reach': 3, 'moon.grip': 6, 'cliff.salt': 3, 'cliff.weight': 1, 'res.ear': 1,
  'res.echo': 1,
};

describe('a moon that repeats a swing', () => {
  it('earns more with a better one, and 12% to 80% of good play', async () => {
    const job = (seed: number, moon: MemoryJob['moon'], tempo: number): MemoryJob =>
      ({ seed, moon, tempo, seconds: 180, levels: {} });
    // Half swings of about 1.1 s are on the beat, and these take about 0.65 and 1.7.
    const kinds = [['repeat', 1], ['repeat', 0.6], ['repeat', 1.5], ['play', 1]] as const;
    const played = await run(COASTS.flatMap((seed) => kinds.map(([moon, tempo]) => job(seed, moon, tempo))));
    for (const seed of COASTS) {
      const [good, hasty, slow, active] = kinds.map((_, k) => played[seed * kinds.length + k]!);
      console.log(
        `coast ${seed}: on the beat ${good!.sand.toFixed(0)} (${good!.reached} steps), too fast ` +
          `${hasty!.sand.toFixed(0)} (${hasty!.reached}), too slow ${slow!.sand.toFixed(0)} (${slow!.reached}), ` +
          `played ${active!.sand.toFixed(0)}: ${((good!.sand / active!.sand) * 100).toFixed(0)}%`,
      );
      expect(good!.reached).toBeGreaterThan(Math.max(hasty!.reached, slow!.reached));
      expect(good!.sand, `coast ${seed}`).toBeGreaterThan(hasty!.sand * 1.25);
      expect(good!.sand, `coast ${seed}`).toBeGreaterThan(slow!.sand * 1.25);
      expect(good!.sand / active!.sand, `coast ${seed}`).toBeGreaterThan(0.12);
      expect(good!.sand / active!.sand, `coast ${seed}`).toBeLessThan(0.8);
    }
  });

  it('raises what the time away is paid by, against a moon that drifts', async () => {
    const seeds = [0, 1, 2, 3, 4, 5];
    const moons = ['repeat', 'drift'] as const;
    // Long enough that the first long swing of the drift is out of the last 5 minutes.
    const played = await run(
      seeds.flatMap((seed) => moons.map((moon) => ({ seed, moon, tempo: 1, seconds: 480, levels: AT_40_MINUTES }))),
    );
    const all = [0, 0];
    for (const seed of seeds) {
      const [repeats, drifts] = [played[seed * 2]!, played[seed * 2 + 1]!];
      all[0]! += repeats.idle;
      all[1]! += drifts.idle;
      console.log(`coast ${seed}: idle rate ${repeats.idle.toFixed(1)} sand a second, and ${drifts.idle.toFixed(1)} adrift`);
      expect(drifts.idle).toBeGreaterThan(0);
      // A drift earns more on some coasts than on others, so one alone may be close.
      expect(repeats.idle, `coast ${seed}`).toBeGreaterThan(drifts.idle * 1.1);
    }
    expect(all[0]).toBeGreaterThan(all[1]! * 1.5);
  });

  it('is left with the numbers of the spec', () => {
    expect(content.memory).toMatchObject({ share: 0.6, swings: 4 });
  });
});
