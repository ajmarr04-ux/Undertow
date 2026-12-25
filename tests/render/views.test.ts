import { describe, expect, it } from 'vitest';
import { content, screen, view } from '../../src/content';
import { Camera } from '../../src/render/camera';
import { MOON_Y, NX, Z0 } from '../../src/sim/constants';

const SIZES = [[390, 760], [402, 874], [1280, 800], [360, 640], [844, 390], [768, 1024]] as const;
const VIEWS = ['along', 'corner', 'facing'] as const;
/** Every change there is: where it starts, and to which side it goes. */
const CHANGES = [['along', 1], ['corner', -1], ['corner', 1], ['facing', -1]] as const;
const EVERY = SIZES.flatMap(([w, h]) => VIEWS.map((name) => [name, w, h] as const));
/** 450 ms in steps of 1/60 s. */
const STEPS = 27;
const { edge, pastCliff } = content.moon.range;

const create = (name: string, width: number, height: number): Camera => {
  const camera = new Camera(view.camera, content.moon.range);
  camera.fit(width, height);
  camera.show(name);
  return camera;
};

/** How far a finger that moves by (dx, dy) from (x, y) moves the moon, as the game does it. */
const drag = (camera: Camera, x: number, y: number, dx: number, dy: number): [number, number] => {
  const moved = new Float64Array(2);
  camera.drag(x, y, x + dx, y + dy, moved);
  return [moved[0]! * screen.controls.dragGain, moved[1]! * screen.controls.dragGain];
};

/** The way on screen from the moon to the cliff, of length 1. */
const towardCliff = (camera: Camera, x: number, row: number): { x: number; y: number } => {
  const from = camera.project(x, MOON_Y, row);
  const to = camera.project(x, MOON_Y, row + 5);
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  return { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
};

/** Whether the whole moon is in the window. */
const showsMoon = (camera: Camera, x: number, row: number, w: number, h: number): boolean =>
  [-4.4, 4.4].every((side) =>
    [camera.project(x + side, MOON_Y, row), camera.project(x, MOON_Y + side, row)].every(
      (at) => at.x > 0 && at.x < w && at.y > 0 && at.y < h,
    ),
  );

/** Whether the eye stands on the sea's side of the back of the first row, and so of every row. */
const hidesBacks = ({ matrix: m }: Camera): boolean => {
  const at = (x: number, y: number): number[] =>
    [0, 1, 3].map((k) => m[k]! * x + m[k + 4]! * y - m[k + 8]! + m[k + 12]!);
  const [a, b, c] = [at(0, 0), at(1, 0), at(0, 1)] as [number[], number[], number[]];
  const turn =
    a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) -
    a[1]! * (b[0]! * c[2]! - b[2]! * c[0]!) +
    a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!);
  return turn > 0;
};

describe('the three views', () => {
  it('have the order and angles of the spec', () => {
    const { views, firstView, changeSeconds } = view.camera;
    expect(views.map(({ name }) => name)).toEqual(VIEWS);
    const [along, corner, facing] = views as [(typeof views)[0], (typeof views)[0], (typeof views)[0]];
    for (const shape of ['wide', 'tall'] as const) {
      expect(along[shape]).toMatchObject({ yaw: 90, pitch: 35 });
      // The owner's choice after playing, docs/decisions.md 2.6.
      expect(facing[shape]).toMatchObject({ yaw: 0, pitch: 47 });
    }
    expect(corner.wide).toMatchObject({ yaw: 45, pitch: 40 });
    // The owner's choice for tall windows, docs/decisions.md 1.8.
    expect(corner.tall).toMatchObject({ yaw: 65, pitch: 38 });
    expect(firstView).toBe('corner');
    expect(new Camera(view.camera, content.moon.range).view).toBe('corner');
    expect(changeSeconds).toBe(0.45);
  });

  it.each(EVERY)('%s: a drag toward the cliff moves the moon toward the cliff, at %i x %i', (name, w, h) => {
    const camera = create(name, w, h);
    for (const x of [120, 200, 40]) {
      camera.follow(x);
      for (const row of [edge, 30, Z0]) {
        // With the finger on the moon, the moon goes straight there and as far as the finger.
        const from = camera.project(x, MOON_Y, row);
        const to = camera.project(x, MOON_Y, row + 8);
        const [columns, rows] = drag(camera, from.x, from.y, to.x - from.x, to.y - from.y);
        expect(columns).toBeCloseTo(0, 2);
        expect(rows).toBeCloseTo(8 * screen.controls.dragGain, 2);
        // A drag can start anywhere in the window, and the same way on screen is still the cliff.
        const way = towardCliff(camera, x, row);
        for (let px = 0; px <= w; px += w / 8) {
          for (let py = 0; py <= h; py += h / 8) {
            expect(drag(camera, px, py, way.x * 8, way.y * 8)[1], `from ${px}, ${py}`).toBeGreaterThan(0.3);
            expect(drag(camera, px, py, -way.x * 8, -way.y * 8)[1], `from ${px}, ${py}`).toBeLessThan(-0.3);
          }
        }
      }
    }
  });

  it.each(SIZES)('have the cliff on the right, up to the right, and up, at %i x %i', (w, h) => {
    const [along, corner, facing] = VIEWS.map((name) => towardCliff(create(name, w, h), 120, 30));
    expect(along!.x).toBeCloseTo(1, 6);
    expect(corner!.x).toBeGreaterThan(0.4);
    expect(corner!.y).toBeLessThan(-0.2);
    expect(facing!.y).toBeCloseTo(-1, 6);
  });

  it.each(EVERY)('%s: keeps the whole moon in the window wherever it goes, at %i x %i', (name, w, h) => {
    const camera = create(name, w, h);
    for (const x of [120, 160, NX - edge, 100, 60, edge]) {
      camera.follow(x);
      for (const row of [edge, 30, Z0 + pastCliff]) {
        expect(showsMoon(camera, x, row, w, h), `at ${x}, ${row}`).toBe(true);
      }
    }
  });
});

describe('a change of view', () => {
  it('goes one view at a time and stops at each end', () => {
    const camera = create('corner', 390, 760);
    camera.turn(-1, true);
    expect([camera.view, camera.canTurn(-1), camera.canTurn(1)]).toEqual(['along', false, true]);
    const { matrix } = camera;
    const still = matrix.slice();
    camera.turn(-1, true);
    camera.turn(-1, false);
    camera.step();
    expect(camera.view).toBe('along');
    expect(matrix).toEqual(still);
    camera.turn(1, true);
    expect(camera.view).toBe('corner');
    camera.turn(1, true);
    expect([camera.view, camera.canTurn(-1), camera.canTurn(1)]).toEqual(['facing', true, false]);
    camera.show('from behind');
    expect(camera.view).toBe('facing');
  });

  it.each(CHANGES)('from %s to side %i takes 450 ms, slow at both ends', (name, side) => {
    const camera = create(name, 1280, 800);
    const end = create(name, 1280, 800);
    end.turn(side, true);
    const yaw = (m: Float32Array): number => Math.atan2(-m[3]!, -m[11]!);
    const start = camera.matrix.slice();
    /** How much of the way is done. */
    const share = (): number =>
      (yaw(camera.matrix) - yaw(start)) / (yaw(end.matrix) - yaw(start));
    camera.turn(side, false);
    expect(camera.view).toBe(end.view);
    expect(camera.matrix).toEqual(start);
    const shares = [0];
    for (let t = 1; t <= STEPS; t++) {
      expect(camera.matrix).not.toEqual(end.matrix);
      camera.step();
      shares.push(share());
      expect(shares[t]).toBeGreaterThan(shares[t - 1]!);
    }
    expect(camera.matrix).toEqual(end.matrix);
    expect(shares[1]).toBeLessThan(0.02);
    expect(shares[STEPS - 1]).toBeGreaterThan(0.98);
    camera.step();
    expect(camera.matrix).toEqual(end.matrix);
  });

  it('goes on when the window changes shape halfway', () => {
    const camera = create('facing', 1280, 800);
    camera.turn(-1, false);
    for (let t = 0; t < 12; t++) camera.step();
    camera.fit(390, 760);
    const tall = create('corner', 390, 760);
    expect(camera.matrix).not.toEqual(tall.matrix);
    for (let t = 12; t < STEPS; t++) camera.step();
    expect(camera.matrix).toEqual(tall.matrix);
  });

  it('can turn back halfway, from where it is', () => {
    const camera = create('corner', 390, 760);
    const corner = camera.matrix.slice();
    camera.turn(-1, false);
    for (let t = 0; t < 12; t++) camera.step();
    const half = camera.matrix.slice();
    camera.turn(1, false);
    expect(camera.matrix).toEqual(half);
    for (let t = 0; t < STEPS; t++) camera.step();
    expect(camera.matrix).toEqual(corner);
  });

  it.each(SIZES)('never shows the back of a column or loses the moon, at %i x %i', (w, h) => {
    for (const [name, side] of CHANGES) {
      for (const [x, row] of [[142, edge], [98, edge], [142, 60], [98, 60], [120, 30]] as const) {
        const camera = create(name, w, h);
        camera.follow(x);
        camera.turn(side, false);
        for (let t = 0; t <= STEPS; t++) {
          expect(hidesBacks(camera), `${name}, step ${t}`).toBe(true);
          expect(showsMoon(camera, x, row, w, h), `${name}, step ${t}, ${x}, ${row}`).toBe(true);
          camera.step();
        }
      }
    }
  });

  it.each(SIZES)('never makes a dragged moon jump more than 2 columns, at %i x %i', (w, h) => {
    const ways = Array.from({ length: 8 }, (_, k) => [
      Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4),
    ] as const);
    for (const [name, side] of CHANGES) {
      const before = create(name, w, h);
      const after = create(name, w, h);
      after.turn(side, true);
      const camera = create(name, w, h);
      camera.turn(side, false);
      for (let t = 0; t <= STEPS; t++, camera.step()) {
        for (let x = w / 8; x < w; x += w / 8) {
          for (let y = h / 8; y < h; y += h / 8) {
            // Nothing that only the camera does moves the moon.
            expect(drag(camera, x, y, 0, 0)).toEqual([0, 0]);
            for (const [dx, dy] of ways) {
              // A slow finger, 60 pixels a second.
              expect(Math.hypot(...drag(camera, x, y, dx, dy))).toBeLessThan(2);
              // A fast one, 600 pixels a second, moves the moon farther. Halfway through the change
              // that is no more than it would be in the views on either side.
              const far = (still: Camera): number =>
                Math.hypot(...drag(still, x, y, dx * 10, dy * 10));
              expect(far(camera), `${name} ${side}, step ${t}, ${x}, ${y}, ${dx}, ${dy}`)
                .toBeLessThan(Math.max(far(before), far(after)) + 2);
            }
          }
        }
      }
    }
  });
});
