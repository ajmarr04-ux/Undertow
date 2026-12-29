import { content } from '../../src/content';
import type { Content } from '../../src/sim/content';
import { hashState } from '../../src/sim/hash';
import type { GameState } from '../../src/sim/state';

const { drift } = content.abrasives;
/** The game in which no rock holds a stone and none drifts in, so that it plays as it did before there were any. */
export const bare: Content = {
  ...content,
  abrasives: { ...content.abrasives, rocks: {}, drift: { ...drift, count: { min: 0, span: 0 } } },
};

/** The numbers of a crab from before session 4.11, when they dug, in the order of a save. */
const CRAB = [
  ['doing', Uint8Array], ['left', Int32Array], ['backup', Uint8Array], ['x', Float32Array], ['y', Float32Array], ['z', Float32Array],
  ['headX', Float32Array], ['headZ', Float32Array], ['load', Float32Array], ['gold', Float32Array], ['goalX', Int32Array],
  ['goalZ', Int32Array], ['wayX', Int32Array], ['wayZ', Int32Array], ['burrowX', Int32Array], ['burrowZ', Int32Array],
] as const;

/**
 * The hash that the code from before session 4.11 gives for this state: without stones and the new rows of the shop, and
 * with crabs as they were then. `crabs` are those of its save, as they are not the same now.
 */
export function hashBeforeStones(state: Partial<GameState>, crabs: readonly (readonly number[])[] = []): number {
  const { abrasives, upgrades, crabs: now, ...rest } = state as GameState;
  if (abrasives.stones.count > 0 || abrasives.sill > 1e-3) throw new Error('it has stones or a sill');
  if (now.count !== crabs.length) throw new Error(`${now.count} crabs are not the ${crabs.length} of then`);
  const old = Object.fromEntries(CRAB.map(([name, Numbers], n) => {
    const list = new Numbers(now.x.length);
    crabs.forEach((crab, k) => (list[k] = crab[n]!));
    return [name, list];
  }));
  return hashState({
    ...rest,
    crabs: { count: crabs.length, ...old },
    upgrades: Object.fromEntries(Object.entries(upgrades).filter(([id]) => !/^(stone|ball)\./.test(id))),
  } as unknown as GameState);
}

/**
 * The crabs of a save from version 5 to 12 as they are read now: those on the floor with nothing on their backs go on
 * where they were, and the others arrive anew, with their load.
 */
export const crabsNow = (old: readonly (readonly number[])[]): number[][] => old.map((crab) => {
  const [doing, left, , ...rest] = crab.slice(0, 14) as [number, number, number, ...number[]];
  const digs = doing > 4 || crab[8]! > 0;
  return [digs ? 0 : doing, digs ? 0 : left, ...rest, 0];
});
