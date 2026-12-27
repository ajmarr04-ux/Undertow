/** Numbers of one box as WebGL reads it: middle, size, colour and how much it shines by itself, and a quaternion. */
export const BOX_NUMBERS = 14;

/** Writes boxes for WebGL, one after another, each group of them around a place of its own. */
export class BoxWriter {
  protected out: Float32Array = new Float32Array(0);
  protected count = 0;
  // The way everything in one thing is turned.
  protected readonly turn = new Float64Array(4);
  /** The place that the boxes are given from: column, height and row. */
  readonly at = new Float64Array(3);

  /** Turns what follows over by `tilt`, toward column and row (`headX`, `headZ`), around `at`. */
  lean(tilt: number, headX: number, headZ: number): void {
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
  add(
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
}
