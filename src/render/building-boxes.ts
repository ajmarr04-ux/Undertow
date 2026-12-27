import { TICKS_PER_SECOND } from '../sim/constants';
import { makeBuilding } from '../sim/building-shapes';
import type { BuildingsContent } from '../sim/content';
import { latticeHash, mixSeed } from '../sim/noise';
import { createRandom, seedRandom } from '../sim/random';
import type { GameState } from '../sim/state';
import { mostWood } from '../sim/wood';
import { BoxWriter } from './box-writer';
import type { BuildingsLook, Colour, ViewContent } from './content';
import type { Finds } from './finds';
import { HamletBoxes, MOST_HAMLET_BOXES } from './hamlet-boxes';
import { LINK_BOXES, LinkBoxes } from './link-boxes';

// Buildings, the smoke of their chimneys and the wood that floats, as boxes that can be longer than wide and lie
// at any angle. How a building looks follows from the numbers it has in the state, and is worked out once. Smoke and
// lit windows are only there while somebody lives in it. What else belongs to a hamlet is in hamlet-boxes.ts,
// and what is in the wall in link-boxes.ts.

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
  content.most * (boxes + smoke.puffs) + mostWood(content) * PIECE + MOST_HAMLET_BOXES + LINK_BOXES;

interface Shape {
  /** Place, size, colour and one of the marks above for each box. */
  readonly boxes: Float32Array;
  /** Where the smoke comes out, or null. */
  readonly chimney: readonly [number, number, number] | null;
}

const rng = createRandom();

/** Draws what is on one coast. It keeps the shapes, so there is one of it for each picture. */
export class BuildingBoxes extends BoxWriter {
  private readonly content: BuildingsContent;
  private readonly look: BuildingsLook;
  private readonly names: readonly string[];
  private readonly shapes = new Map<number, Shape>();
  private readonly hamlets: HamletBoxes;
  private readonly link: LinkBoxes | null;

  constructor(content: BuildingsContent, look: BuildingsLook, hamlets: ViewContent['hamlets'], wall?: ViewContent['wall']) {
    super();
    this.link = wall ? new LinkBoxes(wall) : null;
    this.hamlets = new HamletBoxes(hamlets);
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

  /** Writes all boxes for WebGL into `out`, and returns how many there are. With `still` nothing sways or drifts. */
  write(state: GameState, still: boolean, out: Float32Array, finds?: Finds): number {
    this.out = out;
    this.count = 0;
    const { buildings } = state;
    for (let k = 0; k < buildings.count; k++) this.writeBuilding(state, k, still ? 0 : state.tick / TICKS_PER_SECOND);
    this.writeWood(state);
    this.hamlets.write(state, still ? 0 : state.tick / TICKS_PER_SECOND, this);
    this.link?.write(state, this);
    finds?.write(state, still, this, this.turn);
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
