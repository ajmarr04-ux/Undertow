import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint({ cwd: fileURLToPath(new URL('../..', import.meta.url)) });
const RULES = ['no-restricted-globals', 'no-restricted-properties'];

async function violations(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  if (!result) throw new Error(`${filePath} was not linted`);
  expect(result.fatalErrorCount).toBe(0);
  return result.messages
    .map((message) => message.ruleId ?? '')
    .filter((id) => RULES.includes(id));
}

const banned = [
  'Math.random()',
  "Math['random']()",
  'const { random } = Math; random()',
  'Date.now()',
  'new Date()',
  'performance.now()',
  'window.innerWidth',
  'document.body',
  'globalThis.Math.random()',
  'globalThis.Date.now()',
  'globalThis.performance.now()',
  "globalThis['window']",
  'globalThis.document',
  'self.performance.now()',
  'self.document',
];

describe('src/sim purity lint rule', () => {
  it.each(banned)('fails on %s', async (code) => {
    expect(await violations(`export {}; ${code};`, 'src/sim/probe.ts')).not.toEqual([]);
  });

  it('applies to nested folders', async () => {
    expect(await violations('Date.now();', 'src/sim/water/probe.ts')).not.toEqual([]);
  });

  it('allows the rest of Math', async () => {
    expect(await violations('export const a = Math.sin(1);', 'src/sim/probe.ts')).toEqual([]);
  });

  it('does not apply outside src/sim', async () => {
    expect(await violations('document.title = String(Date.now());', 'src/ui/probe.ts')).toEqual([]);
  });
});
