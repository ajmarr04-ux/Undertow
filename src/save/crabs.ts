import { crcOfText } from './bytes';
import { liftTrails } from './coast';
import { isObject } from './progress';

// Crabs were in the game up to version 13 of the saves. They walked the sea floor, wore trails into it and pushed sand to
// the deep. What they cost goes back to the player, and the floor is whole again. Nothing else in the game knows of them.

/** The prices of the last version that had crabs: the most levels, the first price, and what each next one grows by. */
const PRICES = {
  'crab.count': { max: 24, base: 15, growth: 1.2 },
  'crab.carry': { max: 8, base: 30, growth: 1.5 },
  'crab.grip': { max: 5, base: 60, growth: 1.4 },
} as const;
/** All of them, with those that nobody could buy yet. */
const GONE = /^(crab\..*|ph\.crab)$/;

/**
 * Progress without the levels of crabs, and with the gold that they cost. What has none, or makes no sense, is given back
 * as it is.
 */
export function withoutCrabs(progress: Record<string, unknown>): Record<string, unknown> {
  const { gold, upgrades } = progress;
  if (typeof gold !== 'number' || !isObject(upgrades) || !Object.keys(upgrades).some((id) => GONE.test(id))) return progress;
  let back = 0;
  for (const [id, { max, base, growth }] of Object.entries(PRICES)) {
    const levels = upgrades[id] ?? 0;
    if (!Number.isInteger(levels) || (levels as number) < 0) return progress;
    for (let level = 0; level < Math.min(max, levels as number); level++) back += base * growth ** level;
  }
  const kept = Object.fromEntries(Object.entries(upgrades).filter(([id]) => !GONE.test(id)));
  return { ...progress, gold: gold + back, upgrades: kept };
}

/** The parts of a save of version 13 that change without crabs. Damaged ones stay as they are, to be found damaged. */
export function saveWithoutCrabs(
  { progress, check, coast }: Record<string, unknown>, boulders: number,
): Record<string, unknown> {
  const sound = isObject(progress) && crcOfText(JSON.stringify(progress)) === check;
  const paid = sound ? withoutCrabs(progress) : progress;
  return {
    progress: paid,
    check: sound ? crcOfText(JSON.stringify(paid)) : check,
    coast: liftTrails(coast, boulders),
    crabs: undefined,
    crabsCheck: undefined,
  };
}
