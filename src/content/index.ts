import type { ViewContent } from '../render/content';
import type { Content } from '../sim/content';
import type { ScreenContent } from '../ui/content';
import bed from './bed.json';
import camera from './camera.json';
import cliff from './cliff.json';
import controls from './controls.json';
import effects from './effects.json';
import hud from './hud.json';
import land from './land.json';
import layers from './layers.json';
import loop from './loop.json';
import moon from './moon.json';
import resonance from './resonance.json';
import sand from './sand.json';
import sleep from './sleep.json';
import spray from './spray.json';
import start from './start.json';
import text from './text.json';
import water from './water.json';

export const content: Content = { land, layers, bed, moon, water, cliff, sand, resonance, sleep };

/** Numbers that only change what is drawn. */
export const view: ViewContent = { camera, effects, spray };

/** Numbers and words of the page around the game. */
export const screen: ScreenContent = { loop, start, controls, hud, text };
