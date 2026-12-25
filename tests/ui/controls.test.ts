import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { content, screen, view } from '../../src/content';
import { Camera } from '../../src/render/camera';
import { MOON_Y, NX } from '../../src/sim/constants';
import { resetMoon, stepMoon, type Moon } from '../../src/sim/moon';
import { Controls } from '../../src/ui/controls';

const SIZES = [[390, 760], [402, 874], [1280, 800], [360, 640], [844, 390], [768, 1024]] as const;
const VIEWS = ['along', 'corner', 'facing'] as const;
const EVERY = SIZES.flatMap(([w, h]) => VIEWS.map((name) => [name, w, h] as const));
const { edge } = content.moon.range;

beforeEach(() => vi.stubGlobal('window', new EventTarget()));
afterEach(() => vi.unstubAllGlobals());

/** The moon, the camera and the player's hand, put together as the game does it. */
class Bay {
  readonly camera = new Camera(view.camera, content.moon.range);
  readonly moon: Moon = { x: 0, z: 0, speedX: 0, speedZ: 0, targetX: 0, targetZ: 0, idle: 0 };
  readonly controls: Controls;
  x = 0;
  y = 0;
  private readonly canvas: EventTarget;
  private readonly width: number;
  private readonly height: number;
  private tick = 0;

  constructor(name: string, width: number, height: number) {
    this.width = width;
    this.height = height;
    this.canvas = Object.assign(new EventTarget(), {
      clientWidth: width,
      clientHeight: height,
      setPointerCapture: () => undefined,
    });
    this.camera.fit(width, height);
    this.camera.show(name);
    resetMoon(this.moon, content.moon);
    this.controls = new Controls(this.canvas as HTMLCanvasElement, this.camera, screen.controls);
  }

  /** The finger never leaves the window. */
  send(type: string, x = this.x, y = this.y): void {
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThan(this.width);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y).toBeLessThan(this.height);
    this.x = x;
    this.y = y;
    const event = Object.assign(new Event(type), { pointerId: 1, button: 0, clientX: x, clientY: y });
    this.canvas.dispatchEvent(event);
  }

  step(): void {
    stepMoon(this.moon, content.moon, this.controls.take(), this.tick++);
    this.camera.step();
    this.camera.follow(this.moon.x);
  }

  rest(steps: number): void {
    for (let t = 0; t < steps; t++) this.step();
  }

  /** Moves the finger in a straight line, 10 pixels a step. */
  move(x: number, y: number): void {
    const from = { x: this.x, y: this.y };
    const steps = Math.ceil(Math.hypot(x - from.x, y - from.y) / 10);
    for (let k = 1; k <= steps; k++) {
      this.send('pointermove', from.x + ((x - from.x) * k) / steps, from.y + ((y - from.y) * k) / steps);
      this.step();
    }
  }

  /** From the middle of the window along the coast, to `margin` pixels from where it runs out. */
  end(side: -1 | 1, margin = 5): readonly [x: number, y: number] {
    const { width, height } = this;
    const way = new Float64Array(2);
    let x = width / 2;
    let y = height / 2;
    for (;;) {
      this.camera.coast(x, y, way);
      const toX = x + side * way[0]!;
      const toY = y + side * way[1]!;
      if (Math.min(toX, width - toX, toY, height - toY) < margin) return [x, y];
      x = toX;
      y = toY;
    }
  }

  expectMoonInWindow(): void {
    const { camera, moon: { x, z } } = this;
    for (const side of [-4.4, 4.4]) {
      for (const at of [camera.project(x + side, MOON_Y, z), camera.project(x, MOON_Y + side, z)]) {
        expect(at.x).toBeGreaterThan(0);
        expect(at.x).toBeLessThan(this.width);
        expect(at.y).toBeGreaterThan(0);
        expect(at.y).toBeLessThan(this.height);
      }
    }
  }
}

describe('a finger that drags along the coast', () => {
  it.each(EVERY)('%s: takes the moon to both ends without letting go, at %i x %i', (name, w, h) => {
    const bay = new Bay(name, w, h);
    bay.send('pointerdown', w / 2, h / 2);
    for (const side of [-1, 1, -1] as const) {
      bay.move(...bay.end(side));
      const goal = side < 0 ? edge : NX - edge;
      let steps = 0;
      const { targetZ } = bay.moon;
      while (Math.abs(bay.moon.x - goal) > 0.01) {
        bay.step();
        bay.expectMoonInWindow();
        expect(bay.moon.targetZ).toBe(targetZ);
        expect(++steps, `steps to ${goal}`).toBeLessThan(6 * 60);
      }
    }
  });

  it.each(EVERY)('%s: carries the moon only at the edge, faster nearer to it, at %i x %i', (name, w, h) => {
    const bay = new Bay(name, w, h);
    const speed = (): number => bay.controls.take().moveX * 60;
    for (const side of [-1, 1] as const) {
      bay.send('pointerdown', w / 2, h / 2);
      const reach = screen.controls.edge.width * Math.min(w, h);
      bay.move(...bay.end(side, reach + 2));
      expect(speed()).toBe(0);
      bay.move(...bay.end(side, reach / 2));
      const half = speed() * side;
      expect(half).toBeGreaterThan(0);
      bay.move(...bay.end(side, 2));
      const most = speed() * side;
      expect(most).toBeGreaterThan(half);
      expect(most).toBeLessThanOrEqual(screen.controls.edge.fastest);
      // A little way back is enough to stop.
      bay.move(...bay.end(side, reach + 2));
      expect(speed()).toBe(0);
      bay.move(...bay.end(side, 2));
      expect(speed()).not.toBe(0);
      bay.send('pointerup');
      expect(speed()).toBe(0);
    }
  });

  it.each(EVERY)('%s: is not carried by a press at the edge, or a swing that reaches it, at %i x %i', (name, w, h) => {
    const bay = new Bay(name, w, h);
    const still = (): void => {
      expect(bay.controls.take()).toMatchObject({ moveX: 0, moveZ: 0 });
    };
    for (const [x, y] of [[2, h / 2], [w - 3, h / 2], [w / 2, 2], [w / 2, h - 3], [2, 2], [w - 3, h - 3]]) {
      bay.send('pointerdown', x, y);
      bay.rest(20);
      still();
      bay.send('pointerup');
    }
    // From the middle straight toward the cliff and the deep, as far as the window goes.
    bay.send('pointerdown', w / 2, h / 2);
    const { x } = bay.moon;
    const from = bay.camera.project(x, MOON_Y, 30);
    const to = bay.camera.project(x, MOON_Y, 31);
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const [wayX, wayY] = [(to.x - from.x) / length, (to.y - from.y) / length];
    for (const side of [1, -1, 1]) {
      let far = 0;
      const inside = (k: number): boolean => {
        const [px, py] = [w / 2 + side * wayX * k, h / 2 + side * wayY * k];
        return Math.min(px, w - px, py, h - py) > 2;
      };
      while (inside(far + 1)) far++;
      bay.move(w / 2 + side * wayX * far, h / 2 + side * wayY * far);
      still();
    }
  });
});

describe('the speed of a moon that is carried', () => {
  /** How fast the coast slides past the moon on screen, in pixels per second, and in columns. */
  const carried = (name: string, w: number, h: number, side: -1 | 1) => {
    const bay = new Bay(name, w, h);
    bay.send('pointerdown', w / 2, h / 2);
    bay.move(...bay.end(side, 3));
    bay.controls.take();
    const carry = bay.controls.take().moveX * 60;
    // The stroke itself is not measured, only the hold. It gets the whole coast, from the other end.
    bay.moon.x = bay.moon.targetX = NX / 2 - side * (NX / 2 - edge);
    bay.moon.speedX = 0;
    bay.camera.follow(bay.moon.x);
    const start = bay.camera.middle;
    const settled = (): boolean =>
      Math.abs(bay.moon.speedX - carry) < Math.abs(carry) / 50 &&
      Math.abs(bay.camera.middle - start) > 5;
    for (let t = 0; t < 180 && !settled(); t++) bay.step();
    expect(settled(), `${name}, ${side}: goes evenly`).toBe(true);
    const { x, z } = bay.moon;
    const { middle } = bay.camera;
    const before = bay.camera.project(x, MOON_Y, z);
    bay.step();
    const after = bay.camera.project(x, MOON_Y, z);
    expect(bay.camera.middle).not.toBe(middle);
    return {
      pixels: Math.hypot(after.x - before.x, after.y - before.y) * 60,
      columns: Math.abs(carry),
    };
  };

  it.each(SIZES)('looks the same in every view and to both sides, at %i x %i', (w, h) => {
    const { slide, fastest } = screen.controls.edge;
    const wanted = slide * Math.min(w, h);
    for (const name of VIEWS) {
      for (const side of [-1, 1] as const) {
        const { pixels, columns } = carried(name, w, h, side);
        const at = `${name}, ${side}: ${pixels.toFixed(0)} of ${wanted.toFixed(0)} px, ${columns.toFixed(0)} columns`;
        expect(pixels, at).toBeLessThan(wanted * 1.2);
        // Where the coast is small on screen, the moon is as fast as it can be.
        if (columns < fastest - 1e-6) expect(pixels, at).toBeGreaterThan(wanted * 0.8);
        else expect(pixels, at).toBeGreaterThan(wanted * 0.45);
      }
    }
  });

  it.each(EVERY)('%s: starts for a drag nearer to the coast than to the cliff on screen, at %i x %i', (name, w, h) => {
    const way = new Float64Array(2);
    const angle = (): number => Math.atan2(way[1]!, way[0]!);
    for (const side of [-1, 1] as const) {
      const bay = new Bay(name, w, h);
      const [x, y] = bay.end(side, 4);
      bay.camera.coast(x, y, way);
      const coast = angle();
      bay.camera.cliff(x, y, way);
      const cliff = angle();
      for (const [share, carries] of [[0, true], [0.4, true], [0.6, false], [1, false]] as const) {
        // A short stroke that ends there, on a line between the two.
        const line = coast + (cliff - coast) * share;
        const [backX, backY] = [side * Math.cos(line) * 40, side * Math.sin(line) * 40];
        const from = [x - backX, y - backY] as const;
        if (Math.min(...from, w - from[0], h - from[1]) < 0) continue;
        bay.send('pointerdown', ...from);
        bay.move(x, y);
        bay.controls.take();
        const { moveX } = bay.controls.take();
        expect(moveX * side > 0, `${share} of the way to the cliff, side ${side}`).toBe(carries);
        bay.send('pointerup');
      }
    }
  });
});

describe('the camera alone', () => {
  it.each(EVERY)('%s: never moves the target of a held moon, at %i x %i', (name, w, h) => {
    const middle = [w / 2, h / 2] as const;
    const places = [middle, [3, 3], [w - 3, 3], [3, h - 3], [w - 3, h - 3], [w - 3, h / 2], [w / 2, h - 3]] as const;
    for (const [x, y] of places) {
      const bay = new Bay(name, w, h);
      bay.send('pointerdown', x, y);
      bay.rest(30);
      const { targetX, targetZ } = bay.moon;
      const { matrix } = bay.camera;
      let last = matrix.slice();
      const moved = (): void => {
        expect(matrix).not.toEqual(last);
        last = matrix.slice();
        stepMoon(bay.moon, content.moon, bay.controls.take(), 0);
        expect([bay.moon.targetX, bay.moon.targetZ]).toEqual([targetX, targetZ]);
      };
      // It slides, shakes, turns and is fitted to another window.
      for (let to = 60; to > edge; to -= 7) {
        bay.camera.follow(to);
        bay.camera.push(to % 3, 2);
        moved();
      }
      for (const side of [1, 1, -1, -1] as const) {
        if (!bay.camera.canTurn(side)) continue;
        bay.camera.turn(side, false);
        for (let t = 0; t < 27; t++) {
          bay.camera.step();
          moved();
        }
      }
      bay.camera.fit(h, w);
      moved();
    }
  });

  it.each(EVERY)('%s: never changes how fast a finger at the edge carries the moon, at %i x %i', (name, w, h) => {
    const bay = new Bay(name, w, h);
    bay.send('pointerdown', w / 2, h / 2);
    bay.move(...bay.end(1, 3));
    const { moveX } = bay.controls.take();
    expect(moveX).toBeGreaterThan(0);
    for (const to of [150, 200, NX - edge, 100, edge]) {
      bay.camera.follow(to);
      expect(bay.controls.take()).toMatchObject({ moveX, moveZ: 0 });
    }
    for (const side of [1, 1, -1, -1] as const) {
      if (!bay.camera.canTurn(side)) continue;
      bay.camera.turn(side, true);
      expect(bay.controls.take()).toMatchObject({ moveX, moveZ: 0 });
    }
    // Turning the view ends it, until the finger drags along the coast again.
    bay.controls.stopCarrying();
    bay.send('pointermove');
    expect(bay.controls.take()).toMatchObject({ held: true, moveX: 0, moveZ: 0 });
  });
});
