import { expect, it } from 'vitest';
import { content } from '../../src/content';
import { SEA } from '../../src/sim/constants';
import { ticksOfFall, ticksOfRow } from '../../src/sim/crossing';
import type { Crossed } from './crossings';
import { inThreads } from './threads';

// The runs differ in coast, in what is left of the cliff, in loose sand, in every upgrade, in what is in the purse and
// on the shelf, in boulders and reefs, in stones, trails and the iron ball, and in how the moon is played. Every tenth is as long as in the game. In the
// others the land slides ten times as fast, which is harder on the water and takes less time here. All 200 were played
// at the pace of the game too, when this was written.
const RUNS = 200;
const EACH = 5;
const FAST = 10;

it(`${RUNS} crossings from random states end on the next coast, with all that the player had`, async () => {
  const all = Array.from({ length: RUNS }, (_, run) => run);
  const paces = [1, FAST].map((pace) => ({ pace, runs: all.filter((run) => (run % 10 === 0) === (pace === 1)) }));
  const jobs = paces.flatMap(({ pace, runs }) =>
    Array.from({ length: runs.length / EACH }, (_, k) => ({ pace, runs: runs.slice(k * EACH, (k + 1) * EACH) })),
  );
  const crossed = (await inThreads<Crossed[]>('./crossings.ts', jobs)).flat().sort((a, b) => a.run - b.run);

  const ends = (values: readonly number[]): string => `${Math.min(...values).toFixed(2)} to ${Math.max(...values).toFixed(2)}`;
  console.log(
    `${crossed.length} crossings: the sea came up to ${ends(crossed.map(({ highest }) => highest))}, and stood at ` +
      `${ends(crossed.map(({ level }) => level))} on the next coast, with ${ends(crossed.map(({ share }) => share))} of its ` +
      `still water. The face was at row ${ends(crossed.map(({ face }) => face))}`,
  );
  expect(crossed.map(({ run }) => run)).toEqual(all);
  expect(crossed.filter(({ wrong }) => wrong !== '')).toEqual([]);
  expect(crossed.filter(({ lost }) => lost.length > 0)).toEqual([]);
  // Many had a floor full of stones.
  expect(crossed.filter(({ stones }) => stones > 100).length).toBeGreaterThan(RUNS * 0.25);
  const sum = (what: 'stones' | 'kept'): number => crossed.reduce((total, one) => total + one[what], 0);
  console.log(`up to ${sum('stones')} stones in all, of which ${sum('kept')} came along to the next coast`);
  expect(sum('kept')).toBeLessThan(sum('stones') * 0.05);
  const wall = content.wall!;
  for (const { run, steps, highest, level, share, strangeBed, refused, asked, went } of crossed) {
    const pace = run % 10 === 0 ? 1 : FAST;
    expect(steps, `run ${run}`).toBe(ticksOfFall(wall) + (wall.slide.rows * ticksOfRow(wall)) / pace);
    // It came in from a sea that stands higher, and lies as low as any other when it is there.
    expect(highest, `run ${run}`).toBeGreaterThan(SEA + wall.higher / 2);
    expect(Math.abs(level - SEA), `run ${run}`).toBeLessThan(0.5);
    expect(Math.abs(share - 1), `run ${run}`).toBeLessThan(0.05);
    expect(strangeBed, `run ${run}`).toBe(0);
    // The hand had the moon the whole time, in every step.
    expect(refused, `run ${run}`).toBe(0);
    if (asked > 100) expect(went, `run ${run}`).toBeGreaterThan(20);
  }
  expect(crossed.filter(({ asked }) => asked > 100).length).toBeGreaterThan(RUNS * 0.8);
});
