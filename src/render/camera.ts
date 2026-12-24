import { MOON_Y, NX, SEA, Z0 } from '../sim/constants';
import type { MoonContent } from '../sim/content';
import type { CameraContent, Framing } from './content';

// Ported from the prototype. The picture's space has x along the coast, y up, and z toward the
// viewer, so row 10 of the bay is at z = -10.

type Vector = readonly [x: number, y: number, z: number];

const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const radians = (degrees: number): number => (degrees * Math.PI) / 180;

/** The Corner view. The shape of the window sets how it turns. It only ever slides along the coast. */
export class Camera {
  /** Turns a place in the bay into a place in the picture. For WebGL, by columns. */
  readonly matrix = new Float32Array(16);
  /** The column in the middle of the view. */
  middle = NX / 2;
  /** The window, in CSS pixels. */
  private width = 1;
  private height = 1;
  /** Half the width and height of the picture at a distance of 1. */
  private tanX = 1;
  private tanY = 1;
  /** How far the whole picture is pushed aside, in CSS pixels. */
  private pushX = 0;
  private pushY = 0;
  /** From the place looked at to the eye. */
  private distance = 1;
  private lookAt: Framing['lookAt'];
  private right: Vector = [1, 0, 0];
  private up: Vector = [0, 1, 0];
  private back: Vector = [0, 0, 1];
  private readonly content: CameraContent;
  private readonly range: MoonContent['range'];

  constructor(content: CameraContent, range: MoonContent['range']) {
    this.content = content;
    this.range = range;
    this.lookAt = content.wide.lookAt;
    this.fit(1, 1);
  }

  /** First of the columns that fill the window. It can lie past the end of the coast. */
  get from(): number {
    return this.middle - this.content.columns / 2;
  }

  /** The moon can be this far from the middle before the camera follows it. */
  private get slack(): number {
    return (this.content.columns / 2) * this.content.still;
  }

  /** Turns to the coast, and backs off until the nearby columns and every place the moon can be without moving the view fit. */
  fit(width: number, height: number): void {
    const { halfAngle, tallBelow, tall, wide, distance, show, columns } = this.content;
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    const shape = this.width / this.height;
    const framing = shape < tallBelow ? tall : wide;
    this.lookAt = framing.lookAt;
    const yaw = radians(framing.yaw);
    const pitch = radians(framing.pitch);
    this.right = [Math.cos(yaw), 0, -Math.sin(yaw)];
    this.up = [-Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), -Math.cos(yaw) * Math.sin(pitch)];
    this.back = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
    this.tanY = Math.tan(halfAngle);
    this.tanX = this.tanY * shape;

    const fits = (x: number, y: number, row: number, across: number, upright: number): boolean => {
      const place: Vector = [x, y - this.lookAt.y, this.lookAt.row - row];
      const depth = this.distance - dot(place, this.back);
      return (
        Math.abs(dot(place, this.right)) <= across * depth * this.tanX &&
        Math.abs(dot(place, this.up)) <= upright * depth * this.tanY
      );
    };
    const everythingFits = (): boolean => {
      for (const side of [-1, 1]) {
        const edge = (side * columns) / 2;
        const { across, upright } = framing;
        if (!fits(edge, show.bottom, 0, across, upright)) return false;
        if (!fits(edge, SEA, 0, across, upright)) return false;
        if (!fits(edge, show.cliffTop, show.cliffBack, across, upright)) return false;
        if (!fits(edge, MOON_Y, Z0, across, upright)) return false;
        const x = side * (this.slack + show.moonRadius);
        if (!fits(x, MOON_Y, this.range.edge - show.moonRadius, 1, 1)) return false;
        if (!fits(x, MOON_Y, Z0 + this.range.pastCliff + show.moonRadius, 1, 1)) return false;
      }
      return true;
    };
    let near = distance.min;
    let far = distance.max;
    for (let k = 0; k < distance.halvings; k++) {
      this.distance = (near + far) / 2;
      if (everythingFits()) far = this.distance;
      else near = this.distance;
    }
    this.distance = far;
    this.place();
  }

  /** Slides along the coast when the moon leaves the middle of the view. */
  follow(moonX: number): void {
    const middle = Math.max(moonX - this.slack, Math.min(moonX + this.slack, this.middle));
    if (middle === this.middle) return;
    this.middle = middle;
    this.place();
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
    const { right, up, back, matrix, distance, tanX, tanY, lookAt } = this;
    const near = Math.max(1, distance - this.content.nearer);
    const far = distance + this.content.farther;
    const depth = -(far + near) / (far - near);
    for (let k = 0; k < 3; k++) {
      matrix[k * 4] = right[k]! / tanX;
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
    matrix[12] = -across / tanX;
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
   * the window. The moon's own height is used, so it stays under the finger. Sliding the camera
   * does not change the answer.
   */
  drag(fromX: number, fromY: number, toX: number, toY: number, out: Float64Array): void {
    this.pick(toX, toY, out);
    const x = out[0]!;
    const row = out[1]!;
    this.pick(fromX, fromY, out);
    out[0] = x - out[0]!;
    out[1] = row - out[1]!;
  }

  /** The column and row that a place in the window shows, at the height of the moon. */
  private pick(px: number, py: number, out: Float64Array): void {
    const { right, up, back, distance, lookAt } = this;
    const x = ((px / this.width) * 2 - 1) * this.tanX;
    const y = (1 - (py / this.height) * 2) * this.tanY;
    const rayX = right[0] * x + up[0] * y - back[0];
    const rayY = right[1] * x + up[1] * y - back[1];
    const rayZ = right[2] * x + up[2] * y - back[2];
    const far = (MOON_Y - lookAt.y - back[1] * distance) / rayY;
    out[0] = this.middle + back[0] * distance + rayX * far;
    out[1] = lookAt.row - back[2] * distance - rayZ * far;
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
