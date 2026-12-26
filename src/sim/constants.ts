// The shape of the world, spec section 3. x runs along the coast, z from the deep (0) toward the
// cliff, y is up. One unit is one voxel. These set array sizes and indexing, so they are code;
// everything that can be tuned lives in src/content.

/** Columns along the coast. The same on every device, so a save fits every screen. */
export const NX = 240;
/** Rows from the deep to the back of the cliff. */
export const NZ = 92;
/** Columns in the grid. Column (x, z) is at index `z * NX + x`. */
export const N = NX * NZ;
/** Resting line of the cliff face. */
export const Z0 = 52;
/** Still water height. */
export const SEA = 18;
/** Rows below this one collect sand. */
export const DEEP = 3;
/** The moon never changes height. */
export const MOON_Y = 50;
/** Gravity, in voxels per second squared. */
export const G = 180;
export const TICKS_PER_SECOND = 60;
/** One step, in seconds. */
export const DT = 1 / TICKS_PER_SECOND;
/** Water is only worked out in rows below this one. Waves cut at most 24 rows behind the face. */
export const WATER_END = Z0 + 26;
/** Sand and slabs only move in rows below this one. */
export const LOOSE_END = Z0 + 30;
/** Rock higher than this is cliff. */
export const CLIFF_TOP = SEA + 3;
/** Rock no higher than this is sea floor, where crabs walk. */
export const FLOOR_TOP = SEA - 2;
export const ROWS_PER_METRE = 2;
/** The bay is split into tiles of this many columns and rows, which sleep when they are calm. */
export const TILE_X = 20;
export const TILE_Z = 23;
export const TILES_X = NX / TILE_X;
export const TILES_Z = NZ / TILE_Z;
export const TILES = TILES_X * TILES_Z;
