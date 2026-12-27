import { DT, N, NX, NZ, WATER_END } from './constants';
import type { CloudContent, WaterContent } from './content';
import type { World } from './state';

// Mud in the water. It goes where the water goes, slows it down, and settles.

// Copies, for speed. See water.ts.
const WIDTH = NX;
/** No basin has more. */
const WET = (NZ - 1) * WIDTH;
const STEP = DT;

/** Room to work in. Nothing in it outlives a step, so it is not part of the state. */
export interface CloudScratch {
  readonly next: Float32Array;
}

export const createCloudScratch = (): CloudScratch => ({ next: new Float32Array(N) });

/** Adds mud to the water in the four columns beside column `i`. */
export function addCloud({ cloud, water }: World, i: number, amount: Float64Array, dry: number): void {
  const x = i % WIDTH;
  for (let side = 0; side < 4; side++) {
    if ((side === 1 && x === 0) || (side === 2 && x === WIDTH - 1)) continue;
    const j = side === 0 ? i - WIDTH : side === 1 ? i - 1 : side === 2 ? i + 1 : i + WIDTH;
    if (j >= 0 && j < WET && water[j]! >= dry) cloud[j] = Math.min(1, cloud[j]! + amount[0]!);
  }
}

/** Slows clouded water, and moves the mud along with it. In a clear bay it only looks. Both only below row `rows`. */
export function stepCloud(
  { cloud, water, flowX, flowZ }: World,
  content: CloudContent,
  { friction, dry }: WaterContent,
  { next }: CloudScratch,
  rows = WATER_END,
): void {
  const wet = rows * WIDTH;
  let first = 0;
  while (first < wet && cloud[first] === 0) first++;
  if (first === wet) return;
  let last = wet - 1;
  while (cloud[last] === 0) last--;
  const { base, shallow, depth } = friction;
  const more = content.friction * STEP;
  const { spread, least } = content;
  const kept = 1 - STEP / content.settleSeconds;
  // Water moves less than two columns in a step.
  const fromRow = Math.max(0, Math.floor(first / WIDTH) - 2);
  const toRow = Math.min(rows - 1, Math.floor(last / WIDTH) + 2);

  for (let z = fromRow; z <= toRow; z++) {
    for (let x = 0; x < WIDTH; x++) {
      const i = z * WIDTH + x;
      const here = cloud[i]!;
      if (water[i]! < dry) {
        next[i] = here;
        continue;
      }
      // Where the water in this column was one step ago. What it brought along is mixed from there.
      const speedX = (flowX[i]! + (x < WIDTH - 1 ? flowX[i + 1]! : 0)) / 2;
      const speedZ = (flowZ[i]! + flowZ[i + WIDTH]!) / 2;
      const atX = Math.max(0, Math.min(WIDTH - 1.001, x - speedX * STEP));
      const atZ = Math.max(0, Math.min(rows - 1.001, z - speedZ * STEP));
      const x0 = Math.floor(atX);
      const z0 = Math.floor(atZ);
      const shareX = atX - x0;
      const shareZ = atZ - z0;
      const a = z0 * WIDTH + x0;
      // No mud comes out of dry land, and no clear water either.
      const a00 = water[a]! < dry ? here : cloud[a]!;
      const a10 = water[a + 1]! < dry ? here : cloud[a + 1]!;
      const a01 = water[a + WIDTH]! < dry ? here : cloud[a + WIDTH]!;
      const a11 = water[a + WIDTH + 1]! < dry ? here : cloud[a + WIDTH + 1]!;
      const front = a00 + (a10 - a00) * shareX;
      const back = a01 + (a11 - a01) * shareX;
      // And it spreads by itself, or clear water from the deep would always push it back to the cliff.
      let beside = -4 * here;
      beside += x > 0 && water[i - 1]! >= dry ? cloud[i - 1]! : here;
      beside += x < WIDTH - 1 && water[i + 1]! >= dry ? cloud[i + 1]! : here;
      beside += z > 0 && water[i - WIDTH]! >= dry ? cloud[i - WIDTH]! : here;
      beside += z < rows - 1 && water[i + WIDTH]! >= dry ? cloud[i + WIDTH]! : here;
      const mixed = front + (back - front) * shareZ + spread * beside;
      next[i] = mixed < 0 ? 0 : mixed > 1 ? 1 : mixed;
    }
  }
  for (let i = fromRow * WIDTH; i < (toRow + 1) * WIDTH; i++) {
    const left = next[i]! * kept;
    const mud = left < least ? 0 : left;
    cloud[i] = mud;
    if (mud === 0) continue;
    // The share of its speed that water loses here anyway, `more` times over.
    const slowed = 1 - more * mud * (base + shallow / (depth + water[i]!));
    flowX[i]! *= slowed;
    flowZ[i]! *= slowed;
  }
}
