import { carvedRows } from '../sim/crossing';
import { leftBefore } from '../sim/hamlets';
import type { Content } from '../sim/content';
import { ownedBoulders } from '../sim/placed';
import { boughtLevels, RESONANCE, setLevels } from '../sim/upgrades';
import { buildWorld, type GameState } from '../sim/state';
import { applyAbrasives } from './abrasives';
import { applyBuildings } from './buildings';
import { applyCoast, type Coast } from './coast';
import type { SaveContent } from './content';
import { applyCrossing } from './crossing';
import { applyHamlets } from './hamlets';
import { allOf } from './keepsakes';
import { applyKelp } from './kelp';
import { applyMemory, type SavedMemory } from './memory';
import { applyPlaced } from './placed';
import { applyReefs } from './reefs';
import { applySecond } from './second';

/** What a player has earned and bought. None of it is ever lost to a damaged coast. */
export interface Progress {
  /** Seed, sea and distance are all that is needed to build the coast again. */
  readonly seed: number;
  /** Counted from 0. */
  readonly sea: number;
  /** Rows the coast has been carved: how far it has slid, and how far the face is behind. */
  readonly distance: number;
  /** The deepest rock layer the face has reached. */
  readonly layer: number;
  readonly sand: number;
  readonly gold: number;
  readonly pearls: number;
  readonly phases: number;
  /** Level of each upgrade that has been bought, by its ID. */
  readonly upgrades: Readonly<Record<string, number>>;
  /**
   * How many boulders are the player's, on the bed and in the hand together. Left out until a fall has
   * left the first one. Where they lie is kept with the coast. See placed.ts.
   */
  readonly boulders?: number;
  /** Numbers of the keepsakes found. */
  readonly keepsakes: readonly number[];
  /** Steps of the game played, over all visits and coasts. */
  readonly played: number;
  /** Whether the game has already said how to keep the coast. */
  readonly suggested: boolean;
}

export const newProgress = (seed: number): Progress => ({
  seed,
  sea: 0,
  distance: 0,
  layer: 0,
  sand: 0,
  gold: 0,
  pearls: 0,
  phases: 0,
  upgrades: {},
  keepsakes: [],
  played: 0,
  suggested: false,
});

const isAmount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isCount = (v: unknown, most = Number.MAX_SAFE_INTEGER): v is number =>
  Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= most;
/** A distance farther than any game reaches, but near enough to build. */
const FARTHEST = 1e7;
const ID = /^[a-z][a-z0-9]*(\.[a-z0-9]+)*$/;

export const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** `value` as progress, or null when any part of it is missing or makes no sense. */
export function readProgress(
  value: unknown,
  seas: readonly Content[],
  limits: SaveContent,
): Progress | null {
  if (!isObject(value)) return null;
  const { seed, sea, distance, layer, sand, gold, pearls, phases, upgrades, keepsakes } = value;
  const { played, suggested, boulders } = value;
  if (!isCount(seed, 0xffffffff) || !isCount(sea, seas.length - 1)) return null;
  if (!isCount(distance, FARTHEST) || !isCount(layer, seas[sea]!.layers.list.length - 1)) return null;
  if (!isAmount(sand) || !isAmount(gold) || !isAmount(pearls) || !isAmount(phases)) return null;
  if (!isCount(played) || typeof suggested !== 'boolean') return null;
  if (boulders !== undefined && !isCount(boulders, seas[sea]!.boulders.hand.most)) return null;
  if (!isObject(upgrades) || Object.keys(upgrades).length > limits.mostUpgrades) return null;
  for (const [id, level] of Object.entries(upgrades)) {
    if (!ID.test(id) || id.length > limits.longestUpgradeId || !isCount(level, 1000)) return null;
  }
  if (!Array.isArray(keepsakes) || keepsakes.length > limits.mostKeepsakes) return null;
  if (!keepsakes.every((k) => isCount(k, limits.mostKeepsakes - 1))) return null;
  return {
    seed, sea, distance, layer, sand, gold, pearls, phases, played, suggested,
    upgrades: { ...(upgrades as Record<string, number>) },
    keepsakes: [...(keepsakes as number[])],
    ...(boulders !== undefined && { boulders }),
  };
}

/**
 * The progress of a game now. `kept` holds what the state does not know of, such as an upgrade that
 * no row has. A level is never taken away.
 */
export function takeProgress(state: GameState, kept: Progress): Progress {
  const { level } = state.resonance;
  const upgrades = { ...kept.upgrades, ...boughtLevels(state) };
  if (level > 0) upgrades[RESONANCE] = level;
  // One that has been seen once always has been.
  const boulders = state.placed.seen || kept.boulders !== undefined ? ownedBoulders(state) : undefined;
  return {
    ...kept,
    ...(boulders !== undefined && { boulders }),
    seed: state.seed,
    sea: state.sea,
    distance: carvedRows(state),
    layer: state.layer,
    sand: state.sand,
    gold: state.gold,
    pearls: state.pearls,
    phases: state.phases,
    upgrades,
    // One that has been found stays found.
    keepsakes: allOf(kept.keepsakes, [...state.keepsakes.keys()].filter((n) => state.keepsakes[n] === 1)),
  };
}

/**
 * Puts a saved game into `state`. Without a coast, one is built again from seed, sea and distance.
 * The moon and the rhythm then start afresh, and all the player's boulders, reef seeds and
 * kelp are in the hand. A second moon comes up again in the next step. `memory` holds the swings she remembers. A save code has none. `before` is for a save
 * from before there were keepsakes: the hamlets that are down then leave theirs now.
 */
export function restoreGame(
  state: GameState,
  seas: readonly Content[],
  progress: Progress,
  coast: Coast | null,
  maxResonance: number,
  memory: SavedMemory | null = null,
  before = false,
): void {
  const content = seas[progress.sea]!;
  if (coast) {
    state.seed = progress.seed;
    state.sea = progress.sea;
    applyCoast(state, coast);
    applyCrossing(state, coast.crossing, content);
    applyBuildings(state, coast.buildings ?? null, content.buildings);
    applyHamlets(state, coast.hamlets, coast.buildings !== undefined, content);
  } else {
    buildWorld(state, content, progress.seed, progress.distance);
    state.layer = Math.max(state.layer, progress.layer);
  }
  applyPlaced(state, coast?.placed ?? [], progress.boulders, content.boulders);
  state.sand = progress.sand;
  state.gold = progress.gold;
  state.pearls = progress.pearls;
  state.phases = progress.phases;
  setLevels(state, progress.upgrades);
  state.resonance.level = Math.min(maxResonance, progress.upgrades[RESONANCE] ?? 0);
  // Last, because the levels say how many seeds and patches there are.
  applyReefs(state, coast?.reefs ?? [], content);
  applyKelp(state, coast?.kelp, content);
  applySecond(state, coast?.second, content);
  applyMemory(state, memory, coast !== null);
  if (coast) applyAbrasives(state, coast.abrasives, content);
  state.keepsakes.fill(0);
  for (const n of progress.keepsakes) state.keepsakes[n] = 1;
  if (before) leftBefore(state, content);
}
