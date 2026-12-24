import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Water tests simulate minutes of play, and CI machines are slow.
    testTimeout: 120_000,
    include: ['src/**/*.test.ts', 'tools/**/*.test.ts', 'tests/**/*.test.ts'],
  },
});
