import { afterEach, expect, it, vi } from 'vitest';
import { loadView, saveView } from '../../src/save/view';

afterEach(() => vi.unstubAllGlobals());

it('remembers the chosen view', () => {
  const kept = new Map<string, string>();
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
    },
  });
  expect(loadView()).toBeNull();
  saveView('along');
  expect(loadView()).toBe('along');
});

it('does without storage that is missing, blocked or full', () => {
  const fail = (): never => {
    throw new Error('not here');
  };
  for (const window of [
    {},
    Object.defineProperty({}, 'localStorage', { get: fail }),
    { localStorage: { getItem: fail, setItem: fail } },
  ]) {
    vi.stubGlobal('window', window);
    expect(() => saveView('along')).not.toThrow();
    expect(loadView()).toBeNull();
  }
});
