import { describe, expect, it } from 'vitest';
import { content, screen, seas } from '../../src/content';
import { readCode, writeCode } from '../../src/save/code';
import { newProgress, readProgress, restoreGame, takeProgress } from '../../src/save/progress';
import { leaveBoulder } from '../../src/sim/boulders';
import { pickUp } from '../../src/sim/placed';
import { Sim } from '../../src/sim/sim';
import { earnedOf, offersOf, spentOn } from '../../src/sim/shop';
import { createState, type GameState } from '../../src/sim/state';
import { buy } from '../../src/sim/upgrades';
import { context } from '../save/games';

const { upgrades } = content;
const STILL = { held: false, moveX: 0, moveZ: 0 };
const open = (state: GameState): string[] => offersOf(state, upgrades).map(({ id }) => id);
/** The rows that module 3 shows. The rest are switched on in data by later sessions. */
const MODULE_3 = [
  'moon.mass', 'moon.reach', 'moon.grip', 'res.level', 'res.ear', 'res.echo',
  'cliff.salt', 'cliff.weight', 'cliff.splash', 'sand.sieve',
  'crab.count', 'crab.carry', 'crab.grip',
];

const rich = (): GameState => {
  const state = createState(content, 0);
  state.sand = state.gold = state.pearls = state.phases = 1e12;
  return state;
};

describe('the shop', () => {
  it('offers nothing in a new game', () => {
    expect(open(createState(content, 0))).toEqual([]);
  });

  it('offers only the rows of module 3, even to a player with everything', () => {
    const state = rich();
    buy(state, upgrades, 'res.level');
    // Crabs come before all that is for them.
    expect(open(state)).toEqual(MODULE_3.slice(0, -2));
    buy(state, upgrades, 'crab.count');
    expect(open(state)).toEqual(MODULE_3);
    // Nor what a code brought along.
    state.upgrades['res.harmonic'] = state.upgrades['crab.surf'] = 1;
    expect(open(state)).toEqual(MODULE_3);
  });

  it('opens rows one by one as sand and gold are earned', () => {
    const state = createState(content, 0);
    state.sand = 29.9;
    expect(open(state)).toEqual([]);
    state.sand = 30;
    expect(open(state)).toEqual(['moon.mass']);
    state.sand = 80;
    expect(open(state)).toEqual(['moon.mass', 'res.level']);
    state.sand = 299;
    expect(open(state)).toEqual(['moon.mass', 'moon.reach', 'res.level']);
    state.sand = 300;
    expect(open(state)).toEqual(['moon.mass', 'moon.reach', 'moon.grip', 'res.level', 'cliff.salt']);
    state.sand = 750;
    expect(open(state)).not.toContain('res.ear');
    buy(state, upgrades, 'res.level');
    state.sand = 750;
    expect(open(state)).toContain('res.ear');
    state.gold = 1;
    expect(open(state)).toContain('sand.sieve');
    expect(open(state)).not.toContain('cliff.splash');
    state.gold = 7.9;
    expect(open(state)).not.toContain('crab.count');
    state.gold = 8;
    expect(open(state)).toContain('crab.count');
  });

  it('keeps every row open when all is spent, and after a save is read again', () => {
    const state = createState(content, 0);
    state.sand = 360;
    state.gold = 30;
    const before = open(state);
    expect(before).toContain('moon.reach');
    for (const id of ['res.level', 'cliff.splash', 'moon.mass', 'moon.grip']) {
      expect(buy(state, upgrades, id)).toBeGreaterThanOrEqual(0);
    }
    expect(state.sand).toBeLessThan(60);
    expect(open(state)).toEqual(expect.arrayContaining(before));
    expect(earnedOf(state, upgrades, 'sand')).toBeCloseTo(360, 9);
    expect(earnedOf(state, upgrades, 'gold')).toBeCloseTo(30, 9);

    const written = JSON.parse(JSON.stringify(takeProgress(state, newProgress(0))));
    const progress = readProgress(written, seas, screen.saving)!;
    const restored = createState(content, 0);
    restoreGame(restored, seas, progress, null, screen.start.maxResonance);
    expect(open(restored)).toEqual(open(state));
  });

  it('opens Boulder hand when a fall has left the first boulder, and keeps it open', () => {
    const state = createState(content, 0, 200);
    state.sand = state.gold = 1e6;
    expect(open(state)).not.toContain('boulder.hold');
    leaveBoulder(state, content, 100, 30);
    expect(offersOf(state, upgrades).find(({ id }) => id === 'boulder.hold')).toMatchObject({
      system: 'boulders', price: 50, currency: 'gold', now: 1, next: 2, max: 5,
    });
    // Pearls cannot be earned yet, so what costs them is not shown.
    expect(open(state)).not.toContain('boulder.smooth');
    // Without the coast on which it lay, in a save or in a code, whether it was picked up or not.
    for (const lift of [false, true]) {
      if (lift) expect(pickUp(state, content.boulders, 100, 30)).toBe(true);
      const progress = takeProgress(state, newProgress(0));
      const code = readCode(writeCode(progress), context);
      expect(code).toEqual({ kind: 'ok', progress });
      const restored = createState(content, 0);
      restoreGame(restored, seas, progress, null, screen.start.maxResonance);
      expect(open(restored)).toContain('boulder.hold');
      expect([restored.placed.count, restored.placed.hand]).toEqual([0, lift ? 1 : 0]);
    }
  });

  it('says what a level costs and does, and whether it can be bought', () => {
    const state = createState(content, 0);
    state.sand = 100;
    const offer = (id: string) => offersOf(state, upgrades).find((each) => each.id === id)!;
    expect(offer('moon.mass')).toMatchObject({ price: 60, affordable: true, now: 0, next: 5 });
    expect(offer('res.level')).toMatchObject({ price: 160, affordable: false, now: 1, next: 2 });
    state.sand = 300;
    expect(offer('cliff.salt')).toMatchObject({ price: 400, affordable: false, now: 1, next: 1.2 });
    state.sand = 1e12;
    for (let k = 0; k < 6; k++) buy(state, upgrades, 'res.level');
    expect(offer('res.level')).toMatchObject({ level: 6, price: null, affordable: false, next: null });
    // A code may hold more levels than a row has.
    state.resonance.level = 99;
    expect(spentOn(state, upgrades, 'sand')).toBeCloseTo(920_641_660, 0);
  });

  it('can be bought from, in a step, at the price it showed', () => {
    const state = createState(content, 0);
    const sim = new Sim(content, state);
    state.sand = 60;
    const [first] = offersOf(state, upgrades);
    const events = sim.step(STILL, [{ type: 'buy', id: first!.id }]);
    expect(events).toContainEqual({ type: 'bought', id: 'moon.mass', level: 1 });
    expect(spentOn(state, upgrades, 'sand')).toBe(first!.price);
  });
});
