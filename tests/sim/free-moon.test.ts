import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { isWorking, resetMoon, stepMoon, type Moon } from '../../src/sim/moon';

const LET_GO = { held: false, moveX: 0, moveZ: 0 };
const { drift } = content.moon;
const { after, first, on, off } = drift.work;

describe('a moon that is left alone', () => {
  it('waits, then swings for a long while, and from then on rests and swings in turn', () => {
    const at = (idle: number) => isWorking(idle, drift.work);
    expect([at(0), at(after), at(after + 0.1), at(after + first - 0.1)]).toEqual([
      false, false, true, true,
    ]);
    for (let turn = 0; turn < 3; turn++) {
      const rest = after + first + turn * (off + on);
      expect([at(rest + 0.1), at(rest + off - 0.1), at(rest + off + 0.1), at(rest + off + on - 0.1)])
        .toEqual([false, false, true, true]);
    }
  });

  it('keeps no steady time, so that it is no metronome to copy', () => {
    const moon: Moon = { x: 0, z: 0, speedX: 0, speedZ: 0, targetX: 0, targetZ: 0, idle: 0 };
    resetMoon(moon, content.moon);
    const turns: number[] = [];
    let way = 0;
    for (let tick = 1; tick <= 100 * 60; tick++) {
      const before = moon.z;
      stepMoon(moon, content.moon, LET_GO, tick);
      const now = Math.sign(moon.z - before);
      if (tick > 20 * 60 && way !== 0 && now !== 0 && now !== way) turns.push(tick);
      if (now !== 0) way = now;
    }
    const halves = turns.slice(1).map((tick, k) => (tick - turns[k]!) / 60);
    expect(halves.length).toBeGreaterThan(40);
    expect(Math.max(...halves) - Math.min(...halves)).toBeGreaterThan(0.25);
  });
});
