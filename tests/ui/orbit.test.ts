import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { content, screen, seas, view } from '../../src/content';
import { Camera } from '../../src/render/camera';
import { MOON_Y } from '../../src/sim/constants';
import { Sim, type Command } from '../../src/sim/sim';
import { createState } from '../../src/sim/state';
import { Controls } from '../../src/ui/controls';
import { Orbit } from '../../src/ui/orbit';

beforeEach(() => vi.stubGlobal('window', new EventTarget()));
afterEach(() => vi.unstubAllGlobals());

/** A game with the second moon, as src/game.ts puts it together, seen in one view of a phone. */
function rig(name: string) {
  const state = createState(seas[1]!, 1);
  state.upgrades['second.moon'] = 1;
  const sim = new Sim(content, state);
  const camera = new Camera(view.camera, content.moon.range);
  camera.fit(390, 760);
  camera.show(name);
  camera.follow(state.moon.x);
  const commands: Command[] = [];
  const said: boolean[] = [];
  const orbit = new Orbit(state, camera, content.second.orbit, view.second.above, screen.controls.orbit, {
    ask: (command) => commands.push(command),
    editing: (on) => said.push(on),
  });
  const canvas = Object.assign(new EventTarget(), { clientWidth: 390, clientHeight: 760, setPointerCapture: () => undefined });
  const controls = new Controls(canvas as never, camera, screen.controls, null, orbit);
  const send = (type: string, { x, y }: { x: number; y: number }): void => {
    canvas.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, button: 0, clientX: x, clientY: y }));
  };
  const key = (type: 'keydown' | 'keyup', key: string): void => {
    vi.stubGlobal('HTMLTextAreaElement', class {});
    window.dispatchEvent(Object.assign(new Event(type), { key }));
  };
  const step = (steps = 1): string[] => {
    const told: string[] = [];
    for (let t = 0; t < steps; t++) told.push(...sim.step(controls.take(), commands.splice(0)).map(({ type }) => type));
    return told.filter((type) => type === 'orbited');
  };
  /** Where a place of the circle is seen: so far from its middle along the coast and toward the cliff. */
  const seen = (x: number, z: number) => camera.project(x, MOON_Y + view.second.above, z);
  // The moon has just been let go of, so she does not drift yet.
  sim.step({ held: true, moveX: 0, moveZ: 0 }, []);
  return { state, orbit, commands, said, send, key, step, seen, camera, second: state.second };
}

describe.each(['along', 'corner', 'facing'])('the circle of the second moon (%s)', (name) => {
  it('goes with a press inside it, and is asked for once, when that ends', () => {
    const { state, orbit, send, step, seen, second } = rig(name);
    const { targetX, targetZ } = state.moon;
    orbit.toggle();
    send('pointerdown', seen(122, 30));
    send('pointermove', seen(112, 27));
    expect(step(3)).toEqual([]);
    expect([...orbit.shown].map((v) => +v.toFixed(3))).toEqual([110, 25, 17]);
    send('pointerup', seen(112, 27));
    expect(step()).toEqual(['orbited']);
    expect([second.wantX, second.wantZ, second.wantRadius].map((v) => +v.toFixed(3))).toEqual([110, 25, 17]);
    // The first moon stayed.
    expect([state.moon.targetX, state.moon.targetZ]).toEqual([targetX, targetZ]);
  });

  it('is sized by a press on its edge, from any side', () => {
    for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.6, 0.8]] as const) {
      const { orbit, send, step, seen, second } = rig(name);
      orbit.toggle();
      send('pointerdown', seen(120 + 17 * x, 28 + 17 * z));
      send('pointermove', seen(120 + 11 * x, 28 + 11 * z));
      send('pointerup', seen(120 + 11 * x, 28 + 11 * z));
      expect(step()).toEqual(['orbited']);
      expect([second.wantX, second.wantZ, second.wantRadius].map((v) => +v.toFixed(3))).toEqual([120, 28, 11]);
    }
  });

  it('stays over the water, however far the press goes', () => {
    const { orbit, send, step, seen, second } = rig(name);
    const { edge, cliff, most } = content.second.orbit;
    orbit.toggle();
    send('pointerdown', seen(120, 28));
    send('pointermove', seen(120, 80));
    expect(orbit.shown[1]! + orbit.shown[2]!).toBeCloseTo(cliff, 9);
    send('pointermove', seen(120, -40));
    send('pointerup', seen(120, -40));
    step();
    expect(second.wantZ - second.wantRadius).toBeCloseTo(edge, 9);
    send('pointerdown', seen(120 + 17, second.wantZ));
    send('pointermove', seen(120 + 40, second.wantZ));
    send('pointerup', seen(120 + 40, second.wantZ));
    step();
    expect(second.wantRadius).toBe(most);
  });
});

describe('the hands', () => {
  it('outside the circle, and when it is not edited, a press is for the first moon', () => {
    const { state, orbit, send, step, seen } = rig('facing');
    const drag = (x: number, z: number): number => {
      const before = state.moon.targetX;
      send('pointerdown', seen(x, z));
      send('pointermove', seen(x + 5, z));
      send('pointerup', seen(x + 5, z));
      expect(step()).toEqual([]);
      return state.moon.targetX - before;
    };
    expect(drag(120, 28)).toBeGreaterThan(2);
    orbit.toggle();
    expect(drag(150, 28)).toBeGreaterThan(2);
    orbit.toggle();
    expect(drag(120, 28)).toBeGreaterThan(2);
  });

  it('a press that the browser takes away leaves it where it was', () => {
    const { orbit, send, step, seen } = rig('corner');
    orbit.toggle();
    send('pointerdown', seen(120, 28));
    send('pointermove', seen(100, 28));
    expect(orbit.shown[0]).toBeLessThan(105);
    send('pointercancel', seen(100, 28));
    expect([...orbit.shown]).toEqual([120, 28, 17]);
    expect(step()).toEqual([]);
  });

  it('the arrow keys move it while it is edited, plus and minus size it, and Escape ends that', () => {
    const { state, orbit, said, key, step, second } = rig('corner');
    const { targetX } = state.moon;
    orbit.toggle();
    key('keydown', 'ArrowLeft');
    expect(step(30)).toEqual([]);
    key('keyup', 'ArrowLeft');
    expect(step()).toEqual(['orbited']);
    expect(second.wantX).toBeCloseTo(120 - screen.controls.orbit.keySpeed / 2, 6);
    expect(state.moon.targetX).toBe(targetX);
    key('keydown', '-');
    step(15);
    key('keyup', '-');
    expect(step()).toEqual(['orbited']);
    expect(second.wantRadius).toBeCloseTo(17 - screen.controls.orbit.keySpeed / 4, 6);
    key('keydown', 'Escape');
    expect([orbit.editing, said]).toEqual([false, [true, false]]);
    key('keydown', 'ArrowLeft');
    step(10);
    expect(state.moon.targetX).toBeLessThan(targetX - 3);
    expect(second.wantX).toBeCloseTo(120 - screen.controls.orbit.keySpeed / 2, 6);
  });

  it('a circle out of view is offered where the player is, and only a hand on it takes it there', () => {
    const { state, orbit, camera, step, send, seen, second } = rig('facing');
    camera.follow(210);
    orbit.toggle();
    expect(orbit.shown[0]).toBeCloseTo(camera.middle, 6);
    expect([step(5), second.wantX]).toEqual([[], 120]);
    orbit.toggle();
    expect([step(), second.wantX]).toEqual([[], 120]);
    orbit.toggle();
    send('pointerdown', seen(camera.middle, 28));
    send('pointermove', seen(camera.middle + 1, 28));
    send('pointerup', seen(camera.middle + 1, 28));
    expect(step()).toEqual(['orbited']);
    expect(second.wantX).toBeGreaterThan(150);
    expect(state.second.orbitX).toBeLessThan(125);
  });

  it('there is nothing to edit without her', () => {
    const { state, orbit } = rig('facing');
    state.second.out = 0;
    orbit.toggle();
    expect(orbit.editing).toBe(false);
  });
});
