import type { SaveContent } from '../save/content';
import type { Lesson } from '../save/learned';
import type { HintNumbers } from './hints';

/** What a tester's game begins with. */
export interface Beginning {
  readonly rows: number;
  readonly resonance: number;
  readonly upgrades: Readonly<Record<string, number>>;
}

export interface ScreenContent {
  readonly loop: {
    /** Most seconds of play made up for in one frame. */
    readonly maxCatchUp: number;
    /** A step may start this many seconds early, because frames never come exactly on time. */
    readonly slack: number;
  };
  readonly saving: SaveContent;
  readonly start: {
    /** The coast of a new game. */
    readonly seed: number;
    /** Most levels that `?resonance=` gives. */
    readonly maxResonance: number;
    /** What a tester's game shortly before the wall begins with. */
    readonly wall: Beginning;
    /** The levels of one that begins in a layer behind the first sea, by its ID. Hard rock does not fall without them. */
    readonly layers: Readonly<Record<string, Beginning['upgrades'] | undefined>>;
    /** The same for a tester's game in flint chalk, with so many stones, and the ball in that row. */
    readonly abrasives: Beginning & { readonly stones: number; readonly ball: number };
  };
  readonly controls: {
    /** Columns the moon moves for each column the finger does. */
    readonly dragGain: number;
    /** Columns per second with the arrow keys. */
    readonly keySpeed: number;
    /** A finger that has dragged along the coast to the edge of the window, and stays there. */
    readonly edge: {
      /** How far in the edge reaches, as a share of the shorter side of the window. */
      readonly width: number;
      /** The outermost share of that, where the moon is carried at full speed. */
      readonly full: number;
      /**
       * How fast the coast slides past the moon on screen at full speed, in shorter sides of the
       * window per second. It is the same in every view. It falls to 0 where the edge ends.
       */
      readonly slide: number;
      /** Never more columns per second than this. The moon itself cannot go much faster. */
      readonly fastest: number;
      /** The way the finger goes is measured over this many CSS pixels. */
      readonly lead: number;
    };
    /** Picking up a boulder or a reef seed. */
    readonly boulder: {
      /** A press that rests on one for so long picks it up. */
      readonly holdSeconds: number;
      /** It rests as long as it stays within so many CSS pixels. */
      readonly still: number;
      /** How far from the middle of a boulder a press may be, in CSS pixels, with a mouse and a finger. */
      readonly reach: number;
      readonly touchReach: number;
      /** A boulder lands so many CSS pixels above a finger that has carried it, so as to be seen. */
      readonly lift: number;
    };
    /** The circle of the second moon. Lengths are in columns. */
    readonly orbit: {
      /** A press within this share of the circle moves it. One farther out sizes it, up to `reach` past its edge. */
      readonly inside: number;
      readonly reach: number;
      /** Columns per second with the keys. */
      readonly keySpeed: number;
      /** A circle farther than this from the middle of the view is offered there when the player wants to edit it. */
      readonly inView: number;
    };
  };
  readonly hud: {
    readonly everyTicks: number;
    /** New rows and earnings are said to screen readers at most this often. */
    readonly announceSeconds: number;
    /** A line about boulders or reefs stays for so long. */
    readonly tellSeconds: number;
    readonly hints: HintNumbers;
  };
  readonly text: {
    readonly bay: string;
    readonly sand: string;
    readonly gold: string;
    readonly pearls: string;
    readonly carved: string;
    readonly multiplier: string;
    /** Never more than 12 words. */
    readonly hints: Readonly<Record<Lesson, string>>;
    /** What is said about boulders. `{}` is how many. Never more than 12 words. */
    readonly boulders: {
      /** The name of the hand, for screen readers. */
      readonly hand: string;
      readonly more: string;
      readonly full: string;
      readonly noRoom: string;
      readonly kept: string;
      readonly returned: string;
    };
    /** The same about reefs and their seeds. */
    readonly reefs: {
      readonly hand: string;
      readonly rooted: string;
      readonly noRoom: string;
      readonly kept: string;
      readonly washed: string;
    };
    /** The same about kelp. */
    readonly kelp: {
      readonly hand: string;
      readonly noRoom: string;
      readonly kept: string;
      readonly returned: string;
    };
    /** The button for the circle of the second moon, and what is said while it is edited. */
    readonly orbit: { readonly button: string; readonly edit: string };
    /** The same about the iron ball. */
    readonly ball: {
      readonly hand: string;
      readonly noRoom: string;
      readonly kept: string;
      readonly returned: string;
    };
    /** Names of the two arrows, for screen readers. */
    readonly views: { readonly left: string; readonly right: string };
    /** What the sea brought in while nobody was there. Never more than 12 words in a line. */
    readonly away: {
      readonly title: string;
      readonly sand: string;
      readonly gold: string;
      readonly button: string;
    };
    /** The system buttons and the rows. `{}` is filled in, in order. */
    readonly shop: {
      /** The name of the row of system buttons, for screen readers. */
      readonly systems: string;
      readonly close: string;
      readonly affordable: string;
      readonly level: string;
      readonly full: string;
      readonly buy: string;
      /** The value of a row, and with what one more level makes it. */
      readonly value: string;
      readonly next: string;
      readonly touches: string;
      readonly currencies: Readonly<Record<'sand' | 'gold' | 'pearls' | 'phases', string>>;
      readonly opened: string;
      readonly gained: string;
      /** What has been left behind, and that a set of it is complete. */
      readonly found: string;
      readonly shelfFull: string;
    };
    /** The shelf of keepsakes. `{}` is filled in, in order. */
    readonly shelf: {
      readonly title: string;
      readonly close: string;
      /** The name of the distance counter once it opens the shelf, and what is added while there is something new. */
      readonly open: string;
      readonly fresh: string;
      /** Over the set of each sea. */
      readonly sets: readonly string[];
      readonly count: string;
      readonly full: string;
      readonly empty: string;
    };
    readonly noWebGL: string;
    /** The save button and its panel. Never more than 12 words in a line. */
    readonly save: {
      readonly button: string;
      readonly kept: string;
      readonly notKept: string;
      readonly newer: string;
      /** The progress makes no sense, so nothing is written over the last good save. */
      readonly broken: string;
      readonly noCode: string;
      readonly copy: string;
      readonly code: string;
      readonly copied: string;
      readonly copyByHand: string;
      readonly paste: string;
      readonly use: string;
      readonly again: string;
      readonly used: string;
      readonly wrong: string;
      readonly wrongNewer: string;
      readonly close: string;
      readonly suggest: string;
    };
  };
}
