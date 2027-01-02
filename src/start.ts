import { screen } from './content';
import { ROWS_PER_METRE } from './sim/constants';
import type { Content } from './sim/content';

/** What the address of the page asks for. For testers, not for players. See docs/decisions.md. */
export interface StartOptions {
  readonly seed: number;
  readonly resonance: number;
  /** How far the coast has already been carved, counted from the first coastline of the first sea. Left out for a new coast. */
  readonly metres?: number;
  /** How many buildings stand on the coast. Left out for none. */
  readonly buildings?: number;
  /** Begins shortly before the wall at the end of the sea, with what a player has by then. */
  readonly wall?: true;
  /** Begins farther on, with stones on the bed and the iron ball. See stones.ts. */
  readonly abrasives?: true;
  /** The player has so many patches of kelp in the hand. Left out for none. */
  readonly kelp?: number;
  /** The player has the second moon. */
  readonly second?: true;
  /** Puts the game at `window.undertow`. */
  readonly debug: boolean;
  /** The clock does not run until the game is told to. */
  readonly paused: boolean;
}

function wholeNumber(text: string | null, otherwise: number): number {
  return text !== null && /^\d{1,9}$/.test(text) ? Number(text) : otherwise;
}

/** Reads `?seed=`, `?resonance=`, `?metres=`, `?buildings=`, `?wall`, `?abrasives`, `?kelp=`, `?second`, `?debug` and `?debug=paused`. What makes no sense is left out. */
export function readStartOptions(search: string): StartOptions {
  const params = new URLSearchParams(search);
  const { seed, maxResonance } = screen.start;
  const metres = wholeNumber(params.get('metres'), 0);
  const buildings = wholeNumber(params.get('buildings'), 0);
  const kelp = wholeNumber(params.get('kelp'), 0);
  return {
    seed: wholeNumber(params.get('seed'), seed),
    resonance: Math.min(maxResonance, wholeNumber(params.get('resonance'), 0)),
    ...(metres > 0 && { metres }),
    ...(buildings > 0 && { buildings }),
    ...(params.has('wall') && { wall: true as const }),
    ...(params.has('abrasives') && { abrasives: true as const }),
    ...(kelp > 0 && { kelp }),
    ...(params.has('second') && { second: true as const }),
    debug: params.has('debug'),
    paused: params.get('debug') === 'paused',
  };
}

/**
 * Whether this visit plays the player's own game. What a tester asks for starts its own game, which
 * never reads or writes the save, unless `?save` asks for that too. The one with `?abrasives` never does, whatever is
 * asked: what it begins with was not earned, and would be the player's for good.
 */
export function usesSave(search: string): boolean {
  const params = new URLSearchParams(search);
  if (params.has('abrasives')) return false;
  return params.has('save') || !['seed', 'resonance', 'metres', 'buildings', 'wall', 'kelp', 'second', 'debug'].some((k) => params.has(k));
}

/** The sea that is so many metres from the first coastline of `first`, and the rows its coast has been carved there. */
export function placeAt(first: Content, metres: number): { readonly sea: Content; readonly rows: number } {
  let left = metres;
  let sea = first;
  for (;;) {
    const long = sea.layers.list.reduce((sum, layer) => sum + layer.metres, 0);
    if (left < long || sea.next === null) return { sea, rows: left * ROWS_PER_METRE };
    left -= long;
    sea = sea.next;
  }
}
