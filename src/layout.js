// Where everything sits in the world for one board. x runs right, z runs down
// the screen toward the player; the bottom edge of the board is z = 0.

import { BUS_ACROSS, BUS_L, BUS_ROWS, BUS_W, MINI_PITCH } from './config.js';

const SLOT_PITCH = 0.47;
const SLOTS_PER_ROW = 10;
const LABEL_W = 1.45; // room for the "8/16" counter at the left of the waiting area
const COLUMN_PITCH = 1.98;
const SEAT_PITCH = 0.31;

export function makeLayout(board) {
  const W = board.w;
  const H = board.h;
  const cols = board.columns.length;

  const rows = Math.max(1, Math.ceil(board.capacity / SLOTS_PER_ROW));
  const perRow = Math.ceil(board.capacity / rows);
  const platW = LABEL_W + perRow * SLOT_PITCH + 0.45;
  const plat = { x0: -platW / 2, x1: platW / 2, z0: 0.95, z1: 0.95 + rows * SLOT_PITCH + 0.4 };
  const platMid = (plat.z0 + plat.z1) / 2;
  const slotsMid = plat.x0 + LABEL_W + (perRow * SLOT_PITCH) / 2;

  const road = { z0: plat.z1 + 0.2, z1: plat.z1 + 1.45 };
  const bayZ = road.z1 + 0.25 + BUS_L / 2;
  const rowPitch = BUS_L + 0.24;
  const colX = (c) => (c - (cols - 1) / 2) * COLUMN_PITCH;

  return {
    W,
    H,
    cols,
    lane: 0.5, // how far outside the board the crowd walks round it
    plat,
    road: { ...road, mid: (road.z0 + road.z1) / 2 },
    bayZ,
    rowPitch,
    colX,
    halfWidth: Math.max(W / 2 + 0.85, colX(cols - 1) + BUS_W / 2 + 0.55, platW / 2 + 0.1),
    label: { x: plat.x0 + LABEL_W / 2 + 0.05, z: platMid },

    cellCenter: (cx, cy) => ({ x: -W / 2 + cx + 0.5, z: -H + cy + 0.5 }),
    blockCenter: (b) => ({ x: -W / 2 + b.x + b.w / 2, z: -H + b.y + b.h / 2 }),
    // Position of mini (ix, iy) of a block, counted from its top-left corner.
    miniPos: (b, ix, iy) => ({
      x: -W / 2 + b.x + b.w / 2 + (ix - (b.w * 2 - 1) / 2) * MINI_PITCH,
      z: -H + b.y + b.h / 2 + (iy - (b.h * 2 - 1) / 2) * MINI_PITCH,
    }),
    slot: (i) => ({
      x: slotsMid + (Math.floor(i / rows) - (perRow - 1) / 2) * SLOT_PITCH,
      z: platMid + ((i % rows) - (rows - 1) / 2) * SLOT_PITCH,
    }),
    slotCount: board.capacity,
    busZ: (row) => bayZ + row * rowPitch,
    // People queue beside the bus at the stop, on its left.
    doorX: (c) => colX(c) - BUS_W / 2 - 0.2,
    seat: seatOffset,
  };
}

// Seat i of a bus, relative to the centre of the bus. Seats fill from the back row.
export function seatOffset(i) {
  return {
    x: ((i % BUS_ACROSS) - (BUS_ACROSS - 1) / 2) * SEAT_PITCH,
    z: 0.2 + ((BUS_ROWS - 1) / 2 - Math.floor(i / BUS_ACROSS)) * SEAT_PITCH,
  };
}
