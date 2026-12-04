// Level tuning helper: node tools/tune.mjs [easy|medium|hard] [seedCount] [specOverridesJson]
// For each seed it prints how many blocks start free, the smallest waiting
// area the level can be won with, and how often simple bots win with a few
// waiting-area sizes. Seeds and capacities in src/levels.js were picked here.

import { Board } from '../src/board.js';
import { generateLevel, mulberry32 } from '../src/generator.js';
import { LEVEL_SPECS } from '../src/levels.js';
import { bots, greedyWins, minCapacity, winRate } from '../src/sim.js';

const which = process.argv[2];
const seedCount = Number(process.argv[3] ?? 40);
const overrides = JSON.parse(process.argv[4] ?? '{}');
const pct = (v) => `${Math.round(v * 100)}%`.padStart(4);

for (const base of LEVEL_SPECS) {
  if (which && base.id !== which) continue;
  const spec = { ...base, ...overrides };
  console.log(`\n== ${spec.id}  ${spec.w}x${spec.h}  colors=${spec.colors.length}  cols=${spec.cols}  (current seed ${spec.seed}, capacity ${spec.capacity})`);
  console.log('seed  blocks free  minCap | cap: random match greedy ...');
  const seeds = which ? Array.from({ length: seedCount }, (_, i) => i + 1) : [spec.seed];
  for (const seed of seeds) {
    let level;
    try {
      level = generateLevel({ ...spec, seed });
    } catch (error) {
      console.log(String(seed).padStart(4), error.message);
      continue;
    }
    const free = new Board(level).freeBlocks().length;
    const min = minCapacity(level);
    const caps = spec.caps ?? (which ? [min, min + 4, min + 8] : [spec.capacity]);
    const cells = caps.map((capacity) => {
      const tuned = { ...level, capacity };
      const rng = mulberry32(seed + capacity * 131);
      return `${String(capacity).padStart(3)}: ${pct(winRate(tuned, bots.random, rng))} ${pct(winRate(tuned, bots.match, rng))} ${greedyWins(tuned) ? 'win ' : 'lose'}`;
    });
    console.log(
      `${String(seed).padStart(4)}  ${String(level.blocks.length).padStart(5)} ${String(free).padStart(4)}  ${String(min).padStart(6)} | ${cells.join(' | ')}`,
    );
  }
}
