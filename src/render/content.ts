import type { BuildingsContent, Content, Draw, KelpContent, ReefContent, WallContent } from '../sim/content';
import type { KelpLook } from './kelp-cubes';
import type { ReefLook } from './reef-cubes';
import type { SecondLook } from './second-cubes';

/** How the coast is framed in one view, in a window of a certain shape. */
export interface Framing {
  /** How the view turns and tilts, in degrees. */
  readonly yaw: number;
  readonly pitch: number;
  /** The place in the middle of the picture. `row` counts from the deep. */
  readonly lookAt: { readonly y: number; readonly row: number };
  /**
   * How far the eye stands to the right of straight behind that place, in columns. Off to the side
   * of the sea it never sees the back of a column, which is not drawn.
   */
  readonly aside: number;
  /** How far the corners of the nearby columns may reach, 1 being the edge of the window. */
  readonly across: number;
  readonly upright: number;
}

export interface CameraContent {
  /** Columns that the camera is near enough to fill the window with. The rest is drawn too. */
  readonly columns: number;
  /** Middle share of those columns in which the moon can move before the camera follows it. */
  readonly still: number;
  /** The share of the way back to the moon that a camera which has wandered off takes in each step. */
  readonly back: number;
  /**
   * At an end of the coast the camera stops before the moon does. The moon then stays within this
   * share of the window, 1 being its edge, or in the still zone where there is no room for more. When it
   * goes along the coast without the moon, its middle comes to `alone` columns from the end.
   */
  readonly ends: { readonly share: number; readonly alone: number };
  /** The picture is never drawn with more pixels per CSS pixel than this. */
  readonly maxPixelRatio: number;
  /** Half the angle the window covers from top to bottom, in radians. */
  readonly halfAngle: number;
  /** What is drawn, in front of and behind the place looked at. */
  readonly nearer: number;
  readonly farther: number;
  /** Where to search for the distance from which everything fits. */
  readonly distance: { readonly min: number; readonly max: number; readonly halvings: number };
  /** Windows with less width than this share of their height are framed as `tall`. */
  readonly tallBelow: number;
  /** From left to right, as the arrows step through them. */
  readonly views: readonly {
    readonly name: string;
    readonly wide: Framing;
    readonly tall: Framing;
  }[];
  /** The view of a player who has not chosen one. */
  readonly firstView: string;
  /** How long a change of view takes. */
  readonly changeSeconds: number;
  /** The parts of those columns that must fit, as heights and one row, and the room the moon needs. */
  readonly show: {
    readonly bottom: number;
    readonly cliffTop: number;
    readonly cliffBack: number;
    readonly moonRadius: number;
  };
}

/** Red, green and blue, from 0 to 1. */
export type Colour = readonly number[];

/** What one layer of rock looks like. */
export interface LayerLook {
  readonly id: string;
  readonly colour: Colour;
  /** Of the thin bands in it. */
  readonly band: Colour;
  /** The light of the sky while the coast is in this layer. */
  readonly light: Colour;
  /** Nothing hurts it while the streak multiplies by less than this. Its seams show how near that is. */
  readonly hurtFrom?: number;
}

/** What one sea looks like. */
export interface SeaLook {
  /** Of the mud in its water. */
  readonly cloud: Colour;
  readonly layers: readonly LayerLook[];
}

export interface EffectsContent {
  /** The sea glows fully from `fullAt` steps in the streak. */
  readonly glow: { readonly fullAt: number; readonly ease: number };
  /** Each crest that counts flashes the glow, and makes the multiplier `grow` for a moment. */
  readonly flash: { readonly keep: number; readonly grow: number };
  /** A moon that repeats the player's swing turns this share of the way to the colour of the glow. */
  readonly repeat: { readonly tint: number; readonly ease: number };
  /** A slab of more than `minColumns` shakes the picture, by `base` to `base + size` pixels. */
  readonly shake: {
    readonly minColumns: number;
    readonly fullAt: number;
    readonly base: number;
    readonly size: number;
    readonly keep: number;
    /** Less than this is not shown. */
    readonly least: number;
  };
  /**
   * When the coast enters a new layer, the light of the sky goes over to that of the layer, and is
   * brighter by up to `lift` on the way.
   */
  readonly newLayer: { readonly ease: number; readonly lift: number; readonly keep: number };
  /**
   * How brightly the cracks of the wall shine: before it can be hurt (`closed`), from then on (`ready`), and up to 1
   * with `crests` strong crests in a row. In each step it takes so much of the way there. Each of those crests makes it
   * flare up, and shakes the picture by `shake` pixels, and the fall of the wall and of the link by `fallShake`.
   */
  readonly wall: {
    readonly closed: number;
    readonly ready: number;
    readonly crests: number;
    readonly opens: number;
    readonly closes: number;
    readonly shake: number;
    readonly fallShake: number;
  };
  /**
   * The seams in rock that only a streak can hurt glow as a crest does, up to `below` as the streak comes near to where
   * it can, and fully from there on. In each step they take the share `ease` of the way there.
   */
  readonly seams: { readonly below: number; readonly ease: number };
  /**
   * With each link that has fallen the moon gives that share more light, and is so much paler. She takes that share of
   * the way there in each step.
   */
  readonly moon: { readonly ease: number; readonly light: number; readonly pale: number };
  /**
   * A system that is pointed out throbs `beats` times in `seconds`. The moon also grows by up to
   * `moonSwell`.
   */
  readonly pulse: {
    readonly seconds: number;
    readonly beats: number;
    readonly moonSwell: number;
  };
  /**
   * A boulder that is carried is drawn so far `above` the water. Those that are placed, and where that one
   * will land, show through the water as clearly as `throughWater`, from 0 to 1.
   */
  readonly boulders: { readonly above: number; readonly throughWater: number };
  /** The same for reefs and their seeds. */
  readonly reefs: { readonly above: number; readonly throughWater: number };
  /**
   * The same for kelp. What it has stored lights the water within about `near` columns as strongly as `stored`. What it
   * releases reaches `from` columns at first and `far` as it fades, and is at its strongest until it has faded by `burst`.
   */
  readonly kelp: {
    readonly above: number;
    readonly throughWater: number;
    readonly stored: number;
    readonly near: number;
    readonly burst: number;
    readonly from: number;
    readonly far: number;
  };
}

/** Small cubes that are only drawn: spray, bits of rock and falling sand. Speeds are per second. */
export interface SprayContent {
  readonly max: number;
  readonly size: Draw;
  readonly gravity: { readonly water: number; readonly sand: number };
  readonly lowest: number;
  /** Where high, fast water stands against the cliff. */
  readonly breaker: {
    readonly minDepth: number;
    readonly minEnergy: number;
    readonly minRise: number;
    readonly chance: number;
    readonly drops: number;
    readonly sideways: number;
    readonly up: Draw & { readonly perRise: number; readonly maxRise: number };
    readonly out: Draw;
  };
  /** From each column of a slab that lands. The first drop is rock, the others water. */
  readonly slab: {
    readonly drops: number;
    readonly above: number;
    readonly spread: number;
    readonly sideways: number;
    readonly up: Draw;
    readonly out: Draw;
  };
  /** From each place where a stone or the ball strikes rock: more the harder it does. */
  readonly blow: {
    readonly least: number;
    readonly perForce: number;
    readonly most: number;
    readonly sideways: number;
    readonly up: Draw;
    readonly out: Draw;
  };
  /** Sand that has reached the deep, falling out of the front of the block. */
  readonly grain: {
    readonly perSand: number;
    readonly y: Draw;
    readonly z: number;
    readonly up: number;
    readonly out: number;
    /** Sand with more gold than this shows golden grains. */
    readonly goldFrom: number;
    readonly goldChance: number;
  };
}

/** What buildings and what is left of them look like. */
export interface BuildingsLook {
  /** The boxes of each piece that floats, at most three. `at` is the middle of its bottom, from the waterline. */
  readonly pieces: readonly {
    readonly boxes: readonly { readonly paint: string; readonly at: readonly number[]; readonly size: readonly number[] }[];
  }[];
  /** The colours each material can have. Everything of the same material in one building has the same. */
  readonly paints: Readonly<Record<string, readonly Colour[]>>;
  readonly look: {
    /** The material of which each thing has a colour of its own. */
    readonly mixed: string;
    /** The colour of a window while somebody is at home. */
    readonly lamp: Colour;
    /** So many `puffs` are over a chimney at once, and each rises by `rise` in `seconds`. */
    readonly smoke: {
      readonly colour: Colour;
      readonly puffs: number;
      readonly rise: number;
      readonly seconds: number;
      readonly size: number;
      readonly drift: number;
    };
    /** How far washing and nets swing, in radians, and how long that takes. */
    readonly sway: { readonly angle: number; readonly seconds: number };
    /** Of a building of stone on the sea bed. */
    readonly ruin: Colour;
  };
}

/** What is in a hamlet besides its buildings. */
export interface HamletsLook {
  readonly look: {
    readonly post: Colour;
    readonly deck: Colour;
    readonly fence: Colour;
    readonly frame: Colour;
    readonly roof: Colour;
    readonly bell: Colour;
    /** One of them for each boat, and what runs along its edge. */
    readonly boats: readonly Colour[];
    readonly rim: Colour;
    /** What those who leave wear, and the light of a lantern, on itself and on the ground around it. */
    readonly cloaks: readonly Colour[];
    readonly lantern: Colour;
    readonly gleam: Colour;
    /** Columns or rows from one post of the fence to the next. */
    readonly fenceStep: number;
    /** How far the bell swings, in radians. */
    readonly swing: number;
    /** How many rows a lantern goes while whoever carries it takes two steps. */
    readonly stride: number;
  };
}

/** Something left behind, as a few boxes on a grid: column, height, how far back, their sizes, and a paint. */
export type KeepsakeBox = readonly [
  x: number, y: number, z: number, wide: number, high: number, deep: number, paint: string,
];

export interface Keepsake {
  readonly name: string;
  readonly line: string;
  readonly boxes: readonly KeepsakeBox[];
}

/** The keepsakes as they are seen, and how one comes up where it was found. */
export interface KeepsakesLook {
  readonly paints: Readonly<Record<string, Colour>>;
  readonly sets: readonly (readonly Keepsake[])[];
  readonly look: {
    /** How long it is in the bay, how large a cube of it is there, and how far apart two are. */
    readonly seconds: number;
    readonly size: number;
    readonly apart: number;
    /** How far it comes up, and how much it shines by itself. */
    readonly rise: number;
    readonly glow: number;
  };
}

/** What the wall at the end of a sea looks like. */
export interface WallLook {
  readonly look: {
    /** Of what shines through the cracks. */
    readonly light: Colour;
    readonly stone: Colour;
    /** Between two courses of it. */
    readonly seam: Colour;
    /** Of the link that is half buried in it. */
    readonly iron: Colour;
    readonly rust: Colour;
  };
}

/** Stones and the iron ball. Sizes are in voxels. */
export interface AbrasivesLook {
  readonly most: number;
  /** One that is less thick than it is wide is drawn as a plate. */
  readonly kinds: readonly { readonly colour: Colour; readonly rind: Colour; readonly flat: number }[];
  readonly rocks: Readonly<Record<string, { readonly kind: string; readonly vein: number } | undefined>>;
  readonly ball: { readonly wide: number; readonly colour: Colour; readonly rust: Colour };
  readonly look: {
    /** A stone is drawn so much wider than it is. */
    readonly grows: number;
    /** As with boulders. */
    readonly above: number;
    readonly throughWater: number;
    /** The richest rock shows stones in this share of its voxels, two by two. */
    readonly nodules: number;
  };
}

export interface ViewContent {
  readonly abrasives: AbrasivesLook;
  readonly wall: WallContent & WallLook;
  readonly keepsakes: KeepsakesLook;
  readonly camera: CameraContent;
  readonly effects: EffectsContent;
  readonly spray: SprayContent;
  /** Of a boulder that nobody has moved, and of the player's own. */
  readonly boulder: Colour;
  readonly placedBoulder: Colour;
  readonly reef: ReefContent & ReefLook;
  readonly kelp: KelpContent & KelpLook;
  readonly second: SecondLook;
  readonly buildings: BuildingsContent & BuildingsLook;
  /** `sea` is all that the simulation knows of the sea they are in, as their layout follows from that. */
  readonly hamlets: HamletsLook & { readonly seas: readonly Content[] };
  /** From the first sea to the third. */
  readonly seas: readonly SeaLook[];
}
