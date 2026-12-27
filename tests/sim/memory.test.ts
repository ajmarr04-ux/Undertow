import { beforeAll, describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { NX } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import { reachedOf } from '../../src/sim/memory';
import type { MoonInput } from '../../src/sim/moon';
import { Sim, type Command } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';

const LET_GO: MoonInput = { held: false, moveX: 0, moveZ: 0 };
const HOLD: MoonInput = { held: true, moveX: 0, moveZ: 0 };
const { memory: numbers } = content;
const WAIT = numbers.after * 60;

/** A game with the Tide memory, and a hand on its moon. */
class Hand {
  readonly state: GameState;
  readonly sim: Sim;
  constructor(resonance = 2, unlocked = true, levels: Record<string, number> = {}, sea: Content = content) {
    this.state = createState(sea, 1);
    this.sim = new Sim(sea, this.state);
    this.state.resonance.level = resonance;
    Object.assign(this.state.upgrades, levels, unlocked && { 'memory.unlock': 1 });
  }

  step(input: MoonInput = LET_GO, commands: readonly Command[] = []) {
    return this.sim.step(input, commands);
  }

  /** Nothing but time. */
  wait(steps: number, input = LET_GO): void {
    for (let t = 0; t < steps; t++) this.step(input);
  }

  to(x: number, z: number): void {
    const { moon } = this.state;
    this.step({ held: true, moveX: x - moon.targetX, moveZ: z - moon.targetZ });
  }

  /** Smooth swings, each `ticks` long, from row `deep` to the cliff and back to row `back`, beside column `x`. */
  swing(count: number, ticks = 0, { x = 120, deep = 11, back = NaN, cliff = 45, along = 0 } = {}): void {
    for (let k = 0; k < count; k++) {
      const long = ticks || Math.round(this.state.resonance.slosh);
      for (let t = 1; t <= long; t++) {
        const share = (1 - Math.cos((2 * Math.PI * t) / long)) / 2;
        const from = t * 2 < long || Number.isNaN(back) ? deep : back;
        this.to(x + along * (k + t / long) + 3 * Math.sin((2 * Math.PI * t) / long), from + (cliff - from) * share);
      }
    }
  }

  /** What is kept, without what is only on the way. */
  kept() {
    const { points, beats, reached, count, next } = this.state.memory;
    return { points: points.slice(), beats: beats.slice(), reached: reached.slice(), count, next };
  }
}

/** The rows at which the target turns back, and when. */
function turnsOf(rows: readonly number[]): { at: number; z: number }[] {
  const turns: { at: number; z: number }[] = [];
  for (let k = 1; k < rows.length - 1; k++) {
    const [before, z, after] = [rows[k - 1]!, rows[k]!, rows[k + 1]!];
    if ((z >= before && z > after) || (z <= before && z < after)) turns.push({ at: k, z });
  }
  return turns;
}

describe('what is recorded', () => {
  it('is the last 4 full swings, each at its own size and time', () => {
    const hand = new Hand();
    // One for the hand to begin with, as the first turn at the deep is where a swing begins.
    hand.swing(2, 120, { cliff: 30 });
    hand.swing(1, 100, { cliff: 40 });
    hand.swing(1, 140, { cliff: 45 });
    hand.swing(1, 120, { cliff: 50, deep: 14 });
    hand.swing(1, 130, { cliff: 35 });
    hand.to(120, 30);
    const { memory, resonance } = hand.state;
    expect(memory.count).toBe(4);
    const tops = [0, 1, 2, 3].map((k) => {
      const each = memory.points.subarray(k * numbers.points * 2, (k + 1) * numbers.points * 2);
      return Math.max(...each.filter((_, i) => i % 2 === 1)) / 100;
    });
    const inOrder = [0, 1, 2, 3].map((k) => tops[(memory.next + k) % 4]!);
    [40, 45, 50, 35].forEach((top, k) => expect(inOrder[k]).toBeCloseTo(top, 0));
    const ticks = [0, 1, 2, 3].map((k) => memory.beats[(memory.next + k) % 4]! * resonance.slosh);
    // The water's own time has moved a little since the first of them.
    [100, 140, 120, 130].forEach((time, k) => {
      expect(ticks[k]! / time).toBeGreaterThan(0.85);
      expect(ticks[k]! / time).toBeLessThan(1.15);
    });
  });

  it('is nothing without the upgrade, and the moon drifts as she always has', () => {
    const hand = new Hand(2, false);
    hand.swing(6);
    const { memory, moon } = hand.state;
    const fresh = createState(content, 1).memory;
    expect(memory).toEqual(fresh);
    const { targetX, targetZ } = moon;
    hand.wait(WAIT + 60);
    expect([moon.targetX, moon.targetZ, memory.playing]).toEqual([targetX, targetZ, false]);
    hand.wait(content.moon.drift.after * 60);
    expect(moon.targetX).not.toBe(targetX);
    expect(memory).toEqual(fresh);
  });

  it('falls back to the drift until all 4 swings are there', () => {
    const [with3, without] = [new Hand(1), new Hand(1, false)];
    for (const hand of [with3, without]) {
      hand.swing(4);
      hand.to(120, 25);
      hand.wait(600);
    }
    expect(with3.state.memory.count).toBe(3);
    expect(with3.state.memory.playing).toBe(false);
    expect(with3.state.moon).toEqual(without.state.moon);
    expect(with3.state.sand).toBe(without.state.sand);
  });

  describe('when a touch is no swing', () => {
    const touches: [string, (hand: Hand) => void][] = [
      ['a tap', (hand) => hand.step(HOLD)],
      ['a moon that is held still', (hand) => hand.wait(600, HOLD)],
      ['a hand that trembles', (hand) => hand.swing(6, 60, { deep: 25, cliff: 25 + numbers.rows - 1 })],
      ['a way along the coast', (hand) => {
        for (let x = 120; x < 200; x += 0.5) hand.to(x, 30 + Math.sin(x / 5) * 2);
      }],
      ['one way to the cliff and back', (hand) => {
        for (const z of [11, 45, 20]) hand.wait(40, { held: true, moveX: 0, moveZ: (z - hand.state.moon.targetZ) / 40 });
      }],
      ['swings too slow to be any', (hand) => hand.swing(2, 420)],
      ['a boulder that is carried', (hand) => {
        // As controls.ts gives it: the press rests, and then the moon knows nothing of it.
        hand.wait(24, HOLD);
        hand.state.placed.hand = 1;
        hand.step(LET_GO, [{ type: 'place', x: 60, z: 20 }]);
        hand.wait(120);
      }],
      ['an arrow key', (hand) => hand.wait(40, { held: false, moveX: 0, moveZ: 0.4 })],
    ];
    it.each(touches)('%s leaves what was kept alone, and she goes on with it', (_, touch) => {
      const hand = new Hand();
      hand.swing(6);
      hand.wait(WAIT + 200);
      const before = hand.kept();
      expect(hand.state.memory.playing).toBe(true);
      touch(hand);
      hand.wait(WAIT + 1);
      expect(hand.kept()).toEqual(before);
      expect(hand.state.memory.playing).toBe(true);
    });
  });

  it('works with arrow keys, though no key is down for a moment at each turn', () => {
    const hand = new Hand();
    for (let k = 0; k < 6; k++) {
      for (const way of [1, -1]) {
        hand.wait(55, { held: false, moveX: 0, moveZ: way * 0.6 });
        hand.wait(10);
      }
    }
    expect(hand.state.memory.count).toBe(4);
    hand.wait(WAIT + 1);
    expect(hand.state.memory.playing).toBe(true);
  });

  it('takes the place of the oldest, one by one', () => {
    const hand = new Hand();
    hand.swing(6);
    hand.wait(WAIT + 60);
    const before = hand.kept();
    // The third is not over when she is let go of, as she has not turned back yet.
    hand.swing(3, 120, { cliff: 35 });
    hand.wait(WAIT + 60);
    const after = hand.kept();
    const same = [0, 1, 2, 3].filter((k) => after.beats[k] === before.beats[k]);
    expect(same.length).toBeGreaterThanOrEqual(2);
    expect(same.length).toBeLessThan(4);
    expect(after.count).toBe(4);
  });
});

describe('a moon that repeats', () => {
  /** Rows and columns of the target in each step after the hand has let go. */
  let hand: Hand;
  const rows: number[] = [];
  const columns: number[] = [];
  let placeAtRelease = 0;
  let sloshes = 0;
  let fastest = 0;
  beforeAll(() => {
    hand = new Hand();
    const { moon, memory } = hand.state;
    // Sizes that do not meet: the last swing ends far from where the first began.
    hand.swing(2, 0, { x: 100, along: 5 });
    hand.swing(1, 0, { x: 110, back: 16, along: 5 });
    hand.swing(1, 0, { x: 115, deep: 16, back: 20, along: 5 });
    hand.swing(1, 0, { x: 120, deep: 20, back: 24, along: 5 });
    let last = moon.targetZ;
    for (let t = 0; t < 40; t++) {
      hand.to(125, 24 + 21 * ((1 - Math.cos((2 * Math.PI * t) / 130)) / 2));
      fastest = Math.max(fastest, Math.abs(moon.targetZ - last));
      last = moon.targetZ;
    }
    fastest = Math.max(fastest, (Math.PI * 34) / 120);
    placeAtRelease = moon.targetX;
    for (let t = 0; t < 1500; t++) {
      hand.step();
      rows.push(moon.targetZ);
      columns.push(moon.targetX);
      sloshes += 1 / hand.state.resonance.slosh;
    }
    expect(memory.playing).toBe(true);
  });

  it('swings where she was let go of, however far the hand went along the coast', () => {
    for (const x of columns) expect(Math.abs(x - placeAtRelease)).toBeLessThan(8);
    const tail = columns.slice(300);
    expect(Math.max(...tail) - Math.min(...tail)).toBeGreaterThan(2);
    // No creeping away: the same swing is at the same column each time round.
    const loops = tail.length - 1;
    expect(Math.abs(tail[loops]! - tail[0]!)).toBeLessThan(7);
  });

  it('never jumps, neither as it begins nor where a loop joins the next', () => {
    let most = 0;
    let mostX = 0;
    for (let k = 1; k < rows.length; k++) {
      most = Math.max(most, Math.abs(rows[k]! - rows[k - 1]!));
      mostX = Math.max(mostX, Math.abs(columns[k]! - columns[k - 1]!));
    }
    expect(most).toBeLessThan(fastest * 1.6);
    expect(mostX).toBeLessThan(1);
  });

  it('goes from the deep to the cliff and back once in every slosh, as the hand did', () => {
    const cliffs = turnsOf(rows).filter(({ z }) => z > 38);
    expect(cliffs.length).toBeGreaterThan(sloshes * 0.85);
    expect(cliffs.length).toBeLessThan(sloshes * 1.15);
  });

  it('keeps to the water when that takes longer to come back', () => {
    const { resonance, memory } = hand.state;
    const roundsIn = (slosh: number): number => {
      let rounds = 0;
      let { swing } = memory;
      for (let t = 0; t < 1200; t++) {
        // As a cliff that has moved back makes it.
        resonance.slosh = slosh;
        hand.step();
        if (memory.swing !== swing) rounds++;
        swing = memory.swing;
      }
      return rounds;
    };
    const [quick, slow] = [roundsIn(110), roundsIn(180)];
    expect(quick / slow).toBeGreaterThan(1.4);
    expect(quick / slow).toBeLessThan(1.9);
  });

  it('gives the moon back at once, where she is', () => {
    const { moon, memory } = hand.state;
    hand.wait(35);
    const { targetX, targetZ } = moon;
    hand.step({ held: true, moveX: 0.25, moveZ: -0.5 });
    expect(memory.playing).toBe(false);
    expect([moon.targetX, moon.targetZ]).toEqual([targetX + 0.25, targetZ - 0.5]);
    // And she stays under a hand that rests.
    hand.wait(200, HOLD);
    expect([moon.targetX, moon.targetZ]).toEqual([targetX + 0.25, targetZ - 0.5]);
    expect(Number.isInteger(hand.state.resonance.steps)).toBe(true);
  });

  it('stays within the bay at both ends of the coast', () => {
    const { range } = content.moon;
    for (const x of [range.edge, NX - range.edge]) {
      const end = new Hand();
      end.swing(6, 0, { x });
      end.wait(WAIT + 300);
      expect(end.state.memory.playing).toBe(true);
      const { moon } = end.state;
      expect(Math.abs(moon.targetX - x)).toBeLessThan(8);
      expect(moon.targetX).toBeGreaterThanOrEqual(range.edge);
      expect(moon.targetX).toBeLessThanOrEqual(NX - range.edge);
    }
  });
});

describe('the streak while she repeats', () => {
  it('is 60% of the steps the player reached, and neither climbs nor fades', () => {
    const hand = new Hand(2);
    hand.swing(12);
    const { memory, resonance } = hand.state;
    const reached = reachedOf(memory);
    expect(reached).toBeGreaterThanOrEqual(5);
    hand.wait(WAIT);
    let hits = 0;
    for (let t = 0; t < 3600; t++) {
      for (const event of hand.step()) {
        expect(event.type).not.toBe('miss');
        expect(event.type).not.toBe('fade');
        if (event.type === 'hit') hits++;
      }
      expect(resonance.steps).toBeCloseTo(reached * 0.6, 10);
      expect(hand.state.multiplier).toBeCloseTo(1 + reached * 0.6 * content.resonance.streak.perStep, 10);
    }
    // Crests in time can still be seen, and there are some, or she would not be swinging with the water.
    expect(hits).toBeGreaterThan(3);
    // The hand gets the streak in whole steps, and has to hold it itself.
    hand.wait(1200, HOLD);
    expect(resonance.steps).toBe(0);
  });

  it('is 8% more with each level of Deep memory, up to all of it', () => {
    const hand = new Hand(2);
    hand.swing(12);
    const reached = reachedOf(hand.state.memory);
    hand.wait(WAIT + 1);
    for (let level = 0; level <= 5; level++) {
      hand.state.upgrades['memory.keep'] = level;
      hand.wait(2);
      expect(hand.state.resonance.steps).toBeCloseTo(reached * (0.6 + 0.08 * level), 10);
    }
    expect(hand.state.resonance.steps).toBeCloseTo(reached, 10);
  });

  it('is never more than the levels of Resonance allow', () => {
    const hand = new Hand(2);
    hand.swing(8);
    hand.state.memory.reached.fill(24);
    hand.wait(WAIT + 2);
    expect(hand.state.resonance.steps).toBe(8);
  });
});
