import { beforeAll, expect, it } from 'vitest';
import { DENSE, type Dig, type LaidBeach, type Play } from '../../tools/bot/emergence-games';
import type { Job, Result } from '../../tools/bot/emergence-worker';
import { inThreads } from '../sim/threads';

// What must go on to arise by itself in a game with stones: spec 6.9. `npm run emergence` measures more of it, and for
// longer. In the trial of 2026-12-29 no natural beach covered more than a quarter of the floor before the cliff, a
// hollow with stones fell behind the coast beside it, and stones made the coast twice as uneven.

const COASTS = [1, 2, 3, 4];
const LAID = [1, 2, 3];
const games = (player: 'skilled' | 'casual' | 'idle', coasts: readonly number[], seconds: number): Job[] =>
  coasts.map((coast) => ({ kind: 'play', rock: 'clay', player, coast, seconds, waits: true }));
const beaches = (cover: number, far: number): Job[] => LAID.map((coast) => ({ kind: 'beach', coast, cover, far }));
const hollows = (stones: number): Job[] => COASTS.map((coast) => ({ kind: 'hollow', rock: 'clay', coast, stones }));

// All at once, so that no core waits for the others.
const ALL = {
  skilled: games('skilled', COASTS, 55),
  casual: games('casual', [1, 2], 45),
  idle: games('idle', [1, 2], 45),
  bare: beaches(0, 10),
  calm: beaches(0.75, 10),
  beaten: beaches(0.75, 17),
  stony: hollows(50),
  plain: hollows(0),
};
const results = new Map<string, Result[]>();
beforeAll(async () => {
  const found = await inThreads<Result>('../../tools/bot/emergence-worker.ts', Object.values(ALL).flat());
  let from = 0;
  for (const [name, { length }] of Object.entries(ALL)) results.set(name, found.slice(from, (from += length)));
});
const of = <T extends Result>(name: keyof typeof ALL): T[] => results.get(name) as T[];
const sum = (list: readonly number[]): number => list.reduce((all, one) => all + one, 0);

it('builds beaches in ordinary play, as dense as those that shelter a cliff', () => {
  const played = of<Play>('skilled');
  console.log(played.map(({ best, uneven }) => `cover ${best.toFixed(2)}, uneven ${uneven.toFixed(1)}`).join('; '));
  for (const { best, farthest } of played) {
    expect(best).toBeGreaterThan(DENSE * 0.7);
    // At most 24 rows behind, and what falls with that.
    expect(farthest).toBeLessThan(26);
  }
  expect(played.filter(({ best }) => best >= DENSE).length).toBeGreaterThanOrEqual(2);
});

it('rewards playing on the beat more than playing, and that more than waiting', () => {
  const pace = (name: 'skilled' | 'casual' | 'idle'): number => sum(of<Play>(name).map((game) => game.pace)) / ALL[name].length;
  expect(pace('skilled')).toBeGreaterThan(pace('casual') * 1.3);
  expect(pace('casual')).toBeGreaterThan(pace('idle') * 1.3);
});

it('keeps a beach in a moderate sea, which shelters the cliff, and strips it on the beat', () => {
  const [bare, calm, beaten] = [of<LaidBeach>('bare'), of<LaidBeach>('calm'), of<LaidBeach>('beaten')];
  expect(sum(calm.map(({ lost }) => lost))).toBeLessThan(sum(bare.map(({ lost }) => lost)) * 0.8);
  LAID.forEach((coast, k) => {
    expect(calm[k]!.left, `coast ${coast}`).toBeGreaterThan(0.5);
    expect(beaten[k]!.left, `coast ${coast}`).toBeLessThan(calm[k]!.left * 0.75);
  });
});

it('digs a cove with stones deeper much faster than the coast beside it, and then no longer', () => {
  const [stony, plain] = [of<Dig>('stony'), of<Dig>('plain')];
  const all = (list: readonly Dig[], part: keyof Dig): number => sum(list.map((one) => one[part]));
  const early = all(stony, 'early') / all(stony, 'earlyBeside');
  const late = all(stony, 'late') / all(stony, 'lateBeside');
  console.log(`a cove with stones ${early.toFixed(2)} times as fast as beside it, later ${late.toFixed(2)}`);
  expect(early).toBeGreaterThan(1.6);
  expect(all(stony, 'early')).toBeGreaterThan(all(plain, 'early') * 2);
  // Not on one lucky coast.
  expect(stony.filter((one) => one.early > one.earlyBeside).length).toBeGreaterThanOrEqual(3);
  expect(late).toBeLessThan(early * 0.8);
});
