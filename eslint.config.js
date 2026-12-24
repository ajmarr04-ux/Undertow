import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const impure = (name) => `src/sim is pure: ${name} is not allowed there.`;

export default tseslint.config(
  { ignores: ['dist/', 'prototype/', 'test-results/', 'playwright-report/', 'shots/'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['src/sim/**/*.{ts,tsx,js,mjs}'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...['Date', 'performance', 'window', 'document'].map((name) => ({
          name,
          message: impure(name),
        })),
        // Banned outright, so that no restricted name can be reached through them.
        ...['globalThis', 'self'].map((name) => ({ name, message: impure(name) })),
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: impure('Math.random') },
      ],
    },
  },
);
