import { DT, MOON_Y, NX, NZ, SEA, Z0 } from '../sim/constants';
import type { MoonContent } from '../sim/content';
import type { CameraContent, Framing } from './content';

// Ported from the prototype. The picture's space has x along the coast, y up, and z toward the
// viewer, so row 10 of the bay is at z = -10.

type Vector = readonly [x: number, y: number, z: number];

const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const radians = (degrees: number): number => (degrees * Math.PI) / 180;

/** The directions of the picture: right, up, and back to the eye. */
const axes = (yaw: number, pitch: number): readonly [right: Vector, up: Vector, back: Vector] => [
  [Math.cos(yaw), 0, -Math.sin(yaw)],
  [-Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), -Math.cos(yaw) * Math.sin(pitch)],
  [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)],
];

/**
 * How far the camera is from its last place, for a moon that is `far` from its own. Far away it is
 * the same. From twice `rest` on the camera slows down evenly, and it stops `rest` short.
 */
const soften = (far: number, rest: number): number => {
  if (rest <= 0 || far >= 2 * rest) return far;
  const left = Math.max(0, far);
  return rest + (left * left) / (4 * rest);
};

/** A framing on the way from one to another. */
const between = (a: Framing, b: Framing, share: number): Framing => {
  const mix = (from: number, to: number): number => from + (to - from) * share;
  return {
    yaw: mix(a.yaw, b.yaw),
    pitch: mix(a.pitch, b.pitch),
    lookAt: { y: mix(a.lookAt.y, b.lookAt.y), row: mix(a.lookAt.row, b.lookAt.row) },
    aside: mix(a.aside, b.aside),
    across: mix(a.across, b.across),
    upright: mix(a.upright, b.upright),
  };
};

/**
 * One of a few fixed views, or the way from one to the next. The shape of the window sets how each
 * is framed. Apart from a change of view, the camera only ever slides along the coast.
 */
export class Camera {
  /** Turns a place in the bay into a place in the picture. For WebGL, by columns. */
  readonly matrix = new Float32Array(16);
  /** The column in the middle of the view. */
  middle = NX / 2;
  /** The view has gone along the coast without the moon, and is not back yet. */
  private wandering = false;
  /** Where the moon is, as far as the camera has been told. */
  private moonX = NX / 2;
  /** How far the moon can be from the middle at the left and right end of the coast. */
  private roomLeft = 0;
  private roomRight = 0;
  /** The window, in CSS pixels. */
  private width = 1;
  private height = 1;
  /** Half the width and height of the picture at a distance of 1. */
  private tanX = 1;
  private tanY = 1;
  /** How far the whole picture is pushed aside, in CSS pixels. */
  private pushX = 0;
  private pushY = 0;
  /** The chosen view, as its place in the list. During a change, the one it turns to. */
  private chosen: number;
  /** How the coast is framed now. During a change it lies between two views. */
  private framing: Framing;
  /** From the place looked at to the eye, without the step aside. */
  private distance = 1;
  private right: Vector = [1, 0, 0];
  private up: Vector = [0, 1, 0];
  private back: Vector = [0, 0, 1];
  /** What `look` found: the eye, and the way it looks. */
  private readonly eye = new Float64Array(3);
  private readonly ray = new Float64Array(3);
  /** A change of view, or null when there is none. `done` goes from 0 to 1. */
  private change: { readonly from: Framing; done: number } | null = null;
  private readonly content: CameraContent;
  private readonly range: MoonContent['range'];

  constructor(content: CameraContent, range: MoonContent['range']) {
    this.content = content;
    this.range = range;
    this.chosen = content.views.findIndex(({ name }) => name === content.firstView);
    this.framing = this.target;
    this.fit(1, 1);
  }

  /** First of the columns that fill the window. It can lie past the end of the coast. */
  get from(): number {
    return this.middle - this.content.columns / 2;
  }

  /** Name of the chosen view. */
  get view(): string {
    return this.content.views[this.chosen]!.name;
  }

  /** Whether there is another view on that side of the chosen one. */
  canTurn(by: -1 | 1): boolean {
    return this.content.views[this.chosen + by] !== undefined;
  }

  /** Goes to the view of that name at once. A name that is not known changes nothing. */
  show(name: string): void {
    const index = this.content.views.findIndex((view) => view.name === name);
    if (index < 0) return;
    this.chosen = index;
    this.change = null;
    this.frame();
  }

  /** Starts to turn to the next view on that side, or turns at once. Stops at each end. */
  turn(by: -1 | 1, atOnce: boolean): void {
    if (!this.canTurn(by)) return;
    this.chosen += by;
    this.change = atOnce ? null : { from: this.framing, done: 0 };
    this.frame();
  }

  /** Goes on with a change of view, by one step of the game. */
  step(): void {
    const { change } = this;
    if (!change) return;
    change.done += DT / this.content.changeSeconds;
    // Steps of 1/60 s do not add up to exactly 1.
    if (change.done > 1 - 1e-9) this.change = null;
    this.frame();
  }

  /** How the chosen view frames the coast in a window of this shape. */
  private get target(): Framing {
    const { tall, wide } = this.content.views[this.chosen]!;
    return this.width / this.height < this.content.tallBelow ? tall : wide;
  }

  /** The moon can be this far from the middle before the camera follows it. */
  private get slack(): number {
    return (this.content.columns / 2) * this.content.still;
  }

  /** Fits the picture to a window. */
  fit(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.tanY = Math.tan(this.content.halfAngle);
    this.tanX = (this.tanY * this.width) / this.height;
    this.frame();
  }

  /**
   * Turns to the coast, and backs off until the nearby columns and every place the moon can be
   * without moving the view fit. So the moon stays in the window during a change too.
   */
  private frame(): void {
    const { target, change } = this;
    // Eases in and out.
    this.framing = change
      ? between(change.from, target, change.done * change.done * (3 - 2 * change.done))
      : target;
    const { distance, show, columns, ends } = this.content;
    const { framing, tanX, tanY } = this;
    const { lookAt, aside, across, upright } = framing;
    const [right, up, back] = axes(radians(framing.yaw), radians(framing.pitch));

    const fits = (
      far: number, x: number, y: number, row: number, across: number, upright: number,
    ): boolean => {
      const place: Vector = [x, y - lookAt.y, lookAt.row - row];
      const depth = far - dot(place, back);
      return (
        Math.abs(dot(place, right) - aside + (aside / far) * depth) <= across * depth * tanX &&
        Math.abs(dot(place, up)) <= upright * depth * tanY
      );
    };
    const everythingFits = (far: number): boolean => {
      for (const side of [-1, 1]) {
        const edge = (side * columns) / 2;
        if (!fits(far, edge, show.bottom, 0, across, upright)) return false;
        if (!fits(far, edge, SEA, 0, across, upright)) return false;
        if (!fits(far, edge, show.cliffTop, show.cliffBack, across, upright)) return false;
        if (!fits(far, edge, MOON_Y, Z0, across, upright)) return false;
        const x = side * (this.slack + show.moonRadius);
        if (!fits(far, x, MOON_Y, this.range.edge - show.moonRadius, 1, 1)) return false;
        const last = Z0 + this.range.pastCliff + show.moonRadius;
        if (!fits(far, x, MOON_Y, last, 1, 1)) return false;
      }
      return true;
    };
    let near = distance.min;
    let far = distance.max;
    for (let k = 0; k < distance.halvings; k++) {
      const middle = (near + far) / 2;
      if (everythingFits(middle)) far = middle;
      else near = middle;
    }
    this.distance = far;
    /** Whether the whole moon is in this view when it is so far from the middle, on every row. */
    const moonFits = (x: number): boolean => {
      const { range: { edge, pastCliff }, distance } = this;
      const { share } = ends;
      const { moonRadius } = show;
      for (const row of [edge, Z0 + pastCliff]) {
        for (const side of [-moonRadius, moonRadius]) {
          if (!fits(distance, x + side, MOON_Y, row, share, share)) return false;
          if (!fits(distance, x, MOON_Y + side, row, share, share)) return false;
        }
      }
      return true;
    };
    /** At an end the moon may leave the still zone, as far as there is room for it. */
    const room = (side: -1 | 1): number => {
      let most = this.slack;
      let tooFar = columns / 2 - this.range.edge;
      if (moonFits(side * tooFar)) return tooFar;
      for (let k = 0; k < distance.halvings; k++) {
        const middle = (most + tooFar) / 2;
        if (moonFits(side * middle)) most = middle;
        else tooFar = middle;
      }
      return most;
    };
    this.roomLeft = room(-1);
    this.roomRight = room(1);
    this.right = right;
    this.up = up;
    this.back = back;
    if (!this.wandering) this.middle = this.wanted();
    this.place();
  }

  /**
   * Slides along the coast when the moon leaves the middle of the view. Near an end of the coast it
   * comes to rest softly, before the moon does. With `away` it stays where `wander` has taken it, and
   * otherwise it comes back from there.
   */
  follow(moonX: number, away = false): void {
    this.moonX = moonX;
    if (this.wandering && away) return;
    const middle = this.wanted();
    if (middle === this.middle) {
      this.wandering = false;
      return;
    }
    const left = middle - this.middle;
    if (this.wandering && Math.abs(left) > 0.05) this.middle += left * this.content.back;
    else {
      this.wandering = false;
      this.middle = middle;
    }
    this.place();
  }

  /** Slides so many columns along the coast without the moon, until an end of the coast is in view. */
  wander(columns: number): void {
    if (columns === 0) return;
    const { alone } = this.content.ends;
    this.wandering = true;
    this.middle = Math.max(alone, Math.min(NX - alone, this.middle + columns));
    this.place();
  }

  /** Where the middle of the view must be for the moon. Where it is now, if that will do. */
  private wanted(): number {
    const { moonX, slack } = this;
    const { edge } = this.range;
    // Counted from where the camera would be if it followed the moon all the way to the end.
    const left = edge + slack;
    const right = NX - edge - slack;
    const softLeft = this.roomLeft - slack;
    const softRight = this.roomRight - slack;
    const most = left + soften(moonX + slack - left, softLeft);
    const least = right - soften(right - (moonX - slack), softRight);
    const middle = Math.max(least, Math.min(most, this.middle));
    // A view with less room can have gone farther. Turning away from it takes that back.
    return Math.max(left + softLeft, Math.min(right - softRight, middle));
  }

  /** Pushes the whole picture aside, right and down, until it is told otherwise. Drags do not notice. */
  push(x: number, y: number): void {
    if (x === this.pushX && y === this.pushY) return;
    this.pushX = x;
    this.pushY = y;
    this.place();
  }

  /** Writes `matrix`. */
  private place(): void {
    const { right, up, back, matrix, distance, tanX, tanY } = this;
    const { aside, lookAt } = this.framing;
    // The eye stands aside, and the window moves the other way, so the middle stays the middle.
    const lean = aside / distance;
    const near = Math.max(1, distance - this.content.nearer);
    const far = distance + this.content.farther;
    const depth = -(far + near) / (far - near);
    for (let k = 0; k < 3; k++) {
      matrix[k * 4] = (right[k]! - lean * back[k]!) / tanX;
      matrix[k * 4 + 1] = up[k]! / tanY;
      matrix[k * 4 + 2] = depth * back[k]!;
      matrix[k * 4 + 3] = -back[k]!;
    }
    const x = this.middle;
    const y = lookAt.y;
    const z = -lookAt.row;
    // How far the place looked at is from the origin along each axis of the picture.
    const across = right[0] * x + right[1] * y + right[2] * z;
    const upright = up[0] * x + up[1] * y + up[2] * z;
    const toward = back[0] * x + back[1] * y + back[2] * z + distance;
    matrix[12] = (lean * toward - across - aside) / tanX;
    matrix[13] = -upright / tanY;
    matrix[14] = -depth * toward - (2 * far * near) / (far - near);
    matrix[15] = toward;
    for (let k = 0; k < 16; k += 4) {
      matrix[k]! += ((2 * this.pushX) / this.width) * matrix[k + 3]!;
      matrix[k + 1]! -= ((2 * this.pushY) / this.height) * matrix[k + 3]!;
    }
  }

  /**
   * How far the moon must move, in columns and rows, for a finger that moves between two places in
   * the window. The moon's own height is used, so it stays under the finger. Only how
   * the camera stands now counts, so sliding or turning it never moves the moon.
   */
  drag(fromX: number, fromY: number, toX: number, toY: number, out: Float64Array): void {
    this.pick(toX, toY, out);
    const x = out[0]!;
    const row = out[1]!;
    this.pick(fromX, fromY, out);
    out[0] = x - out[0]!;
    out[1] = row - out[1]!;
  }

  /** Which way the coast runs on screen at a place in the window, toward the right end. Length 1. */
  coast(px: number, py: number, out: Float64Array): void {
    this.way(px, py, 1, 0, out);
  }

  /** Which way it is to the cliff on screen, from a place in the window. Length 1. */
  cliff(px: number, py: number, out: Float64Array): void {
    this.way(px, py, 0, 1, out);
  }

  /**
   * How many CSS pixels of the coast slide past the moon for each column, when it is carried to that
   * side. The camera then goes with it, so the moon stays at that end of the still zone.
   */
  slide(side: -1 | 1): number {
    const { edge, pastCliff } = this.range;
    const row = (edge + Z0 + pastCliff) / 2;
    const x = this.middle + side * this.slack;
    const from = this.project(x - 0.5, MOON_Y, row);
    const to = this.project(x + 0.5, MOON_Y, row);
    return Math.hypot(to.x - from.x, to.y - from.y);
  }

  private way(px: number, py: number, columns: number, rows: number, out: Float64Array): void {
    this.pick(px, py, out);
    const column = out[0]!;
    const row = out[1]!;
    const from = this.project(column, MOON_Y, row);
    const to = this.project(column + columns, MOON_Y, row + rows);
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    out[0] = (to.x - from.x) / length;
    out[1] = (to.y - from.y) / length;
  }

  /** The column and row that a place in the window shows, at the height of the moon or at another one. */
  pick(px: number, py: number, out: Float64Array, height = MOON_Y): void {
    this.look(px, py);
    const { eye, ray } = this;
    const far = (height - eye[1]!) / ray[1]!;
    out[0] = eye[0]! + ray[0]! * far;
    out[1] = -(eye[2]! + ray[2]! * far);
  }

  /**
   * The ground that a place in the window shows through the water: its column and row, not rounded.
   * Returns whether there is any. `heightAt` is the top of the ground in a column.
   */
  ground(px: number, py: number, heightAt: (i: number) => number, out: Float64Array): boolean {
    this.look(px, py);
    const { eye, ray } = this;
    // From the height of the moon, which is over everything, down in steps that miss no column.
    if (ray[1]! >= 0) return false;
    const step = 0.2 / Math.hypot(ray[0]!, ray[1]!, ray[2]!);
    for (let far = (MOON_Y - eye[1]!) / ray[1]!; ; far += step) {
      const y = eye[1]! + ray[1]! * far;
      if (y < 0) return false;
      const x = eye[0]! + ray[0]! * far;
      const row = -(eye[2]! + ray[2]! * far);
      if (x < 0 || x >= NX || row < 0 || row >= NZ) continue;
      if (y > heightAt(Math.floor(row) * NX + Math.floor(x))) continue;
      out[0] = x;
      out[1] = row;
      return true;
    }
  }

  /** Works out the ray from the eye through a place in the window. */
  private look(px: number, py: number): void {
    const { right, up, back, distance, eye, ray } = this;
    const { aside, lookAt } = this.framing;
    const x = ((px / this.width) * 2 - 1) * this.tanX - aside / distance;
    const y = (1 - (py / this.height) * 2) * this.tanY;
    const middle = [this.middle, lookAt.y, -lookAt.row] as const;
    for (let k = 0; k < 3; k++) {
      ray[k] = right[k]! * x + up[k]! * y - back[k]!;
      eye[k] = middle[k]! + back[k]! * distance + right[k]! * aside;
    }
  }

  /** Where in the window, in CSS pixels, a place in the bay is seen. */
  project(x: number, y: number, row: number): { x: number; y: number } {
    const m = this.matrix;
    const at = (k: number): number => m[k]! * x + m[k + 4]! * y - m[k + 8]! * row + m[k + 12]!;
    const depth = at(3);
    return {
      x: ((at(0) / depth + 1) / 2) * this.width,
      y: ((1 - at(1) / depth) / 2) * this.height,
    };
  }
}
