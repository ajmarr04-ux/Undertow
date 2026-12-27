import { NX } from '../sim/constants';
import type { GameState } from '../sim/state';
import { wallRow } from '../sim/wall';
import type { BoxWriter } from './box-writer';
import type { Colour, ViewContent } from './content';

// The iron link in the wall. It lies flat, with one half out over the sea. The state says where it is.

/** How thick the iron is, and how far the ends of a side are cut off for a round corner. */
const THICK = 6;
const CORNER = 7;
/** A band of rust goes around each side so far from its middle, and it is so wide. */
const BAND = 3.5;
const RUST = 2;
/** How far it turns over while it falls, in radians. */
const TURNS = 0.55;

export const LINK_BOXES = 14;

export class LinkBoxes {
  private readonly content: ViewContent['wall'];

  constructor(content: ViewContent['wall']) {
    this.content = content;
  }

  write(state: GameState, writer: BoxWriter): void {
    const { crossing: { link, wall }, world } = state;
    if (link.age === 0 && (wall === 0 || wallRow(state) >= state.world.rock.length / NX)) return;
    const { wide, long, bottom } = this.content.link;
    const { iron, rust } = this.content.look;
    const row = link.age === 0 ? wall - state.offset : link.z;
    writer.at.set([link.x, link.y + THICK / 2, row]);
    const ground = world.floor[Math.max(0, Math.floor(row)) * NX + link.x]!;
    const falls = link.down > 0 ? Math.min(1, Math.max(0, (bottom - link.y) / (bottom - ground))) : 0;
    writer.lean(TURNS * Math.sin(Math.PI * falls), 0, -1);
    const add = (x: number, z: number, w: number, d: number, colour: Colour, high = THICK): void =>
      writer.add(x, 0, z, w, high, d, colour[0]!, colour[1]!, colour[2]!, 0, 0);
    const side = wide / 2 - THICK / 2;
    const end = long / 2 - THICK / 2;
    for (const way of [-1, 1]) {
      add(way * side, 0, THICK, long - 2 * CORNER, iron);
      add(0, way * end, wide - 2 * CORNER, THICK, iron);
      for (const other of [-1, 1]) {
        // The corner in two steps.
        add(way * (side - 1), other * (end - 2.5), THICK, 5, iron, THICK - 0.1);
        add(way * (side - 3.5), other * (end - 1), THICK, THICK, iron, THICK - 0.2);
      }
      add(way * side, -long / 4 - BAND, THICK + 0.5, RUST, rust, THICK + 0.5);
    }
  }
}
