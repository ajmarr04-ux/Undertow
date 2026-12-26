import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { content, screen, view } from '../../src/content';
import { Camera } from '../../src/render/camera';
import { leaveBoulder } from '../../src/sim/boulders';
import { NX, Z0 } from '../../src/sim/constants';
import { createRandom, nextRandom, seedRandom } from '../../src/sim/random';
import { ownedBoulders } from '../../src/sim/placed';
import { growTo, sandForHeight } from '../../src/sim/reefs';
import { Sim, type Command } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { Carry } from '../../src/ui/carry';
import { Controls } from '../../src/ui/controls';

const { boulder: NUMBERS } = screen.controls;
/** Steps that a press must rest. */
const HOLD = Math.round(NUMBERS.holdSeconds * 60);
const SIZES = [[390, 760], [1280, 800]] as const;
const VIEWS = ['along', 'corner', 'facing'] as const;
const EVERY = SIZES.flatMap(([w, h]) => VIEWS.map((name) => [name, w, h] as const));

beforeEach(() => vi.stubGlobal('window', new EventTarget()));
afterEach(() => vi.unstubAllGlobals());

type Kind = 'mouse' | 'touch';

/** A game on a still coast, with the hand put together as src/game.ts does it. */
class Rig {
  readonly state: GameState = createState(content, 1);
  readonly sim = new Sim(content, this.state);
  readonly camera = new Camera(view.camera, content.moon.range);
  readonly said: string[] = [];
  readonly carry: Carry;
  readonly controls: Controls;
  x = 0;
  y = 0;
  /** Everything the moon was told, added up, and the steps in which it was held. */
  moved = 0;
  held = 0;
  private readonly commands: Command[] = [];
  private readonly canvas: EventTarget;
  private readonly kind: Kind;

  constructor(name = 'facing', width = 390, height = 760, kind: Kind = 'mouse') {
    this.kind = kind;
    this.canvas = Object.assign(new EventTarget(), {
      clientWidth: width, clientHeight: height, setPointerCapture: () => undefined,
    });
    this.camera.fit(width, height);
    this.camera.show(name);
    this.camera.follow(this.state.moon.x);
    this.carry = new Carry(this.state, this.camera, () => this.canvas as HTMLCanvasElement, NUMBERS, {
      ask: (command) => this.commands.push(command),
      numbers: () => this.sim.numbers,
      full: (most) => this.said.push(`full ${most}`),
      rooted: () => this.said.push('rooted'),
      noRoom: (kind) => this.said.push(kind === 'seed' ? 'no room for the seed' : 'no room'),
      kept: (kind) => this.said.push(kind === 'seed' ? 'seed kept' : 'kept'),
    });
    this.controls = new Controls(
      this.canvas as HTMLCanvasElement, this.camera, screen.controls, this.carry,
    );
  }

  event(type: string, x = this.x, y = this.y, id = 1): Event {
    if (id === 1) [this.x, this.y] = [x, y];
    return Object.assign(new Event(type), {
      pointerId: id, button: 0, clientX: x, clientY: y, pointerType: this.kind,
    });
  }

  send(type: string, x?: number, y?: number, id?: number): void {
    this.canvas.dispatchEvent(this.event(type, x, y, id));
  }

  step(steps = 1): void {
    for (let t = 0; t < steps; t++) {
      const input = this.controls.take();
      this.moved += Math.abs(input.moveX) + Math.abs(input.moveZ);
      this.held += Number(input.held);
      for (const { type } of this.sim.step(input, this.commands)) {
        if (type === 'lifted' || type === 'placed' || type === 'refused') this.said.push(type);
        if (type === 'planted' || type === 'uprooted' || type === 'crowded') this.said.push(type);
      }
      this.commands.length = 0;
      this.camera.step();
      this.camera.follow(this.state.moon.x, this.carry.active);
    }
  }

  /** Where the middle of a boulder there, or of the ground, is seen. */
  seen(x: number, z: number): readonly [number, number] {
    const { rock, boulder, coral } = this.state.world;
    const i = z * NX + x;
    const at = this.camera.project(x + 0.5, rock[i]! - (boulder[i]! + coral[i]!) / 2, z + 0.5);
    return [at.x, at.y];
  }

  /** Moves the press in a straight line, a few pixels a step. */
  move(x: number, y: number): void {
    const from = [this.x, this.y] as const;
    const steps = Math.ceil(Math.hypot(x - from[0], y - from[1]) / 12);
    for (let k = 1; k <= steps; k++) {
      this.send('pointermove', from[0] + ((x - from[0]) * k) / steps, from[1] + ((y - from[1]) * k) / steps);
      this.step();
    }
  }

  /** The same for the seeds: on the bed, and in the hand. */
  get seeds(): readonly number[] {
    return [this.state.reefs.count, this.carry.inHand('seed')];
  }

  /** Where the boulders are: on the bed for nobody, placed, and in the hand. */
  get where(): readonly number[] {
    const { boulders, placed } = this.state;
    return [boulders.count, placed.count, placed.hand];
  }
}

describe('a press that rests on a boulder', () => {
  it.each(EVERY)('%s: picks it up after 0.4 s and carries it, and never the moon, at %i x %i', (name, w, h) => {
    for (const kind of ['mouse', 'touch'] as const) {
      const rig = new Rig(name, w, h, kind);
      leaveBoulder(rig.state, content, 120, 30);
      rig.send('pointerdown', ...rig.seen(120, 30));
      rig.step(HOLD - 1);
      expect(rig.where).toEqual([1, 0, 0]);
      expect(rig.carry.active).toBe(false);
      rig.step();
      expect([rig.where, rig.said]).toEqual([[0, 0, 1], ['lifted']]);
      // Straight above where it was.
      expect(rig.carry.held()).toEqual({ x: 120, z: 30, rest: { x: 120, z: 30 } });
      const { targetX, targetZ } = rig.state.moon;
      const held = rig.held;
      const [x, y] = [w / 2 + 30, h / 2 + 20];
      rig.move(x, y);
      const over = rig.carry.held()!;
      rig.send('pointerup');
      rig.step();
      expect([rig.where, rig.said]).toEqual([[0, 1, 0], ['lifted', 'placed']]);
      // Where it was shown.
      expect([rig.state.placed.x[0], rig.state.placed.z[0]]).toEqual([over.rest!.x, over.rest!.z]);
      expect([rig.moved, rig.held - held]).toEqual([0, 0]);
      expect([rig.state.moon.targetX, rig.state.moon.targetZ]).toEqual([targetX, targetZ]);
      // The next press is the moon's again.
      rig.send('pointerdown', 40, 40);
      rig.send('pointermove', 80, 90);
      rig.step();
      expect(rig.moved).toBeGreaterThan(1);
    }
  });

  it('goes where the press goes, and with a finger so far ahead that it can be seen', () => {
    const lands = (kind: Kind) => {
      const rig = new Rig('facing', 390, 760, kind);
      leaveBoulder(rig.state, content, 120, 30);
      const [x, y] = rig.seen(120, 30);
      rig.send('pointerdown', x, y);
      rig.step(HOLD);
      rig.move(x - 110, y);
      return { ...rig.carry.held()!.rest!, at: rig.seen(rig.carry.held()!.rest!.x, rig.carry.held()!.rest!.z), x0: x - 110, y0: y };
    };
    const mouse = lands('mouse');
    expect(mouse.z).toBeGreaterThanOrEqual(28);
    expect(mouse.z).toBeLessThanOrEqual(32);
    expect(Math.abs(mouse.at[0] - mouse.x0)).toBeLessThan(10);
    const touch = lands('touch');
    expect(touch.y0 - touch.at[1]).toBeGreaterThan(30);
    expect(touch.z).toBeGreaterThan(mouse.z + 4);
  });

  it('drags the moon when it moves before that, however long it rests later', () => {
    const rig = new Rig();
    leaveBoulder(rig.state, content, 120, 30);
    const [x, y] = rig.seen(120, 30);
    rig.send('pointerdown', x, y);
    rig.step(HOLD - 2);
    rig.move(x + 20, y);
    rig.move(x, y);
    expect(rig.moved).toBeGreaterThan(1);
    rig.step(HOLD * 4);
    expect([rig.where, rig.said]).toEqual([[1, 0, 0], []]);
    expect(rig.held).toBeGreaterThan(HOLD * 4);
  });

  it('a finger that trembles still picks it up, and one beside a boulder does not', () => {
    const rig = new Rig('corner', 390, 760, 'touch');
    leaveBoulder(rig.state, content, 120, 30);
    const [x, y] = rig.seen(120, 30);
    rig.send('pointerdown', x + 6, y - 4);
    for (let t = 0; t < HOLD; t++) {
      rig.send('pointermove', x + 6 + (t % 3), y - 4 - (t % 2));
      rig.step();
    }
    expect(rig.where).toEqual([0, 0, 1]);
    rig.send('pointerup');
    rig.step();
    // It has hardly moved, so it goes back to just where it was.
    expect([rig.state.placed.x[0], rig.state.placed.z[0]]).toEqual([120, 30]);
    rig.send('pointerdown', x + NUMBERS.touchReach + 6, y);
    rig.step(HOLD * 3);
    expect([rig.where, rig.said]).toEqual([[0, 1, 0], ['lifted', 'placed']]);
  });

  it('stays the moon’s and says why when the player has all there can be', () => {
    const rig = new Rig();
    leaveBoulder(rig.state, content, 120, 30);
    rig.state.placed.hand = 1;
    rig.send('pointerdown', ...rig.seen(120, 30));
    rig.step(HOLD * 3);
    expect([rig.where, rig.said]).toEqual([[1, 0, 1], ['full 1']]);
    const { targetX } = rig.state.moon;
    rig.move(rig.x + 40, rig.y);
    expect(rig.state.moon.targetX).toBeGreaterThan(targetX + 1);
  });

  it('ignores a second finger', () => {
    const rig = new Rig('facing', 390, 760, 'touch');
    leaveBoulder(rig.state, content, 120, 30);
    rig.send('pointerdown', ...rig.seen(120, 30));
    rig.step(HOLD);
    const over = rig.carry.held();
    rig.send('pointerdown', 50, 100, 2);
    rig.send('pointermove', 200, 300, 2);
    rig.send('pointerup', 200, 300, 2);
    rig.step(5);
    expect(rig.carry.held()).toEqual(over);
    expect([rig.where, rig.moved]).toEqual([[0, 0, 1], 0]);
  });
});

describe('a boulder that is let go', () => {
  const carrying = (kind: Kind = 'touch'): Rig => {
    const rig = new Rig('facing', 390, 760, kind);
    leaveBoulder(rig.state, content, 120, 30);
    rig.send('pointerdown', ...rig.seen(120, 30));
    rig.step(HOLD);
    return rig;
  };

  it('over the cliff, the sky, or outside the window stays in the hand, and that is said', () => {
    for (const [x, y] of [[195, 5], [195, 758], [-60, 300], [500, 300], [195, 900]] as const) {
      const rig = carrying('mouse');
      rig.move(x, y);
      expect(rig.carry.held()!.rest, `${x}, ${y}`).toBeNull();
      rig.send('pointerup');
      rig.step();
      expect([rig.where, rig.said]).toEqual([[0, 0, 1], ['lifted', 'no room']]);
    }
    const rig = carrying('mouse');
    const { x, y } = rig.camera.project(120, 34, Z0 + 26);
    rig.move(x, y);
    expect(rig.carry.held()!.rest).toBeNull();
  });

  it('by the browser or a page that is left stays in the hand, and that is said', () => {
    for (const end of ['pointercancel', 'lostpointercapture', 'release'] as const) {
      const rig = carrying();
      rig.move(rig.x - 50, rig.y);
      if (end === 'release') rig.controls.release();
      else rig.send(end);
      rig.step(3);
      expect([rig.where, rig.said, rig.carry.active]).toEqual([[0, 0, 1], ['lifted', 'kept'], false]);
    }
  });

  it('comes from the hand again with a drag, and with a tap lands under the moon', () => {
    const rig = carrying();
    rig.send('pointercancel');
    rig.step();
    // The hand is a button at the edge of the window.
    rig.controls.takeFromHand(rig.event('pointerdown', 366, 460) as PointerEvent);
    expect(rig.carry.active).toBe(true);
    rig.move(200, 420);
    const { rest } = rig.carry.held()!;
    rig.send('pointerup');
    rig.step();
    expect([rig.state.placed.x[0], rig.state.placed.z[0]]).toEqual([rest!.x, rest!.z]);
    expect(rig.moved).toBe(0);

    const tapped = carrying();
    tapped.send('pointercancel');
    tapped.step();
    tapped.controls.takeFromHand(tapped.event('pointerdown', 366, 460) as PointerEvent);
    tapped.step(HOLD * 2);
    tapped.send('pointerup');
    tapped.step();
    const { moon, placed } = tapped.state;
    expect(tapped.where).toEqual([0, 1, 0]);
    expect(Math.hypot(placed.x[0]! + 0.5 - moon.x, placed.z[0]! + 0.5 - moon.z)).toBeLessThan(5);
    // There is nothing more in it.
    tapped.controls.takeFromHand(tapped.event('pointerdown', 366, 460) as PointerEvent);
    expect(tapped.carry.active).toBe(false);
  });

  it('can be carried to both ends of the coast, while the moon stays where it is', () => {
    for (const [name, w, h] of EVERY) {
      for (const side of [-1, 1] as const) {
        const rig = new Rig(name, w, h, 'touch');
        leaveBoulder(rig.state, content, 120, 30);
        rig.send('pointerdown', ...rig.seen(120, 30));
        rig.step(HOLD);
        const { targetX, targetZ } = rig.state.moon;
        const way = new Float64Array(2);
        rig.camera.coast(rig.x, rig.y, way);
        let [x, y] = [rig.x, rig.y];
        while (x > 4 && y > 4 && x < w - 4 && y < h - 4) [x, y] = [x + side * way[0]!, y + side * way[1]!];
        rig.move(x, y);
        const middle = rig.camera.middle;
        for (let t = 0; t < 6 * 60; t++) {
          rig.camera.follow(rig.state.moon.x, true);
          rig.controls.take();
        }
        expect((rig.camera.middle - middle) * side, `${name} ${w}`).toBeGreaterThan(20);
        // The end of the coast is in the window.
        const end = rig.camera.project(side < 0 ? 1 : NX - 1, 10, 30);
        expect(end.x > 0 && end.x < w && end.y > 0 && end.y < h, `${name} ${w} ${side}`).toBe(true);
        expect([rig.state.moon.targetX, rig.state.moon.targetZ]).toEqual([targetX, targetZ]);
        // Let go, the view goes back to the moon, softly.
        rig.send('pointercancel');
        const from = rig.camera.middle;
        rig.camera.follow(rig.state.moon.x);
        expect(Math.abs(rig.camera.middle - from)).toBeLessThan(12);
        for (let t = 0; t < 120; t++) rig.camera.follow(rig.state.moon.x);
        const moon = rig.camera.project(rig.state.moon.x, 50, rig.state.moon.z);
        expect(moon.x > 0 && moon.x < w && moon.y > 0 && moon.y < h).toBe(true);
      }
    }
  });

  it('is never lost, whatever presses do', () => {
    const rng = createRandom();
    seedRandom(rng, 5);
    const pick = (n: number): number => Math.floor(nextRandom(rng) * n);
    const rig = new Rig('corner', 390, 760, 'touch');
    rig.state.upgrades['boulder.hold'] = 3;
    for (let x = 90; x < 150; x += 8) leaveBoulder(rig.state, content, x, 24 + (x % 13));
    const all = rig.state.boulders.count;
    let cancels = 0;
    for (let k = 0; k < 160; k++) {
      const { boulders, placed } = rig.state;
      const list = placed.count > 0 && pick(2) === 0 ? placed : boulders;
      if (placed.hand > 0 && pick(2) === 0) {
        rig.controls.takeFromHand(rig.event('pointerdown', 366, 460) as PointerEvent);
      } else {
        const n = pick(list.count);
        rig.send('pointerdown', ...rig.seen(list.x[n]!, list.z[n]!));
      }
      rig.step(pick(3) === 0 ? pick(HOLD) : HOLD + pick(10));
      rig.move(pick(450) - 30, pick(820) - 30);
      if (pick(4) === 0) {
        cancels++;
        if (pick(2) === 0) rig.controls.release();
        else rig.send('pointercancel');
      } else rig.send('pointerup');
      rig.step(1 + pick(4));
      expect(rig.state.boulders.count + ownedBoulders(rig.state), `after press ${k}`).toBe(all);
      expect(ownedBoulders(rig.state)).toBeLessThanOrEqual(4);
    }
    const lifts = rig.said.filter((what) => what === 'lifted').length;
    const places = rig.said.filter((what) => what === 'placed').length;
    expect(Math.min(lifts, places, cancels)).toBeGreaterThan(15);
  }, 5 * 60_000);
});

describe('reef seeds', () => {
  /** With `most` seeds bought. One step makes the numbers of the sim know. */
  const owning = (most: number, name = 'facing', width = 390, height = 760, kind: Kind = 'touch'): Rig => {
    const rig = new Rig(name, width, height, kind);
    rig.state.upgrades['reef.seed'] = most;
    rig.step();
    return rig;
  };
  const fromHand = (rig: Rig): void =>
    rig.controls.takeFromHand(rig.event('pointerdown', 32, 460) as PointerEvent, 'seed');

  it.each(EVERY)('%s: are dragged from their hand onto the bed, and never move the moon, at %i x %i', (name, w, h) => {
    for (const kind of ['mouse', 'touch'] as const) {
      const rig = owning(2, name, w, h, kind);
      expect(rig.seeds).toEqual([0, 2]);
      fromHand(rig);
      expect(rig.carry.what).toBe('seed');
      const [x, y] = rig.seen(128, 26);
      rig.move(x, y);
      const over = rig.carry.held()!;
      expect(over).toMatchObject({ seed: true, rest: { x: expect.any(Number) } });
      rig.send('pointerup');
      rig.step();
      expect([rig.seeds, rig.said, rig.moved]).toEqual([[1, 1], ['planted'], 0]);
      expect([rig.state.reefs.x[0], rig.state.reefs.z[0]]).toEqual([over.rest!.x, over.rest!.z]);
    }
  });

  it('go under the moon with a tap, and with the keyboard', () => {
    const rig = owning(2);
    fromHand(rig);
    rig.send('pointerup');
    rig.step();
    const { moon, reefs } = rig.state;
    expect(rig.seeds).toEqual([1, 1]);
    expect(Math.hypot(reefs.x[0]! + 0.5 - moon.x, reefs.z[0]! + 0.5 - moon.z)).toBeLessThan(5);
    // The keyboard, with a boulder in the other hand that stays there.
    rig.state.placed.hand = 1;
    moon.x = moon.targetX = 60;
    rig.carry.putUnderMoon('seed');
    rig.step();
    expect([rig.seeds, rig.where]).toEqual([[2, 0], [0, 0, 1]]);
  });

  it('are chosen by the hand that is pressed, with boulders in the other', () => {
    const rig = owning(1);
    rig.state.placed.hand = 1;
    rig.controls.takeFromHand(rig.event('pointerdown', 366, 460) as PointerEvent);
    expect(rig.carry.what).toBe('boulder');
    rig.move(200, 420);
    expect(rig.carry.held()).not.toHaveProperty('seed');
    rig.send('pointerup');
    rig.step();
    expect([rig.seeds, rig.where]).toEqual([[0, 1], [0, 1, 0]]);
    fromHand(rig);
    rig.move(120, 420);
    rig.send('pointerup');
    rig.step();
    expect([rig.seeds, rig.where, rig.said]).toEqual([[1, 0], [0, 1, 0], ['placed', 'planted']]);
    // There is nothing more in it.
    fromHand(rig);
    expect(rig.carry.active).toBe(false);
  });

  it('can be moved while they are seeds, and not once the reef has taken root', () => {
    const { reef } = content;
    const rig = owning(1);
    fromHand(rig);
    rig.move(200, 420);
    rig.send('pointerup');
    rig.step();
    const { reefs } = rig.state;
    const [x, z] = [reefs.x[0]!, reefs.z[0]!];
    rig.send('pointerdown', ...rig.seen(x, z));
    rig.step(HOLD);
    expect([rig.seeds, rig.carry.what, rig.said]).toEqual([[0, 1], 'seed', ['planted', 'uprooted']]);
    rig.send('pointerup');
    rig.step();
    expect([reefs.x[0], reefs.z[0]]).toEqual([x, z]);
    growTo(rig.state, reef, 0, sandForHeight(reef, reef.root + 0.5));
    rig.send('pointerdown', ...rig.seen(x, z));
    rig.step(HOLD);
    expect([rig.seeds, rig.carry.active, rig.said.at(-1)]).toEqual([[1, 0], false, 'rooted']);
    // The press goes on as the moon's.
    const { targetX } = rig.state.moon;
    rig.move(rig.x + 40, rig.y);
    expect(rig.state.moon.targetX).toBeGreaterThan(targetX + 1);
  });

  it('are never lost, wherever a press lets go of them or the browser takes it', () => {
    for (const [x, y] of [[195, 5], [195, 758], [-60, 300], [195, 900]] as const) {
      const rig = owning(1);
      fromHand(rig);
      rig.move(x, y);
      rig.send('pointerup');
      rig.step();
      expect([rig.seeds, rig.said], `${x}, ${y}`).toEqual([[0, 1], ['no room for the seed']]);
    }
    for (const end of ['pointercancel', 'lostpointercapture', 'release'] as const) {
      const rig = owning(1);
      fromHand(rig);
      rig.move(200, 420);
      if (end === 'release') rig.controls.release();
      else rig.send(end);
      rig.step(3);
      expect([rig.seeds, rig.said, rig.carry.active]).toEqual([[0, 1], ['seed kept'], false]);
    }
  });
});

describe('what is said about boulders and reefs', () => {
  it('has at most 12 words in a line', () => {
    for (const line of [...Object.values(screen.text.boulders), ...Object.values(screen.text.reefs)]) {
      expect(line.split(/\s+/).length, line).toBeLessThanOrEqual(12);
    }
  });
});
