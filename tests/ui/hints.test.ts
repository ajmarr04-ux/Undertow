import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { content, screen, seas } from '../../src/content';
import { makeCode, readCode } from '../../src/save/code';
import { readSave, writeSave } from '../../src/save/format';
import { knownFrom, type Lesson } from '../../src/save/learned';
import { newProgress, takeProgress, type Progress } from '../../src/save/progress';
import { leaveBoulder } from '../../src/sim/boulders';
import { NX, TICKS_PER_SECOND } from '../../src/sim/constants';
import { offersOf } from '../../src/sim/shop';
import { Sim, type SimEvent } from '../../src/sim/sim';
import type { MoonInput } from '../../src/sim/moon';
import { buildWorld, createState } from '../../src/sim/state';
import { Hints, ORDER, worldOf } from '../../src/ui/hints';
import { context } from '../save/games';

const NUMBERS = screen.hud.hints;
const LIMIT = NUMBERS.seconds * TICKS_PER_SECOND;
const STILL: MoonInput = { held: false, moveX: 0, moveZ: 0 };
const ALL = [...ORDER];

/** A game and its hints, wired as src/game.ts wires them. */
class Rig {
  readonly state = createState(content, 0);
  readonly sim = new Sim(content, this.state);
  readonly hints = new Hints(NUMBERS);
  played = 0;
  /** Everything that was ever wanted, to see that a hint did or did not show. */
  readonly shown = new Set<Lesson>();

  constructor(learned: readonly string[] = []) {
    this.hints.reset(learned);
  }

  step(input: MoonInput = STILL, visible = true): readonly SimEvent[] {
    const { targetX, targetZ } = this.state.moon;
    const events = this.sim.step(input, []);
    const { moon } = this.state;
    this.hints.step(input, moon.targetX - targetX, moon.targetZ - targetZ, events, visible);
    this.played++;
    return events;
  }

  wanted(): Lesson | null {
    const offers = offersOf(this.state, content.upgrades);
    const lesson = this.hints.choose(worldOf(this.state, offers, this.played, content.moon.flick.sea));
    if (lesson) this.shown.add(lesson);
    return lesson;
  }

  /** Lets the game be, asking for the hint now and then. */
  wait(seconds: number, visible = true): void {
    for (let t = 0; t < seconds * TICKS_PER_SECOND; t++) {
      this.step(STILL, visible);
      if (t % 6 === 0) this.wanted();
    }
  }

  /** The player moves the moon to a row, over so many steps. */
  dragTo(x: number, z: number, steps = 30): void {
    const { moon } = this.state;
    for (let t = steps; t > 0; t--) {
      this.step({
        held: true,
        moveX: (x - moon.targetX) / t,
        moveZ: (z - moon.targetZ) / t,
      });
    }
  }

  /** The player swings in time with the water, for so many seconds. */
  swing(seconds: number): void {
    const { moon, resonance } = this.state;
    const { middle, sway } = content.moon.drift.z;
    let toCoast = false;
    let turnAt = 0;
    for (let t = 0; t < seconds * TICKS_PER_SECOND; t++) {
      if (t >= turnAt) {
        toCoast = !toCoast;
        turnAt = t + resonance.slosh / 2;
      }
      const z = middle + (toCoast ? sway : -sway);
      this.step({ held: true, moveX: NX / 2 - moon.targetX, moveZ: z - moon.targetZ });
      if (t % 6 === 0) this.wanted();
    }
  }

  /** What a game that saves now and is opened again knows. */
  reloaded(): Rig {
    const progress = takeProgress(this.state, newProgress(0));
    const away = { at: null, idle: null, best: { sand: 0, gold: 0 }, touched: true };
    const text = writeSave(
      this.state, progress, 'corner', context, away, this.hints.learned(),
    );
    const read = readSave(text, context);
    if (read.kind !== 'ok') throw new Error(read.kind);
    return new Rig(read.save.learned);
  }
}

/** All but `lesson`, so that no other hint is in the way. */
const but = (lesson: Lesson): Lesson[] => ALL.filter((other) => other !== lesson);

/** A game in which `lesson` is needed and nothing else is left to learn. */
function needing(lesson: Lesson): Rig {
  const rig = new Rig(lesson === 'drag' ? [] : but(lesson));
  const { state } = rig;
  if (lesson === 'back') rig.hints.step(STILL, 0, 0, [{ type: 'slab', columns: 20, x: 0, z: 0 }], true);
  if (lesson === 'shop') state.sand = 100;
  if (lesson === 'rhythm') state.resonance.level = 1;
  if (lesson === 'boulder') leaveBoulder(state, content, 120, 34);
  if (lesson === 'reef') state.upgrades['reef.seed'] = 1;
  if (lesson === 'memory') state.upgrades['memory.unlock'] = 1;
  if (lesson === 'flick') buildWorld(state, seas[1]!, 0);
  if (lesson === 'kelp') state.upgrades['kelp.patch'] = 1;
  if (lesson === 'orbit') {
    buildWorld(state, seas[1]!, 0);
    state.upgrades['second.moon'] = 1;
    rig.sim.step(STILL, []);
  }
  if (lesson === 'travel') rig.played = NUMBERS.travelAfterSeconds * TICKS_PER_SECOND;
  return rig;
}

/** The player does what the hint teaches. */
const DO: Record<Lesson, (rig: Rig) => void> = {
  drag: (rig) => rig.dragTo(NX / 2, rig.state.moon.targetZ + 10),
  back: (rig) => {
    rig.dragTo(NX / 2, 45);
    rig.dragTo(NX / 2, 11);
  },
  shop: (rig) => rig.hints.learn('shop'), // as `Hud.openedShop` does
  rhythm: (rig) => rig.swing(30),
  boulder: (rig) => {
    const [lifted] = rig.sim.step(STILL, [{ type: 'lift', x: 120, z: 34 }]);
    rig.hints.step(STILL, 0, 0, [lifted!], true);
  },
  reef: (rig) => {
    const [planted] = rig.sim.step(STILL, [{ type: 'plant', x: 120, z: 34 }]);
    rig.hints.step(STILL, 0, 0, [planted!], true);
  },
  memory: (rig) => {
    rig.swing(16);
    expect(rig.hints.learned()).not.toContain('memory');
    rig.wait(2);
  },
  flick: (rig) => {
    // Let go of while she lies still, she glides nowhere.
    rig.dragTo(NX / 2, 20, 60);
    for (let t = 0; t < 30; t++) rig.step({ held: true, moveX: 0, moveZ: 0 });
    rig.wait(0.2);
    expect(rig.hints.learned()).not.toContain('flick');
    rig.dragTo(NX / 2, 45, 10);
    rig.wait(0.2);
  },
  kelp: (rig) => {
    const [planted] = rig.sim.step(STILL, [{ type: 'plantKelp', x: 120, z: 42 }]);
    rig.hints.step(STILL, 0, 0, [planted!], true);
  },
  orbit: (rig) => {
    const [moved] = rig.sim.step(STILL, [{ type: 'orbit', x: 100, z: 30, radius: 12 }]);
    rig.hints.step(STILL, 0, 0, [moved!], true);
  },
  travel: (rig) => rig.dragTo(NX / 2 + NUMBERS.travelColumns + 5, rig.state.moon.targetZ, 120),
};

describe('the words of the hints', () => {
  it('are one line of at most 12 words, one for every lesson', () => {
    expect(Object.keys(screen.text.hints).sort()).toEqual([...ORDER].sort());
    expect(ORDER.length).toBe(11);
    for (const line of Object.values(screen.text.hints)) {
      expect(line.trim().length).toBeGreaterThan(0);
      expect(line).not.toContain('\n');
      expect(line.trim().split(/\s+/).length, line).toBeLessThanOrEqual(12);
    }
  });
});

describe.each(ALL)('the hint to %s', (lesson) => {
  it('shows when needed, and never once done, also after a reload', () => {
    const rig = needing(lesson);
    expect(rig.wanted()).toBe(lesson);
    DO[lesson](rig);
    expect(rig.hints.learned()).toContain(lesson);
    // What made it needed still holds, and it still says nothing.
    expect(rig.wanted()).not.toBe(lesson);

    const again = rig.reloaded();
    // It is in the save itself, whatever the rest of the game shows.
    expect(again.hints.learned()).toContain(lesson);
    again.state.sand = 100;
    again.state.resonance.level = 1;
    again.state.upgrades['reef.seed'] = 2;
    again.state.upgrades['memory.unlock'] = 1;
    again.played = 100_000;
    again.hints.step(STILL, 0, 0, [{ type: 'slab', columns: 20, x: 0, z: 0 }], true);
    again.shown.clear();
    again.wait(5);
    expect(again.shown.has(lesson)).toBe(false);
  });

  it('is still wanted after a reload when it was not done', () => {
    const rig = needing(lesson);
    expect(rig.wanted()).toBe(lesson);
    const again = rig.reloaded();
    expect(again.hints.learned()).not.toContain(lesson);
  });
});

describe('what the free moon does by itself', () => {
  it('teaches nothing: the player has done none of it', () => {
    const rig = new Rig();
    rig.state.resonance.level = 1;
    let hits = 0;
    let slabs = 0;
    for (let t = 0; t < 600 * TICKS_PER_SECOND; t++) {
      for (const event of rig.step()) {
        if (event.type === 'hit') hits++;
        if (event.type === 'slab') slabs++;
      }
      if (t % 6 === 0) rig.wanted();
    }
    // It did swing, earn, hit the beat and bring the cliff down.
    expect(hits).toBeGreaterThan(NUMBERS.hits * 3);
    expect(slabs).toBeGreaterThan(0);
    expect(rig.state.sand).toBeGreaterThan(screen.saving.knownSand);
    // Only the shop, and that because Resonance was bought, to give it a streak to hit.
    expect(rig.hints.learned()).toEqual(['shop']);
    // The first line stays, however long it was not followed.
    expect(rig.wanted()).toBe('drag');
  });

  it('does not count for a player who holds the moon still, or has just taken it back', () => {
    const rig = new Rig(but('rhythm'));
    rig.state.resonance.level = 1;
    const hit: SimEvent = { type: 'hit', steps: 1 };
    const held: MoonInput = { held: true, moveX: 0, moveZ: 0.1 };
    for (let k = 0; k < NUMBERS.hits * 3; k++) rig.hints.step(held, 0, 0.1, [hit], true);
    expect(rig.hints.learned()).not.toContain('rhythm');
  });
});

describe('a player who swings', () => {
  it('learns to drag and to swing back by doing it', () => {
    const rig = new Rig();
    rig.swing(5);
    expect(rig.hints.learned()).toEqual(expect.arrayContaining(['drag', 'back']));
    expect(rig.hints.learned()).not.toContain('travel');
  });

  it('has not swung back after a drag one way only, or a finger that trembles', () => {
    const rig = new Rig(['drag']);
    rig.dragTo(NX / 2, 45);
    for (let k = 0; k < 40; k++) rig.dragTo(NX / 2, k % 2 ? 45 : 44, 1);
    expect(rig.hints.learned()).not.toContain('back');
    rig.dragTo(NX / 2, 45 - NUMBERS.swingRows - 1);
    expect(rig.hints.learned()).toContain('back');
  });

  it('has not dragged after a tap or a tremble', () => {
    const rig = new Rig();
    rig.step({ held: true, moveX: 0, moveZ: 0 });
    rig.step({ held: true, moveX: 0.5, moveZ: 0.5 });
    expect(rig.wanted()).toBe('drag');
  });
});

describe('a hint that is ignored', () => {
  it('goes after its time in view, and lets the next one through', () => {
    const rig = needing('back');
    rig.hints.reset(['drag']);
    rig.hints.step(STILL, 0, 0, [{ type: 'slab', columns: 20, x: 0, z: 0 }], false);
    rig.state.sand = 100;
    expect(rig.wanted()).toBe('back');
    // Out of sight does not count.
    for (let t = 0; t < LIMIT * 2; t++) rig.hints.step(STILL, 0, 0, [], false);
    expect(rig.wanted()).toBe('back');
    for (let t = 0; t < LIMIT - 1; t++) rig.hints.step(STILL, 0, 0, [], true);
    expect(rig.wanted()).toBe('back');
    rig.hints.step(STILL, 0, 0, [], true);
    expect(rig.wanted()).toBe('shop');
    // It is not learned, so it comes back in the next visit.
    expect(rig.hints.learned()).not.toContain('back');
    expect(rig.reloaded().hints.learned()).not.toContain('back');
  });
});

describe('a game saved before there was a list', () => {
  const read = (text: string): readonly string[] => {
    const result = readSave(text, context);
    if (result.kind !== 'ok') throw new Error(result.kind);
    return result.save.learned;
  };
  const fixture = (name: string): string =>
    readFileSync(new URL(`../save/${name}`, import.meta.url), 'utf8').trim();
  /** A save as version 3 wrote it. */
  const version3 = (progress: Partial<Progress>, touched: boolean): string => {
    const all = { ...newProgress(0), ...progress };
    const away = { at: null, idle: null, best: { sand: 0, gold: 0 }, touched };
    const made = JSON.parse(writeSave(createState(content, 0), all, 'corner', context, away));
    expect(made).not.toHaveProperty('learned');
    return JSON.stringify({ ...made, version: 3 });
  };

  it('that had bought things is past what that shows', () => {
    // Resonance 3 in the first file, 1 in the second.
    expect(read(fixture('version-1.json'))).toEqual(['drag', 'back', 'shop', 'rhythm']);
    expect(read(fixture('version-2.json'))).toEqual(['drag', 'back', 'shop']);
  });

  it('is judged by what it holds', () => {
    expect(read(version3({}, false))).toEqual([]);
    // The free moon's sand is not the player's.
    expect(read(version3({ sand: 500 }, false))).toEqual([]);
    expect(read(version3({ sand: 79 }, true))).toEqual(['drag']);
    expect(read(version3({ sand: 80 }, true))).toEqual(['drag', 'back']);
    expect(read(version3({ upgrades: { 'res.level': 1 } }, true))).toEqual(['drag', 'back', 'shop']);
  });

  it('works it out again when the list is damaged', () => {
    const rig = new Rig(['travel']);
    rig.state.upgrades['moon.mass'] = 1;
    const away = { at: null, idle: null, best: { sand: 0, gold: 0 }, touched: true };
    const progress = takeProgress(rig.state, newProgress(0));
    const made = JSON.parse(
      writeSave(rig.state, progress, 'corner', context, away, rig.hints.learned()),
    );
    expect(read(JSON.stringify(made))).toEqual(['travel']);
    made.learned = ['crabs'];
    expect(read(JSON.stringify(made))).toEqual(['drag', 'back', 'shop']);
  });
});

describe('a player who knew the lines about crabs, which are gone', () => {
  it('sees nothing new for it, and the save keeps the names', () => {
    const save = readSave(
      readFileSync(new URL('../save/version-13.json', import.meta.url), 'utf8').trim(), context,
    );
    if (save.kind !== 'ok') throw new Error(save.kind);
    expect(save.save.learned).toContain('push');
    const rig = new Rig([...save.save.learned, 'travel']);
    rig.wait(1);
    expect(rig.shown.size).toBe(0);
    expect(rig.reloaded().hints.learned()).toContain('push');
  });
});

describe('a save code', () => {
  it('brings what its progress shows', () => {
    const progress = { ...newProgress(0), sand: 100, upgrades: { 'res.level': 2 } };
    const code = makeCode(progress, context)!;
    const read = readCode(code, context);
    if (read.kind !== 'ok') throw new Error(read.kind);
    const rig = new Rig(knownFrom(read.progress, true, screen.saving));
    rig.state.resonance.level = 2;
    rig.state.sand = 5000;
    expect(rig.wanted()).toBeNull();
    for (const lesson of ['drag', 'back', 'shop', 'rhythm'] as const) {
      expect(rig.hints.learned()).toContain(lesson);
    }
  });
});
