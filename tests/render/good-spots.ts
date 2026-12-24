import type { Camera } from '../../src/render/camera';
import { averageFace, faceRow } from '../../src/sim/coast';
import { NX, SEA } from '../../src/sim/constants';
import type { World } from '../../src/sim/state';

/**
 * What makes a place on the coast worth going to. Set before the coast was measured against it, and
 * written down in docs/decisions.md, 2.3. If a coast fails, change the coast.
 */
export const GOOD = {
  /** A good spot is at least so many columns long, about the width of the moon. */
  columns: 8,
  /** Rich: at least this share of the cliff face there shows gold. */
  ore: 0.05,
  /** A cove: the cliff there is so many rows farther back than on average. */
  rows: 2,
  /** Two spots are different when their middles are farther apart than the moon's pull reaches. */
  apart: 14,
  /** A spot is seen when at least this share of its columns is, over so many CSS pixels. */
  share: 0.5,
  pixels: 16,
  /** A column is seen when the window shows this height of its face and nothing stands before it. */
  height: SEA + 7,
} as const;

export interface Spot {
  readonly kind: 'rich' | 'cove';
  readonly from: number;
  /** One past the last column. */
  readonly to: number;
}

const middleOf = ({ from, to }: Spot): number => (from + to) / 2;

/** The longest stretches in which the average of `values`, over any 8 columns in a row, is enough. */
function stretches(values: readonly number[], enough: number, kind: Spot['kind']): Spot[] {
  const { columns } = GOOD;
  const spots: Spot[] = [];
  for (let from = 0; from + columns <= NX; from++) {
    let sum = 0;
    for (let x = from; x < from + columns; x++) sum += values[x]!;
    if (sum / columns < enough) continue;
    const last = spots.at(-1);
    if (last && from <= last.to) spots[spots.length - 1] = { ...last, to: from + columns };
    else spots.push({ kind, from, to: from + columns });
  }
  return spots;
}

/** Every rich stretch and every cove on a coast. They can overlap. */
export function findSpots(world: World): Spot[] {
  const rows = Array.from({ length: NX }, (_, x) => faceRow(world, x));
  const mean = averageFace(world);
  const ore = rows.map((row, x) => world.ore[row * NX + x]!);
  return [
    ...stretches(ore, GOOD.ore, 'rich'),
    ...stretches(rows.map((row) => row - mean), GOOD.rows, 'cove'),
  ];
}

/** Where the eye is: the place that lies on no line of sight but its own. */
function eyeOf({ matrix: m }: Camera): readonly [x: number, y: number, row: number] {
  // The first, second and fourth line of the matrix are 0 there.
  const lines = [0, 1, 3].map((k) => [m[k]!, m[k + 4]!, -m[k + 8]!, -m[k + 12]!]);
  const solve = (skip: number): number => {
    const v = (l: number, k: number): number => lines[l]![k === skip ? 3 : k]!;
    return (
      v(0, 0) * (v(1, 1) * v(2, 2) - v(1, 2) * v(2, 1)) -
      v(0, 1) * (v(1, 0) * v(2, 2) - v(1, 2) * v(2, 0)) +
      v(0, 2) * (v(1, 0) * v(2, 1) - v(1, 1) * v(2, 0))
    );
  };
  const all = solve(-1);
  return [solve(0) / all, solve(1) / all, solve(2) / all];
}

/** Which columns of the cliff face the window shows, rocks in front of them counted. */
function seenColumns(world: World, camera: Camera, width: number, height: number): boolean[] {
  const eye = eyeOf(camera);
  return Array.from({ length: NX }, (_, column) => {
    const x = column + 0.5;
    const y = GOOD.height;
    // Just in front of the face.
    const row = faceRow(world, column) - 0.05;
    const at = camera.project(x, y, row);
    if (at.x < 0 || at.x > width || at.y < 0 || at.y > height) return false;
    const way = [eye[0] - x, eye[1] - y, eye[2] - row] as const;
    const length = Math.hypot(...way);
    for (let far = 0.25; far < length; far += 0.25) {
      const px = Math.floor(x + (way[0] * far) / length);
      const py = y + (way[1] * far) / length;
      const pz = Math.floor(row + (way[2] * far) / length);
      if (py > 50 || px < 0 || px >= NX || pz < 0) break;
      if (world.rock[pz * NX + px]! > py) return false;
    }
    return true;
  });
}

/**
 * The most good spots that can be seen at once and are different from each other, with the camera
 * as it stands.
 */
export function visibleSpots(
  world: World,
  spots: readonly Spot[],
  camera: Camera,
  width: number,
  height: number,
): Spot[] {
  const seen = seenColumns(world, camera, width, height);
  const visible = spots.filter((spot) => {
    let first: { x: number; y: number } | null = null;
    let last = { x: 0, y: 0 };
    let count = 0;
    for (let x = spot.from; x < spot.to; x++) {
      if (!seen[x]) continue;
      last = camera.project(x + 0.5, GOOD.height, faceRow(world, x));
      first ??= last;
      count++;
    }
    return (
      count >= (spot.to - spot.from) * GOOD.share &&
      Math.hypot(last.x - first!.x, last.y - first!.y) >= GOOD.pixels
    );
  });
  // From left to right, taking each that is far enough from the one before, gives the most.
  const different: Spot[] = [];
  for (const spot of visible.sort((a, b) => middleOf(a) - middleOf(b))) {
    const before = different.at(-1);
    if (!before || middleOf(spot) - middleOf(before) > GOOD.apart) different.push(spot);
  }
  return different;
}
