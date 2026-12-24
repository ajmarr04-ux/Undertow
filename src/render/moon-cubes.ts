import { noise } from '../sim/noise';

/** Numbers of one cube as WebGL reads it: place, size, colour. */
export const CUBE_NUMBERS = 7;

const PALE = [1, 0.95, 0.8] as const;
const DARK = [0.88, 0.76, 0.56] as const;

/** The moon, as the prototype builds it: a hollow ball of cubes with darker patches. */
export function moonCubes(): Float32Array {
  const cubes: number[] = [];
  for (let x = -4; x <= 4; x++) {
    for (let y = -4; y <= 4; y++) {
      for (let z = -4; z <= 4; z++) {
        const r = Math.hypot(x, y, z);
        if (r > 4.4 || r <= 3) continue;
        const patch = noise(0, x / 2.3 + 20, y / 2.3 + z / 2.9 + 9) > 0.62;
        cubes.push(x, y, z, 1, ...(patch ? DARK : PALE));
      }
    }
  }
  return new Float32Array(cubes);
}
