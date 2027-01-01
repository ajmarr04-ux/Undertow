import { NX, SEA } from '../sim/constants';
import type { Ball } from '../sim/ball';
import type { GameState } from '../sim/state';
import type { Held } from './boulder-cubes';
import type { AbrasivesLook, Colour } from './content';
import { CUBE_NUMBERS } from './moon-cubes';

// Stones and the iron ball as loose cubes. A stone is one cube as wide as what is left of it, in the colour of its kind,
// with a chip of its rind, so that it is told from sand. The ball is made of voxels, whose rust turns as it rolls.

/** The voxels on the outside of a ball so wide, from its middle. */
function shellOf(wide: number): readonly (readonly [number, number, number])[] {
  const half = Math.floor(wide / 2);
  const inside = (x: number, y: number, z: number): boolean => x * x + y * y + z * z <= (wide / 2) ** 2;
  const shell: [number, number, number][] = [];
  for (let y = -half; y <= half; y++) {
    for (let z = -half; z <= half; z++) {
      for (let x = -half; x <= half; x++) {
        if (!inside(x, y, z)) continue;
        // The two sides that are never seen are left out.
        if (inside(x - 1, y, z) && inside(x + 1, y, z) && inside(x, y + 1, z) && inside(x, y, z - 1)) continue;
        shell.push([x, y, z]);
      }
    }
  }
  return shell;
}

const CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
/** A flat stone is a plate of so many cubes along its two sides. */
const PLATE = [3, 2] as const;
const PER_STONE = PLATE[0] * PLATE[1];
/** Those of a stone, and the ball on the bed, in the hand and where it will land with its marks. */
export const stoneCubeCount = ({ most, ball }: AbrasivesLook): number =>
  most * PER_STONE + 3 * shellOf(ball.wide).length + CORNERS.length * 3;

export class StoneCubes {
  private readonly look: AbrasivesLook;
  private readonly shell: ReturnType<typeof shellOf>;
  private out: Float32Array = new Float32Array(0);
  private count = 0;

  constructor(look: AbrasivesLook) {
    this.look = look;
    this.shell = shellOf(look.ball.wide);
  }

  private add(x: number, y: number, row: number, size: number, colour: Colour, light: number): void {
    const { out } = this;
    const at = this.count++ * CUBE_NUMBERS;
    out[at] = x;
    out[at + 1] = y;
    out[at + 2] = -row;
    out[at + 3] = size;
    out[at + 4] = colour[0]! * light;
    out[at + 5] = colour[1]! * light;
    out[at + 6] = colour[2]! * light;
  }

  /** Half of them lie along the coast. The edge toward the viewer is light, as broken rock is. */
  private plate(x: number, bottom: number, row: number, wide: number, turned: boolean, colour: Colour, rind: Colour): void {
    const size = wide / PLATE[0];
    for (let n = 0; n < PLATE[0]; n++) {
      for (let m = 0; m < PLATE[1]; m++) {
        const [a, b] = [(n - (PLATE[0] - 1) / 2) * size, (m - (PLATE[1] - 1) / 2) * size];
        const [dx, dz] = turned ? [a, b] : [b, a];
        this.add(x + dx, bottom + size / 2, row + dz, size, (turned ? m : n) === 0 ? rind : colour, 1);
      }
    }
  }

  private ball({ turnX, turnZ }: Ball, x: number, bottom: number, row: number, light: number): void {
    const { colour, rust, wide } = this.look.ball;
    const [cosX, sinX, cosZ, sinZ] = [Math.cos(turnX), Math.sin(turnX), Math.cos(turnZ), Math.sin(turnZ)];
    for (const [dx, dy, dz] of this.shell) {
      // Where this voxel was before the ball rolled.
      const y = dy * cosX + dx * sinX;
      const spotX = Math.round((dx * cosX - dy * sinX) / 2);
      const spotY = Math.round((y * cosZ + dz * sinZ) / 2);
      const spotZ = Math.round((dz * cosZ - y * sinZ) / 2);
      const spot = (spotX * 7 + spotY * 13 + spotZ * 5 + 100) % 4;
      const round = 0.62 + (0.55 * (dy + wide / 2)) / wide;
      this.add(x + dx, bottom + wide / 2 + dy, row + dz, 1.02, spot === 0 ? rust : colour, light * round);
    }
  }

  /** Writes the cubes into `out`: first those that lie in the bay, and then the ball that is carried. */
  write(state: GameState, held: Held | null, out: Float32Array): { onBed: number; carried: number } {
    this.out = out;
    this.count = 0;
    const { stones, ball } = state.abrasives!;
    const { kinds, look: { grows } } = this.look;
    for (let k = 0; k < stones.count; k++) {
      const { colour, rind, flat } = kinds[stones.kind[k]!]!;
      const wide = stones.size[k]! * grows;
      if (flat < 1) {
        this.plate(stones.x[k]!, stones.y[k]!, stones.z[k]!, wide, k % 2 === 0, colour, rind);
        continue;
      }
      const [x, y, z] = [stones.x[k]!, stones.y[k]! + wide / 2, stones.z[k]!];
      this.add(x, y, z, wide, colour, 1);
      // On another corner of each, on the side toward the viewer.
      this.add(x + (k % 2 === 0 ? -0.3 : 0.3) * wide, y + 0.32 * wide, z - 0.32 * wide, wide * 0.5, rind, 1);
    }
    if (ball.out === 1 && !held?.ball) this.ball(ball, ball.x, ball.y, ball.z, 1);
    if (!held?.ball) return { onBed: this.count, carried: 0 };
    const { x, z, rest } = held;
    const { rock, sand } = state.world;
    const heightAt = (column: number, row: number): number => {
      const i = Math.floor(row) * NX + Math.max(0, Math.min(NX - 1, Math.floor(column)));
      return (rock[i] ?? 0) + (sand[i] ?? 0);
    };
    const half = this.look.ball.wide / 2;
    if (rest) {
      this.ball(ball, x + 0.5, heightAt(x, z), z + 0.5, 0.9);
      for (const [dx, dz] of CORNERS) {
        for (const [ax, az] of [[0, 0], [1, 0], [0, 1]] as const) {
          const column = x + 0.5 + dx * (half + 0.5 - ax);
          const row = z + 0.5 + dz * (half + 0.5 - az);
          this.add(column, heightAt(column, row) + 0.5, row, 1, MARKS, 1);
        }
      }
    }
    const onBed = this.count;
    this.ball(ball, x + 0.5, Math.max(SEA, heightAt(x, z)) + this.look.look.above, z + 0.5, rest ? 1 : NO_ROOM);
    return { onBed, carried: this.count - onBed };
  }
}
/** As with boulders. */
const MARKS: Colour = [1, 0.96, 0.78];
const NO_ROOM = 0.42;
