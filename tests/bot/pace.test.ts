import { expect, it } from 'vitest';
import type { GameResult } from '../../tools/bot/game';
import { isInTime, middleOf, MILESTONES, timeOf } from '../../tools/bot/milestones';
import type { Job } from '../../tools/bot/worker';
import { inThreads } from '../sim/threads';

const COASTS = [0, 1, 2, 3, 4, 5, 6, 7];
/** As late as the third milestone may be, and a little more. */
const SECONDS = 160;

// The first minutes of what `npm run bot` judges in full: the same player, on the same coasts.
it('lets the casual player reach the first three milestones of spec 7.1 in time', async () => {
  const jobs = COASTS.map((coast): Job => ({ player: 'casual', coast, seconds: SECONDS }));
  const worker = new URL('../../tools/bot/worker.ts', import.meta.url).href;
  const games = await inThreads<GameResult>(worker, jobs);
  const first = MILESTONES.slice(0, 3);
  expect(first.map(({ moment }) => moment)).toEqual(['slab', 'purchase', 'resonance']);
  for (const milestone of first) {
    const times = games.map((game) => timeOf(game, milestone));
    const middle = middleOf(times);
    console.log(`${milestone.name}: ${middle.toFixed(1)} s in the middle, ${times.map((at) => at.toFixed(1)).join(' ')}`);
    expect(isInTime(milestone, middle), `${milestone.name} at ${middle} s`).toBe(true);
  }
});
