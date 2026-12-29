import { expect, it } from 'vitest';
import { content } from '../../src/content';
import { faceRow } from '../../src/sim/coast';
import { Sim } from '../../src/sim/sim';
import { createState } from '../../src/sim/state';
import { moveBall } from '../../tools/bot/game';

it('the balance bot puts its iron ball at the foot of the cliff, and takes it along when the moon plays elsewhere', () => {
  const state = createState(content, 1);
  const sim = new Sim(content, state);
  const { ball } = state.abrasives;
  const look = (moveX = 0): void => {
    sim.step({ held: true, moveX, moveZ: 0 }, moveBall(state, sim.numbers));
  };
  look();
  expect(ball.out).toBe(0);
  // Bought, and put down with the next look.
  state.gold = 1000;
  sim.step({ held: false, moveX: 0, moveZ: 0 }, [{ type: 'buy', id: 'ball.iron' }]);
  look();
  expect(ball.out).toBe(1);
  expect(Math.abs(ball.x - state.moon.x)).toBeLessThan(3);
  expect(faceRow(state.world, Math.floor(ball.x)) - ball.z).toBeLessThan(10);
  const { x } = ball;
  look();
  expect(ball.out).toBe(1);
  for (let t = 0; t < 180; t++) sim.step({ held: true, moveX: t < 60 ? 1 : 0, moveZ: 0 }, []);
  look();
  expect(ball.out).toBe(0);
  look();
  expect(ball.out).toBe(1);
  expect(ball.x - x).toBeGreaterThan(30);
});
