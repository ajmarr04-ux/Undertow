import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import type { IdleJob, IdleResult } from './idle-coast';
import { inThreads } from './threads';

// The first item of "Done when" of session 2.5, and spec 6.5: before Tide memory, a free moon must
// earn at least 8% of a good on-beat rate. The good player is the one who seeks the part of the coast
// that is furthest behind. It earns more than the one who stays, so it asks the most of the moon.

const percent = (share: number) => `${(share * 100).toFixed(1)}%`;
const run = (jobs: IdleJob[]) => inThreads<IdleResult>('./idle-coast.ts', jobs);
const alone = (seed: number, more: Partial<IdleJob>): IdleJob => ({
  seed, resonance: 0, active: 0, alone: 120, compare: true, ...more,
});

describe('a free moon', () => {
  it('earns 8% of the on-beat rate on every coast, in the first 2 minutes of a new game', async () => {
    const seeds = [0, 1, 2, 3, 4, 5, 6, 7];
    const played = await run(seeds.map((seed) => alone(seed, {})));
    const shares = played.map((r) => r.minutes[1]! / r.seeking);
    seeds.forEach((seed, k) => {
      const { minutes, seeking, staying } = played[k]!;
      console.log(
        `coast ${seed}: alone ${minutes[1]!.toFixed(0)}, on the beat ${seeking.toFixed(0)} seeking ` +
          `(${percent(shares[k]!)}), ${staying.toFixed(0)} staying`,
      );
    });
    for (const [k, share] of shares.entries()) {
      expect(share, `coast ${seeds[k]}`).toBeGreaterThanOrEqual(0.08);
      // Far behind playing by hand.
      expect(share, `coast ${seeds[k]}`).toBeLessThan(0.35);
      expect(played[k]!.minutes[1]).toBeLessThan(played[k]!.staying);
    }
  });

  it('goes on earning, also after the player has let go, and stays behind playing', async () => {
    // As many jobs as CI has cores.
    const jobs = [
      alone(0, { alone: 360 }),
      // Let go after a minute of play.
      alone(0, { active: 60, alone: 300, compare: false }),
      alone(1, { active: 60, alone: 300, compare: false }),
      // With Resonance, a free moon hits the beat now and then.
      alone(0, { resonance: 2, alone: 360 }),
    ];
    const played = await run(jobs);
    for (const [k, r] of played.entries()) {
      const { seed, resonance, active } = jobs[k]!;
      const at = r.minutes.map((sand) => sand.toFixed(0)).join(' ');
      console.log(
        `coast ${seed}, Resonance ${resonance}, after ${active} s of play (${r.atRelease.toFixed(0)}): ` +
          `${at}; on the beat ${r.seeking.toFixed(0)} seeking, ${r.staying.toFixed(0)} staying`,
      );
      // It earns in every 3 minutes, to the end: at least so many units of loose sand.
      for (let m = 3; m < r.minutes.length; m += 3) {
        expect(r.minutes[m]! - r.minutes[m - 3]!).toBeGreaterThan(500 * content.sand.value);
      }
    }
    for (const k of [0, 3]) {
      expect(played[k]!.minutes.at(-1)!).toBeLessThan(played[k]!.seeking * 0.35);
    }
  });
});
