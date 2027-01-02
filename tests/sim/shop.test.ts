import { describe, expect, it } from 'vitest';
import { content, idle, screen, seas } from '../../src/content';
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
];
/** Session 4.11 brought it, and gold alone opens it: whoever has no boulder yet can have the ball. */
const BALL = ['ball.iron'];
/** Those of the Tide memory that need no more than sand and pearls. */
const MEMORY = ['memory.unlock', 'memory.sleep'];

const rich = (): GameState => {
  const state = createState(content, 0);
  state.sand = state.gold = state.pearls = state.phases = 1e12;
  return state;
};

describe('the shop', () => {
  it('offers nothing in a new game', () => {
    expect(open(createState(content, 0))).toEqual([]);
  });

  it('offers only the rows of module 3, the iron ball and the Tide memory to a player with everything but boulders', () => {
    const state = rich();
    buy(state, upgrades, 'res.level');
    expect(open(state)).toEqual([...MODULE_3, ...BALL, ...MEMORY]);
    // Nor what a code brought along.
    state.upgrades['res.harmonic'] = state.upgrades['kelp.glow'] = 1;
    expect(open(state)).toEqual([...MODULE_3, ...BALL, ...MEMORY]);
  });

  it('offers kelp from the second sea on, whatever has been earned', () => {
    const kelp = (state: GameState): string[] => open(state).filter((id) => id.startsWith('kelp.'));
    const state = rich();
    expect(kelp(state)).toEqual([]);
    state.sea = 1;
    expect(kelp(state)).toEqual(['kelp.patch']);
    expect(offersOf(state, upgrades).find(({ id }) => id === 'kelp.patch')).toMatchObject({
      system: 'kelp', price: 100, currency: 'gold', now: 0, next: 1, max: 6,
    });
    buy(state, upgrades, 'kelp.patch');
    expect(kelp(state)).toEqual(['kelp.patch', 'kelp.glow']);
    expect(offersOf(state, upgrades).find(({ id }) => id === 'kelp.glow')).toMatchObject({
      system: 'kelp', price: 25, currency: 'pearls', now: 0, next: 50, max: 4,
    });
    state.sea = 2;
    expect(kelp(state)).toEqual(['kelp.patch', 'kelp.glow']);
  });

  it('offers the second moon from the second sea on, and her weight once she is there', () => {
    const second = (state: GameState): string[] => open(state).filter((id) => id.startsWith('second.'));
    const state = rich();
    expect(second(state)).toEqual([]);
    state.sea = 1;
    expect(second(state)).toEqual(['second.moon']);
    expect(offersOf(state, upgrades).find(({ id }) => id === 'second.moon')).toMatchObject({
      system: 'moon', price: 250, currency: 'pearls', now: 1, next: 2, max: 1,
    });
    buy(state, upgrades, 'second.moon');
    expect(second(state)).toEqual(['second.moon', 'second.mass']);
    expect(offersOf(state, upgrades).find(({ id }) => id === 'second.moon')).toMatchObject({ now: 2, next: null, price: null });
    expect(offersOf(state, upgrades).find(({ id }) => id === 'second.mass')).toMatchObject({
      system: 'moon', price: 60, currency: 'pearls', now: 0, next: 9, max: 5,
    });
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
    // The first gold has something to be saved for at once.
    expect(open(state)).not.toContain('ball.iron');
    state.gold = 1;
    expect(open(state)).toEqual(expect.arrayContaining(['sand.sieve', 'ball.iron']));
    expect(open(state)).not.toContain('cliff.splash');
    state.gold = 10;
    expect(open(state)).toContain('cliff.splash');
  });

  it('has something to buy with gold from the first gold on, before there is any boulder', () => {
    const state = createState(content, 0);
    // More than the casual player of the balance bot has earned when the first boulder falls.
    for (state.gold = 1; earnedOf(state, upgrades, 'gold') < 150; state.gold++) {
      const wanted = offersOf(state, upgrades).filter(({ currency, price }) => currency === 'gold' && price !== null);
      expect(wanted.length, `${earnedOf(state, upgrades, 'gold')} gold earned`).toBeGreaterThan(0);
      for (const { id, affordable } of wanted) if (affordable) buy(state, upgrades, id);
    }
    expect(state.placed.seen).toBe(false);
    expect(state.upgrades['ball.iron']).toBe(1);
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
      system: 'boulders', price: 60, currency: 'gold', now: 1, next: 2, max: 5,
    });
    // Only reefs make pearls, so what costs them is not shown before that.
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

  it('opens reefs once there are boulders and gold, and what costs pearls once there are any', () => {
    const state = createState(content, 0, 200);
    const ofReefs = (): string[] => open(state).filter((id) => /^(reef|boulder)/.test(id));
    state.gold = 1e6;
    expect(ofReefs()).toEqual([]);
    state.gold = 349;
    leaveBoulder(state, content, 100, 30);
    expect(ofReefs()).toEqual(['boulder.hold']);
    state.gold = 350;
    expect(offersOf(state, upgrades).find(({ id }) => id === 'reef.seed')).toMatchObject({
      system: 'reef', price: 50, currency: 'gold', now: 0, next: 1, max: 5, affordable: true,
    });
    buy(state, upgrades, 'reef.seed');
    buy(state, upgrades, 'boulder.hold');
    expect(ofReefs()).toEqual(['boulder.hold', 'reef.seed']);
    state.gold = 300;
    expect(offersOf(state, upgrades).find(({ id }) => id === 'reef.lime')).toMatchObject({
      price: 80, now: 0, next: 25, max: 5,
    });
    state.pearls = 4;
    expect(ofReefs()).toEqual(['boulder.hold', 'reef.seed', 'reef.lime']);
    state.pearls = 5;
    expect(offersOf(state, upgrades).find(({ id }) => id === 'boulder.smooth')).toMatchObject({
      price: 15, currency: 'pearls', affordable: false, now: 0, next: 10,
    });
    state.pearls = 20;
    expect(offersOf(state, upgrades).find(({ id }) => id === 'reef.spill')).toMatchObject({
      price: 45, currency: 'pearls', now: 0, next: 3, max: 1,
    });
    // Pearls that are spent keep them open.
    state.pearls = 45;
    buy(state, upgrades, 'reef.spill');
    expect(state.pearls).toBe(0);
    expect(ofReefs()).toEqual(['boulder.hold', 'boulder.smooth', 'reef.seed', 'reef.lime', 'reef.spill']);
  });

  it('opens the Tide memory beside the moon, and what builds on it after it', () => {
    const state = createState(content, 0);
    const ofMemory = (): string[] => open(state).filter((id) => id.startsWith('memory'));
    const offer = (id: string) => offersOf(state, upgrades).find((each) => each.id === id);
    state.sand = 1e6;
    // Without a streak there is nothing of it to keep.
    expect(ofMemory()).toEqual([]);
    state.resonance.level = 1;
    state.sand = 22_839;
    expect(ofMemory()).toEqual([]);
    state.sand = 22_840;
    expect(ofMemory()).toEqual(['memory.unlock']);
    expect(offer('memory.unlock')).toMatchObject({
      system: 'moon', price: 6000, currency: 'sand', affordable: true, now: 0, next: content.memory.swings, max: 1,
    });
    state.sand = 1e6;
    expect(ofMemory()).toEqual(['memory.unlock']);
    buy(state, upgrades, 'memory.unlock');
    expect(ofMemory()).toEqual(['memory.unlock', 'memory.keep']);
    // The numbers it shows are those of the simulation and of the time away.
    expect(offer('memory.keep')).toMatchObject({ price: 4500, max: 5 });
    expect(offer('memory.keep')!.now).toBeCloseTo(content.memory.share * 100, 9);
    expect(offer('memory.keep')!.next).toBeCloseTo((content.memory.share + 0.08) * 100, 9);
    state.pearls = 9;
    expect(ofMemory()).not.toContain('memory.sleep');
    state.pearls = 10;
    expect(offer('memory.sleep')).toMatchObject({
      system: 'moon', price: 20, currency: 'pearls', affordable: false, now: idle.hours, next: idle.hours + 2, max: 4,
    });
  });

  it('says what a level costs and does, and whether it can be bought', () => {
    const state = createState(content, 0);
    state.sand = 100;
    const offer = (id: string) => offersOf(state, upgrades).find((each) => each.id === id)!;
    expect(offer('moon.mass')).toMatchObject({ price: 60, affordable: true, now: 0, next: 5 });
    expect(offer('res.level')).toMatchObject({ price: 160, affordable: false, now: 1, next: 2 });
    state.sand = 300;
    expect(offer('cliff.salt')).toMatchObject({ price: 1200, affordable: false, now: 1, next: 1.2 });
    state.sand = 1e12;
    for (let k = 0; k < 6; k++) buy(state, upgrades, 'res.level');
    expect(offer('res.level')).toMatchObject({ level: 6, price: null, affordable: false, next: null });
    // A code may hold more levels than a row has.
    state.resonance.level = 99;
    expect(spentOn(state, upgrades, 'sand')).toBeCloseTo(920_617_660, 0);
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
