import { Clock } from './clock';
import { content, idle, screen, seas, view } from './content';
import { Camera } from './render/camera';
import { Effects } from './render/effects';
import { Renderer } from './render/renderer';
import { Spray } from './render/spray';
import { markTime, secondsSince } from './save/away';
import { makeCode, readCode } from './save/code';
import { isReadable, writeSave, type SaveContext } from './save/format';
import { newProgress, restoreGame, takeProgress, type Progress } from './save/progress';
import { browserStorage, SaveStore } from './save/store';
import { loadView, saveView } from './save/view';
import { ROWS_PER_METRE, TICKS_PER_SECOND } from './sim/constants';
import { awayEarnings, IdleMeter } from './sim/idle';
import type { MoonInput } from './sim/moon';
import { Sim, type Command } from './sim/sim';
import { createState, type GameState } from './sim/state';
import type { StartOptions } from './start';
import { AwayScreen } from './ui/away-screen';
import { Controls } from './ui/controls';
import { Hud } from './ui/hud';
import { SavePanel } from './ui/save-panel';
import { ViewArrows, type Side } from './ui/view-arrows';

const NO_COMMANDS: readonly Command[] = [];
/** The first sea. Session 4.7 crosses to the next. */
const SEA = 0;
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
  private readonly hud: Hud;
  private readonly arrows: ViewArrows;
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

  constructor(app: HTMLElement, options: StartOptions & { readonly saves?: boolean }) {
    const { seed, resonance, metres = 0, paused, saves = false } = options;
    this.paused = paused;
    this.store = saves ? new SaveStore(browserStorage(), SAVES) : null;
    const saved = this.store?.load().save ?? null;
    this.state = createState(content, seed, metres * ROWS_PER_METRE);
    if (saved) {
      restoreGame(this.state, seas, saved.progress, saved.coast, screen.start.maxResonance);
    } else {
      this.state.resonance.level = resonance;
    }
    this.kept = saved?.progress ?? newProgress(this.state.seed);
    this.played = this.kept.played;
    this.suggested = this.kept.suggested;
    this.meter = new IdleMeter(idle, content.moon.drift, saved?.away);
    this.at = saved?.away?.at ?? null;
    // A save from before this was kept has been played if anything was earned in it.
    this.touched = saved?.away?.touched ?? this.state.sand > 0;
    this.sim = new Sim(content, this.state);
    this.effects = new Effects(view.effects, view.seas[SEA]!, this.state.layer);
    this.camera = new Camera(view.camera, content.moon.range);
    this.camera.show(saved?.view ?? loadView() ?? view.camera.firstView);
    this.camera.follow(this.state.moon.x);
    this.spray = new Spray(view.spray, content.sand.value, this.state);

    const canvas = document.createElement('canvas');
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'application');
    canvas.setAttribute('aria-label', screen.text.bay);
    app.append(canvas);
    this.hud = new Hud(app, screen);
    this.controls = new Controls(canvas, this.camera, screen.controls);
    this.arrows = new ViewArrows(app, screen.text.views, (side) => this.turn(side));
    this.arrows.show((side) => this.camera.canTurn(side));
    new SavePanel(app, screen.text.save, {
      status: () => this.status(),
      code: () => this.code(),
      read: (text) => readCode(text, SAVES),
      use: (progress) => this.use(progress),
    });
    // After the save panel, which covers it while it is open.
    this.away = new AwayScreen(app, screen.text.away, () => canvas.focus());
    this.renderer = Renderer.create(canvas, view, SEA);
    if (!this.renderer) {
      this.hud.say(screen.text.noWebGL);
      return;
    }
    this.hud.reset(this.state.sand > 0 && this.touched);
    this.hud.count(this.state);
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
    const found = awayEarnings(this.meter.rates(), secondsSince(from, now), idle);
    if (found.sand === 0 && found.gold === 0) return;
    state.sand += found.sand;
    state.gold += found.gold;
    // At once, and both in one write, so that a crash neither loses it nor pays it twice.
    this.save();
    this.hud.count(state);
    const focused = document.activeElement;
    this.away?.show(found, focused === document.body || focused?.tagName === 'CANVAS');
  }

  /** Saves the game now. Returns whether it is in the browser's storage. */
  save(): boolean {
    this.savedAt = performance.now();
    if (!this.store) return false;
    this.kept = this.progress();
    const away = { ...this.meter.rates(), at: this.at, touched: this.touched };
    return this.store.write(writeSave(this.state, this.kept, this.camera.view, SAVES, away));
  }

  /** For whatever sells something: a purchase is saved at once. */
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
    this.effects = new Effects(view.effects, view.seas[SEA]!, this.state.layer);
    this.spray = new Spray(view.spray, content.sand.value, this.state);
    this.controls.release();
    this.camera.follow(this.state.moon.x);
    this.hud.reset(this.state.sand > 0);
    this.hud.count(this.state);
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
    const events = this.sim.step(input, NO_COMMANDS);
    this.meter.add(state.sand - sand, state.gold - gold, state.moon.idle);
    camera.step();
    camera.follow(state.moon.x);
    const from = camera.from;
    const to = from + view.camera.columns;
    this.effects.step(state, events, from, to);
    this.spray.step(state);
    this.hud.step(events, this.touched);
    if (state.tick % screen.hud.everyTicks === 0) this.hud.count(state);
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
    this.renderer?.draw(state, this.camera, effects, this.spray, still);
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
