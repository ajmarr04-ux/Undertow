import { expect, it } from 'vitest';
import type { TempoResult } from './players';
import { inThreads } from './threads';

/** Seconds per half swing, as in the table of spec 4.1. */
const TEMPOS = [0.6, 0.85, 1.05, 1.25, 1.5, 1.9] as const;
const COASTS = [1, 2, 3, 4, 5, 6, 7, 8];

// The feel guard of spec section 12. It is on the mean over the coasts, because what one coast earns
// at 1.5 hangs on a few crests. The widest window that `res.ear` opens must not let a wrong tempo in.
it.each([0, 4])('keeps the shape of the tempo table, with res.ear at level %i', async (ear) => {
  const played = await inThreads<TempoResult[]>(
    './tempo.ts',
    COASTS.map((seed) => ({ seed, tempos: TEMPOS, ear })),
  );
  const mean = (of: (result: TempoResult) => number, k: number) =>
    played.reduce((sum, coast) => sum + of(coast[k]!), 0) / played.length;
  const sand = TEMPOS.map((_, k) => mean((result) => result.sand, k));
  TEMPOS.forEach((half, k) => {
    const each = played.map((coast) => coast[k]!.sand.toFixed(0)).join(' ');
    const multiplier = mean((result) => result.multiplier, k).toFixed(2);
    console.log(`${half} s: sand ${sand[k]!.toFixed(0)} (${each}), multiplier ${multiplier}`);
  });
  const best = Math.max(...sand);
  const at = (half: (typeof TEMPOS)[number]) => sand[TEMPOS.indexOf(half)]!;
  console.log(
    `the best tempo earns ${(best / at(0.6)).toFixed(2)} times 0.6 and ` +
      `${(best / at(1.5)).toFixed(2)} times 1.5`,
  );

  expect([1.05, 1.25]).toContain(TEMPOS[sand.indexOf(best)]);
  expect(best).toBeGreaterThanOrEqual(3 * at(0.6));
  expect(best).toBeGreaterThanOrEqual(3 * at(1.5));
});
