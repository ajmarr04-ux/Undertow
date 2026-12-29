import { expect, it } from 'vitest';
import { content, screen, view } from '../../src/content';
import { Camera } from '../../src/render/camera';
import { NX } from '../../src/sim/constants';
import { Sim, type Command } from '../../src/sim/sim';
import { createState } from '../../src/sim/state';
import { Carry } from '../../src/ui/carry';
import { layMiddle, withBall } from '../sim/stony-coast';

/** A game with the iron ball as src/game.ts puts it together, seen in one view of a phone. */
function rig(name: string) {
  const state = createState(content, 1);
  state.upgrades['ball.iron'] = 1;
  const sim = new Sim(content, state);
  layMiddle(state, withBall(content));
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
  const step = (): string[] => sim.step({ held: false, moveX: 0, moveZ: 0 }, commands.splice(0)).map(({ type }) => type);
  return { state, camera, carry, said, step, ball: state.abrasives.ball };
}

it.each(['along', 'corner', 'facing'])('picks up the iron ball where it is seen, and puts it down elsewhere (%s)', (name) => {
  const { state, camera, carry, said, step, ball } = rig(name);
  const from = camera.project(ball.x, ball.y + 3, ball.z);
  expect(carry.lift(from.x, from.y, true)).toBe(true);
  expect(carry.what).toBe('ball');
  // Where it lay, until it is carried off.
  expect(carry.held()).toMatchObject({ ball: true });
  expect(step()).toContain('ballLifted');
  const { rock, sand } = state.world;
  const i = 22 * NX + 118;
  const to = camera.project(118.5, rock[i]! + sand[i]!, 22.5);
  const { lift } = screen.controls.boulder;
  carry.move(to.x, to.y + lift);
  const held = carry.held()!;
  expect(held.rest).not.toBeNull();
  carry.put();
  expect(step()).toContain('ballPlaced');
  expect(ball.out).toBe(1);
  expect(Math.hypot(ball.x - 118.5, ball.z - 22.5)).toBeLessThan(6);
  expect(said).toEqual([]);
});

it('keeps the ball in the hand when the press is taken away, and puts it under the moon for the keyboard', () => {
  const { camera, carry, said, step, ball } = rig('facing');
  const from = camera.project(ball.x, ball.y + 3, ball.z);
  carry.lift(from.x, from.y, false);
  carry.drop();
  step();
  expect(said).toEqual(['ball kept']);
  expect(carry.inHand('ball')).toBe(1);
  carry.putUnderMoon('ball');
  expect(step()).toContain('ballPlaced');
  expect(carry.inHand('ball')).toBe(0);
});

it('says nothing of it in more than 12 words', () => {
  for (const line of Object.values(screen.text.ball)) expect(line.split(' ').length).toBeLessThanOrEqual(12);
});
