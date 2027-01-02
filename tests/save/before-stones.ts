import { content } from '../../src/content';
import type { Progress } from '../../src/save/progress';
import type { Content } from '../../src/sim/content';
import { hashState } from '../../src/sim/hash';
import type { GameState } from '../../src/sim/state';

const { drift } = content.abrasives;
/** The game in which no rock holds a stone and none drifts in, so that it plays as it did before there were any. */
export const bare: Content = {
  ...content,
  abrasives: { ...content.abrasives, rocks: {}, drift: { ...drift, count: { min: 0, span: 0 } } },
};

/** The numbers of a crab from version 5 to 12, in the order of a save. There was room for 24. */
const CRAB = [
  ['doing', Uint8Array], ['left', Int32Array], ['backup', Uint8Array], ['x', Float32Array], ['y', Float32Array], ['z', Float32Array],
  ['headX', Float32Array], ['headZ', Float32Array], ['load', Float32Array], ['gold', Float32Array], ['goalX', Int32Array],
  ['goalZ', Int32Array], ['wayX', Int32Array], ['wayZ', Int32Array], ['burrowX', Int32Array], ['burrowZ', Int32Array],
] as const;
const ROOM = 24;
/** What could be bought for them, or would have been one day. */
const CRAB_IDS = ['crab.count', 'crab.carry', 'crab.grip', 'crab.surf', 'ph.crab'];

/**
 * The hash that the code from before session 4.11 gives for this state: without stones and the new rows of the shop, and
 * with the crabs of then. `levels` are the upgrades of its save and `crabs` its crabs, as nothing of either is left.
 */
export function hashBeforeStones(
  state: Partial<GameState>, levels: Readonly<Record<string, number>> = {}, crabs: readonly (readonly number[])[] = [],
): number {
  const { abrasives, upgrades, kelp, second, ...rest } = state as GameState;
  if (kelp.count > 0) throw new Error('it has kelp');
  if (second.out === 1) throw new Error('it has a second moon');
  if (abrasives.stones.count > 0 || abrasives.sill > 1e-3) throw new Error('it has stones or a sill');
  const old = Object.fromEntries(CRAB.map(([name, Numbers], n) => {
    const list = new Numbers(ROOM);
    crabs.forEach((crab, k) => (list[k] = crab[n]!));
    return [name, list];
  }));
  return hashState({
    ...rest,
    crabs: { count: crabs.length, ...old },
    upgrades: {
      ...Object.fromEntries(Object.entries(upgrades).filter(([id]) => !/^(stone|ball)\./.test(id))),
      ...Object.fromEntries(CRAB_IDS.map((id) => [id, levels[id] ?? 0])),
    },
  } as unknown as GameState);
}

/** The hash that the code from before session 4.14 gives for this state: without the row of the shop that it brought. */
export function hashBeforePits(state: GameState): number {
  const { 'stone.pitted': pits, ...upgrades } = state.upgrades;
  if (pits !== 0) throw new Error('its stones are pitted');
  return hashBeforeKelp({ ...state, upgrades });
}

/** The hash that the code from before session 5.2 gives for this state: without the list of kelp. */
export function hashBeforeKelp(state: GameState): number {
  const { kelp, ...rest } = state;
  if (kelp.count > 0) throw new Error('it has kelp');
  return hashBeforeSecond(rest as GameState);
}

/** The hash that the code from before session 5.3 gives for this state: without the second moon. */
export function hashBeforeSecond(state: GameState): number {
  const { second, ...rest } = state;
  if (second.out === 1) throw new Error('it has a second moon');
  return hashState(rest as GameState);
}

/** What each level of the three that were in the shop cost when crabs left the game, in session 4.13. */
const PAID = [['crab.count', 15, 1.2], ['crab.carry', 30, 1.5], ['crab.grip', 60, 1.4]] as const;

/** The progress of a save with crabs as it is read now: without them, and with their gold back. */
export function paidBack<P extends Pick<Progress, 'gold' | 'upgrades'>>(progress: P): P {
  let back = 0;
  for (const [id, base, growth] of PAID) {
    for (let level = 0; level < (progress.upgrades[id] ?? 0); level++) back += base * growth ** level;
  }
  const upgrades = Object.fromEntries(Object.entries(progress.upgrades).filter(([id]) => !CRAB_IDS.includes(id)));
  return { ...progress, gold: progress.gold + back, upgrades };
}
