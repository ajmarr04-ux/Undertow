import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { createState, type GameState } from '../../src/sim/state';
import { buy } from '../../src/sim/upgrades';
import { playGame, type Saved } from '../../tools/bot/game';
import { gapsOf, isInTime, isJudged, middleOf, MILESTONES } from '../../tools/bot/milestones';
import { Player, PLAYERS, type Habits } from '../../tools/bot/players';
import { atWall, nearFall } from '../sim/wall-coast';

const named = (name: string): Habits => PLAYERS.find((each) => each.name === name)!;
const milestone = (name: string) => MILESTONES.find((each) => each.name === name)!;

describe('the players of the balance bot', () => {
  it('are an idle, a casual and a skilled one, and the casual one plays a third of the time', () => {
    expect(PLAYERS.map(({ name }) => name)).toEqual(['idle', 'casual', 'skilled']);
    const mean = ([least, most]: readonly [number, number]) => (least + most) / 2;
    const share = ({ swings, rests }: Habits) => mean(swings) / (mean(swings) + mean(rests));
    expect(share(named('idle'))).toBe(0);
    expect(share(named('casual'))).toBeCloseTo(1 / 3, 9);
    expect(share(named('skilled'))).toBeGreaterThan(0.7);
  });

  it('wait for something new when it costs little more than the cheapest level, and never overspend', () => {
    const player = new Player(content, named('casual'), 0);
    const price = (id: string): number => {
      const { cost } = content.upgrades.list.find((row) => row.id === id)!;
      return 'levels' in cost ? cost.levels[0]! : cost.base;
    };
    const state: GameState = createState(content, 0);
    expect(player.choose(state)).toBeNull();
    state.sand = price('moon.mass') - 0.01;
    expect(player.choose(state)).toBeNull();
    state.sand = price('moon.mass');
    expect(player.choose(state)!.id).toBe('moon.mass');
    // The next level can be paid for, but Resonance is nearly there.
    buy(state, content.upgrades, 'moon.mass');
    state.sand = price('res.level') - 1;
    expect(player.choose(state)).toBeNull();
    state.sand = price('res.level');
    expect(player.choose(state)!.id).toBe('res.level');
    // The idle one takes the cheapest there is.
    expect(new Player(content, named('idle'), 0).choose(state)!.id).toBe('moon.mass');
  });
});

describe('the balance bot', () => {
  /** Someone who comes and goes so quickly that a short game has several visits. */
  const hasty: Habits = { ...named('casual'), swings: [5, 5], rests: [5, 5] };

  it('takes a visit it has not played for one like the last, the same each time', () => {
    const play = () => playGame(content, hasty, 3, 120, { exact: 20, share: 1, most: 3 });
    const game = play();
    expect(play()).toEqual(game);
    // Of the 12 visits it plays the first 2, the one after 2 that are skipped, and one after 3 more.
    expect(game.steps / 60).toBeCloseTo(40, 0);
    expect(game.marks).toHaveLength(2);
    const [one, two] = game.marks;
    expect(one!.sand).toBeGreaterThan(0);
    for (const kind of ['at', 'sand', 'gold', 'rows'] as const) {
      expect(two![kind], kind).toBeGreaterThan(one![kind]);
    }
    const times = game.purchases.map(({ at }) => at);
    expect(times.length).toBeGreaterThan(0);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('can play on from a moment that it was shown, without a change to that moment', () => {
    let saved: Saved | undefined;
    const whole = playGame(content, hasty, 3, 50, undefined, {
      watch: (game) => {
        if (game.at === 30) saved = structuredClone(game);
      },
    });
    const before = structuredClone(saved!);
    const rest = playGame(content, hasty, 3, 50, undefined, { from: saved! });
    expect(saved).toEqual(before);
    expect(rest.steps).toBe(20 * 60);
    expect(rest.seconds).toBeCloseTo(50, 9);
    // What came before is all still there, and time goes on from it.
    expect(rest.purchases.slice(0, before.purchases.length)).toEqual(before.purchases);
    expect(rest.moments).toMatchObject(before.moments);
    expect(rest.moments.slab).toBe(whole.moments.slab);
    expect(rest.purchases.slice(before.purchases.length).every(({ at }) => at > 30)).toBe(true);
  });

  it('brings the wall down by its own play, and ends when the next coast is there', () => {
    // One more strong crest is all it needs.
    const state = atWall(2);
    nearFall(state);
    const game = playGame(content, named('skilled'), 2, 200, undefined, {
      from: { at: 0, state, moments: {}, purchases: [], marks: [] },
    });
    const { wall, crossed } = game.moments;
    expect(wall).toBeGreaterThan(0);
    expect(crossed! - wall!).toBeGreaterThan(15);
    expect(crossed! - wall!).toBeLessThan(60);
    expect(game.seconds).toBe(crossed);
    // The new coast begins at row 0, but what was carved stays counted.
    const rows = game.marks.map((mark) => mark.rows);
    expect(rows).toEqual([...rows].sort((a, b) => a - b));
  });

  it('knows when a milestone is in time, and does not judge what is not in the game', () => {
    expect([33.7, 33.8, 56.2, 56.3].map((at) => isInTime(milestone('First purchase'), at))).toEqual(
      [false, true, true, false],
    );
    expect([3.7, 3.8, 15, 15.1].map((at) => isInTime(milestone('First slab falls'), at))).toEqual(
      [false, true, true, false],
    );
    expect(MILESTONES.filter(isJudged).map(({ name }) => name)).toEqual([
      'First slab falls', 'First purchase', 'Resonance 1', 'First crab', 'First hamlet falls', 'Flint chalk', 'First boulder',
    ]);
    expect(isInTime(milestone('First crab'), Infinity)).toBe(false);
    expect(middleOf([3, 1, 2])).toBe(2);
    expect(middleOf([4, 1, Infinity, 2])).toBe(3);
  });

  it('finds every gap between purchases, at the start and the end too', () => {
    const at = (seconds: number) => ({ at: seconds, id: 'moon.mass', level: 1, price: 1, currency: 'sand' as const });
    expect(gapsOf([at(50), at(400)], 600)).toEqual([
      { from: 0, to: 50 }, { from: 50, to: 400 }, { from: 400, to: 600 },
    ]);
    expect(gapsOf([], 600)).toEqual([{ from: 0, to: 600 }]);
  });
});
