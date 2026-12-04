// The three demo levels. Each one is generated from its seed (see
// generator.js). Seeds were picked with tools/tune.mjs: with a 16-person
// waiting area, a bot that taps any free block wins them 77% / 29% / 13% of the
// time, and one that prefers colours with a bus at the stop 100% / 71% / 46%.
//
// tangle: how often an arrow points through other blocks instead of straight out.
// mix / reach: how far the bus queue is shuffled away from the built-in solution.

import { generateLevel } from './generator.js';

export const LEVEL_SPECS = [
  {
    id: 'easy',
    name: 'EASY',
    seed: 27,
    w: 6,
    h: 3,
    colors: ['pink', 'yellow', 'blue'],
    cols: 3,
    capacity: 16,
    tangle: 0.6,
    mix: 0.5,
    reach: 2,
    minBuses: 2,
    reward: 50,
  },
  {
    id: 'medium',
    name: 'MEDIUM',
    seed: 183,
    w: 6,
    h: 4,
    colors: ['pink', 'yellow', 'blue', 'green'],
    cols: 4,
    capacity: 16,
    tangle: 1.2,
    mix: 0.7,
    reach: 3,
    minBuses: 2,
    reward: 100,
  },
  {
    id: 'hard',
    name: 'HARD',
    seed: 43,
    w: 6,
    h: 6,
    colors: ['pink', 'yellow', 'blue', 'green'],
    cols: 4,
    capacity: 16,
    tangle: 1.5,
    mix: 0.8,
    reach: 3,
    minBuses: 3,
    reward: 200,
  },
];

export const LEVELS = LEVEL_SPECS.map((spec) => ({ ...spec, build: () => generateLevel(spec) }));
