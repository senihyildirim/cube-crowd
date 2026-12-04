// Shared constants for Cube Crowd.

export const COLORS = {
  pink: '#ff4f9f',
  yellow: '#ffc21a',
  blue: '#2f93ff',
  green: '#4fd032',
  purple: '#a258ff',
  orange: '#ff8426',
};

export const COLOR_LABELS = {
  pink: 'PINK',
  yellow: 'YELLOW',
  blue: 'BLUE',
  green: 'GREEN',
  purple: 'PURPLE',
  orange: 'ORANGE',
};

// Every board cell holds PER_SIDE x PER_SIDE little cube people.
export const PER_SIDE = 2;
export const PER_CELL = PER_SIDE * PER_SIDE;

// A bus seats BUS_ACROSS x BUS_ROWS people.
export const BUS_ACROSS = 3;
export const BUS_ROWS = 4;
export const BUS_CAP = BUS_ACROSS * BUS_ROWS;

export const STORAGE_KEY = 'cubecrowd.save.v1';
export const START_COINS = 752;

// World sizes, in board cells.
export const PERSON_W = 0.39; // a cube person
export const PERSON_H = 0.34;
export const MINI_PITCH = 0.47; // spacing of the people inside a block
export const PLATE_H = 0.05; // the pad a block stands on
export const BUS_W = 1.2;
export const BUS_L = 1.9;
export const SEAT_Y = 0.5; // floor of the bus tub
export const SEAT_SCALE = 0.7; // people shrink a little to fit their seat
