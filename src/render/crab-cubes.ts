import { NX, NZ, TICKS_PER_SECOND } from '../sim/constants';
import { CARRIES, DIGS, POURS, RETURNS, SWIMS } from '../sim/crabs';
import type { GameState } from '../sim/state';
import { CUBE_NUMBERS } from './moon-cubes';

// Crabs, what they carry and their burrows, as loose cubes. A crab faces the deep, so its claws, which
// are what a player knows it by, are toward the viewer. It is a good deal larger than life: on a phone
// a voxel is only 4 or 5 pixels.

type Cube = readonly [x: number, y: number, out: number, size: number];
type Paint = readonly [red: number, green: number, blue: number];

const SHELL: Paint = [0.93, 0.33, 0.24];
const CLAW: Paint = [1, 0.52, 0.32];
const LEG: Paint = [0.66, 0.2, 0.2];
const EYE: Paint = [0.1, 0.08, 0.18];
const GRAIN: Paint = [0.95, 0.8, 0.55];
const GOLDEN: Paint = [1, 0.76, 0.2];
const HOLE: Paint = [0.19, 0.12, 0.2];

/** Places are from the middle of the crab, at its feet. `out` is toward the deep. */
const BODY: readonly Cube[] = [[-0.8, 1.05, 0, 1.5], [0.8, 1.05, 0, 1.5], [0, 1.3, 0, 1.6]];
const EYES: readonly Cube[] = [[-0.5, 2.1, 0.65, 0.5], [0.5, 2.1, 0.65, 0.5]];
const CLAWS: readonly Cube[] = [[-2.1, 1.3, 0.9, 1.1], [2.1, 1.3, 0.9, 1.1]];
const TIPS: readonly Cube[] = [[-1.9, 1.9, 1.6, 0.65], [1.9, 1.9, 1.6, 0.65]];
const LEGS: readonly Cube[] = [
  [-1.7, 0.4, -0.9, 0.5], [-1.9, 0.4, 0, 0.5], [1.7, 0.4, -0.9, 0.5], [1.9, 0.4, 0, 0.5],
];
/** The dark mouth of a burrow, flat on the ground, and the sand thrown out of it. */
const MOUTH: readonly (readonly [x: number, z: number])[] = [[0, 0], [-1, 0], [1, 0], [0, 1], [0, -1]];
const RIM: readonly (readonly [x: number, z: number])[] = [[-2, 0], [2, 0], [-1, 1], [1, 1], [-1, -1], [1, -1]];

/** Most cubes that one crab and its burrow take. */
export const CUBES_PER_CRAB =
  BODY.length + EYES.length + CLAWS.length + TIPS.length + LEGS.length + 2 + MOUTH.length + RIM.length;

/** The load is drawn as one cube of so much of its volume. */
const HEAP = 0.42;
const STRIDE = 0.3;
const STRIDES_PER_SECOND = 5;
/** Sand with a larger share of gold than this carries a golden cube on top. */
const GOLD_FROM = 0.04;

let to: Float32Array = new Float32Array(0);
let count = 0;

function add(x: number, y: number, row: number, size: number, [red, green, blue]: Paint): void {
  const at = count++ * CUBE_NUMBERS;
  to[at] = x;
  to[at + 1] = y;
  to[at + 2] = -row;
  to[at + 3] = size;
  to[at + 4] = red;
  to[at + 5] = green;
  to[at + 6] = blue;
}

/**
 * Writes the cubes of all crabs for WebGL into `out` and returns how many there are. Each crab is
 * `scale` times as large. With `still` nothing wriggles, though crabs still walk.
 */
export function crabCubes({ world, crabs, tick }: GameState, scale: number, still: boolean, out: Float32Array): number {
  to = out;
  count = 0;
  const { rock, sand, capTop } = world;
  for (let k = 0; k < crabs.count; k++) {
    const burrowX = crabs.burrowX[k]!;
    if (burrowX >= 0) {
      for (const [list, size, paint, up] of [[MOUTH, 1, HOLE, 0.1], [RIM, 0.8, GRAIN, 0.4]] as const) {
        for (const [dx, dz] of list) {
          const x = burrowX + dx;
          const z = crabs.burrowZ[k]! + dz;
          if (x < 0 || x >= NX || z < 0 || z >= NZ) continue;
          const i = z * NX + x;
          const top = capTop[i] === 0 ? rock[i]! + sand[i]! : capTop[i]!;
          add(x + 0.5, top + up - size / 2, z + 0.5, size, paint);
        }
      }
    }

    const doing = crabs.doing[k]!;
    const walks = doing === CARRIES || doing === RETURNS || doing === SWIMS;
    const beat = still ? 0 : Math.sin((tick / TICKS_PER_SECOND) * 2 * Math.PI * STRIDES_PER_SECOND + k);
    const x = crabs.x[k]!;
    const z = crabs.z[k]!;
    // A swimmer lies low in the water, with its claws up.
    const y = crabs.y[k]! - (doing === SWIMS ? 0.7 : 0);
    const part = ([dx, dy, dz, size]: Cube, paint: Paint, lift = 0): void =>
      add(x + dx * scale, y + (dy + lift) * scale, z - dz * scale, size * scale, paint);
    for (const cube of BODY) part(cube, SHELL);
    for (const cube of EYES) part(cube, EYE);
    const claw = doing === SWIMS ? 0.9 : doing === DIGS ? 0.45 * beat : 0;
    CLAWS.forEach((cube, side) => part(cube, CLAW, side === 0 || doing === SWIMS ? claw : -claw));
    TIPS.forEach((cube, side) => part(cube, CLAW, side === 0 || doing === SWIMS ? claw : -claw));
    LEGS.forEach((cube, leg) => part(cube, LEG, walks ? STRIDE * (leg % 2 === 0 ? beat : -beat) : 0));

    const load = crabs.load[k]!;
    if (load < 0.3) continue;
    const size = Math.cbrt(load * HEAP);
    const rich = crabs.gold[k]! > GOLD_FROM;
    // It tips forward while it is poured out.
    const lean = doing === POURS ? 0.8 : -0.2;
    part([0, 2 + size / 2, lean, size], GRAIN);
    if (rich) part([0.1 * size, 2 + size, lean + 0.2 * size, size * 0.55], GOLDEN);
  }
  return count;
}
