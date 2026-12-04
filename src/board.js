// Game rules, with no rendering. A Board holds the blocks on the grid, the bus
// columns and the waiting area. Everything a tap causes is decided here at
// once; the scene only plays the resulting steps back as animation.

import { BUS_CAP, PER_CELL } from './config.js';

export const DIR_VEC = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

export class Board {
  // level: { w, h, capacity, blocks: [{ id, x, y, w, h, color, dir }], columns: [[color, ...], ...] }
  constructor(level) {
    this.level = level;
    this.w = level.w;
    this.h = level.h;
    this.capacity = level.capacity;
    this.busCap = BUS_CAP;

    let first = 0;
    this.blocks = level.blocks.map((b) => {
      const block = { ...b, first, count: b.w * b.h * PER_CELL };
      first += block.count;
      return block;
    });
    this.peopleCount = first;

    this.grid = new Int16Array(this.w * this.h).fill(-1);
    for (const b of this.blocks) {
      for (let y = b.y; y < b.y + b.h; y++) {
        for (let x = b.x; x < b.x + b.w; x++) this.grid[y * this.w + x] = b.id;
      }
    }
    this.gone = new Uint8Array(this.blocks.length);

    let busId = 0;
    this.columns = level.columns.map((colors, col) => colors.map((color) => ({ id: busId++, col, color })));
    this.buses = this.columns.flat();
    this.fills = new Uint8Array(this.buses.length);
    this.front = this.columns.map(() => 0); // index of the bus at the stop, per column

    this.waiting = []; // { person, color, slot } in arrival order
    this.slotUsed = new Uint8Array(this.capacity);
    this.blocksLeft = this.blocks.length;
    this.busesLeft = this.buses.length;
    this.state = 'playing'; // 'playing' | 'won' | 'lost'
  }

  clone() {
    const copy = Object.create(Board.prototype);
    Object.assign(copy, this);
    copy.grid = this.grid.slice();
    copy.gone = this.gone.slice();
    copy.fills = this.fills.slice();
    copy.front = this.front.slice();
    copy.waiting = this.waiting.slice();
    copy.slotUsed = this.slotUsed.slice();
    return copy;
  }

  // Identifies a position for the solver. Who is waiting follows from which
  // blocks left and how full the buses are, so those two are enough.
  key() {
    let fills = '';
    for (let c = 0; c < this.columns.length; c++) {
      const bus = this.frontBus(c);
      fills += `${this.front[c]}.${bus ? this.fills[bus.id] : 0},`;
    }
    return `${this.gone.join('')}|${fills}`;
  }

  // ---------------------------------------------------------------- blocks --

  // Ids of the blocks standing between `block` and the edge its arrow points at.
  blockersOf(block) {
    const [dx, dy] = DIR_VEC[block.dir];
    const found = new Set();
    if (dx !== 0) {
      for (let x = dx > 0 ? block.x + block.w : block.x - 1; x >= 0 && x < this.w; x += dx) {
        for (let y = block.y; y < block.y + block.h; y++) {
          const id = this.grid[y * this.w + x];
          if (id >= 0) found.add(id);
        }
      }
    } else {
      for (let y = dy > 0 ? block.y + block.h : block.y - 1; y >= 0 && y < this.h; y += dy) {
        for (let x = block.x; x < block.x + block.w; x++) {
          const id = this.grid[y * this.w + x];
          if (id >= 0) found.add(id);
        }
      }
    }
    return [...found];
  }

  canExit(block) {
    return !this.gone[block.id] && this.blockersOf(block).length === 0;
  }

  freeBlocks() {
    return this.blocks.filter((b) => this.canExit(b));
  }

  // ----------------------------------------------------------------- buses --

  frontBus(col) {
    return this.columns[col][this.front[col]] ?? null;
  }

  // The bus a person of `color` climbs into: the fullest matching one at the stop.
  pickBus(color) {
    let best = null;
    for (let c = 0; c < this.columns.length; c++) {
      const bus = this.frontBus(c);
      if (!bus || bus.color !== color || this.fills[bus.id] >= this.busCap) continue;
      if (!best || this.fills[bus.id] > this.fills[best.id]) best = bus;
    }
    return best;
  }

  waitingCount() {
    return this.waiting.length;
  }

  takeSlot() {
    for (let i = 0; i < this.capacity; i++) {
      if (!this.slotUsed[i]) {
        this.slotUsed[i] = 1;
        return i;
      }
    }
    return -1; // no room left: this person overflows the waiting area
  }

  seat(bus, person, fromSlot, steps) {
    const seat = this.fills[bus.id]++;
    if (steps) steps.push({ type: 'board', person, bus: bus.id, seat, fromSlot });
    if (this.fills[bus.id] < this.busCap) return;

    // Full: it drives off and the next bus of the column pulls up.
    if (steps) steps.push({ type: 'depart', bus: bus.id });
    this.front[bus.col]++;
    this.busesLeft--;
    const next = this.frontBus(bus.col);
    if (!next) return;
    while (this.fills[next.id] < this.busCap) {
      const index = this.waiting.findIndex((w) => w.color === next.color);
      if (index < 0) break;
      const [who] = this.waiting.splice(index, 1);
      if (who.slot >= 0) this.slotUsed[who.slot] = 0;
      this.seat(next, who.person, who.slot, steps);
    }
  }

  // ------------------------------------------------------------------- tap --

  // Returns null when the tap does nothing, { ok: false, blockers } when the
  // block is stuck, and { ok: true, steps, state } when its crowd walks out.
  // Steps, in order:
  //   { type: 'board', person, bus, seat, fromSlot }  fromSlot >= 0: came from the waiting area
  //   { type: 'wait', person, slot }                  slot -1: no slot left (overflow)
  //   { type: 'depart', bus }
  tap(id, record = true) {
    const block = this.blocks[id];
    if (this.state !== 'playing' || !block || this.gone[id]) return null;
    const blockers = this.blockersOf(block);
    if (blockers.length) return { ok: false, block, blockers };

    this.gone[id] = 1;
    this.blocksLeft--;
    for (let y = block.y; y < block.y + block.h; y++) {
      for (let x = block.x; x < block.x + block.w; x++) this.grid[y * this.w + x] = -1;
    }

    const steps = record ? [] : null;
    for (let i = 0; i < block.count; i++) {
      const person = block.first + i;
      const bus = this.pickBus(block.color);
      if (bus) {
        this.seat(bus, person, -1, steps);
      } else {
        const slot = this.takeSlot();
        this.waiting.push({ person, color: block.color, slot });
        if (steps) steps.push({ type: 'wait', person, slot });
      }
    }

    if (this.waiting.length > this.capacity) this.state = 'lost';
    else if (this.busesLeft === 0) this.state = 'won';
    return { ok: true, block, steps, state: this.state };
  }
}
