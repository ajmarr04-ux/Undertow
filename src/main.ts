import './style.css';
import { Game } from './game';
import { readStartOptions, usesSave } from './start';

declare global {
  interface Window {
    /** Only with `?debug`. */
    undertow?: Game;
  }
}

const app = document.querySelector<HTMLElement>('#app');
if (app) {
  const options = readStartOptions(window.location.search);
  const game = new Game(app, { ...options, saves: usesSave(window.location.search) });
  if (options.debug) window.undertow = game;
  app.dataset.ready = 'true';
}
