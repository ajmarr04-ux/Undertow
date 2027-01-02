/** Smooth noise stretched over the world: one noise cell covers `sizeX` by `sizeZ` columns. */
export interface NoiseField {
  readonly sizeX: number;
  readonly sizeZ: number;
  readonly shiftX: number;
  readonly shiftZ: number;
}

/** A noise field that adds between 0 and `amount`. */
export interface NoiseLayer extends NoiseField {
  readonly amount: number;
}

/**
 * The shape of a sea bed, before its bumps. It sets the slosh time `T`, so tune this to change that,
 * and never the rhythm window.
 */
export interface SeaBed {
  /** Height of the rows that collect sand. */
  readonly deep: number;
  /** Height where those rows end, and how much higher it is at the resting cliff line. */
  readonly base: number;
  readonly rise: number;
  /** A sand bar along the whole coast, `height` over that slope. A basin where it is negative. */
  readonly mound: { readonly height: number; readonly row: number; readonly width: number };
}

/**
 * A swell that comes in from the left all the time. See swell.ts. Its crests are `length` columns apart, and one follows
 * the other after `period` seconds. The open sea pushes with `push`, in speed per second: in full up to row `all`, then
 * less and less, and from row `none` on not at all.
 */
export interface SwellContent {
  readonly period: number;
  readonly length: number;
  readonly push: number;
  readonly rows: { readonly all: number; readonly none: number };
}

export interface LandContent {
  readonly floor: { readonly bumps: NoiseLayer };
  /** How far the starting cliff line wanders in rows, half of it to each side of `Z0`. */
  readonly cliffLine: NoiseLayer;
  /** Height of the rock top. */
  readonly rock: { readonly base: number; readonly hills: NoiseLayer; readonly crags: NoiseLayer };
  /**
   * Ore density is the part of the vein noise above `threshold`, times `richness`. Where the layers
   * have `belts`, these say where the ore is, and the veins only vary it.
   */
  readonly ore: {
    readonly vein: NoiseField;
    readonly threshold: number;
    readonly richness: number;
  };
}

/** One layer of rock, running the whole length of the coast. With no more than this it falls as chalk. */
export interface RockLayer {
  readonly id: string;
  /** How thick it is. */
  readonly metres: number;
  /** Relative to the first chalk. */
  readonly hardness: number;
  /** Its falls leave boulders: one from each patch of so many columns and rows. */
  readonly boulders?: { readonly everyColumns: number; readonly everyRows: number };
  /**
   * It sinks as it wears, instead of hanging over a notch: down to `to` above `SEA`, and then it is
   * gone. Each voxel that sinks adds `cloud` to the water beside it.
   */
  readonly slump?: { readonly to: number; readonly cloud: number };
  /**
   * How its slabs differ: caps hang `hang` times as far, those within `radius` fall together, and
   * each throws the water in `splashRows` rows in front of it, where others throw two.
   */
  readonly slab?: { readonly hang: number; readonly radius: number; readonly splashRows: number };
  /** It leaves so many times as much sand. */
  readonly sand?: number;
  /**
   * The mud it makes in the water beside it: so much while the waves wear a column through, and so much with each voxel
   * that falls.
   */
  readonly mud?: { readonly worn: number; readonly falls: number };
  /** Nothing hurts it while the streak multiplies by less than this. */
  readonly hurtFrom?: number;
  readonly regrow?: RegrowContent;
}

/**
 * Rock that is alive. Where the water before it has been slower than `calm`, over `rows` rows and with no foam left,
 * it heals by `heals` of its health a second. Where a column of it is gone, and there is whole rock of the same kind
 * behind, with at least `sound` of its health, it grows up from the bed again by `rise` voxels a second. What it comes
 * up to and carries again has `sound` of its health. It looks every `everyTicks` steps. Nothing grows through more than
 * `sand` of sand. See regrowth.ts.
 */
export interface RegrowContent {
  readonly everyTicks: number;
  readonly calm: number;
  readonly rows: number;
  readonly heals: number;
  readonly rise: number;
  readonly sound: number;
  readonly sand: number;
}

/**
 * Belts of ore, side by side along the coast. Ore density is the square of a wave of `every` columns,
 * `wide` high, less one of half that length, `hearts` high. So each belt has two rich hearts with poor
 * rock between them, and the better place is never far. `wide` must be the larger, or the two part.
 */
export interface OreBelts {
  readonly every: number;
  readonly wide: number;
  readonly hearts: number;
  /** The veins make the ore richer or poorer by up to this share. */
  readonly vary: number;
  /** How far the belts wander along the coast from place to place, in shares of `every`. */
  readonly drift: NoiseLayer;
}

export interface LayersContent {
  /** How far each edge between two layers wanders in rows, half of it to each side. */
  readonly wander: NoiseLayer;
  /** Ore density is multiplied by a number that rises from `front` to `back` through each layer. */
  readonly ore: { readonly front: number; readonly back: number };
  /** Without them, ore lies where the veins are, as in the prototype. */
  readonly belts?: OreBelts;
  /** From the starting coastline inward. The last one has no end. */
  readonly list: readonly RockLayer[];
}

/**
 * How far upgrades can take a number. Up to `from` they count in full. Past it each bit more adds
 * less, and it never reaches `to`. See limit.ts.
 */
export interface Limit {
  readonly from: number;
  readonly to: number;
}

/** A number drawn evenly from `min` up to `min + span`. */
export interface Draw {
  readonly min: number;
  readonly span: number;
}

/** From `base` to `base + vary`, always the same for the same place in the land. */
export interface Rough {
  readonly base: number;
  readonly vary: number;
}

export interface CliffContent {
  /** Hardness varies from place to place inside a layer: `base` plus noise. */
  readonly grain: { readonly base: number; readonly noise: NoiseLayer };
  /** Waves at the tide line wear rock until it turns into a notch under a hanging cap. */
  readonly undercut: {
    /** Health lost per second to a hit of 1, in rock of hardness 1. */
    readonly rate: number;
    /** Rock wears so many times as fast. Only upgrades change it. */
    readonly damage: number;
    /** The most that `damage` and the streak together do to a layer, over its hardness. */
    readonly safe: Limit;
    readonly luck: Draw;
    /** Water hits when it is at least this deep, has this energy, and is not `lowest` below `SEA`. */
    readonly minDepth: number;
    readonly minEnergy: number;
    readonly lowest: number;
    /** A hit is the square of energy / `energyUnit`, times 1 + height above `SEA` / `runUp`. */
    readonly energyUnit: number;
    readonly runUp: number;
    readonly maxHit: number;
    /** Rows past the average face that waves can cut. */
    readonly behind: number;
    /** Whole voxels from `SEA` up to the cap, and down to the bottom of the notch. */
    readonly capAbove: Rough;
    readonly notchBelow: Rough;
    /** Sand a new notch leaves. */
    readonly yield: number;
  };
  /** Moving water planes drowned rock down to the floor. `yield` is the share that becomes sand. */
  readonly shelf: {
    readonly rate: number;
    readonly minDepth: number;
    readonly maxSand: number;
    readonly minEnergy: number;
    readonly yield: number;
  };
  readonly slab: {
    readonly everyTicks: number;
    /** Rock higher than this above `SEA`, with no notch, holds caps up. */
    readonly wholeAbove: number;
    /** Sweeps that measure how far a cap is from whole rock. */
    readonly passes: number;
    /**
     * A cap falls when it is further than this from whole rock. One value for each patch. `further`
     * is added to it in every layer alike.
     */
    readonly hang: Rough & {
      readonly further: number;
      readonly sizeX: number;
      readonly sizeZ: number;
    };
    /** Connected caps within this distance fall with it. */
    readonly radius: number;
    readonly firstSpeed: Draw;
    readonly gravity: number;
    /** Share of the height of a fallen cap that becomes sand. */
    readonly yield: number;
    /**
     * Speed toward the deep given to the water where a cap lands and in the rows in front. A `size`
     * over 1 pushes so many times as much water. What it adds goes into the rows in front of those,
     * which are near the speed limit already.
     */
    readonly splash: {
      readonly at: number;
      readonly front: number;
      readonly further: number;
      readonly size: number;
    };
  };
  /** The land slides one row toward the deep when the average face is `past` rows behind `Z0`. */
  readonly slide: {
    readonly past: number;
    readonly everyTicks: number;
    /** Rock that slides in front of this row is cleared away, and part of it becomes sand. */
    readonly clearRows: number;
    readonly clearYield: number;
    readonly clearMax: number;
  };
}

export interface SandContent {
  /** Currency for one unit of sand that reaches the deep. */
  readonly value: number;
  /** Gold for one unit of gold in that sand. */
  readonly goldValue: number;
  /** Sand under more water than this is wet. */
  readonly wetDepth: number;
  /** Sand slides down slopes steeper than this, and into a notch only this far below its cap. */
  readonly pile: {
    readonly drySlope: number;
    readonly wetSlope: number;
    readonly rate: number;
    readonly underCap: number;
  };
  /** Water faster than `minSpeed` carries sand, up to `climb` uphill. */
  readonly carry: {
    readonly minSpeed: number;
    readonly rate: number;
    readonly max: number;
    /** Push toward the coast and pull toward the deep, as shares of what goes along the coast. */
    readonly towardCoast: number;
    readonly towardDeep: number;
    readonly climb: number;
    /** Share added for each ×1 of the multiplier over ×1. */
    readonly perMultiplier: number;
  };
}

/** The second moon. See second.ts. Times are in slosh times, unless it says otherwise. */
export interface SecondContent {
  /** How many of her the player has: none, or 1. */
  readonly count: number;
  /** The first sea in which she is there, counted from 0. */
  readonly sea: number;
  /** Her pull, as a share of that of the first moon. */
  readonly share: number;
  /** As `pull.safe` of the first moon, for the pull of both in line. They are that only for a part of a swing. */
  readonly safe: Limit;
  /** How long she takes for a round. */
  readonly beats: number;
  /** How many seconds it takes until all of her pull is there, when she has just come up. */
  readonly rises: number;
  /**
   * The moons are in line within so many `columns` of each other, along the coast and across it. All of her pull goes
   * with the first moon after they have been so for `joins`, and none any more when they have been apart for `parts`. The
   * water feels that as a mean over about `lags`, and from the share `spring` on it is a spring tide.
   */
  readonly line: {
    readonly columns: number;
    readonly joins: number;
    readonly parts: number;
    readonly lags: number;
    readonly spring: number;
  };
  /**
   * What resonance makes of her. It hears the water at the coast without `without` times the height that her pull can
   * hold, as water on the move swings past that height. So she earns no streak and breaks none. The bay swings on for
   * `echoes` after a spring tide, and a crest that is too early then counts for nothing.
   */
  readonly heard: { readonly echoes: number; readonly without: number };
  /**
   * The circle she runs on. She comes up on one with its middle in row `start.z`, in front of the first moon. It is at
   * least `least` and at most `most` from the middle, and stays `edge` columns from the sides and the deep, and before
   * row `cliff`. A new one is reached at `speed` columns a second.
   */
  readonly orbit: {
    readonly start: { readonly z: number; readonly radius: number };
    readonly least: number;
    readonly most: number;
    readonly edge: number;
    readonly cliff: number;
    readonly speed: number;
  };
}

/** Where the moon goes by itself: `middle`, swaying by `sway` at `rate` radians per second. */
export interface MoonDrift {
  readonly middle: number;
  readonly sway: number;
  readonly rate: number;
  /** Share of the way there that the target moves each step. */
  readonly ease: number;
}

/** A swing whose rate wanders: the phase is `rate * t + wobble * sin(wobbleRate * t)`. */
export interface MoonSwing extends MoonDrift {
  readonly wobble: number;
  readonly wobbleRate: number;
}

/**
 * A moon left alone for long enough swings in earnest, so that the sea brings something in. See
 * `isWorking` in moon.ts. All in seconds.
 */
export interface MoonWork {
  readonly after: number;
  readonly first: number;
  readonly on: number;
  readonly off: number;
  /** Takes the place of the drift in `z` while the moon works. */
  readonly z: MoonSwing;
}

export interface MoonContent {
  /** The water would rest `height` higher right under the moon, fading over `radius` columns. */
  readonly pull: {
    readonly height: number;
    readonly radius: number;
    /** Share of `height` added for each ×1 of the multiplier over ×1. */
    readonly perMultiplier: number;
    /** The most that upgrades and the streak together make of `height`. */
    readonly safe: Limit;
  };
  /** `idle` is above `drift.after`, so a new game drifts until it is touched. */
  readonly start: { readonly z: number; readonly idle: number };
  /** How close to the sides and the deep the moon may go, and how far past `Z0`. */
  readonly range: { readonly edge: number; readonly pastCliff: number };
  /**
   * Let go of at `least` columns a second or more, the moon glides on, and all of it takes her as far as she would go
   * in `seconds` at that speed. `hand` is over how many seconds the speed of the hand is measured. She can do it from
   * sea number `sea` on, counted from 0. `reach` is what upgrades multiply the way by.
   */
  readonly flick: {
    readonly sea: number;
    readonly least: number;
    readonly seconds: number;
    readonly hand: number;
    readonly reach: number;
  };
  /** The moon is on a spring to its target. */
  readonly follow: {
    readonly spring: number;
    readonly damping: number;
    readonly maxSpeed: number;
  };
  /** Starts `after` seconds without touch. `x` is in shares of the coast, `z` in rows. */
  readonly drift: {
    readonly after: number;
    readonly x: MoonDrift;
    readonly z: MoonDrift;
    readonly work: MoonWork;
  };
}

export interface WaterContent {
  /** Solver steps in one step of the game. */
  readonly substeps: number;
  /** A column with less water than this is dry. */
  readonly dry: number;
  readonly maxSpeed: number;
  /** Share of speed lost per second: `base + shallow / (depth + water depth)`. */
  readonly friction: { readonly base: number; readonly shallow: number; readonly depth: number };
  /** Between neighbours that differ by more than `slope`, water also falls straight down. */
  readonly spill: {
    readonly slope: number;
    readonly rate: number;
    /** Most of a column's water that can spill over one edge in one solver step. */
    readonly maxShare: number;
    readonly minDepth: number;
  };
  /** Share of the missing water put back each step, where it is deeper than `minDepth`. */
  readonly level: { readonly minDepth: number; readonly rate: number };
  /** Share of the difference with its neighbours that a speed loses, so crests stay readable. */
  readonly smoothing: number;
  /** Energy left after one step in the same column, and passed on to the next row. */
  readonly energy: { readonly keep: number; readonly carry: number };
  readonly foam: {
    readonly keep: number;
    readonly fade: number;
    readonly spill: { readonly over: number; readonly gain: number };
    readonly speed: {
      readonly from: number;
      readonly span: number;
      readonly max: number;
      readonly minDepth: number;
    };
  };
}

/** When a tile of the bay stops being worked out. */
export interface SleepContent {
  /** Off, every tile is worked out in every step. */
  readonly enabled: boolean;
  /** A tile with water faster than this is not calm. */
  readonly speed: number;
  /** Nor is one where slopes and the moon push still water by more than this, in speed per second. */
  readonly gain: number;
  /** Steps in a row that a tile and its neighbours must be calm. At most 255. */
  readonly after: number;
}

/** How the bed the water feels keeps up with the ground. */
export interface BedContent {
  /** Share of the difference it covers each step. */
  readonly follow: number;
  /** A rise by more than this is taken at once, and pushes the water out. */
  readonly jump: number;
  /** Most water pushed out to the row in front. */
  readonly throw: number;
}

/** Tide memory: how the player's swings are kept, and how the moon repeats them. See memory.ts. */
export interface MemoryContent {
  /** Whether the player has it. Only upgrades change it. */
  readonly unlocked: boolean;
  /** Share of the steps the player reached that the streak is held at while the moon repeats. */
  readonly share: number;
  /** How many full swings are kept. All of them must be there before the moon repeats any. */
  readonly swings: number;
  /** A swing goes at least so many rows toward the cliff, and as many back. */
  readonly rows: number;
  /** In slosh times. What takes longer than this is no swing. */
  readonly longest: number;
  /** The hand is followed at every so many ticks, and a swing is kept as so many points. */
  readonly everyTicks: number;
  readonly points: number;
  /** Seconds without a touch until the moon repeats. */
  readonly after: number;
  /** Share of the way to the loop that the moon comes in each step, when it begins. */
  readonly ease: number;
}

export interface ResonanceContent {
  /** How the slosh time `T` is measured, every so many ticks. */
  readonly slosh: {
    /** What a new coast begins with, in ticks. */
    readonly start: number;
    readonly everyTicks: number;
    /** The way to the cliff ends where the water would be shallower than this. */
    readonly minDepth: number;
    /** A way that takes less than this is blocked, and is not a measurement. */
    readonly minSeconds: number;
    readonly maxTicks: number;
    /** Share of the way to the new value that `T` moves. */
    readonly ease: number;
  };
  /** A strong crest: water over `height` above `SEA` at the coast, which then drops. */
  readonly crest: {
    readonly height: number;
    /** It is over when it is below this share of its peak. */
    readonly endsBelow: number;
    /** Share of an old peak that is left after one tick. */
    readonly fade: number;
    /** The coast is read at every so many columns, over so many rows in front of the shore. */
    readonly everyColumns: number;
    readonly rows: number;
    /** The search for the shore starts so many rows in front of `Z0`. */
    readonly searchFrom: number;
    /** Ground is shore when it is no further than this below `SEA`. */
    readonly shoreBelow: number;
  };
  /** A crest is in time when it comes `from` to `to` slosh times after the last one. */
  readonly beat: {
    /** One that comes sooner than this is a part of the last one, and is not counted. */
    readonly ignoreUnder: number;
    readonly from: number;
    readonly to: number;
    /** Whether one that comes at half that time leaves the streak and the beat as they are. */
    readonly halfTime: boolean;
  };
  readonly streak: {
    readonly stepsPerLevel: number;
    /** What each step adds to the multiplier. */
    readonly perStep: number;
    /** Slosh times without a crest before it fades, and between the steps it then loses. */
    readonly holds: number;
    readonly fadesEvery: number;
  };
}

/** Boulders lie on the bed, and the water has to go around or over them. */
export interface BouldersContent {
  /** Columns along each side. Odd, because a boulder has a column in its middle. */
  readonly wide: number;
  readonly high: number;
  /** There are never more. The oldest breaks up when there is one too many. */
  readonly most: number;
  /** A boulder comes to rest at most so many rows in front of where it fell. */
  readonly search: number;
  /**
   * The player can have `placed` boulders, on the bed and in the hand together. Upgrades add to that, and
   * there is room for `most`. One that is let go comes down at most `near` columns away from there.
   */
  readonly hand: { readonly placed: number; readonly most: number; readonly near: number };
  /**
   * Water faster than `speed` over the whole of a placed boulder rolls it, by `rate` columns a second for
   * each bit that it is faster, onto ground at most `climb` higher.
   */
  readonly roll: { readonly speed: number; readonly rate: number; readonly climb: number };
  readonly beam: BeamContent;
}

/**
 * Water that rushes toward the cliff through the gap between two placed boulders draws in the water on
 * both sides behind them. See placed.ts. Speeds are in columns per second.
 */
export interface BeamContent {
  /** How hard it draws, in speed per second for each bit of speed in the gap. */
  readonly pull: number;
  /** That many times as hard. Only upgrades change it. */
  readonly focus: number;
  /** It draws from so many columns to each side of the middle of the gap, over so many rows behind. */
  readonly half: number;
  readonly rows: number;
  /** The share of the rush that is left after a step, so that it lasts until the crest is there. */
  readonly keep: number;
  /**
   * A gap from `narrow` to `wide` columns counts in full. A narrower one lets less through. A wider one
   * draws less and less, and with more than `most` the two are apart.
   */
  readonly gap: { readonly narrow: number; readonly wide: number; readonly most: number };
  /** The two lie at most so many rows apart. */
  readonly skew: number;
  /** However many gaps draw at a place, together they never draw harder than this, times `focus`. */
  readonly most: number;
}

/** Reefs grow on the sea bed out of the sand that settles there. See reefs.ts. */
export interface ReefContent {
  /** How many seeds the player has. Upgrades add to it, and there is room for `most`. */
  readonly count: number;
  readonly most: number;
  /** There is room for so many more that grow from chipped pieces. */
  readonly wild: number;
  /** A seed that is let go is planted at most so many columns away from there. */
  readonly near: number;
  /** It holds on to no ground higher than this, so that no reef is ever as high as the cliff. */
  readonly highest: number;
  /** From this height on it has taken root, and can no longer be picked up. */
  readonly root: number;
  /** Rows of columns, with the share of the height that each has. 0 is no part of the reef. */
  readonly shape: readonly (readonly number[])[];
  /** How high it can grow in its middle, and how high a seed is. */
  readonly high: number;
  readonly seed: number;
  /** The coral of each column has a whole number of steps this high. */
  readonly tread: number;
  /** From this height on it is grown. */
  readonly grown: number;
  readonly grow: {
    readonly everyTicks: number;
    /** It grows where the water over it has lately been slower than this, taken together. */
    readonly speed: number;
    /** The share of a speed that still counts after a step. */
    readonly keep: number;
    /** It binds the sand up to so many columns around it, but leaves `least` on each. */
    readonly reach: number;
    readonly least: number;
    /** The most it grows in a second. Only upgrades change it. */
    readonly rate: number;
    /** One unit of sand makes so much coral, which is full of holes. */
    readonly perSand: number;
  };
  /** A strong crest over a grown one leaves `pearls` when the streak multiplies by `multiplier` or more. */
  readonly crest: { readonly multiplier: number; readonly pearls: number };
  /** A surge that is faster than `speed` anywhere over a grown one chips it. */
  readonly chip: {
    readonly speed: number;
    /** It is over when the water is slower than this share of `speed`. */
    readonly endsBelow: number;
    /** What is lost of the height, and what that leaves. */
    readonly height: number;
    readonly pearls: number;
    /** Whether the piece grows into a new reef, up to `throw` columns away. Only upgrades change it. */
    readonly spill: boolean;
    readonly throw: number;
  };
}

/** Kelp stands in patches on the sea bed. See kelp.ts. */
export interface KelpContent {
  /** How many patches the player has. Upgrades add to it, and there is room for `most`. */
  readonly count: number;
  readonly most: number;
  /** One that is let go is planted at most so many columns away from there. */
  readonly near: number;
  /** It stands on no ground higher than this. */
  readonly highest: number;
  /** Columns along each side, and how high it stands when it is grown. */
  readonly wide: number;
  readonly high: number;
  /** It works on the water up to so many columns around it. */
  readonly reach: number;
  /** The share of its speed that water loses in a second, along the coast, and toward the cliff and back. */
  readonly damp: { readonly side: number; readonly forward: number };
  /** The share of its mud that water loses in a second. */
  readonly clear: number;
  /** In `seconds` it grows to its full height. Torn or just planted it has a share of `left`. */
  readonly grow: { readonly seconds: number; readonly left: number };
  /** Water that is faster than this, taken together, tears it. */
  readonly tear: { readonly speed: number };
  readonly charge: {
    /** In a calm bay it takes so long to store 1, which is what one crest releases. */
    readonly seconds: number;
    /** The most it stores. Only upgrades change it. */
    readonly most: number;
    /** It stores only where the water over it has lately been slower than this. */
    readonly speed: number;
    /** The share of a speed that still counts after a step. */
    readonly keep: number;
    /** And when it stands at least this high, as a share. */
    readonly grown: number;
  };
  /** A strong crest over it releases 1 when the streak multiplies by `multiplier` or more, and adds `steps` to it. */
  readonly release: {
    readonly multiplier: number;
    readonly steps: number;
    /** The share of its light that is left after a step. */
    readonly lightKeeps: number;
  };
  /** Water of that speed bends it all the way, and it follows with this share of the way in a step. */
  readonly sway: { readonly speed: number; readonly ease: number };
}

/** A length: a share of the building's own, along the same axis, and so much more. */
export type Measure = readonly [share: number, more: number];

/**
 * A box of a building. `at` is its middle along the coast, its bottom, and its middle toward the cliff, all from
 * the middle of the ground under the building. Heights are shares of how high the walls are.
 */
export interface BuildingPart {
  /** What it is made of. The picture knows the colours. */
  readonly paint: string;
  readonly at: readonly [Measure, Measure, Measure];
  readonly size: readonly [Measure, Measure, Measure];
  /** It hangs, and moves in the wind. */
  readonly sways?: boolean;
  /** Smoke comes out of it while somebody lives there. */
  readonly smokes?: boolean;
}

export interface BuildingStyle {
  readonly id: string;
  /** It sinks whole and becomes a part of the bed, and does not float. */
  readonly stone?: boolean;
  /** How much sooner an overhang under it falls: a cap hangs 1 / (1 + `weight`) times as far. Above 0. */
  readonly weight: number;
  /** The gold in the smallest one. The next sizes have twice and three times as much. */
  readonly gold: number;
  /** The pieces it breaks into: so many of the smallest one, and `more` with each size. */
  readonly leaves: readonly { readonly piece: string; readonly count: number; readonly more: number }[];
  /** From the smallest to the largest: the columns it stands on, and how high its walls are. */
  readonly sizes: readonly { readonly wide: number; readonly deep: number; readonly high: number }[];
  /** Its boxes. Of each `one`, a building has one of the lists. */
  readonly parts: readonly (BuildingPart | { readonly one: readonly (readonly BuildingPart[])[] })[];
}

/**
 * Buildings on the cliff top, and what becomes of them in the water. See buildings.ts and wood.ts. A save knows
 * styles and pieces by their numbers in the lists here, so new ones go at the end.
 */
export interface BuildingsContent {
  /** There is room for so many. */
  readonly most: number;
  /** The columns under one differ by at most this. */
  readonly slack: number;
  /** One of them is gone when its top is so far below the floor of the building. More than `slack`. */
  readonly drop: number;
  /** Their gold is worth so many times as much. Only upgrades change it. */
  readonly gold: number;
  readonly fall: {
    /** It falls when this share of its columns is gone. */
    readonly share: number;
    /** It begins to turn over by `start`, and the faster the more it leans, up to `most`. In radians. */
    readonly tip: { readonly start: number; readonly gain: number; readonly most: number };
    /** How it speeds up toward where the ground has gone, when it lies on its side. */
    readonly slide: number;
    /** It slides over ground at most so much higher than itself. */
    readonly climb: number;
    readonly gravity: number;
    /** While it still stands it leans over by up to this, the more the more of its ground is gone. */
    readonly lean: number;
    /** After so many seconds it breaks up wherever it is. */
    readonly longest: number;
    /** The water it falls into is pushed away from it, up to `reach` columns from its sides. */
    readonly splash: { readonly reach: number; readonly speed: number };
  };
  readonly stone: {
    /** How fast it sinks, and the share of the way to that speed, and to upright, that it comes in a step. */
    readonly sink: number;
    readonly ease: number;
    /** It sinks into the bed until so much of it stands out. */
    readonly stands: number;
    /** It comes to rest at most so many rows nearer the deep. */
    readonly search: number;
  };
  readonly wood: {
    /** It floats in water deeper than this. */
    readonly draft: number;
    /** The share of the difference to the speed of the water that it makes up in a second. */
    readonly grip: number;
    /** The share of its speed that it loses in a step on the ground. */
    readonly scrape: number;
    /** The share of the way up to the surface that it comes in a step. */
    readonly ease: number;
    readonly gravity: number;
    /** How much of the turning of the water it takes on. */
    readonly turns: number;
    /** Seconds until it is soaked, and how long and how fast it then sinks before it is gone. */
    readonly floats: number;
    readonly sinks: number;
    readonly sinkSpeed: number;
    /** How the pieces fly apart: to the side, up, and from how high in the building. */
    readonly burst: { readonly aside: number; readonly up: Draw; readonly high: number };
  };
  /** What floats. Only the picture knows more of it. */
  readonly pieces: readonly { readonly id: string }[];
  readonly styles: readonly BuildingStyle[];
}

/** One hamlet as it is laid out. Places are columns from its middle, and rows from the edge of its ground. */
export interface HamletLayout {
  /** Where the bell hangs, over the sign. */
  readonly bell: readonly number[];
  readonly boats: readonly (readonly number[])[];
  /** The first column and row of each building. */
  readonly buildings: readonly { readonly style: string; readonly size: number; readonly at: readonly number[] }[];
}

/** Hamlets, the people who leave them, and their jetties. See hamlets.ts, hamlet-plan.ts and jetties.ts. */
export interface HamletsContent {
  /** There is room for so many in one sea. */
  readonly most: number;
  /** The bell rings when the cliff has come within so many rows of the edge of the hamlet's ground. See `isTime`. */
  readonly rings: number;
  /** Its ground goes so many columns farther than its last building on both sides. */
  readonly aside: number;
  /** Rock with less of its health than this no longer counts as cliff that will stay. */
  readonly sound: number;
  /** On a coast that is built anew there is none whose ground is so few rows farther than the bell rings from. */
  readonly clear: number;
  /** Where the ground of each begins: rows behind the first coastline, give or take `vary`. */
  readonly rows: readonly number[];
  readonly vary: number;
  /**
   * Between which columns the middle of the first and of the others may be, how far it is at least from that of the
   * one before, and how many places are compared.
   */
  readonly along: {
    readonly first: readonly number[];
    readonly all: readonly number[];
    readonly apart: number;
    readonly tries: number;
  };
  /** A building may stand so much beside and behind its place, where the ground is more level. */
  readonly shift: { readonly columns: number; readonly rows: number };
  /** How many live in a building of a style. In others nobody does. */
  readonly people: Readonly<Record<string, number>>;
  /** The ground that a boat and the bell take up. */
  readonly things: Readonly<Record<'boat' | 'bell', { readonly wide: number; readonly deep: number }>>;
  readonly lanterns: {
    /** There is room for so many. */
    readonly most: number;
    /** Rows in a second, and by which share some are slower or faster. */
    readonly pace: number;
    readonly uneven: number;
    /**
     * Seconds until they leave after the bell has begun: the first, more for each row farther from the cliff and for
     * the next from the same home, and up to `chance` by luck. The one with the bell goes last, after `bell` more.
     */
    readonly wait: {
      readonly first: number;
      readonly perRow: number;
      readonly next: number;
      readonly chance: number;
      readonly bell: number;
    };
    /**
     * When the cliff is nearer to the ground of the hamlet than `from` rows they make haste, and at `to` rows they walk
     * `walk` times and get ready `wait` times as fast. Not when the first building is still `beyond` rows behind the
     * last row of the sea, and then more and more until it is there. See `hurryOf`.
     */
    readonly haste: {
      readonly from: number;
      readonly to: number;
      readonly beyond: number;
      readonly walk: number;
      readonly wait: number;
    };
  };
  /** Seconds from one stroke of the bell to the next. */
  readonly bell: { readonly seconds: number };
  readonly jetty: {
    /** It is begun when so many rows of the ground of the hamlet have come. */
    readonly after: number;
    /** How far its posts stand out of the still sea. */
    readonly above: number;
    /** How much of its speed water loses among the posts: this times its speed, in a second. */
    readonly drag: number;
    /** Water faster than this next to a post breaks it. */
    readonly breaks: number;
    /** Seconds from one post to the next as it is built, and between two looks for a place. */
    readonly everySeconds: number;
    readonly trySeconds: number;
    /** It is built at most so many columns from the middle of the hamlet. */
    readonly columns: number;
    /** Its posts stand on ground no higher than this, and it is built where `least` of them can stand. */
    readonly deepest: number;
    readonly least: number;
    /** What a broken post leaves, and what that is worth. */
    readonly gold: number;
    readonly piece: string;
    /** Rows from its head to the shore. */
    readonly long: number;
    /**
     * In the order in which they are built, at most 31. `at` is the column from its middle and the row from its head.
     * `deck` is what the post carries: the first column and row, and how many of both.
     */
    readonly posts: readonly { readonly at: readonly number[]; readonly deck: readonly number[] }[];
  };
  /** One for each of `rows`. */
  readonly layouts: readonly HamletLayout[];
  /** A name is one of `first` and one of `last`. The next hamlets have the same, as `next` writes it. */
  readonly names: {
    readonly first: readonly string[];
    readonly last: readonly string[];
    readonly next: readonly string[];
  };
}

/** Mud in the water. */
export interface CloudContent {
  /** Waves lose this much more energy in water that is fully clouded, as a share. */
  readonly friction: number;
  /** Share of the difference with each neighbour that mixes in one step. At most 0.25. */
  readonly spread: number;
  /** In this time it settles to about a third, and below `least` it is gone. */
  readonly settleSeconds: number;
  readonly least: number;
}

/** What an upgrade is paid in. Each is a number in the state. */
export type Currency = 'sand' | 'gold' | 'pearls' | 'phases';

/** The first level costs `base`, and each next one `growth` times as much. Or a price for each level. */
export type Cost =
  | { readonly base: number; readonly growth: number }
  | { readonly levels: readonly number[] };

/** What each level does to a stat: adds `add` to it, or multiplies it by `multiply`. */
export type Effect =
  | { readonly stat: string; readonly add: number }
  | { readonly stat: string; readonly multiply: number };

export interface Upgrade {
  readonly id: string;
  readonly name: string;
  readonly currency: Currency;
  /** The highest level. */
  readonly max: number;
  readonly cost: Cost;
  readonly effects: readonly Effect[];
  /** Left out, the row is not offered yet. A row in the shop has one effect. */
  readonly shop?: ShopRow;
}

/** How the shop offers a row. See shop.ts. */
export interface ShopRow {
  /** The system whose button shows the row. */
  readonly system: string;
  /** The systems it touches. */
  readonly touches: readonly string[];
  /** What it does, in one line. */
  readonly line: string;
  /** What the value is of, and how it is written: `{}` stands for the number. */
  readonly label: string;
  readonly value: string;
  /** The number is `base` with the effect of each level, times `scale`. */
  readonly scale?: number;
  readonly base?: number;
  /**
   * When the row opens: so much earned in all, so many levels of other rows, and with `boulder` a fall
   * must have left the first boulder. With `sea` it is there only from that sea on, whatever has been bought.
   */
  readonly opens: {
    readonly sea?: number;
    readonly earned?: Readonly<Partial<Record<Currency, number>>>;
    readonly levels?: Readonly<Record<string, number>>;
    readonly boulder?: true;
  };
}

/** A part of the game that has a button in the shop. `icon` is a path on a grid of 12 by 12. */
export interface ShopSystem {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
}

export interface UpgradesContent {
  /**
   * Every stat an effect may name, and its value with nothing bought. A stat is a change to a number
   * in the other files: 1 for one that is scaled, 0 for one that is added to.
   */
  readonly stats: Readonly<Record<string, number>>;
  /** In the order of their buttons. One with no open row has no button. */
  readonly systems: readonly ShopSystem[];
  readonly list: readonly Upgrade[];
}

/** All the numbers the simulation plays with in one sea. The files are in src/content. */
/** See keepsakes.ts. The words and looks of each are not the simulation's to know. */
export interface KeepsakesContent {
  /** The number of the first one of this sea. */
  readonly first: number;
  /** How many there are in a set, and in all sets. */
  readonly size: number;
  readonly total: number;
  /** A full set adds so much to all gold, as a share. */
  readonly bonus: number;
  /** A town leaves from `least` to `most` of them. */
  readonly least: number;
  readonly most: number;
}

/** A kind of small stone that the water throws about. See stone-steps.ts. */
export interface StoneKind {
  readonly id: string;
  /** Next to water, which is 1. Below 1 it floats. */
  readonly density: number;
  /**
   * It takes up water, so much density a minute, until it has reached `soaked`. Every kind says both, as the engine puts
   * each number it reads on the heap when some kinds lack a part.
   */
  readonly soaks: number;
  readonly soaked: number;
  /** How well the water gets hold of it. */
  readonly drag: number;
  /** On the scale of the rock layers. */
  readonly hardness: number;
  /** Next to a sharp one, a blunt one does so much. It gets there `dulls` times as fast as it wears. */
  readonly blunt: number;
  readonly dulls: number;
  /** The sand that a whole voxel of it turns into. */
  readonly sand: number;
  /** How thick it is, as a share of how wide it is. */
  readonly flat: number;
  /** The share of the speed it comes down on the water with at which it skips off again. 0 for one that goes in. */
  readonly skims: number;
}

/** The stones that come out of a layer of rock. */
export interface StonyRock {
  readonly kind: string;
  /** Of the columns that fall in the richest rock, so many leave a stone. */
  readonly chance: number;
  /** The width of a stone. All of the span only where at least `crowd` columns fall at once. */
  readonly size: Draw;
  readonly crowd: number;
  /** How far veins decide how rich it is: 0 is the same everywhere, 1 is all in veins. */
  readonly vein: number;
  /** So many stones come out of one column, and share what it holds. One, when it is left out. */
  readonly splits?: number;
  /** How fast they fly out of the fall, toward the deep and up. Left out, it is as `fly` says. */
  readonly fly?: Flight;
}

/** How fast stones fly out of a fall: to either side, toward the deep, and up. */
export interface Flight {
  readonly aside: number;
  readonly out: Draw;
  readonly up: Draw;
}

/** The iron ball. See ball.ts. */
export interface BallContent {
  /** How many the player has: none, or one that was bought. */
  readonly count: number;
  readonly wide: number;
  readonly density: number;
  readonly drag: number;
  /** It has settled into the bed, until water faster than this gets it rolling. */
  readonly wakes: number;
  /** What the front of a wave gives it, as `surge.share` for stones: more, for it is as high as the water is deep. */
  readonly surge: number;
  /** What rolling costs, as a share of its weight. */
  readonly roll: number;
  /** It rolls over steps of up to so many voxels. */
  readonly climb: number;
  readonly bounce: number;
  /** Health of rock that a hit takes, for its weight and the square of its speed. */
  readonly rate: number;
  readonly hardness: number;
  /** Put down where there is no room, it goes to a place up to so many columns away. */
  readonly near: number;
}

/** The ridge that the player can have along the deep. See sill.ts. */
export interface SillContent {
  /** How high it is. 0 without the upgrade. */
  readonly high: number;
  /** No level makes it higher, not even one that no player can have. */
  readonly most: number;
  /** Its rows, from the first one on, each as a share of that. */
  readonly from: number;
  readonly shape: readonly number[];
  /** It rises by `rise` once in `everyTicks`, so that the sea above it hardly notices. */
  readonly rise: number;
  readonly everyTicks: number;
  /**
   * What it does to the undertow when it is as high as `most`, and in proportion below that: at 1 the water along the bed
   * runs out no faster than the rest, at 2 it is held back there as much as it was drawn out, and above 2 more than that.
   */
  readonly turns: number;
}

/** Stones that water throws, an iron ball and a sill. */
export interface AbrasivesContent {
  readonly most: number;
  /** A stone less wide than this is sand. */
  readonly least: number;
  readonly gravity: number;
  /**
   * Water runs to the coast faster at the surface and back faster along the bed. This is by how much, as a share of
   * the speed of the whole column.
   */
  readonly undertow: number;
  /** Fast water lifts what lies on the bed, less the higher it is: a third as much for each `reach` voxels. */
  readonly lift: { readonly rate: number; readonly reach: number };
  /**
   * The steep front of a wave strikes. Water that gets faster by more than `least` in a step, and is faster than `from`,
   * gives a stone `share` of that at once, less the denser it is, and `up` of it upward. Slower water only drags.
   */
  readonly surge: {
    readonly from: number;
    readonly least: number;
    readonly share: number;
    readonly up: number;
    /** No surge throws a stone upward faster than this. */
    readonly highest: number;
  };
  readonly bed: {
    /** Water has so much less hold on a stone that lies on the bed than on one that it has lifted. */
    readonly slack: number;
    /** What it takes to move a stone that lies, and to keep one rolling, as a share of its weight. */
    readonly hold: number;
    readonly roll: number;
    /** A stone gets over a step of so much of its own width. */
    readonly climb: number;
    readonly bounce: number;
  };
  readonly hit: {
    /** Slower than this it does nothing. */
    readonly least: number;
    /** A stone that strikes no faster than this only knocks: it wears, and the rock does not. */
    readonly breaks: number;
    /** Health of rock that a hit takes, for the weight of the stone and the square of what it is faster than that. */
    readonly rate: number;
    /** Low rock that is in the way is planed by so many voxels for each health that whole cliff would lose. */
    readonly plane: number;
    readonly bounce: number;
    /** The share of a stone that a hit takes, for the square of its speed. */
    readonly wear: number;
    /** How many times as fast as its kind says a stone gets blunt. */
    readonly dulls: number;
    /** A hit that takes at least so much health is seen. */
    readonly chip: number;
    /** No hit takes anything so many rows before a cliff that would make the people of a hamlet leave. */
    readonly clear: number;
  };
  /** The share of a stone that a voxel of way along the bed takes. */
  readonly grind: number;
  readonly pile: {
    /** Stones that lie raise the bed by so much of their height. */
    readonly pack: number;
    /** Water loses so much of its speed a second between them, for a square voxel of stone in water one voxel deep. */
    readonly slows: number;
    /**
     * A stone with others as high on so many sides of it feels so much less of the water, and is wedged in: that much
     * more has to push it. So a few loose stones are thrown about, and a beach of many wears away only from its edge.
     */
    readonly sides: number;
    readonly shelter: number;
    readonly wedge: number;
    /** One that goes low over others loses so much of its speed in each step. */
    readonly catches: number;
  };
  readonly kinds: readonly StoneKind[];
  /** Where the rock is rich in stones: from this value of the noise on, up to `full`. Elsewhere it has `least`. */
  readonly veins: NoiseField & { readonly from: number; readonly full: number; readonly least: number };
  /** By the ID of the layer. */
  readonly rocks: Readonly<Record<string, StonyRock | undefined>>;
  /** So many times as many columns leave a stone as the rock says. */
  readonly richer: number;
  /** At most this share of what a column leaves becomes a stone. The rest is sand. */
  readonly share: number;
  readonly fly: Flight;
  /**
   * A flat stone skips off the water when it is faster than `from` and comes down by less than `steep` of that speed.
   * Each time it keeps the share `keeps` of its speed, and the water gets the rest.
   */
  readonly skim: { readonly from: number; readonly steep: number; readonly keeps: number };
  /** What drifts in from the deep: a few at a time, in one row, not far from each other. */
  readonly drift: {
    readonly kind: string;
    readonly seconds: Draw;
    readonly count: Draw;
    readonly size: Draw;
    readonly row: number;
    readonly spread: number;
  };
  readonly ball: BallContent;
  readonly sill: SillContent;
  /** What sharper edges do, for each 1 of `stone.edge`: they last longer, bite more, and hold a stone to the bed. */
  readonly edge: { readonly lasts: number; readonly bites: number; readonly holds: number };
  /** What pits do, for each 1 of `stone.grip`: the water has more hold on a stone, and so has the front of a wave. */
  readonly grip: { readonly drag: number; readonly surge: number };
}

/**
 * The wall at the end of a sea, and the way through it. Spec 3.4. Seconds are of play, and speeds are per second.
 */
export interface WallContent {
  /** How thick it is, and how high it stands. */
  readonly rows: number;
  readonly high: number;
  /** It can be hurt once this share of the coast has reached it. */
  readonly reached: number;
  /** So many strong crests in a row bring it down, each at this multiplier or more. */
  readonly crests: number;
  readonly multiplier: number;
  /** How much higher the sea behind it stands. */
  readonly higher: number;
  /** It falls to both sides of the moon at that speed. The land begins to slide after `seconds`. */
  readonly fall: { readonly columnsPerSecond: number; readonly seconds: number };
  /** The land slides `rows` in `seconds`. After `level` of them the sea has settled at its own height. */
  readonly slide: { readonly rows: number; readonly seconds: number; readonly level: number };
  /** What is half buried in it. */
  readonly link: {
    /** Where along the coast its middle is, in shares of it. */
    readonly place: Draw;
    readonly wide: number;
    readonly long: number;
    /** The height of its lower side in the wall. */
    readonly bottom: number;
    readonly gravity: number;
    /** How fast it goes toward the deep in the air, and on the bed, and how fast it sinks in the deep. */
    readonly out: number;
    readonly drag: number;
    readonly sink: number;
    /** It throws this many times as much water as a slab does. */
    readonly splash: number;
  };
}

export interface Content {
  /** Which sea it is, counted from 0. */
  readonly sea: number;
  /** Null in a sea whose last layer has no end. */
  readonly wall: WallContent | null;
  /** The sea behind the wall. */
  readonly next: Content | null;
  /** The wall that was the way into this sea. Null in the first one. */
  readonly way: WallContent | null;
  readonly seaBed: SeaBed;
  /** Null in a sea that has none. */
  readonly swell: SwellContent | null;
  readonly land: LandContent;
  readonly layers: LayersContent;
  readonly bed: BedContent;
  readonly boulders: BouldersContent;
  readonly reef: ReefContent;
  readonly kelp: KelpContent;
  readonly buildings: BuildingsContent;
  readonly hamlets: HamletsContent;
  readonly cloud: CloudContent;
  readonly moon: MoonContent;
  readonly second: SecondContent;
  readonly water: WaterContent;
  readonly cliff: CliffContent;
  readonly sand: SandContent;
  readonly resonance: ResonanceContent;
  readonly memory: MemoryContent;
  readonly sleep: SleepContent;
  readonly keepsakes: KeepsakesContent;
  /** The same in every sea. */
  readonly upgrades: UpgradesContent;
  /** The same in every sea. */
  readonly abrasives: AbrasivesContent;
}
