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

/** Spec 3.3: the slosh time of the first sea and of the second, in seconds. */
const SLOSH = { first: 2.3, second: 2.6 } as const;

// "Three rhythms" of spec section 12, for the second sea, whose swell runs all the while. Its table has the tempos of the
// first, each as much slower as its sea is.
it('the second sea has a slower rhythm of its own, and the same table', async () => {
  const slower = SLOSH.second / SLOSH.first;
  const tempos = TEMPOS.map((half) => half * slower);
  const played = await inThreads<TempoResult[]>(
    './tempo.ts',
    COASTS.map((seed) => ({ seed, tempos, ear: 0, sea: 1 })),
  );
  const mean = (of: (result: TempoResult) => number, k: number) =>
    played.reduce((sum, coast) => sum + of(coast[k]!), 0) / played.length;
  const sand = tempos.map((_, k) => mean((result) => result.sand, k));
  tempos.forEach((half, k) => {
    const each = played.map((coast) => coast[k]!.sand.toFixed(0)).join(' ');
    console.log(
      `${half.toFixed(2)} s: sand ${sand[k]!.toFixed(0)} (${each}), multiplier ${mean((result) => result.multiplier, k).toFixed(2)}, ` +
        `T ${mean((result) => result.slosh, k).toFixed(2)} s`,
    );
  });
  const best = sand.indexOf(Math.max(...sand));
  const [fast, slow] = [TEMPOS.indexOf(0.6), TEMPOS.indexOf(1.5)];
  console.log(
    `the best swing takes ${(2 * tempos[best]!).toFixed(2)} s and earns ${(sand[best]! / sand[fast]!).toFixed(2)} times the quick one and ` +
      `${(sand[best]! / sand[slow]!).toFixed(2)} times the slow one`,
  );

  // A whole swing is two halves.
  expect(Math.abs((2 * tempos[best]!) / SLOSH.second - 1)).toBeLessThan(0.12);
  expect(sand[best]).toBeGreaterThanOrEqual(3 * sand[fast]!);
  expect(sand[best]).toBeGreaterThanOrEqual(3 * sand[slow]!);
});
