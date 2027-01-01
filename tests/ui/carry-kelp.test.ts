import { describe, expect, it } from 'vitest';
import { content, screen, seas, view } from '../../src/content';
import { Camera } from '../../src/render/camera';
import { NX } from '../../src/sim/constants';
import { Sim, type Command } from '../../src/sim/sim';
import { createState } from '../../src/sim/state';
import { Carry } from '../../src/ui/carry';

/** A game in the second sea with two patches of kelp, as src/game.ts puts it together, seen in one view of a phone. */
function rig(name: string) {
  const state = createState(seas[1]!, 1);
  state.upgrades['kelp.patch'] = 2;
  const sim = new Sim(content, state);
  const camera = new Camera(view.camera, content.moon.range);
  camera.fit(390, 760);
  camera.show(name);
  camera.follow(state.moon.x);
  const commands: Command[] = [];
  const said: string[] = [];
  const carry = new Carry(state, camera, () => ({ clientWidth: 390, clientHeight: 760 }), screen.controls.boulder, {
    ask: (command) => commands.push(command),
    numbers: () => sim.numbers,
    full: () => said.push('full'),
    rooted: () => said.push('rooted'),
    noRoom: (kind) => said.push(`no room for the ${kind}`),
    kept: (kind) => said.push(`${kind} kept`),
  });
  const step = (): string[] => sim.step({ held: true, moveX: 0, moveZ: 0 }, commands.splice(0)).map(({ type }) => type);
  step();
  /** Where the ground there is seen. */
  const seen = (x: number, z: number) => {
    const { rock, sand } = state.world;
    const i = z * NX + x;
    return camera.project(x + 0.5, rock[i]! + sand[i]!, z + 0.5);
  };
  /** Where the middle of a patch is seen. */
  const patch = (k: number) => {
    const [x, z] = [state.kelp.x[k]!, state.kelp.z[k]!];
    const high = sim.numbers.kelp.high * state.kelp.grown[k]!;
    return camera.project(x + 0.5, state.world.rock[z * NX + x]! + high / 2, z + 0.5);
  };
  return { state, carry, said, step, seen, patch, kelp: state.kelp };
}

describe.each(['along', 'corner', 'facing'])('kelp (%s)', (name) => {
  it('is dragged from the hand onto the bed', () => {
    const { carry, said, step, seen, kelp } = rig(name);
    expect(carry.inHand('kelp')).toBe(2);
    expect(carry.fromHand('kelp', 32, 400, false)).toBe(true);
    const to = seen(118, 42);
    carry.move(to.x, to.y);
    expect(carry.held()).toMatchObject({ kelp: true, rest: { x: expect.any(Number) } });
    carry.put();
    expect(step()).toContain('kelpPlanted');
    expect([kelp.count, carry.inHand('kelp'), said]).toEqual([1, 1, []]);
    expect(Math.hypot(kelp.x[0]! - 118, kelp.z[0]! - 42)).toBeLessThan(6);
  });

  it('is carried off from where it is seen, and stays as it was when the press does not move', () => {
    const { carry, said, step, seen, patch, kelp } = rig(name);
    carry.putUnderMoon('kelp');
    expect(step()).toContain('kelpPlanted');
    kelp.grown[0] = kelp.charge[0] = 1;
    const from = patch(0);
    for (const end of ['put', 'drop'] as const) {
      expect(carry.lift(from.x, from.y, true)).toBe(true);
      expect([carry.what, carry.held()]).toEqual(['kelp', null]);
      carry.move(from.x + 1, from.y);
      carry[end]();
      expect(step()).not.toContain('kelpLifted');
    }
    expect([kelp.count, kelp.charge[0], said]).toEqual([1, 1, []]);

    carry.lift(from.x, from.y, false);
    const to = seen(100, 42);
    carry.move(to.x, to.y);
    expect(step()).toContain('kelpLifted');
    expect([kelp.count, carry.inHand('kelp'), carry.held()!.rest !== null]).toEqual([0, 2, true]);
    carry.put();
    expect(step()).toContain('kelpPlanted');
    expect([kelp.count, kelp.charge[0]]).toEqual([1, 0]);
  });
});

it('kelp is never lost, and what is said about it has at most 12 words in a line', () => {
  const { carry, said, step, kelp } = rig('facing');
  carry.fromHand('kelp', 32, 400, false);
  carry.move(195, 5);
  carry.put();
  carry.fromHand('kelp', 32, 400, false);
  carry.move(195, 400);
  carry.drop();
  step();
  expect([kelp.count, carry.inHand('kelp'), said]).toEqual([0, 2, ['no room for the kelp', 'kelp kept']]);
  for (const line of Object.values(screen.text.kelp)) expect(line.split(/\s+/).length, line).toBeLessThanOrEqual(12);
});
