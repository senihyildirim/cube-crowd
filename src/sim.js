// Solver and bots. The game uses bestMove() for hints; tools/tune.mjs and the
// ?sim=1 page use the rest to pick seeds and waiting-area sizes.

import { Board } from './board.js';
import { mulberry32 } from './generator.js';
import { LEVELS } from './levels.js';

function search(board, memo, budget) {
  if (board.state === 'won') return true;
  const key = board.key();
  const known = memo.get(key);
  if (known !== undefined) return known >= 0;
  if (budget.left-- <= 0) {
    budget.spent = true;
    return false;
  }
  const options = [];
  for (const block of board.freeBlocks()) {
    const next = board.clone();
    next.tap(block.id, false);
    if (next.state !== 'lost') options.push({ id: block.id, next, waiting: next.waiting.length });
  }
  options.sort((a, b) => a.waiting - b.waiting);
  for (const option of options) {
    if (search(option.next, memo, budget)) {
      memo.set(key, option.id);
      return true;
    }
    if (budget.spent) return false; // unfinished search: do not record a verdict
  }
  memo.set(key, -1);
  return false;
}

// Is there a tap order from this position that fills every bus?
// Returns { solvable, move } where move is the first tap of such an order.
export function solve(board, limit = 400000) {
  const memo = new Map();
  const budget = { left: limit, spent: false };
  const solvable = search(board.clone(), memo, budget);
  return { solvable, move: solvable ? memo.get(board.key()) ?? -1 : -1, complete: !budget.spent };
}

// The free block that leaves the fewest people waiting.
export function greedyMove(board) {
  let best = -1;
  let bestScore = Infinity;
  for (const block of board.freeBlocks()) {
    const next = board.clone();
    next.tap(block.id, false);
    const score = next.waiting.length + (next.state === 'lost' ? 1e6 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = block.id;
    }
  }
  return best;
}

// Hint: a tap that keeps the level winnable, or the least bad one.
export function bestMove(board) {
  if (board.state !== 'playing') return -1;
  const { solvable, move } = solve(board, 60000);
  return solvable && move >= 0 ? move : greedyMove(board);
}

// Smallest waiting area the level can be finished with.
export function minCapacity(level) {
  for (let capacity = 0; capacity <= 400; capacity += 4) {
    if (solve(new Board({ ...level, capacity })).solvable) return capacity;
  }
  return -1;
}

function play(level, choose) {
  const board = new Board(level);
  let taps = 0;
  while (board.state === 'playing') {
    board.tap(choose(board), false);
    taps++;
  }
  return { won: board.state === 'won', taps };
}

export const bots = {
  // Taps any free block.
  random: (rng) => (board) => {
    const free = board.freeBlocks();
    return free[Math.floor(rng() * free.length)].id;
  },
  // Taps a free block whose colour has a bus at the stop, if there is one.
  match: (rng) => (board) => {
    const free = board.freeBlocks();
    const wanted = free.filter((b) => board.pickBus(b.color));
    const pool = wanted.length ? wanted : free;
    return pool[Math.floor(rng() * pool.length)].id;
  },
  greedy: () => (board) => greedyMove(board),
};

export function winRate(level, makeBot, rng, trials = 400) {
  let wins = 0;
  for (let i = 0; i < trials; i++) if (play(level, makeBot(rng)).won) wins++;
  return wins / trials;
}

export function greedyWins(level) {
  return play(level, bots.greedy()).won;
}

// ?sim=1: one row per level with how hard the bots find it.
export function renderReport(target) {
  const pct = (v) => `${Math.round(v * 100)}%`;
  const rows = LEVELS.map((spec) => {
    const level = spec.build();
    const rng = mulberry32(spec.seed);
    return [
      spec.name,
      level.blocks.length,
      new Board(level).freeBlocks().length,
      level.columns.flat().length,
      minCapacity(level),
      level.capacity,
      pct(winRate(level, bots.random, rng)),
      pct(winRate(level, bots.match, rng)),
      greedyWins(level) ? 'wins' : 'loses',
    ];
  });
  const head = ['Level', 'Blocks', 'Free at start', 'Buses', 'Smallest stop that works', 'Stop size', 'Random taps win', 'Colour-matching taps win', 'Greedy bot'];
  const table = document.createElement('table');
  const line = (cells, tag) => `<tr>${cells.map((c) => `<${tag}>${c}</${tag}>`).join('')}</tr>`;
  table.innerHTML = line(head, 'th') + rows.map((r) => line(r, 'td')).join('');
  target.replaceChildren(table);
}
