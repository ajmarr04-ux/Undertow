import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import type { Content } from '../../src/sim/content';
import { layBall, toHand } from '../../src/sim/ball';
import { averageFace, faceRow } from '../../src/sim/coast';
import { NX } from '../../src/sim/constants';
import { offersOf } from '../../src/sim/shop';
import { Sim, type Command } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { Player, PLAYERS } from '../../tools/bot/players';
import { bare, hashBeforeStones } from '../save/before-stones';
import { randomInput } from './random-input';
import { onBeat } from './wall-coast';

// The first chalk of a new game: until the first stone comes out of it, it is to the last bit the game that was
// approved before there were stones, and after that it is close to it. And however a new game goes, it goes on.

const SEEDS = [1, 2, 3, 4];
const MIDDLE = NX / 2;
const BALL = { ...content.abrasives.ball, count: 1 };

interface Begun {
  readonly slab: number;
  readonly purchase: number;
  readonly rows: number;
  readonly sand: number;
}

describe('until the first stone', () => {
  it('a new game is the one from before there were stones', () => {
    const state = createState(bare, 3);
    state.placed.hand = 1;
    const sim = new Sim(bare, state);
    const input = randomInput(3);
    const place: Command[] = [{ type: 'place', x: 120, z: 34 }];
    for (let t = 1; t <= 1200; t++) sim.step(input(state.moon, t), t === 60 ? place : []);
    // What this gave with the code of commit c548aec, the last without them.
    expect(hashBeforeStones(state)).toBe(1256853099);
  });

  it('it goes on so to the last bit, on any coast', () => {
    const seconds = SEEDS.map((seed) => {
      const [stony, plain] = [content, bare].map((sea) => {
        const state = createState(sea, seed);
        state.resonance.level = 1;
        return new Sim(sea, state);
      }) as [Sim, Sim];
      const [input, same] = [randomInput(seed), randomInput(seed)];
      const { abrasives } = stony.state;
      let last = 0;
      for (let t = 1; t <= 20 * 3600 && abrasives.made === 0; t++) {
        stony.step(input(stony.state.moon, t), []);
        if (abrasives.made > 0) break;
        plain.step(same(plain.state.moon, t), []);
        last = t;
        if (t % 600 !== 0) continue;
        expect(hashBeforeStones(stony.state), `coast ${seed}, step ${t}`).toBe(hashBeforeStones(plain.state));
      }
      expect(abrasives.made, `coast ${seed}`).toBeGreaterThan(0);
      return last / 60;
    });
    console.log(`the first stone after ${seconds.map((s) => s.toFixed(0)).join(', ')} s`);
  });
});

describe('after it', () => {
  /** A minute and a half of somebody who plays well and buys nothing: seconds to the first slab and to the first purchase. */
  const begin = (sea: Content, seed: number) => {
    const state = createState(sea, seed);
    const sim = new Sim(sea, state);
    const player = new Player(sea, PLAYERS.find(({ name }) => name === 'skilled')!, seed);
    const start = averageFace(state.world);
    let [slab, purchase] = [Infinity, Infinity];
    for (let t = 1; t <= 90 * 60; t++) {
      const events = sim.step(player.move(state), []);
      if (slab === Infinity && events.some(({ type }) => type === 'slab')) slab = t / 60;
      if (purchase === Infinity && t % 6 === 0 && offersOf(state, sea.upgrades).some(({ affordable }) => affordable)) purchase = t / 60;
    }
    return { slab, purchase, rows: state.offset + averageFace(state.world) - start, sand: state.sand };
  };

  it('the first slab, the first purchase and the carving are close to those without stones', () => {
    const [withStones, without] = [content, bare].map((sea) => SEEDS.map((seed) => begin(sea, seed))) as [Begun[], Begun[]];
    const lines = withStones.map((a, k) => {
      const b = without[k]!;
      return `coast ${SEEDS[k]}: slab ${a.slab.toFixed(1)} and ${b.slab.toFixed(1)} s, purchase ${a.purchase.toFixed(1)} and ${b.purchase.toFixed(1)} s, ` +
        `${a.rows.toFixed(1)} and ${b.rows.toFixed(1)} rows, ${a.sand.toFixed(0)} and ${b.sand.toFixed(0)} sand`;
    });
    console.log(lines.join('\n'));
    withStones.forEach((a, k) => {
      const b = without[k]!;
      // No stone is there before the first slab has come down.
      expect(a.slab, lines[k]).toBe(b.slab);
      expect(Math.abs(a.purchase / b.purchase - 1), lines[k]).toBeLessThan(0.15);
    });
    // One coast can go either way, as every wave is another once a stone lies in it.
    const all = (list: Begun[], what: 'rows' | 'sand'): number => list.reduce((sum, game) => sum + game[what], 0);
    expect(Math.abs(all(withStones, 'rows') / all(without, 'rows') - 1)).toBeLessThan(0.15);
    expect(Math.abs(all(withStones, 'sand') / all(without, 'sand') - 1)).toBeLessThan(0.25);
  });
});

/** The game with the iron ball at the foot of the cliff, before column 120. */
function putBall(state: GameState): void {
  state.upgrades['ball.iron'] = 1;
  const face = Math.min(...Array.from({ length: BALL.wide }, (_, k) => faceRow(state.world, MIDDLE - 3 + k)));
  expect(layBall(state, BALL, MIDDLE, face - 6)).toBe(true);
}

describe('the iron ball, which can be bought at about 8 minutes', () => {
  it('strikes the first chalk and leaves craters, for whoever swings on the beat', () => {
    // Half a minute with what the casual player of the balance bot has then.
    for (const seed of SEEDS) {
      const state = createState(content, seed, 40);
      state.resonance.level = 1;
      Object.assign(state.upgrades, { 'moon.mass': 2, 'moon.grip': 3 });
      putBall(state);
      const sim = new Sim(content, state);
      const beat = onBeat(state, MIDDLE);
      const { abrasives } = state;
      const { ball } = abrasives;
      let [first, crater] = [Infinity, 0];
      for (let t = 1; t <= 30 * 60; t++) {
        // It is put back once it has rolled away, as a player does.
        if (t % 300 === 0 && (ball.out === 0 || faceRow(state.world, Math.floor(ball.x)) - ball.z > 12)) {
          toHand(state, ball);
          putBall(state);
        }
        const { hits } = ball;
        const { smashed } = abrasives;
        sim.step(beat(), []);
        if (ball.hits === hits) continue;
        first = Math.min(first, t / 60);
        crater += abrasives.smashed - smashed;
      }
      console.log(`coast ${seed}: ${ball.hits} hits, the first after ${first.toFixed(0)} s, took ${crater} columns out of the cliff`);
      expect(ball.hits, `coast ${seed}`).toBeGreaterThan(0);
      expect(crater, `coast ${seed}`).toBeGreaterThan(8);
    }
  });
});

describe('a new game is never stuck', () => {
  const still = { held: false, moveX: 0, moveZ: 0 };
  it.each([
    ['nobody plays', () => () => still, false],
    ['somebody plays anyhow', (seed: number) => randomInput(seed), false],
    ['nobody plays, but the iron ball lies at the cliff', () => () => still, true],
  ])('nothing is bought and %s', (_, player, ball) => {
    for (const seed of SEEDS.slice(0, 2)) {
      const state = createState(content, seed);
      if (ball) putBall(state);
      const sim = new Sim(content, state);
      const input = player(seed);
      let [sand, face] = [0, state.offset + averageFace(state.world)];
      let affordable = 0;
      for (let part = 1; part <= 2; part++) {
        for (let t = 0; t < 100 * 60; t++) sim.step(input(state.moon, t), []);
        const now = state.offset + averageFace(state.world);
        const what = `coast ${seed}, part ${part}: ${(state.sand - sand).toFixed(1)} sand, ${((now - face) * NX).toFixed(0)} columns`;
        // Rock falls and sand is banked in each 100 s. Left alone, the first slab can take 80 s, as it did without stones.
        expect(state.sand, what).toBeGreaterThan(sand);
        expect(now, what).toBeGreaterThan(face);
        if (affordable === 0 && offersOf(state, content.upgrades).some((offer) => offer.affordable)) affordable = part;
        [sand, face] = [state.sand, now];
      }
      console.log(`coast ${seed}: first upgrade within ${affordable * 100} s, ${sand.toFixed(0)} sand, ${(face / 4).toFixed(1)} m, ${state.abrasives.stones.count} stones`);
      expect(affordable).toBeGreaterThan(0);
    }
  });
});
