// Deterministic level generator. From a seed it packs the board with
// rectangular blocks, colours them, aims their arrows so the board can always
// be emptied, and lines the buses up so that at least one tap order works.

import { BUS_CAP, PER_CELL } from './config.js';
import { DIR_VEC } from './board.js';

const CELLS_PER_BUS = BUS_CAP / PER_CELL;
const DIRS = Object.keys(DIR_VEC);

const DEFAULT_SHAPES = {
  '1x1': 0.2,
  '1x2': 2,
  '2x1': 2,
  '1x3': 1.1,
  '3x1': 1.1,
  '2x2': 1.7,
  '2x3': 0.8,
  '3x2': 0.8,
};

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeighted(items, weightOf, rng) {
  let total = 0;
  for (const item of items) total += weightOf(item);
  let roll = rng() * total;
  for (const item of items) {
    roll -= weightOf(item);
    if (roll <= 0) return item;
  }
  return items[items.length - 1];
}

function shuffled(items, rng) {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Fills the w x h grid with rectangles, top-left first.
function partition(w, h, shapes, rng) {
  const options = Object.entries(shapes).map(([key, weight]) => {
    const [bw, bh] = key.split('x').map(Number);
    return { w: bw, h: bh, weight };
  });
  const grid = new Int16Array(w * h).fill(-1);
  const blocks = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (grid[y * w + x] >= 0) continue;
      const fits = options.filter((o) => {
        if (x + o.w > w || y + o.h > h) return false;
        for (let yy = y; yy < y + o.h; yy++) {
          for (let xx = x; xx < x + o.w; xx++) if (grid[yy * w + xx] >= 0) return false;
        }
        return true;
      });
      const shape = pickWeighted(fits, (o) => o.weight, rng);
      const id = blocks.length;
      blocks.push({ id, x, y, w: shape.w, h: shape.h, color: null, dir: null });
      for (let yy = y; yy < y + shape.h; yy++) {
        for (let xx = x; xx < x + shape.w; xx++) grid[yy * w + xx] = id;
      }
    }
  }
  return { blocks, grid };
}

function neighbours(blocks, grid, w, h) {
  const sets = blocks.map(() => new Set());
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = grid[y * w + x];
      if (x + 1 < w && grid[y * w + x + 1] !== a) {
        sets[a].add(grid[y * w + x + 1]);
        sets[grid[y * w + x + 1]].add(a);
      }
      if (y + 1 < h && grid[(y + 1) * w + x] !== a) {
        sets[a].add(grid[(y + 1) * w + x]);
        sets[grid[(y + 1) * w + x]].add(a);
      }
    }
  }
  return sets.map((s) => [...s]);
}

// Gives every block a colour so that each colour fills whole buses and, while
// that is possible, no two touching blocks share one.
function colorize(blocks, near, colors, minBuses, rng) {
  for (let attempt = 0; attempt < 600; attempt++) {
    const strict = attempt < 450;
    const chosen = new Array(blocks.length).fill(null);
    let clash = false;
    for (const block of shuffled(blocks, rng)) {
      const taken = new Set(near[block.id].map((id) => chosen[id]));
      const free = colors.filter((c) => !taken.has(c));
      if (!free.length) clash = true;
      const pool = free.length ? free : colors;
      chosen[block.id] = pool[Math.floor(rng() * pool.length)];
    }
    if (clash && strict) continue;
    const cells = Object.fromEntries(colors.map((c) => [c, 0]));
    for (const block of blocks) cells[chosen[block.id]] += block.w * block.h;
    if (colors.every((c) => cells[c] % CELLS_PER_BUS === 0 && cells[c] >= minBuses * CELLS_PER_BUS)) {
      for (const block of blocks) block.color = chosen[block.id];
      return true;
    }
  }
  return false;
}

function laneIds(block, dir, grid, w, h) {
  const [dx, dy] = DIR_VEC[dir];
  const ids = new Set();
  if (dx !== 0) {
    for (let x = dx > 0 ? block.x + block.w : block.x - 1; x >= 0 && x < w; x += dx) {
      for (let y = block.y; y < block.y + block.h; y++) ids.add(grid[y * w + x]);
    }
  } else {
    for (let y = dy > 0 ? block.y + block.h : block.y - 1; y >= 0 && y < h; y += dy) {
      for (let x = block.x; x < block.x + block.w; x++) ids.add(grid[y * w + x]);
    }
  }
  return [...ids];
}

// Picks the arrows by building one tap order that empties the board: a block
// may only point through blocks that leave before it. `tangle` is how keen the
// generator is to point a block through others instead of straight out.
function aimArrows(blocks, grid, w, h, tangle, rng) {
  const lanes = blocks.map((b) => Object.fromEntries(DIRS.map((d) => [d, laneIds(b, d, grid, w, h)])));
  const out = new Set();
  const order = [];
  while (order.length < blocks.length) {
    const options = [];
    for (const block of blocks) {
      if (out.has(block.id)) continue;
      for (const dir of DIRS) {
        const ids = lanes[block.id][dir];
        if (ids.every((id) => out.has(id))) options.push({ block, dir, deps: ids.length });
      }
    }
    const pick = pickWeighted(options, (o) => (o.deps === 0 ? 1 : tangle * (1 + o.deps)), rng);
    pick.block.dir = pick.dir;
    out.add(pick.block.id);
    order.push(pick.block.id);
  }
  return order;
}

// Lines the buses up for the tap order above: they are dealt to the columns in
// the order that order fills them. `mix` then swaps that share of the buses
// with one up to `reach` places later, so the queue is not a plain read-out of
// the solution and some of the crowd has to wait.
function queueBuses(blocks, order, cols, mix, reach, rng) {
  const got = {};
  const sequence = [];
  for (const id of order) {
    const block = blocks[id];
    const before = got[block.color] ?? 0;
    const after = before + block.w * block.h * PER_CELL;
    got[block.color] = after;
    for (let n = Math.floor(before / BUS_CAP); n < Math.floor(after / BUS_CAP); n++) sequence.push(block.color);
  }
  const swaps = Math.round(mix * sequence.length);
  for (let n = 0; n < swaps; n++) {
    const i = Math.floor(rng() * sequence.length);
    const j = Math.min(sequence.length - 1, i + 1 + Math.floor(rng() * reach));
    [sequence[i], sequence[j]] = [sequence[j], sequence[i]];
  }
  const columns = Array.from({ length: cols }, () => []);
  sequence.forEach((color, i) => columns[i % cols].push(color));
  return columns;
}

// spec: { seed, w, h, colors, cols, capacity, tangle?, mix?, reach?, minBuses?, shapes? }
export function generateLevel(spec) {
  if ((spec.w * spec.h) % CELLS_PER_BUS !== 0) throw new Error('Board area must fill whole buses');
  const rng = mulberry32(spec.seed * 7919 + 101);
  const shapes = { ...DEFAULT_SHAPES, ...spec.shapes };
  for (let attempt = 0; attempt < 300; attempt++) {
    const { blocks, grid } = partition(spec.w, spec.h, shapes, rng);
    const near = neighbours(blocks, grid, spec.w, spec.h);
    if (!colorize(blocks, near, spec.colors, spec.minBuses ?? 1, rng)) continue;
    const order = aimArrows(blocks, grid, spec.w, spec.h, spec.tangle ?? 1, rng);
    const columns = queueBuses(blocks, order, spec.cols, spec.mix ?? 0, spec.reach ?? 2, rng);
    return {
      id: spec.id,
      name: spec.name,
      w: spec.w,
      h: spec.h,
      capacity: spec.capacity,
      blocks,
      columns,
      order,
    };
  }
  throw new Error(`Could not generate level for seed ${spec.seed}`);
}
