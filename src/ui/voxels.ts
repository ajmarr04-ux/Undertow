import type { Keepsake, KeepsakesLook } from '../render/content';

// A keepsake drawn flat on a canvas: seen from the front, a little from above and from the right, as cubes. It is
// drawn once, and nothing of it costs anything while the game runs.

/** How far a cube one row farther back is drawn to the right and up, as a share of a cube. */
const BACK = 0.5;
const TOP = 1.18;
const SIDE = 0.64;

/** Draws `keepsake` in the middle of a square of `size` CSS pixels. */
export function drawKeepsake(
  canvas: HTMLCanvasElement, { boxes }: Keepsake, paints: KeepsakesLook['paints'], size: number,
): void {
  const pixels = Math.round(size * (window.devicePixelRatio || 1));
  canvas.width = canvas.height = pixels;
  canvas.style.width = canvas.style.height = `${size}px`;
  const context = canvas.getContext('2d');
  if (!context) return;
  const wide = Math.max(...boxes.map((box) => box[0] + box[3]));
  const high = Math.max(...boxes.map((box) => box[1] + box[4]));
  const deep = Math.max(...boxes.map((box) => box[2] + box[5]));
  const cells = new Map<string, string>();
  for (const [x, y, z, w, h, d, paint] of boxes) {
    for (let i = x; i < x + w; i++) {
      for (let j = y; j < y + h; j++) for (let k = z; k < z + d; k++) cells.set(`${i},${j},${k}`, paint);
    }
  }
  // An even number of pixels for each cube, so that the edges of all of them are sharp.
  const cube = Math.max(2, 2 * Math.floor(pixels / (2 * Math.max(wide + deep * BACK, high + deep * BACK))));
  const step = cube * BACK;
  const left = Math.floor((pixels - wide * cube - deep * step) / 2);
  const top = Math.floor((pixels - high * cube - deep * step) / 2 + deep * step);
  const face = (paint: string, light: number, points: readonly number[]): void => {
    const [r, g, b] = paints[paint]!.map((part) => Math.min(255, Math.round(part * light * 255)));
    context.fillStyle = `rgb(${r}, ${g}, ${b})`;
    context.beginPath();
    for (let n = 0; n < points.length; n += 2) context.lineTo(points[n]!, points[n + 1]!);
    context.fill();
  };
  // From the back to the front, and in each row upward and to the right, so that what is nearer covers the rest.
  for (let z = deep - 1; z >= 0; z--) {
    for (let y = 0; y < high; y++) {
      for (let x = 0; x < wide; x++) {
        const paint = cells.get(`${x},${y},${z}`);
        if (paint === undefined) continue;
        const l = left + x * cube + z * step;
        const t = top + (high - 1 - y) * cube - z * step;
        const r = l + cube;
        const b = t + cube;
        if (!cells.has(`${x},${y + 1},${z}`)) face(paint, TOP, [l, t, l + step, t - step, r + step, t - step, r, t]);
        if (!cells.has(`${x + 1},${y},${z}`)) face(paint, SIDE, [r, t, r + step, t - step, r + step, b - step, r, b]);
        face(paint, 1, [l, t, r, t, r, b, l, b]);
      }
    }
  }
}
