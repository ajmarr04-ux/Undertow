import { expect, it } from 'vitest';
import type { Wild, WildJob } from './abrasives-wild';
import { inThreads } from './threads';

/** More than ten minutes of play in all, in chalk, flint chalk, packed clay and up to the wall. */
const STEPS = 9000;
/** At the wall few stones are about and they seldom strike, so that game is longer. */
const AT_WALL = 27000;
const ROWS = [0, 220, 420, 701];
const EARLY = 1500;

it('stays whole over ten minutes of anything, and plays the same again', async () => {
  const jobs: WildJob[] = ROWS.map((rows, k) => ({ seed: k + 1, rows, early: EARLY, steps: rows === ROWS.at(-1) ? AT_WALL : STEPS }));
  const again: WildJob = { ...jobs[1]!, steps: EARLY };
  const games = await inThreads<Wild>('./abrasives-wild.ts', [...jobs, again]);
  console.log(games.slice(0, -1).map((g) => `${g.made} stones, at most ${g.most}, ${g.struck.toFixed(0)} health, ball placed ${g.placed} and returned ${g.returned} times`).join('\n'));
  for (const { wrong } of games) expect(wrong).toBe('');
  for (const { made, struck, placed } of games.slice(0, -1)) {
    expect(made).toBeGreaterThan(20);
    expect(struck).toBeGreaterThan(0);
    expect(placed).toBeGreaterThan(0);
  }
  // At the wall there are only the few stones that drift in, as ironstone leaves none.
  for (const { struck } of games.slice(0, 3)) expect(struck).toBeGreaterThan(200);
  expect(games.at(-1)!.early).toBe(games[1]!.early);
});
