import { defineConfig } from 'vite';
import { checkContent } from './tools/content/check.ts';

export default defineConfig({
  // Relative asset paths: GitHub Pages serves the site under the repository name.
  base: './',
  plugins: [checkContent()],
});
