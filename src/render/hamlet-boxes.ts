import { CLIFF_TOP, NX, NZ, SEA, TICKS_PER_SECOND } from '../sim/constants';
import type { HamletPlan } from '../sim/hamlet-plan';
import { BELL, BOAT } from '../sim/hamlet-plan';
import { FALLEN, hangs, hasCome, layoutOf, LEAVING, LIVED_IN, NEVER, WITH_BELL, WITH_BOAT } from '../sim/hamlets';
import { stands } from '../sim/jetties';
import type { GameState, World } from '../sim/state';
import type { BoxWriter } from './box-writer';
import type { Colour, ViewContent } from './content';

// What a hamlet has besides its buildings: the fence that its ground begins at, the bell in its frame, boats, the deck
// of its jetty, and everybody who leaves, with a lantern. All of it is where the state says, and nothing here is kept.
// What stands on ground that has gone is not drawn any more.

/** Room for two hamlets with everything that can be in one, everybody on the way, and all decks. */
export const MOST_HAMLET_BOXES = 2400;

/** The sign with the name is on a mast over the bell, so high over the ground. See ui/signs.ts. */
export const SIGN = 11;

/** The top of the ground in a column, or of the slab that falls there. */
const topAt = ({ rock, capTop }: World, x: number, z: number): number => {
  const i = z * NX + x;
  return capTop[i] === 0 ? rock[i]! : capTop[i]!;
};

const onCliff = (world: World, x: number, z: number): boolean =>
  x >= 0 && x < NX && z >= 0 && z < NZ && (world.rock[z * NX + x]! > CLIFF_TOP || world.capTop[z * NX + x]! > CLIFF_TOP);

export class HamletBoxes {
  private readonly content: ViewContent['hamlets'];

  constructor(content: ViewContent['hamlets']) {
    this.content = content;
  }

  /** Adds all of them to what `writer` has. `time` is in seconds, and 0 when nothing is to move by itself. */
  write(state: GameState, time: number, writer: BoxWriter): void {
    const sea = this.content.seas[state.sea]!;
    const { stage } = state.hamlets;
    for (let k = 0; k < sea.hamlets.rows.length; k++) {
      this.writeDeck(state, k, writer);
      if (stage[k] === NEVER || stage[k] === FALLEN || !hasCome(state, k)) continue;
      const layout = layoutOf(state, sea, k);
      this.writeFence(state, k, layout, writer);
      let boat = 0;
      for (let n = 0; n < layout.count; n++) {
        const x = layout.x[n]!;
        const z = state.hamlets.row[k]! - state.offset + layout.z[n]!;
        if (layout.kind[n] === BELL) this.writeBell(state, k, x, z, layout.wide[n]!, time, writer);
        if (layout.kind[n] !== BOAT) continue;
        const colour = this.boatColour(k + boat++);
        if (this.isHere(state, k, x + layout.wide[n]! / 2) && this.stand(state.world, x, z, layout.wide[n]!, layout.deep[n]!, writer)) {
          this.writeBoat(0, colour, writer);
        }
      }
    }
    this.writeLanterns(state, time, writer);
  }

  private boatColour(n: number): Colour {
    const { boats } = this.content.look;
    return boats[n % boats.length]!;
  }

  /** Whether nobody has taken the boat in hamlet `k` that lies around column `x`. */
  private isHere({ hamlets: { stage, lanterns } }: GameState, k: number, x: number): boolean {
    if (stage[k] !== LEAVING) return stage[k] === LIVED_IN;
    for (let n = 0; n < lanterns.count; n++) {
      if (lanterns.hamlet[n] === k && lanterns.kind[n] === WITH_BOAT && lanterns.x[n] === x) return lanterns.wait[n]! > 0;
    }
    return false;
  }

  /** Puts the writer on the ground in the middle of a place on the cliff. Returns whether all of that is there. */
  private stand(world: World, x: number, z: number, wide: number, deep: number, writer: BoxWriter): boolean {
    if (z + deep > NZ) return false;
    let top = -Infinity;
    for (let row = z; row < z + deep; row++) {
      for (let c = x; c < x + wide; c++) {
        if (!onCliff(world, c, row)) return false;
        top = Math.max(top, topAt(world, c, row));
      }
    }
    writer.at.set([x + wide / 2, top, z + deep / 2]);
    writer.lean(0, 0, 0);
    return true;
  }

  private box(
    writer: BoxWriter, colour: Colour, x: number, bottom: number, row: number, wide: number, high: number, deep: number,
    shines = 0,
  ): void {
    writer.add(x, bottom + high / 2, row, wide, high, deep, colour[0]!, colour[1]!, colour[2]!, shines, 0);
  }

  // The fence.

  private writeFence({ world, hamlets, offset, sea }: GameState, k: number, { left, right, back }: Readonly<HamletPlan>, writer: BoxWriter): void {
    const { look, seas } = this.content;
    const step = look.fenceStep;
    const { aside } = seas[sea]!.hamlets;
    const front = hamlets.row[k]! - offset;
    const from = left - aside;
    const to = from + Math.ceil((right + aside - from) / step) * step;
    // It is open in the middle, where the path to the shore was.
    const gate = from + Math.round((hamlets.x[k]! - from) / step) * step;
    for (let x = from; x <= to; x += step) {
      this.writePost(world, x, front, writer);
      if (x < to && x !== gate) this.writeRail(world, x, front, step, 0, writer);
    }
    for (let z = front; z < front + back; z += step) {
      for (const x of [from, to]) {
        this.writeRail(world, x, z, 0, step, writer);
        this.writePost(world, x, z + step, writer);
      }
    }
  }

  private writePost(world: World, x: number, z: number, writer: BoxWriter): void {
    if (!onCliff(world, x, z)) return;
    writer.at.set([x + 0.5, topAt(world, x, z), z + 0.5]);
    writer.lean(0, 0, 0);
    this.box(writer, this.content.look.fence, 0, -0.5, 0, 0.55, 2.3, 0.55);
  }

  /** A rail from one post to the next, `wide` columns or `deep` rows on. It goes up and down with the ground. */
  private writeRail(world: World, x: number, z: number, wide: number, deep: number, writer: BoxWriter): void {
    if (!onCliff(world, x, z) || !onCliff(world, x + wide, z + deep)) return;
    const here = topAt(world, x, z);
    const there = topAt(world, x + wide, z + deep);
    const long = wide + deep;
    writer.at.set([x + wide / 2 + 0.5, (here + there) / 2, z + deep / 2 + 0.5]);
    const falls = Math.atan2(here - there, long);
    writer.lean(Math.abs(falls), wide > 0 ? Math.sign(falls) : 0, deep > 0 ? Math.sign(falls) : 0);
    const stretched = long / Math.cos(falls);
    const { fence } = this.content.look;
    this.box(writer, fence, 0, 0.9, 0, wide > 0 ? stretched : 0.3, 0.4, deep > 0 ? stretched : 0.3);
  }

  // The bell.

  private writeBell(state: GameState, k: number, x: number, z: number, wide: number, time: number, writer: BoxWriter): void {
    const { frame, roof, swing } = this.content.look;
    if (!this.stand(state.world, x, z, wide, 2, writer)) return;
    const half = wide / 2 - 0.6;
    for (const side of [-half, half]) this.box(writer, frame, side, -0.5, 0, 0.7, 6.5, 0.7);
    this.box(writer, frame, 0, 5.4, 0, wide - 0.4, 0.6, 0.6);
    this.box(writer, roof, 0, 6, 0, wide + 0.6, 0.5, 2.2);
    this.box(writer, roof, 0, 6.5, 0, wide - 0.4, 0.5, 1.2);
    this.box(writer, frame, 0, 7, 0, 0.4, SIGN - 7, 0.4);
    if (!hangs(state.hamlets, k)) return;
    const { seconds } = this.content.seas[state.sea]!.hamlets.bell;
    const rings = state.hamlets.stage[k] === LEAVING && time > 0;
    // It swings to one side and back between two strokes, and strikes where it is farthest.
    const angle = rings ? swing * Math.cos((Math.PI * state.hamlets.rung[k]!) / (seconds * TICKS_PER_SECOND)) : 0;
    this.writeBellAt(5.4, angle, writer);
  }

  /** A bell that hangs `top` over the place of the writer, and swings along the coast. */
  private writeBellAt(top: number, angle: number, writer: BoxWriter): void {
    const { bell, frame } = this.content.look;
    writer.at[1]! += top;
    writer.lean(Math.abs(angle), Math.sign(angle), 0);
    this.box(writer, bell, 0, -1.5, 0, 1.2, 1.5, 1.2, 0.25);
    this.box(writer, bell, 0, -2.1, 0, 1.8, 0.6, 1.8, 0.25);
    this.box(writer, frame, 0, -2.6, 0, 0.5, 0.5, 0.5);
  }

  // Boats.

  /** A boat whose keel is at the height `bottom`. */
  private writeBoat(bottom: number, colour: Colour, writer: BoxWriter): void {
    const { rim, frame } = this.content.look;
    this.box(writer, colour, 0, bottom, 0, 3.6, 0.5, 1.2);
    for (const side of [-0.75, 0.75]) {
      this.box(writer, colour, 0, bottom + 0.4, side, 4, 0.8, 0.3);
      this.box(writer, rim, 0, bottom + 1.1, side, 4.2, 0.25, 0.4);
    }
    for (const end of [-2.1, 2.1]) {
      this.box(writer, colour, end, bottom + 0.4, 0, 0.5, 1.2, 1.3);
      this.box(writer, rim, end, bottom + 1.5, 0, 0.6, 0.25, 0.9);
    }
    this.box(writer, frame, 0.3, bottom + 0.8, 0, 0.5, 0.2, 1.3);
  }

  // The jetty.

  private writeDeck({ sea, hamlets: { jetties } }: GameState, k: number, writer: BoxWriter): void {
    if (jetties.posts[k] === 0) return;
    const { posts, above } = this.content.seas[sea]!.hamlets.jetty;
    const { deck: colour } = this.content.look;
    writer.at.set([jetties.x[k]!, SEA + above, jetties.z[k]!]);
    writer.lean(0, 0, 0);
    for (let n = 0; n < posts.length; n++) {
      if (!stands(jetties, k, n)) continue;
      const [column, row, wide, deep] = posts[n]!.deck as [number, number, number, number];
      // A board for each row, with a gap between them.
      for (let r = 0; r < deep; r++) {
        const shade = 0.9 + 0.1 * ((row + r) % 2);
        writer.add(
          column + wide / 2, 0.2, row + r + 0.5, wide, 0.4, 0.86,
          colour[0]! * shade, colour[1]! * shade, colour[2]! * shade, 0, 0,
        );
      }
    }
  }

  // Those who leave.

  private writeLanterns({ world, hamlets: { lanterns } }: GameState, time: number, writer: BoxWriter): void {
    const { cloaks, lantern, gleam, frame, stride } = this.content.look;
    for (let n = 0; n < lanterns.count; n++) {
      if (lanterns.wait[n]! > 0) continue;
      const x = lanterns.x[n]!;
      const z = lanterns.z[n]!;
      const look = lanterns.look[n]!;
      const walk = time === 0 ? 0 : Math.abs(Math.sin((Math.PI * z) / stride + look));
      writer.at.set([x, topAt(world, Math.floor(x), Math.min(NZ - 1, Math.floor(z))), z]);
      writer.lean(0, 0, 0);
      const cloak = cloaks[look % cloaks.length]!;
      const up = 0.25 * walk;
      this.box(writer, gleam, 0, 0.02, 0, 2.6, 0.08, 2.6, 0.45);
      this.box(writer, cloak, 0, up, 0, 0.9, 1.5, 0.8);
      this.box(writer, cloak, 0, 1.5 + up, 0, 0.6, 0.6, 0.6);
      const side = look % 2 === 0 ? 0.75 : -0.75;
      this.box(writer, frame, side, 1.6 + up, -0.2, 0.2, 0.2, 0.9);
      this.box(writer, lantern, side, 0.75 + up, -0.5, 0.65, 0.8, 0.65, 1);
      if (lanterns.kind[n] === WITH_BOAT) this.writeBoat(2.2 + up, this.boatColour(look), writer);
      if (lanterns.kind[n] === WITH_BELL) {
        this.box(writer, frame, 0, 2.6 + up, 0, 2.6, 0.25, 0.25);
        this.writeBellAt(2.6 + up, 0, writer);
      }
    }
  }
}
