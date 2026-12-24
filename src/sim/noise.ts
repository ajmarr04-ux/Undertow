// The prototype's lattice noise, with a seed. It has no state: the same place always gives the
// same value, so rows that slide in later match the coast they join.

/** Spreads a seed over 32 bits, so that nearby seeds give unrelated coasts. 0 stays 0. */
export function mixSeed(seed: number): number {
  let h = seed | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return h ^ (h >>> 16);
}

/** A value from 0 to 1 for a lattice point. `mixed` comes from `mixSeed`. */
export function latticeHash(mixed: number, x: number, y: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + mixed) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);
const lerp = (from: number, to: number, t: number): number => from + (to - from) * t;

const point = new Float64Array(2);

/** Smooth noise from 0 to 1, with one lattice point per unit. */
export function noise(mixed: number, x: number, y: number): number {
  point[0] = x;
  point[1] = y;
  noiseAt(mixed, point);
  return point[0]!;
}

/**
 * `noise` for the inside of a step: it reads x and y from `at`, and leaves the value in `at[0]`. A
 * decimal number passed to or returned from a function can cost an allocation, one in an array not.
 */
export function noiseAt(mixed: number, at: Float64Array): void {
  const x = at[0]!;
  const y = at[1]!;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const near = lerp(latticeHash(mixed, x0, y0), latticeHash(mixed, x0 + 1, y0), fx);
  const far = lerp(latticeHash(mixed, x0, y0 + 1), latticeHash(mixed, x0 + 1, y0 + 1), fx);
  at[0] = lerp(near, far, smooth(y - y0));
}
