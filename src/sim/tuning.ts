import type { Content } from './content';
import { fullSets } from './keepsakes';
import type { GameState } from './state';
import { levelOf, statOf } from './upgrades';

// What the upgrades bought do to the numbers a sea is played with. Each stat of
// src/content/upgrades.json changes one of them, and the rest of the simulation only reads `numbers`.

export interface Tuning {
  /** The numbers of the sea as the levels have made them. */
  readonly numbers: Content;
  /** Brings `numbers` up to date with the levels in `state`. It allocates nothing. */
  readonly follow: (state: GameState) => void;
}

/** Call `follow` before `numbers` is read. With nothing bought they are exactly those of `content`. */
export function createTuning(content: Content): Tuning {
  const { upgrades } = content;
  const { list } = upgrades;
  const { undercut: rock, slab: cap } = content.cliff;
  const pull = { ...content.moon.pull };
  const flick = { ...content.moon.flick };
  const beat = { ...content.resonance.beat };
  const streak = { ...content.resonance.streak };
  const undercut = { ...rock };
  const hang = { ...cap.hang };
  const splash = { ...cap.splash };
  const carry = { ...content.sand.carry };
  const sand = { ...content.sand, carry };
  const claws = { ...content.crabs.claws };
  const crabs = { ...content.crabs, claws };
  const hand = { ...content.boulders.hand };
  const beam = { ...content.boulders.beam };
  const grow = { ...content.reef.grow };
  const chip = { ...content.reef.chip };
  const reef = { ...content.reef, grow, chip };
  const buildings = { ...content.buildings };
  const memory = { ...content.memory };
  const { abrasives } = content;
  const hit = { ...abrasives.hit };
  const ground = { ...abrasives.bed };
  const ball = { ...abrasives.ball };
  const sill = { ...abrasives.sill };
  const stones = { ...abrasives, hit, bed: ground, ball, sill };
  const numbers: Content = {
    ...content,
    moon: { ...content.moon, pull, flick },
    resonance: { ...content.resonance, beat, streak },
    cliff: { ...content.cliff, undercut, slab: { ...cap, hang, splash } },
    sand,
    crabs,
    boulders: { ...content.boulders, hand, beam },
    reef,
    buildings,
    memory,
    abrasives: stones,
  };
  /** The level of each row that `numbers` was last worked out for. None yet. */
  const levels = new Float64Array(list.length).fill(-1);
  /** And how many full sets of keepsakes. */
  let sets = -1;

  const follow = (state: GameState): void => {
    // Looked at in every step, because a save, a new coast or a test sets levels without buying.
    let same = true;
    for (let row = 0; row < list.length; row++) {
      const level = levelOf(state, list[row]!.id);
      if (level === levels[row]) continue;
      levels[row] = level;
      same = false;
    }
    const full = fullSets(state.keepsakes, content.keepsakes.size);
    if (same && full === sets) return;
    sets = full;
    /** What the full sets of keepsakes make of all gold, however it is earned. */
    const shelf = 1 + content.keepsakes.bonus * full;
    const stat = (name: string): number => statOf(state, upgrades, name);
    pull.height = content.moon.pull.height * stat('moon.pull');
    pull.radius = content.moon.pull.radius + stat('moon.radius');
    flick.reach = content.moon.flick.reach * stat('flick.reach');
    const leeway = stat('res.window');
    // A share of each edge. As a share of the slosh time it would let in swings twice as fast.
    beat.from = content.resonance.beat.from * (1 - leeway);
    beat.to = content.resonance.beat.to * (1 + leeway);
    beat.halfTime = stat('res.harmonic') > 0;
    streak.holds = content.resonance.streak.holds + stat('res.echo');
    undercut.damage = rock.damage * stat('cliff.damage');
    hang.further = cap.hang.further + stat('cliff.hang');
    splash.size = cap.splash.size * stat('cliff.splash');
    carry.towardDeep = content.sand.carry.towardDeep * stat('sand.carry');
    crabs.count = Math.min(crabs.most, content.crabs.count + stat('crab.count'));
    crabs.load = content.crabs.load * stat('crab.load');
    // Claws that move more sand are as much larger in area, or most of it would slip past them.
    const larger = Math.sqrt(stat('crab.load'));
    claws.half = content.crabs.claws.half * larger;
    claws.ahead = content.crabs.claws.ahead * larger;
    crabs.pace = content.crabs.pace * stat('crab.pace');
    hand.placed = Math.min(hand.most, content.boulders.hand.placed + stat('boulder.placed'));
    beam.focus = content.boulders.beam.focus * stat('boulder.focus');
    reef.count = Math.min(reef.most, content.reef.count + stat('reef.count'));
    grow.rate = content.reef.grow.rate * stat('reef.growth');
    chip.spill = stat('reef.spill') > 0;
    buildings.gold = content.buildings.gold * stat('town.gold') * shelf;
    memory.unlocked = stat('memory.swing') > 0;
    memory.share = Math.min(1, content.memory.share + stat('memory.streak'));
    stones.richer = abrasives.richer * stat('stone.yield');
    const wears = stat('stone.wear');
    hit.wear = abrasives.hit.wear * wears;
    stones.grind = abrasives.grind * wears;
    const edge = stat('stone.edge');
    hit.dulls = abrasives.hit.dulls / (1 + abrasives.edge.lasts * edge);
    hit.rate = abrasives.hit.rate * (1 + abrasives.edge.bites * edge);
    ground.hold = abrasives.bed.hold * (1 + abrasives.edge.holds * edge);
    ground.roll = abrasives.bed.roll * (1 + abrasives.edge.holds * edge);
    sill.high = Math.min(sill.most, abrasives.sill.high + stat('stone.sill'));
    ball.count = Math.min(1, abrasives.ball.count + stat('ball.count'));
    sand.goldValue = content.sand.goldValue * stat('sand.gold') * shelf;
  };
  return { numbers, follow };
}
