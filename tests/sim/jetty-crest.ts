import { parentPort, workerData } from 'node:worker_threads';
import { content } from '../../src/content';
import { N, NX, SEA, Z0 } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';

// Plays the same swell onto the same coast twice, once with the jetty of its hamlet and once without, and measures how
// high the crests are behind the head of it. jetties.test.ts starts it.

const { coast, tempo } = workerData as { coast: number; tempo: number };
const hamlet = coast % content.hamlets.rows.length;
const { posts } = content.hamlets.jetty;
/** The rows behind the head that are measured, and how far to both sides of its middle. */
const ROWS = [4, 10] as const;
const ASIDE = 6;
const HALVES = 14;
/** The first crests come before the water swings as it will. */
const BEFORE = 4;

/** The numbers of the game, but the jetty stands at once, or never. */
const withJetty = (built: boolean): Content => ({
  ...content,
  hamlets: {
    ...content.hamlets,
    jetty: { ...content.hamlets.jetty, everySeconds: 1 / 60, trySeconds: 1 / 60, ...(!built && { after: Infinity }) },
  },
});

function build(built: boolean): { state: GameState; sim: Sim } {
  const numbers = withJetty(built);
  const row = createState(content, coast).hamlets.row[hamlet]!;
  const state = createState(numbers, coast, row - Z0 - 21);
  // The cliff stays as it is, so that both have the same one all the time.
  state.world.health.fill(1e9);
  const sim = new Sim(numbers, state);
  for (let t = 0; t <= posts.length; t++) sim.step({ held: true, moveX: 0, moveZ: 0 }, []);
  return { state, sim };
}

const standing = build(true);
const [middle, head] = [standing.state.hamlets.jetties.x[hamlet]!, standing.state.hamlets.jetties.z[hamlet]!];
const stood = standing.state.hamlets.jetties.posts[hamlet]!;

/** The columns to measure. None of them has a post. */
const columns: number[] = [];
for (let z = head + ROWS[0]; z <= head + ROWS[1]; z++) {
  for (let x = middle - ASIDE; x <= middle + ASIDE; x++) {
    if (!posts.some(({ at }) => middle + at[0]! === x && head + at[1]! === z)) columns.push(z * NX + x);
  }
}

/** The average height of the crests there, over the still sea. */
function crest({ state, sim }: { state: GameState; sim: Sim }): number {
  const { world, moon, resonance } = state;
  const peaks = new Float64Array(N);
  let [sum, crests, turn, toCoast] = [0, 0, 0, false];
  moon.x = moon.targetX = middle;
  for (let half = 0; ; ) {
    if (state.tick >= turn) {
      toCoast = !toCoast;
      turn = state.tick + (resonance.slosh / 2) * tempo;
      if (toCoast) {
        if (half >= BEFORE) {
          sum += columns.reduce((all, i) => all + peaks[i]!, 0) / columns.length;
          crests++;
        }
        peaks.fill(0);
      }
      if (++half > HALVES) return sum / crests;
    }
    sim.step({ held: true, moveX: middle - moon.targetX, moveZ: (toCoast ? 45 : 11) - moon.targetZ }, []);
    for (const i of columns) if (world.water[i]! > 0.05) peaks[i] = Math.max(peaks[i]!, world.bed[i]! + world.water[i]! - SEA);
  }
}

const without = crest(build(false));
const behind = crest(standing);
parentPort!.postMessage({
  coast, tempo, without, behind, built: stood, left: standing.state.hamlets.jetties.posts[hamlet]!,
});
