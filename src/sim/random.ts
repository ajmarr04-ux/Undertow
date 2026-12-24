// Seeded random numbers (sfc32). The generator's whole state is four integers that live in
// GameState, so a saved or copied state carries on with the same numbers.

export function createRandom(): Int32Array {
  return new Int32Array(4);
}

export function seedRandom(rng: Int32Array, seed: number): void {
  rng[0] = 0;
  rng[1] = 0;
  rng[2] = seed;
  rng[3] = 1;
  // The first few numbers of nearby seeds are alike, so skip them.
  for (let i = 0; i < 12; i++) nextRandom(rng);
}

/** The next number, from 0 up to but not including 1. */
export function nextRandom(rng: Int32Array): number {
  const b = rng[1]!;
  const c = rng[2]!;
  const d = rng[3]!;
  const out = (((rng[0]! + b) | 0) + d) | 0;
  rng[0] = b ^ (b >>> 9);
  rng[1] = (c + (c << 3)) | 0;
  rng[2] = (((c << 21) | (c >>> 11)) + out) | 0;
  rng[3] = (d + 1) | 0;
  return (out >>> 0) / 4294967296;
}
