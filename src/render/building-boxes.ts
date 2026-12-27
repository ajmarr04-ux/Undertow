import { TICKS_PER_SECOND } from '../sim/constants';
import { makeBuilding } from '../sim/building-shapes';
import type { BuildingsContent } from '../sim/content';
import { latticeHash, mixSeed } from '../sim/noise';
import { createRandom, seedRandom } from '../sim/random';
import type { GameState } from '../sim/state';
import { mostWood } from '../sim/wood';
import type { BuildingsLook, Colour } from './content';

// Buildings, the smoke of their chimneys and the wood that floats, as boxes that can be longer than wide and lie
// at any angle. How a building looks follows from the numbers it has in the state, and is worked out once. Smoke and
// lit windows are only there while somebody lives in it, and nobody is ever drawn.

/** Numbers of one box as WebGL reads it: middle, size, colour and how much it shines by itself, and a quaternion. */
export const BOX_NUMBERS = 14;
/** The most boxes that a floating piece has. */
const PIECE = 3;
/** Shapes that are kept before all are forgotten, so that a long game does not collect them. */
const KEPT = 2000;
/** What sways and what is lit, among the numbers of a kept box. */
const SWAYS = 1;
const LIT = 2;
const KEPT_NUMBERS = 10;

/** Most boxes there can be. */
export const buildingBoxCount = (content: BuildingsContent, { smoke }: BuildingsLook['look'], boxes: number): number =>
  content.most * (boxes + smoke.puffs) + mostWood(content) * PIECE;

interface Shape {
  /** Place, size, colour and one of the marks above for each box. */
  readonly boxes: Float32Array;
  /** Where the smoke comes out, or null. */
  readonly chimney: readonly [number, number, number] | null;
}

const rng = createRandom();

/** Draws what is on one coast. It keeps the shapes, so there is one of it for each picture. */
export class BuildingBoxes {
  private readonly content: BuildingsContent;
  private readonly look: BuildingsLook;
  private readonly names: readonly string[];
  private readonly shapes = new Map<number, Shape>();
  private out: Float32Array = new Float32Array(0);
  private count = 0;
  // The way everything in one thing is turned.
  private readonly turn = new Float64Array(4);
  private readonly at = new Float64Array(3);

  constructor(content: BuildingsContent, look: BuildingsLook) {
    this.content = content;
    this.look = look;
    this.names = Object.keys(look.paints);
  }

  /** The colour that everything with that paint has in a building. Things that are `mixed` differ by `n` too. */
  private colourOf(paint: string, look: number, n: number): Colour {
    const colours = this.look.paints[paint]!;
    const other = paint === this.look.look.mixed ? n + 1 : 0;
    return colours[Math.floor(latticeHash(mixSeed(look), this.names.indexOf(paint), other) * colours.length)]!;
  }

  private shapeOf(style: number, size: number, look: number): Shape {
    const key = (look >>> 0) * 65536 + style * 256 + size;
    const kept = this.shapes.get(key);
    if (kept) return kept;
    seedRandom(rng, look);
    const { boxes } = makeBuilding(this.content.styles[style]!, size, rng);
    const smoking = boxes.find(({ smokes }) => smokes);
    const shape: Shape = {
      boxes: new Float32Array(boxes.flatMap(({ paint, at, size, sways }, n) => [
        ...at, ...size, ...this.colourOf(paint, look, n), sways ? SWAYS : paint === 'window' ? LIT : 0,
      ])),
      chimney: smoking ? [smoking.at[0], smoking.at[1] + smoking.size[1], smoking.at[2]] : null,
    };
    if (this.shapes.size >= KEPT) this.shapes.clear();
    this.shapes.set(key, shape);
    return shape;
  }

  /** Turns what follows over by `tilt`, toward column and row (`headX`, `headZ`), around `at`. */
  private lean(tilt: number, headX: number, headZ: number): void {
    const { turn } = this;
    const s = Math.sin(tilt / 2);
    turn[0] = -headZ * s;
    turn[1] = 0;
    turn[2] = -headX * s;
    turn[3] = Math.cos(tilt / 2);
  }

  /**
   * Adds a box. Its middle is given from `at`, and it is turned with everything else, and before that by `sway`
   * around its upper edge.
   */
  private add(
    x: number, y: number, row: number, wide: number, high: number, deep: number,
    red: number, green: number, blue: number, shines: number, sway: number,
  ): void {
    const { out, turn, at } = this;
    const [qx, qy, qz, qw] = turn as unknown as [number, number, number, number];
    let z = -row;
    let up = y;
    let [px, py, pz, pw] = [qx, qy, qz, qw];
    if (sway !== 0) {
      up = y + (high / 2) * (1 - Math.cos(sway));
      z -= (high / 2) * Math.sin(sway);
      const s = Math.sin(sway / 2);
      const c = Math.cos(sway / 2);
      [px, py, pz, pw] = [qx * c + qw * s, qy * c + qz * s, qz * c - qy * s, qw * c - qx * s];
    }
    // The middle turned by the quaternion.
    const tx = 2 * (qy * z - qz * up);
    const ty = 2 * (qz * x - qx * z);
    const tz = 2 * (qx * up - qy * x);
    const to = this.count++ * BOX_NUMBERS;
    out[to] = at[0]! + x + qw * tx + qy * tz - qz * ty;
    out[to + 1] = at[1]! + up + qw * ty + qz * tx - qx * tz;
    out[to + 2] = -at[2]! + z + qw * tz + qx * ty - qy * tx;
    out[to + 3] = wide;
    out[to + 4] = high;
    out[to + 5] = deep;
    out[to + 6] = red;
    out[to + 7] = green;
    out[to + 8] = blue;
    out[to + 9] = shines;
    out[to + 10] = px;
    out[to + 11] = py;
    out[to + 12] = pz;
    out[to + 13] = pw;
  }

  /** Writes all boxes for WebGL into `out`, and returns how many there are. With `still` nothing sways or drifts. */
  write(state: GameState, still: boolean, out: Float32Array): number {
    this.out = out;
    this.count = 0;
    const { buildings } = state;
    for (let k = 0; k < buildings.count; k++) this.writeBuilding(state, k, still ? 0 : state.tick / TICKS_PER_SECOND);
    this.writeWood(state);
    return this.count;
  }

  private writeBuilding({ buildings }: GameState, k: number, time: number): void {
    const { at, content } = this;
    const { lamp, sway } = this.look.look;
    const style = buildings.style[k]!;
    const size = buildings.size[k]!;
    const look = buildings.look[k]!;
    const { boxes, chimney } = this.shapeOf(style, size, look);
    const falls = buildings.falling[k]! > 0;
    const { wide, deep } = content.styles[style]!.sizes[size]!;
    at[0] = falls ? buildings.midX[k]! : buildings.x[k]! + wide / 2;
    at[1] = falls ? buildings.midY[k]! : buildings.base[k]!;
    at[2] = falls ? buildings.midZ[k]! : buildings.z[k]! + deep / 2;
    const home = buildings.home[k] === 1;
    this.lean(buildings.tilt[k]!, buildings.headX[k]!, buildings.headZ[k]!);
    for (let from = 0; from < boxes.length; from += KEPT_NUMBERS) {
      const high = boxes[from + 4]!;
      const mark = boxes[from + 9]!;
      const lit = mark === LIT && home;
      const swings = mark === SWAYS
        ? sway.angle * Math.sin((2 * Math.PI * time) / sway.seconds + buildings.x[k]! * 0.4 + boxes[from]! * 0.7)
        : 0;
      this.add(
        boxes[from]!, boxes[from + 1]! + high / 2, boxes[from + 2]!,
        boxes[from + 3]!, high, boxes[from + 5]!,
        lit ? lamp[0]! : boxes[from + 6]!, lit ? lamp[1]! : boxes[from + 7]!, lit ? lamp[2]! : boxes[from + 8]!,
        lit ? 1 : 0, swings,
      );
    }
    if (home && chimney) this.writeSmoke(chimney, look, time);
  }

  private writeSmoke([x, y, row]: readonly [number, number, number], look: number, time: number): void {
    const { colour, puffs, rise, seconds, size, drift } = this.look.look.smoke;
    const begins = latticeHash(mixSeed(look), 5, 5);
    for (let n = 0; n < puffs; n++) {
      const share = (time / seconds + begins + n / puffs) % 1;
      // It comes out small, swells, and is gone before it is let go of.
      const wide = size * Math.min(1, 0.45 + 2 * share) * Math.min(1, 3 * (1 - share));
      const aside = drift * share * share + 0.35 * Math.sin(6 * share + 6 * begins + n);
      this.add(x + aside, y + 0.4 + rise * share, row, wide, wide, wide, colour[0]!, colour[1]!, colour[2]!, 0.35, 0);
    }
  }

  private writeWood({ wood }: GameState): void {
    const { at, turn, content } = this;
    const { floats, sinks } = content.wood;
    const life = (floats + sinks) * TICKS_PER_SECOND;
    turn[0] = turn[2] = 0;
    for (let k = 0; k < wood.count; k++) {
      at[0] = wood.x[k]!;
      at[1] = wood.y[k]!;
      at[2] = wood.z[k]!;
      turn[1] = Math.sin(wood.turn[k]! / 2);
      turn[3] = Math.cos(wood.turn[k]! / 2);
      // The last second and a half, far down, it shrinks to nothing.
      const scale = Math.max(0, Math.min(1, (life - wood.age[k]!) / (1.5 * TICKS_PER_SECOND)));
      const { boxes } = this.look.pieces[wood.kind[k]!]!;
      for (let n = 0; n < boxes.length; n++) {
        const { paint, at: from, size } = boxes[n]!;
        const colour = this.colourOf(paint, wood.look[k]!, k);
        this.add(
          from[0]! * scale, (from[1]! + size[1]! / 2) * scale, from[2]! * scale,
          size[0]! * scale, size[1]! * scale, size[2]! * scale, colour[0]!, colour[1]!, colour[2]!, 0, 0,
        );
      }
    }
  }
}
