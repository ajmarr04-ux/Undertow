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

export interface LandContent {
  /** Floor height of the rows that collect sand. */
  readonly deepFloor: number;
  /** Sea bed: `base` at the deep, `rise` higher at the resting cliff line, plus bumps. */
  readonly floor: { readonly base: number; readonly rise: number; readonly bumps: NoiseLayer };
  /** How far the starting cliff line wanders in rows, half of it to each side of `Z0`. */
  readonly cliffLine: NoiseLayer;
  /** Height of the rock top. */
  readonly rock: { readonly base: number; readonly hills: NoiseLayer; readonly crags: NoiseLayer };
  /** Ore density is the part of the vein noise above `threshold`, times `richness`. */
  readonly ore: {
    readonly vein: NoiseField;
    readonly threshold: number;
    readonly richness: number;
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

export interface MoonContent {
  /** The water would rest `height` higher right under the moon, fading over `radius` columns. */
  readonly pull: { readonly height: number; readonly radius: number };
  /** `idle` is above `drift.after`, so a new game drifts until it is touched. */
  readonly start: { readonly z: number; readonly idle: number };
  /** How close to the sides and the deep the moon may go, and how far past `Z0`. */
  readonly range: { readonly edge: number; readonly pastCliff: number };
  /** The moon is on a spring to its target. */
  readonly follow: {
    readonly spring: number;
    readonly damping: number;
    readonly maxSpeed: number;
  };
  /** Starts `after` seconds without touch. `x` is in shares of the coast, `z` in rows. */
  readonly drift: { readonly after: number; readonly x: MoonDrift; readonly z: MoonDrift };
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
  /** Pulls the mean height of water deeper than `minDepth` back to `SEA`. */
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

/** How the bed the water feels keeps up with the ground. */
export interface BedContent {
  /** Share of the difference it covers each step. */
  readonly follow: number;
  /** A rise by more than this is taken at once, and pushes the water out. */
  readonly jump: number;
  /** Most water pushed out to the row in front. */
  readonly throw: number;
}

/** All the numbers the simulation plays with. The files are in src/content. */
export interface Content {
  readonly land: LandContent;
  readonly bed: BedContent;
  readonly moon: MoonContent;
  readonly water: WaterContent;
}
