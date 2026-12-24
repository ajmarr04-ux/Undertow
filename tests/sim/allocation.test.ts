import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

// In a process of its own, because the heap here is shared with the test runner, and to give the
// engine its flags.
it('allocates nothing in a step after start-up', () => {
  const file = fileURLToPath(new URL('../../tools/bench/allocation.ts', import.meta.url));
  const flags = ['--expose-gc', '--min-semi-space-size=64', '--import', 'tsx'];
  const { status, stdout, stderr } = spawnSync(process.execPath, [...flags, file], {
    encoding: 'utf8',
  });
  console.log(stdout + stderr);
  expect(status).toBe(0);
});
