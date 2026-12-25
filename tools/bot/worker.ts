import { parentPort, workerData } from 'node:worker_threads';
import { content } from '../../src/content';
import { playGame, type Shortcut } from './game';
import { PLAYERS } from './players';

// Plays one game in a thread of its own. run.ts starts them.

export interface Job {
  readonly player: string;
  readonly coast: number;
  readonly seconds: number;
  readonly shortcut?: Shortcut;
}

const { player, coast, seconds, shortcut } = workerData as Job;
const habits = PLAYERS.find(({ name }) => name === player)!;
parentPort!.postMessage(playGame(content, habits, coast, seconds, shortcut));
