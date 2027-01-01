import { beforeAll, describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import type { Play, Rock } from '../../tools/bot/emergence-games';
import type { Job } from '../../tools/bot/emergence-worker';
import { inThreads } from '../sim/threads';

// Every stone upgrade of spec 6.9 is worth having. Somebody who plays on the beat has one of them at its highest level
// and no other, in the two rocks that hold flints. In so short a game one coast can go either way, so what the coasts
// give together is held against the same coasts without it. What one hit or one wave does is in tests/sim/stone-upgrades.test.ts.

const COASTS = [1, 2];
const SECONDS = 75;
const ROCKS: readonly Rock[] = ['flint', 'clay'];
const IDS = ['stone.coarse', 'stone.tough', 'stone.sharp', 'stone.pitted', 'stone.sill'] as const;
type Id = (typeof IDS)[number];
const levelsOf = (id: Id | 'none'): Record<string, number> =>
  id === 'none' ? {} : { [id]: content.upgrades.list.find((row) => row.id === id)!.max };

const games = new Map<string, Play>();
beforeAll(async () => {
  const jobs = ROCKS.flatMap((rock) => (['none', ...IDS] as const).flatMap((id) => COASTS.map((coast) => ({
    id, job: { kind: 'play', rock, player: 'skilled', coast, seconds: SECONDS, levels: levelsOf(id) } satisfies Job,
  }))));
  const found = await inThreads<Play>('../../tools/bot/emergence-worker.ts', jobs.map(({ job }) => job));
  jobs.forEach(({ id, job }, k) => games.set(`${job.rock} ${id} ${job.coast}`, found[k]!));
});

describe.each(ROCKS)('in %s', (rock) => {
  const of = (id: Id | 'none', coast: number): Play => games.get(`${rock} ${id} ${coast}`)!;
  const sum = (id: Id | 'none', what: 'broken' | 'worn' | 'lost'): number =>
    COASTS.reduce((all, coast) => all + of(id, coast)[what], 0);
  /** What there is with the upgrade, as a share of what there is without it, over the coasts. */
  const times = (id: Id, what: 'broken' | 'worn' | 'lost'): number => {
    const share = sum(id, what) / sum('none', what);
    const each = COASTS.map((coast) => `${of('none', coast)[what].toFixed(0)} to ${of(id, coast)[what].toFixed(0)}`);
    console.log(`${rock}, ${id}: ${what} ×${share.toFixed(2)} (${each.join(', ')})`);
    return share;
  };

  it.each(['stone.coarse', 'stone.sharp', 'stone.pitted'] as const)('with %s stones break much more rock', (id) => {
    expect(times(id, 'broken')).toBeGreaterThan(1.4);
  });

  it('with Tough stones hardly any wear to sand, and they break more rock', () => {
    expect(times('stone.tough', 'worn')).toBeLessThan(0.4);
    expect(times('stone.tough', 'broken')).toBeGreaterThan(1.1);
  });

  it('over the Sill far fewer go into the deep', () => {
    expect(times('stone.sill', 'lost')).toBeLessThan(0.7);
  });

  it('Pitted stones leave sooner', () => {
    for (const coast of COASTS) {
      const [plain, pitted] = [of('none', coast), of('stone.pitted', coast)];
      expect(pitted.worn + pitted.lost, `coast ${coast}`).toBeGreaterThan((plain.worn + plain.lost) * 1.3);
    }
  });
});
