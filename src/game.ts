import { Clock } from './clock';
import { content, idle, keepsakes, screen, seas, view } from './content';
import { Camera } from './render/camera';
import { Effects } from './render/effects';
import { Finds } from './render/finds';
import { Pulse } from './render/pulse';
import { Renderer } from './render/renderer';
import { Spray } from './render/spray';
import { markTime, secondsSince } from './save/away';
import { makeCode, readCode } from './save/code';
import { knownFrom } from './save/learned';
import { isReadable, writeSave, type SaveContext } from './save/format';
import { newProgress, restoreGame, takeProgress, type Progress } from './save/progress';
import { browserStorage, SaveStore } from './save/store';
import { loadView, saveView } from './save/view';
import { placeRows } from './sim/building-rows';
import { TICKS_PER_SECOND } from './sim/constants';
import { awayEarnings, IdleMeter, withHours } from './sim/idle';
import { fullSets } from './sim/keepsakes';
import { earnedOf, offersOf, spentOn } from './sim/shop';
import type { MoonInput } from './sim/moon';
import { Sim, type Command, type SimEvent } from './sim/sim';
import { createState, type GameState } from './sim/state';
import { layBall } from './sim/ball';
import { layFirst } from './sim/stones';
import { setLevels, statOf } from './sim/upgrades';
import { STANDS } from './sim/wall';
import { placeAt, type StartOptions } from './start';
import { Announcer, type Earned } from './ui/announcer';
import { AwayScreen } from './ui/away-screen';
import { Carry } from './ui/carry';
import { Controls } from './ui/controls';
import { fill } from './ui/format';
import { Hand } from './ui/hand';
import { worldOf } from './ui/hints';
import { Hud } from './ui/hud';
import { Orbit } from './ui/orbit';
import { OrbitButton } from './ui/orbit-button';
import { SavePanel } from './ui/save-panel';
import { Shelf } from './ui/shelf';
import { Shop, type ShopEntry } from './ui/shop';
import { Signs } from './ui/signs';
import { ViewArrows, type Side } from './ui/view-arrows';

/** What happens at the end of a sea is saved at once. */
const CROSSED: ReadonlySet<SimEvent['type']> = new Set(['cracks', 'falls', 'opens', 'arrives']);
const NO_COMMANDS: readonly Command[] = [];
/** What the player has moved by hand. */
const MOVED: ReadonlySet<SimEvent['type']> = new Set([
  'placed', 'lifted', 'planted', 'uprooted', 'ballLifted', 'ballPlaced', 'ballReturned',
  'kelpLifted', 'kelpPlanted', 'kelpReturned', 'orbited',
]);
/** The rows that the shop can show. */
const SHOP_ROWS: readonly ShopEntry[] = content.upgrades.list.flatMap(({ id, name, shop }) =>
  shop ? [{ id, name, ...shop }] : [],
);
const SAVES: SaveContext = { seas, limits: screen.saving, firstSeed: screen.start.seed };
/** In ms, as `markTime` takes it. */
const AHEAD = idle.aheadHours * 60 * 60 * 1000;

/** Ties the simulation, the picture, the player's hands and the clock together. */
export class Game {
  readonly state: GameState;
  readonly camera: Camera;
  private readonly sim: Sim;
  private readonly renderer: Renderer | null;
  private effects: Effects;
  private spray: Spray;
  private readonly controls: Controls;
  private readonly carry: Carry;
  private readonly hand: Hand;
  private readonly seeds: Hand;
  private readonly ball: Hand;
  private readonly kelp: Hand;
  private readonly orbit: Orbit;
  private readonly orbitButton: OrbitButton;
  private readonly hud: Hud;
  private readonly arrows: ViewArrows;
  private readonly signs: Signs;
  private readonly clock = new Clock(screen.loop);
  private readonly calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  private frame: number | null = null;
  private paused: boolean;
  /** Null in a tester's game, which is never saved. */
  private readonly store: SaveStore | null;
  /** The progress that the state does not keep, as it was at the last save. */
  private kept: Progress;
  private played: number;
  private suggested: boolean;
  private savedAt = performance.now();
  private meter: IdleMeter;
  /** The time of day the game last ran, as `Date.now` gives it. */
  private at: number | null;
  /** Whether the moon has ever been touched in this game. */
  private touched: boolean;
  private away: AwayScreen | null = null;
  private readonly shop: Shop;
  private readonly shelf: Shelf;
  /** What has just been found, in the bay. */
  private readonly finds = new Finds(view.keepsakes);
  /** How many sets of keepsakes are complete, as far as it has been said. */
  private full = 0;
  private readonly announcer: Announcer;
  private readonly pulse = new Pulse(view.effects.pulse);
  /** What the levels a tester asked for would have cost. Nothing of it was ever earned. */
  private granted = 0;
  /** What the player has asked for, done in the next step. */
  private readonly commands: Command[] = [];

  constructor(app: HTMLElement, options: StartOptions & { readonly saves?: boolean }) {
    const { seed, resonance, metres = 0, buildings = 0, wall = false, abrasives = false, kelp: patches = 0, second = false, paused, saves = false } = options;
    this.paused = paused;
    this.store = saves ? new SaveStore(browserStorage(), SAVES) : null;
    const saved = this.store?.load().save ?? null;
    const beginning = wall ? screen.start.wall : abrasives ? screen.start.abrasives : null;
    const place = !wall && metres > 0 ? placeAt(content, metres) : { sea: content, rows: beginning?.rows ?? 0 };
    this.state = createState(place.sea, seed, place.rows);
    if (saved) {
      restoreGame(
        this.state, seas, saved.progress, saved.coast, screen.start.maxResonance, saved.memory,
        saved.beforeKeepsakes,
      );
    } else {
      if (beginning) setLevels(this.state, beginning.upgrades);
      else setLevels(this.state, screen.start.layers[place.sea.layers.list[this.state.layer]!.id] ?? {});
      if (abrasives) {
        const { stones, ball } = screen.start.abrasives;
        layFirst(this.state, content, stones);
        layBall(this.state, { ...content.abrasives.ball, count: 1 }, this.state.moon.x, ball);
      }
      // All hamlets have fallen by then.
      if (wall) this.state.keepsakes.fill(1, 0, content.keepsakes.size);
      if (patches > 0) this.state.upgrades['kelp.patch'] = Math.min(content.kelp.most, patches);
      if (second) this.state.upgrades['second.moon'] = 1;
      this.state.resonance.level = resonance || (beginning?.resonance ?? 0);
      placeRows(this.state, content.buildings, buildings);
      this.granted = spentOn(this.state, content.upgrades, 'sand');
    }
    this.kept = saved?.progress ?? newProgress(this.state.seed);
    this.played = this.kept.played;
    this.suggested = this.kept.suggested;
    this.meter = new IdleMeter(idle, content.moon.drift, saved?.away);
    this.at = saved?.away?.at ?? null;
    // A save from before this was kept has been played if anything was earned in it.
    this.touched = saved?.away?.touched ?? this.earned().sand > 0;
    this.sim = new Sim(content, this.state);
    this.effects = this.newEffects();
    this.camera = new Camera(view.camera, content.moon.range);
    this.camera.show(saved?.view ?? loadView() ?? view.camera.firstView);
    this.camera.follow(this.state.moon.x);
    this.spray = new Spray(view.spray, content.sand.value, this.state);

    const canvas = document.createElement('canvas');
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'application');
    canvas.setAttribute('aria-label', screen.text.bay);
    app.append(canvas);
    // Under everything else on the page, as they are things in the bay.
    this.signs = new Signs(app, content.hamlets.most);
    this.hud = new Hud(app, screen);
    const { boulders: words, reefs, ball, kelp } = screen.text;
    const wordsFor = { boulder: words, seed: reefs, ball, kelp };
    this.carry = new Carry(this.state, this.camera, () => canvas, screen.controls.boulder, {
      ask: (command) => this.commands.push(command),
      numbers: () => this.sim.numbers,
      full: (most) =>
        this.tell(fill(most < content.boulders.hand.most ? words.more : words.full, most)),
      rooted: () => this.tell(reefs.rooted),
      noRoom: (kind) => this.tell(wordsFor[kind].noRoom),
      kept: (kind) => this.tell(wordsFor[kind].kept),
    });
    this.orbit = new Orbit(this.state, this.camera, content.second.orbit, view.second.above, screen.controls.orbit, {
      ask: (command) => this.commands.push(command),
      editing: (on) => {
        this.orbitButton.press(on);
        if (on) this.tell(screen.text.orbit.edit);
      },
    });
    this.controls = new Controls(canvas, this.camera, screen.controls, this.carry, this.orbit);
    this.hand = new Hand(app, 'boulder', words.hand, {
      press: (event) => this.controls.takeFromHand(event),
      put: () => this.carry.putUnderMoon('boulder'),
    });
    this.seeds = new Hand(app, 'seed', reefs.hand, {
      press: (event) => this.controls.takeFromHand(event, 'seed'),
      put: () => this.carry.putUnderMoon('seed'),
    });
    this.ball = new Hand(app, 'ball', ball.hand, {
      press: (event) => this.controls.takeFromHand(event, 'ball'),
      put: () => this.carry.putUnderMoon('ball'),
    });
    this.kelp = new Hand(app, 'kelp', kelp.hand, {
      press: (event) => this.controls.takeFromHand(event, 'kelp'),
      put: () => this.carry.putUnderMoon('kelp'),
    });
    this.orbitButton = new OrbitButton(app, screen.text.orbit.button, () => this.orbit.toggle());
    this.arrows = new ViewArrows(app, screen.text.views, (side) => this.turn(side));
    this.arrows.show((side) => this.camera.canTurn(side));
    // Before the save button, so that Tab goes from the system buttons on into the shop.
    this.shop = new Shop(app, screen.text.shop, content.upgrades.systems, SHOP_ROWS, {
      buy: (id) => this.buy(id),
      pulse: (system) => this.pulse.start(system),
      opening: () => {
        this.hud.openedShop();
        this.shelf.close(false);
        savePanel.hide();
      },
    });
    // It is opened from the distance counter, which the hud has made.
    this.shelf = new Shelf(
      app, app.querySelector<HTMLElement>('#distance')!, screen.text.shelf, keepsakes, content.keepsakes.bonus,
      () => {
        this.shop.close(false);
        savePanel.hide();
      },
    );
    const savePanel = new SavePanel(app, screen.text.save, {
      status: () => this.status(),
      code: () => this.code(),
      read: (text) => readCode(text, SAVES),
      use: (progress) => this.use(progress),
      opening: () => {
        this.shop.close(false);
        this.shelf.close(false);
      },
    });
    this.announcer = new Announcer(
      app,
      screen.text.shop,
      new Map(SHOP_ROWS.map(({ id, name }) => [id, name])),
      screen.hud.announceSeconds * TICKS_PER_SECOND,
    );
    // After the save panel, which covers it while it is open.
    this.away = new AwayScreen(app, screen.text.away, () => canvas.focus());
    this.renderer = Renderer.create(canvas, view, content.boulders.hand.most);
    if (!this.renderer) {
      this.hud.say(screen.text.noWebGL);
      return;
    }
    this.hud.reset(saved?.learned ?? []);
    this.announcer.reset(offersOf(this.state, content.upgrades), this.earned());
    this.full = fullSets(this.state.keepsakes, content.keepsakes.size);
    // What hamlets that were down before there were keepsakes have left is news.
    if (saved?.beforeKeepsakes) {
      for (let n = 0; n < this.state.keepsakes.length; n++) if (this.state.keepsakes[n] === 1) this.tellFound(n);
    }
    this.refresh();
    this.resize();
    if (this.store?.locked === 'newer') {
      this.hud.hold(screen.text.save.newer, screen.saving.suggestSeconds * TICKS_PER_SECOND);
    }
    if (this.store) keepStorage();
    this.comeBack();

    window.addEventListener('resize', () => this.resize());
    // An iPhone web app grows to the whole screen after it opens, and the window does not say so.
    new ResizeObserver(() => this.resize()).observe(canvas);
    canvas.addEventListener('webglcontextlost', (event) => {
      // Without this the browser would never give the context back.
      event.preventDefault();
      this.renderer?.stop();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.renderer?.start();
      this.draw();
    });
    document.addEventListener('visibilitychange', () => {
      this.controls.release();
      if (document.hidden) this.save();
      this.run();
    });
    window.addEventListener('pagehide', () => this.save());
    this.run();
  }

  private newEffects(): Effects {
    const { sea, layer } = this.state;
    return new Effects(view.effects, view.seas[sea]!, layer, sea);
  }

  /** Stops the clock until it is called with false. */
  pause(paused: boolean): void {
    this.paused = paused;
    this.run();
  }

  /** Starts or stops the loop. In a hidden tab nothing runs at all. */
  private run(): void {
    const running = !this.paused && !document.hidden;
    if (running === (this.frame !== null)) return;
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.clock.reset();
    this.frame = running ? requestAnimationFrame(this.onFrame) : null;
  }

  private readonly onFrame = (now: number): void => {
    this.frame = requestAnimationFrame(this.onFrame);
    this.comeBack();
    const steps = this.clock.steps(now);
    for (let k = 0; k < steps; k++) this.step(this.controls.take());
    if (steps > 0) this.draw();
    if (now - this.savedAt >= screen.saving.everySeconds * 1000) this.save();
  };

  /**
   * Keeps the time of day, and pays for the time since the game last ran: since the last visit, or
   * since the tab was hidden or the machine slept. The coast stays as it was.
   */
  private comeBack(): void {
    const { store, state } = this;
    if (!store) return;
    const now = Date.now();
    let from = this.at;
    this.at = markTime(from, now, AHEAD);
    if (secondsSince(from, now) < idle.leastSeconds || store.locked) return;
    // Another tab may have run since, and then those hours are its own.
    from = Math.max(from!, store.mark() ?? 0);
    const paid = withHours(idle, statOf(state, content.upgrades, 'memory.hours'));
    const found = awayEarnings(this.meter.rates(), secondsSince(from, now), paid);
    if (found.sand === 0 && found.gold === 0) return;
    state.sand += found.sand;
    state.gold += found.gold;
    // At once, and both in one write, so that a crash neither loses it nor pays it twice.
    this.save();
    this.refresh();
    const focused = document.activeElement;
    this.away?.show(found, focused === document.body || focused?.tagName === 'CANVAS');
  }

  /** Saves the game now. Returns whether it is in the browser's storage. */
  save(): boolean {
    this.savedAt = performance.now();
    if (!this.store) return false;
    this.kept = this.progress();
    const away = { ...this.meter.rates(), at: this.at, touched: this.touched };
    const learned = this.hud.learned();
    return this.store.write(
      writeSave(this.state, this.kept, this.camera.view, SAVES, away, learned),
    );
  }

  /** Says one thing about boulders or reefs for a while. */
  private tell(line: string): void {
    this.hud.hold(line, screen.hud.tellSeconds * TICKS_PER_SECOND);
  }

  /** Asks for one level of an upgrade, once however often it is pressed before the next step. */
  buy(id: string): void {
    if (this.commands.some((command) => command.type === 'buy' && command.id === id)) return;
    this.commands.push({ type: 'buy', id });
  }

  /** All that was ever earned, spent or not. */
  private earned(): Earned {
    const { state } = this;
    return {
      sand: earnedOf(state, content.upgrades, 'sand') - this.granted,
      gold: earnedOf(state, content.upgrades, 'gold'),
      pearls: earnedOf(state, content.upgrades, 'pearls'),
    };
  }

  /** Keepsake number `n` has been found: the shelf marks it, and it is said when its turn comes. */
  private tellFound(n: number): void {
    const { size } = content.keepsakes;
    this.announcer.found(keepsakes.sets[Math.floor(n / size)]![n % size]!.name);
    this.shelf.arrived();
  }

  /** Brings the counters, the shop, the shelf and the news up to date. */
  private refresh(): void {
    const offers = offersOf(this.state, content.upgrades);
    const earned = this.earned();
    this.hud.count(this.state, earned, worldOf(this.state, offers, this.played, content.moon.flick.sea));
    this.shop.update(offers);
    this.shelf.update(this.state.keepsakes, this.state.sea);
    this.showHand();
    this.announcer.note(offers, earned);
  }

  /** The hand holds one less while something of it is carried. */
  private showHand(): void {
    const { carry } = this;
    this.hand.show(Math.max(0, carry.inHand('boulder') - (carry.what === 'boulder' ? 1 : 0)));
    this.seeds.show(Math.max(0, carry.inHand('seed') - (carry.what === 'seed' ? 1 : 0)));
    this.ball.show(Math.max(0, carry.inHand('ball') - (carry.what === 'ball' ? 1 : 0)));
    this.kelp.show(Math.max(0, carry.inHand('kelp') - (carry.what === 'kelp' ? 1 : 0)));
    this.orbitButton.show(this.state.second.out === 1);
  }

  /** What the player has bought or moved is saved at once. */
  purchased(): void {
    this.save();
  }

  /** The progress as it is now. */
  progress(): Progress {
    const kept = { ...this.kept, played: this.played, suggested: this.suggested };
    return takeProgress(this.state, kept);
  }

  /** The progress as a code to copy, or null when no code would work. */
  code(): string | null {
    return makeCode(this.progress(), SAVES);
  }

  /**
   * Plays on from the progress of a code that has been read and checked. The coast is built again
   * from it. The game that was here is saved first, and so becomes the backup.
   */
  use(progress: Progress): void {
    this.save();
    restoreGame(this.state, seas, progress, null, screen.start.maxResonance);
    this.kept = progress;
    this.played = progress.played;
    this.suggested = progress.suggested;
    // A code holds no time and no rates, so it pays for nothing. The rates are measured anew.
    this.meter = new IdleMeter(idle, content.moon.drift);
    this.touched = true;
    this.away?.clear();
    this.effects = this.newEffects();
    this.spray = new Spray(view.spray, content.sand.value, this.state);
    this.orbit.toggle(false);
    this.controls.release();
    this.camera.follow(this.state.moon.x);
    this.commands.length = 0;
    this.granted = 0;
    this.shop.close(false);
    this.shelf.reset();
    this.finds.clear();
    this.full = fullSets(this.state.keepsakes, content.keepsakes.size);
    // A code holds no list of what was learned, and whoever has one has played.
    const known = knownFrom(progress, true, screen.saving);
    this.hud.reset([...new Set([...this.hud.learned(), ...known])]);
    this.announcer.reset(offersOf(this.state, content.upgrades), this.earned());
    this.refresh();
    this.save();
    this.draw();
  }

  private status(): string {
    const saved = this.save();
    const { kept, notKept, newer, broken } = screen.text.save;
    if (this.store?.locked === 'newer') return newer;
    if (!isReadable(this.progress(), SAVES)) return broken;
    return saved ? kept : notKept;
  }

  /** One step of 1/60 s. */
  step(input: MoonInput): void {
    const { state, camera } = this;
    if (input.held || input.moveX !== 0 || input.moveZ !== 0) this.touched = true;
    const { sand, gold } = state;
    const { commands } = this;
    const { targetX, targetZ } = state.moon;
    const buying = commands.length > 0;
    // What a purchase takes was not lost by the sea, so it is added back to what the step earned.
    const spentSand = buying ? spentOn(state, content.upgrades, 'sand') : 0;
    const spentGold = buying ? spentOn(state, content.upgrades, 'gold') : 0;
    const events = this.sim.step(input, buying ? commands : NO_COMMANDS);
    const paidSand = buying ? spentOn(state, content.upgrades, 'sand') - spentSand : 0;
    const paidGold = buying ? spentOn(state, content.upgrades, 'gold') - spentGold : 0;
    commands.length = 0;
    // What a crossing earns comes once, and time away is not paid from it.
    if (state.crossing.stage === STANDS) {
      this.meter.add(state.sand - sand + paidSand, state.gold - gold + paidGold, state.moon.idle);
    }
    for (const { type } of events) {
      if (type === 'refused') this.tell(screen.text.boulders.noRoom);
      if (type === 'returned') this.tell(screen.text.boulders.returned);
      if (type === 'crowded') this.tell(screen.text.reefs.noRoom);
      if (type === 'washed') this.tell(screen.text.reefs.washed);
      if (type === 'ballRefused') this.tell(screen.text.ball.noRoom);
      if (type === 'ballReturned') this.tell(screen.text.ball.returned);
      if (type === 'kelpRefused') this.tell(screen.text.kelp.noRoom);
      if (type === 'kelpReturned') this.tell(screen.text.kelp.returned);
      if (type === 'opens') this.effects.enter(view.seas[state.sea]!);
    }
    let found = false;
    for (const event of events) {
      if (event.type !== 'keepsake') continue;
      found = true;
      this.tellFound(event.keepsake);
    }
    if (found && fullSets(state.keepsakes, content.keepsakes.size) > this.full) {
      this.full = fullSets(state.keepsakes, content.keepsakes.size);
      this.announcer.add(fill(screen.text.shop.shelfFull, Math.round(content.keepsakes.bonus * 100)));
    }
    camera.step();
    camera.follow(state.moon.x, this.carry.active);
    const from = camera.from;
    const to = from + view.camera.columns;
    this.effects.step(state, events, from, to);
    this.spray.step(state);
    this.finds.step(state, events);
    const { moon } = state;
    const covered = this.shop.isOpen || this.shelf.isOpen || (this.away?.isOpen ?? false);
    this.hud.step(input, moon.targetX - targetX, moon.targetZ - targetZ, events, covered);
    const moved = events.some(({ type }) => MOVED.has(type));
    const bought = buying && events.some(({ type }) => type === 'bought');
    if (bought || moved || found || state.tick % screen.hud.everyTicks === 0) this.refresh();
    // At once, so that nothing that was found is lost.
    if (bought || moved || found || events.some(({ type }) => CROSSED.has(type))) this.purchased();
    this.announcer.step();
    this.pulse.step();
    this.played++;
    this.suggest();
  }

  /** Says once, after some play, how to keep the coast. */
  private suggest(): void {
    const { suggestAfterMinutes, suggestSeconds } = screen.saving;
    if (this.suggested || this.played < suggestAfterMinutes * 60 * TICKS_PER_SECOND) return;
    this.suggested = true;
    this.hud.hold(screen.text.save.suggest, suggestSeconds * TICKS_PER_SECOND);
    this.save();
  }

  draw(): void {
    const { effects, state } = this;
    const still = this.calm.matches;
    this.shake(still ? 0 : effects.shake);
    this.renderer?.draw(state, this.camera, effects, this.spray, this.pulse, still, this.carry.held(), this.finds,
      this.orbit.editing ? this.orbit.shown : null);
    this.signs.draw(state, seas[state.sea]!, this.camera);
    this.hud.draw(state, still ? 0 : effects.flash * view.effects.flash.grow);
  }

  /** Turns to the next view on that side, if there is one, and remembers it. */
  private turn(side: Side): void {
    const { camera } = this;
    if (!camera.canTurn(side)) return;
    camera.turn(side, this.calm.matches);
    this.controls.stopCarrying();
    // A player's view goes into the save. A tester's game has none.
    if (!this.store) saveView(camera.view);
    this.arrows.show((side) => camera.canTurn(side));
  }

  private shake(size: number): void {
    const by = size > view.effects.shake.least ? size * 2 : 0;
    // The camera moves and not the canvas, or the sky would show at the edge of the window.
    this.camera.push((Math.random() - 0.5) * by, (Math.random() - 0.5) * by);
  }

  private resize(): void {
    this.renderer?.resize(this.camera);
    this.draw();
  }
}

/** Asks the browser not to clear the save when it needs room. It may say no, or not know how. */
function keepStorage(): void {
  try {
    navigator.storage?.persist?.().catch(() => undefined);
  } catch {
    // Blocked. The save is kept as long as the browser likes.
  }
}
