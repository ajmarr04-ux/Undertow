import { describe, expect, it } from 'vitest';
import { Clock } from '../src/clock';
import { screen } from '../src/content';

const run = (clock: Clock, rate: number, seconds: number): number => {
  let steps = 0;
  for (let k = 0; k <= seconds * rate; k++) steps += clock.steps((k * 1000) / rate);
  return steps;
};

describe('the clock', () => {
  it.each([[60], [120], [90], [30]])('takes 60 steps a second at %i frames a second', (rate) => {
    expect(Math.abs(run(new Clock(screen.loop), rate, 10) - 600)).toBeLessThanOrEqual(1);
  });

  it('takes one step for each frame at 60 a second, though frames are never quite on time', () => {
    const clock = new Clock(screen.loop);
    clock.steps(0);
    for (let k = 1; k < 200; k++) expect(clock.steps((k * 1000) / 60 + (k % 2) * 0.05)).toBe(1);
  });

  it('makes up for at most 3 steps', () => {
    const clock = new Clock(screen.loop);
    clock.steps(0);
    expect(clock.steps(5000)).toBe(3);
    expect(clock.steps(5001)).toBe(0);
  });

  it('forgets the time when it is reset', () => {
    const clock = new Clock(screen.loop);
    clock.steps(0);
    clock.steps(10);
    clock.reset();
    expect(clock.steps(9000)).toBe(0);
    expect(clock.steps(9000 + 1000 / 60)).toBe(1);
  });
});
