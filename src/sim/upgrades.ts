import type { Cost, Currency, UpgradesContent } from './content';
import type { GameState } from './state';

// What can be bought, and what it has changed. The rows are in src/content/upgrades.json. Levels are
// kept by ID in `state.upgrades`, apart from resonance, which keeps its own.

/** The upgrade that the state keeps as the level of resonance. */
export const RESONANCE = 'res.level';

export const CURRENCIES: readonly Currency[] = ['sand', 'gold', 'pearls', 'phases'];

/** What it costs to go from `level` to the next. `level` is under the most the row allows. */
export const costOf = (cost: Cost, level: number): number =>
  'levels' in cost ? cost.levels[level]! : cost.base * cost.growth ** level;

/** A level of 0 for every upgrade that the state counts itself. */
export function createLevels({ list }: UpgradesContent): Record<string, number> {
  return Object.fromEntries(list.filter(({ id }) => id !== RESONANCE).map(({ id }) => [id, 0]));
}

/** How many levels of the upgrade `id` the player has. */
export const levelOf = (state: GameState, id: string): number =>
  id === RESONANCE ? state.resonance.level : (state.upgrades[id] ?? 0);

function setLevel(state: GameState, id: string, level: number): void {
  if (id === RESONANCE) state.resonance.level = level;
  else state.upgrades[id] = level;
}

/** The number of the row with that ID, or -1. */
function rowOf({ list }: UpgradesContent, id: string): number {
  for (let row = 0; row < list.length; row++) if (list[row]!.id === id) return row;
  return -1;
}

/**
 * Buys one level of the upgrade `id`, if there is such a level and the player can pay all of it.
 * Returns the number of its row, or -1 when nothing was bought and nothing has changed.
 */
export function buy(state: GameState, content: UpgradesContent, id: string): number {
  const row = rowOf(content, id);
  if (row < 0) return -1;
  const upgrade = content.list[row]!;
  const level = levelOf(state, id);
  if (level >= upgrade.max) return -1;
  const cost = costOf(upgrade.cost, level);
  // Written this way round, so that a cost or a purse that is not a number buys nothing.
  if (!(state[upgrade.currency] >= cost)) return -1;
  state[upgrade.currency] -= cost;
  setLevel(state, id, level + 1);
  return row;
}

/**
 * A stat as the levels bought have made it: its value with nothing bought, plus all that is added,
 * times all that multiplies. Each level adds or multiplies once more, up to the most the row has: a
 * save can hold higher ones. It allocates nothing.
 */
export function statOf(state: GameState, content: UpgradesContent, stat: string): number {
  let sum = content.stats[stat];
  if (sum === undefined) throw new Error(`there is no stat named ${stat}`);
  let times = 1;
  for (let row = 0; row < content.list.length; row++) {
    const { id, max, effects } = content.list[row]!;
    for (let k = 0; k < effects.length; k++) {
      const effect = effects[k]!;
      if (effect.stat !== stat) continue;
      const level = Math.min(max, levelOf(state, id));
      if ('add' in effect) sum += effect.add * level;
      else times *= effect.multiply ** level;
    }
  }
  return sum * times;
}

/** Sets every level from a save, by ID. IDs that no row has are not the state's to keep. */
export function setLevels(state: GameState, levels: Readonly<Record<string, number>>): void {
  for (const id in state.upgrades) state.upgrades[id] = levels[id] ?? 0;
}

/** The level of each upgrade the state counts that the player has, by ID. It allocates. */
export function boughtLevels({ upgrades }: GameState): Record<string, number> {
  return Object.fromEntries(Object.entries(upgrades).filter(([, level]) => level > 0));
}
