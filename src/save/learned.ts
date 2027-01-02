import { RESONANCE } from '../sim/upgrades';
import type { SaveContent } from './content';
import type { Progress } from './progress';

// What the player has already done, so that no hint teaches it again. A save keeps the list. An old
// save and a save code have none, so it is worked out from what they do hold.

/**
 * What can be taught, one hint each. See ui/hints.ts. A line that comes to say something else needs a
 * new name, or nobody who knew the old one sees it. `crabs` and `push` are taken: they were about crabs.
 */
export type Lesson = 'drag' | 'back' | 'shop' | 'rhythm' | 'boulder' | 'reef' | 'memory' | 'flick' | 'kelp' | 'orbit' | 'travel';

/**
 * What a game with this progress has surely learned. The free moon earns sand but buys nothing, so
 * a purchase is the surest sign. `touched` is whether the moon has ever been touched.
 */
export function knownFrom(progress: Progress, touched: boolean, limits: SaveContent): Lesson[] {
  const levels = Object.values(progress.upgrades);
  const bought = levels.some((level) => level > 0);
  const known: Lesson[] = [];
  if (bought || touched) known.push('drag');
  // As the game before version 4 judged it: a player past the second hint has this much sand.
  if (bought || (touched && progress.sand >= limits.knownSand)) known.push('back');
  if (bought) known.push('shop');
  if ((progress.upgrades[RESONANCE] ?? 0) >= 2) known.push('rhythm');
  return known;
}

/** `value` as a list of lessons, or null. Names that are not known are kept, and do nothing. */
export function readLearned(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > 64) return null;
  return value.every((name) => typeof name === 'string' && name.length <= 24) ? value : null;
}
