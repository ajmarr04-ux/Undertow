import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';

/** Tests that start a thread for each core themselves. They run one at a time, after the others. */
const WHOLE_MACHINE = [
  'tests/bot/emergence.test.ts',
  'tests/bot/pace.test.ts',
  'tests/bot/stone-levels.test.ts',
  'tests/sim/abrasives-wild.test.ts',
  'tests/sim/crossings.test.ts',
  'tests/sim/even-coast.test.ts',
  'tests/sim/idle.test.ts',
  'tests/sim/jetty-crest.test.ts',
  'tests/sim/leaving.test.ts',
  'tests/sim/memory-income.test.ts',
  'tests/sim/sleep-sand.test.ts',
  'tests/sim/tempo.test.ts',
];

export default defineConfig({
  test: {
    // Only there to end a test that hangs. The longest take 2 to 3 minutes on 4 cores, and CI
    // machines can be several times slower.
    testTimeout: 30 * 60_000,
    hookTimeout: 30 * 60_000,
    // Tests here only compute, so more at once than there are cores makes each of them slower.
    maxWorkers: availableParallelism(),
    projects: [
      {
        extends: true,
        test: {
          name: 'side by side',
          include: ['src/**/*.test.ts', 'tools/**/*.test.ts', 'tests/**/*.test.ts'],
          exclude: WHOLE_MACHINE,
          sequence: { groupOrder: 0 },
        },
      },
      {
        extends: true,
        test: {
          name: 'whole machine',
          include: WHOLE_MACHINE,
          fileParallelism: false,
          sequence: { groupOrder: 1 },
        },
      },
    ],
  },
});
