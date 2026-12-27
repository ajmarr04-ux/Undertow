import { faceRow } from './coast';
import { NX, NZ } from './constants';
import type { BuildingsContent } from './content';
import { placeBuilding } from './buildings';
import { latticeHash, mixSeed } from './noise';
import type { GameState } from './state';

// Rows of buildings along the whole coast, for testers, tests and the bench. No game has them: where hamlets stand,
// and who lives in them, is for session 4.5.

/** Rows from the edge of the cliff to the first row of buildings, from each to the next, and columns between two. */
const EDGE = 2;
const NEXT = 7;
const APART = 1;

/**
 * Puts up to `count` buildings of every style and size on the coast, from the edge of the cliff inward, and then the
 * smallest wherever there is still room. Returns how many there were places for.
 */
export function placeRows(state: GameState, content: BuildingsContent, count: number, home = true): number {
  const { styles } = content;
  const mixed = mixSeed(state.seed);
  const tryAt = (style: number, size: number, x: number, back: number): boolean => {
    const { wide } = styles[style]!.sizes[size]!;
    let face = 0;
    for (let c = x; c < Math.min(NX, x + wide); c++) face = Math.max(face, faceRow(state.world, c));
    const look = Math.floor(latticeHash(mixed, x, back) * 2 ** 31);
    return placeBuilding(state, content, { style, size, x, z: face + back, look, home }) >= 0;
  };
  let placed = 0;
  for (let back = EDGE; back < NZ && placed < count; back += NEXT) {
    for (let x = 1; x < NX && placed < count; x++) {
      const style = Math.floor(latticeHash(mixed, x + 500, back) * styles.length);
      const { sizes } = styles[style]!;
      const size = Math.floor(latticeHash(mixed, x, back + 500) * sizes.length);
      if (!tryAt(style, size, x, back)) continue;
      placed++;
      x += sizes[size]!.wide + APART - 1;
    }
  }
  const least = styles.map(({ sizes }) => sizes[0]!.wide * sizes[0]!.deep);
  const small = least.indexOf(Math.min(...least));
  for (let back = EDGE; back < NZ && placed < count; back++) {
    for (let x = 0; x < NX && placed < count; x++) if (tryAt(small, 0, x, back)) placed++;
  }
  return placed;
}
