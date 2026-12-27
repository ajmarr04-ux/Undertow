import type { SaveContent } from './content';

// The keepsakes in a save: the numbers of those that have been found. They are the player's and belong to no coast. A
// save holds them apart from the rest of the progress, with a check of their own, so that damage to them costs nothing
// else. A save code has them in the progress.

/** Whether `value` could be a list of them. */
export const isSoundKeepsakes = (value: unknown, { mostKeepsakes }: SaveContent): value is number[] =>
  Array.isArray(value) &&
  value.length <= mostKeepsakes &&
  value.every((n) => Number.isInteger(n) && n >= 0 && n < mostKeepsakes);

/** All of both lists, each once, in the order they come. */
export const allOf = (a: readonly number[], b: readonly number[]): number[] => [...new Set([...a, ...b])];
