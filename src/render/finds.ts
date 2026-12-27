import { NX, NZ, SEA, TICKS_PER_SECOND } from '../sim/constants';
import { NO_HAMLET } from '../sim/keepsakes';
import type { SimEvent } from '../sim/sim';
import type { GameState } from '../sim/state';
import type { BoxWriter } from './box-writer';
import type { Keepsake, KeepsakesLook } from './content';

// What a town has left behind comes up where it stood, turns a little on the water for a while, and is gone to the
// shelf. It is not part of the state of the game.

/** More than this at once are not shown. They are on the shelf all the same. */
const MOST = 8;

interface Find {
  readonly keepsake: Keepsake;
  /** Its column, and its row of the land, which does not slide. */
  readonly x: number;
  row: number;
  age: number;
}

/** The most boxes that can be written. */
export const findBoxCount = ({ sets }: KeepsakesLook): number =>
  MOST * Math.max(...sets.flat().map(({ boxes }) => boxes.length));

export class Finds {
  private readonly content: KeepsakesLook;
  private readonly found: Find[] = [];
  /** How far the land had slid after the last step. */
  private offset = 0;

  constructor(content: KeepsakesLook) {
    this.content = content;
  }

  /** How many are in the bay. */
  get count(): number {
    return this.found.length;
  }

  clear(): void {
    this.found.length = 0;
  }

  /** Follows one step of the game. */
  step({ hamlets, offset, crossing }: GameState, events: readonly SimEvent[]): void {
    const { found, content } = this;
    // The rows of a new coast are counted from its own beginning.
    if (events.some(({ type }) => type === 'opens')) for (const find of found) find.row += offset - this.offset;
    this.offset = offset;
    const { seconds, apart } = content.look;
    for (const find of found) find.age++;
    while (found.length > 0 && found[0]!.age >= seconds * TICKS_PER_SECOND) found.shift();
    let beside = 0;
    for (const event of events) {
      if (event.type !== 'keepsake' || found.length >= MOST) continue;
      const set = content.sets[0]!.length;
      const keepsake = content.sets[Math.floor(event.keepsake / set)]![event.keepsake % set]!;
      // One to the left of where the hamlet stood, the next to the right, and so on outward.
      const aside = (beside % 2 === 0 ? -1 : 1) * (Math.floor(beside / 2) + 0.5) * apart;
      beside++;
      const k = event.hamlet;
      const [middle, front] = k === NO_HAMLET ? [crossing.link.x, crossing.wall] : [hamlets.x[k]!, hamlets.row[k]!];
      const x = Math.max(apart, Math.min(NX - apart, middle + aside));
      found.push({ keepsake, x, row: Math.min(front + 2, offset + NZ - 2), age: 0 });
    }
  }

  /** Writes their boxes. With `still` they are where they will be, and do not move. */
  write({ world, offset }: GameState, still: boolean, writer: BoxWriter, turn: Float64Array): void {
    const { paints, look } = this.content;
    const { seconds, size, rise, glow } = look;
    for (const { keepsake, x, row, age } of this.found) {
      const time = age / TICKS_PER_SECOND;
      const z = Math.max(0, row - offset);
      const i = Math.floor(z) * NX + Math.floor(x);
      const up = still ? 1 : Math.min(1, time / 1.5);
      // The last second it shrinks to nothing.
      const scale = size * (still ? 1 : Math.max(0, Math.min(1, seconds - time)));
      writer.at[0] = x;
      writer.at[1] = Math.max(SEA, world.bed[i]! + world.water[i]!) + rise * up * (2 - up) + (still ? 0 : 0.4 * Math.sin(2 * time));
      writer.at[2] = z;
      const yaw = still ? 0 : 0.45 * Math.sin(1.3 * time);
      turn[0] = turn[2] = 0;
      turn[1] = Math.sin(yaw / 2);
      turn[3] = Math.cos(yaw / 2);
      const wide = Math.max(...keepsake.boxes.map((box) => box[0] + box[3]));
      for (const [bx, by, bz, w, h, d, paint] of keepsake.boxes) {
        const colour = paints[paint]!;
        writer.add(
          (bx + w / 2 - wide / 2) * scale, (by + h / 2) * scale, (bz + d / 2) * scale,
          w * scale, h * scale, d * scale, colour[0]!, colour[1]!, colour[2]!, glow, 0,
        );
      }
    }
  }
}
