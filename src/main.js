// Cube Crowd: boot and game flow (menu -> level -> win / fail).

import { Sfx } from './audio.js';
import { Board } from './board.js';
import { COLORS, COLOR_LABELS, START_COINS, STORAGE_KEY } from './config.js';
import { Fx } from './fx.js';
import { Hud } from './hud.js';
import { LEVELS } from './levels.js';
import { GameScene } from './scene.js';
import { bestMove } from './sim.js';

const IDLE_HINT_DELAY = 5; // seconds without a tap before the first hint
const IDLE_HINT_REPEAT = 3;
const WARN_FROM = 0.7; // the waiting area sounds a warning at this fill
const FAIL_CARD_DELAY = 1.1; // seconds the overflow is shown before the fail card

function loadSave() {
  const fallback = { coins: START_COINS, done: {}, sound: true };
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (data && typeof data.coins === 'number') return { ...fallback, ...data, done: { ...data.done } };
  } catch {
    // Private mode or corrupted data: start fresh.
  }
  return fallback;
}

function storeSave(save) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Storage unavailable; progress simply lasts for this visit.
  }
}

class Game {
  constructor() {
    this.frame = document.getElementById('frame');
    const glCanvas = document.getElementById('gl');

    this.save = loadSave();
    this.sfx = new Sfx();
    this.sfx.enabled = this.save.sound;
    this.scene = new GameScene(glCanvas);
    this.fx = new Fx(document.getElementById('fx'));

    const withClick = (fn) => () => {
      this.sfx.click();
      fn();
    };
    this.hud = new Hud({
      pickLevel: (i) => {
        this.sfx.click();
        this.startLevel(i);
      },
      next: withClick(() => this.startLevel(this.levelIndex + 1)),
      replay: withClick(() => this.startLevel(this.levelIndex)),
      home: withClick(() => this.showMenu()),
      resume: withClick(() => this.setPaused(false)),
      openSettings: () => {
        // Only while a round is running; the end-of-level cards have their own buttons.
        if (this.state !== 'intro' && this.state !== 'playing') return;
        this.sfx.click();
        this.setPaused(true);
      },
      toggleSound: () => this.toggleSound(),
    });

    this.state = 'boot'; // menu | intro | playing | winning | losing | ended
    this.levelIndex = 0;
    this.board = null;
    this.tutorial = 0;
    this.idle = 0;
    this.paused = false;
    this.peak = 0; // most people the waiting area held this round
    this.shownWaiting = 0;
    this.hint = { key: '', move: -1 };

    this.scene.on.seat = (count) => this.sfx.pop(count - 1);
    this.scene.on.busLeave = (color, at) => {
      this.sfx.horn();
      this.fx.burst(at.x, at.y, COLORS[color]);
    };
    this.scene.on.waiting = (count) => this.onWaiting(count);
    this.scene.on.overflow = () => this.onOverflow();

    glCanvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      this.tapAt(e.clientX, e.clientY);
    });
    glCanvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('pointerdown', () => this.sfx.unlock(), { capture: true });
    new ResizeObserver(() => this.resize()).observe(this.frame);
    this.resize();

    this.hud.setCoins(this.save.coins);
    this.scene.onFrame = (dt) => this.frameTick(dt);
    this.scene.start();
  }

  resize() {
    const rect = this.frame.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    if (!width || !height) return;
    this.frame.style.fontSize = `${width / 36}px`;
    this.scene.resize(width, height);
    this.fx.resize(width, height);
    this.placeHud();
  }

  placeHud() {
    if (!this.board) return;
    this.hud.placeWaiting(this.scene.labelClientPos());
    if (this.tutorial > 0 && this.state === 'playing') this.showTutorial();
  }

  frameTick(dt) {
    this.fx.update(dt);
    this.hud.update(dt);
    this.updateIdleHint(dt);
    // The last bus has to drive off before the level counts as won.
    if (this.state === 'winning' && this.scene.busesShown === 0) this.win();
  }

  // ------------------------------------------------------------------ flow --

  setPaused(paused) {
    this.paused = paused;
    if (paused) {
      this.hud.showSettings(this.save.sound);
    } else {
      this.idle = 0;
      this.hud.hideSettings();
    }
  }

  resetRound() {
    this.paused = false;
    this.peak = 0;
    this.shownWaiting = 0;
    this.fx.clear();
    this.hud.hideModals();
    this.hud.hideHint();
  }

  showMenu() {
    this.resetRound();
    this.state = 'menu';
    this.tutorial = 0;
    this.board = new Board(LEVELS[1].build());
    this.scene.loadBoard(this.board, { menu: true });
    this.hud.setWaiting(0, this.board.capacity);
    this.hud.showMenu(LEVELS, this.save.done);
  }

  startLevel(index) {
    this.resetRound();
    this.levelIndex = Math.max(0, Math.min(LEVELS.length - 1, index));
    this.hud.hideMenu();

    this.board = new Board(LEVELS[this.levelIndex].build());
    const introTime = this.scene.loadBoard(this.board);
    this.hud.setLevel(this.levelIndex + 1);
    this.hud.setWaiting(0, this.board.capacity);
    this.placeHud();

    this.tutorial = this.levelIndex === 0 ? 2 : 0;
    this.idle = 0;
    this.state = 'intro';
    this.scene.after(introTime, () => {
      this.state = 'playing';
      this.showTutorial();
    });
  }

  // A tap that keeps the level winnable, worked out once per position.
  hintMove() {
    const key = this.board.key();
    if (this.hint.key !== key) this.hint = { key, move: bestMove(this.board) };
    return this.hint.move;
  }

  showTutorial() {
    if (this.tutorial <= 0 || this.state !== 'playing') return;
    const move = this.hintMove();
    if (move < 0) return;
    const block = this.board.blocks[move];
    const label = `<b style="color:${COLORS[block.color]}">${COLOR_LABELS[block.color]}</b>`;
    this.hud.showHint(
      this.tutorial === 2
        ? 'Tap a block! Its crowd walks out the way the arrow points.'
        : `${label} people ride the ${label} bus. Everyone else waits at the stop, so don't let it overflow!`,
    );
    const at = this.scene.blockClientPos(move);
    const reach = this.frame.getBoundingClientRect().width * 0.12;
    this.hud.setHandPath([{ x: at.x + reach * 0.6, y: at.y + reach }, at]);
  }

  // After a few seconds without a tap, a block that is safe to send hops.
  updateIdleHint(dt) {
    if (this.state !== 'playing' || this.paused) return;
    this.idle += dt;
    if (this.idle < IDLE_HINT_DELAY) return;
    this.idle = IDLE_HINT_DELAY - IDLE_HINT_REPEAT;
    const move = this.hintMove();
    if (move >= 0) this.scene.nudge(move);
  }

  toggleSound() {
    this.save.sound = !this.save.sound;
    this.sfx.enabled = this.save.sound;
    storeSave(this.save);
    this.hud.setSoundLabel(this.save.sound);
    this.sfx.click();
  }

  // ------------------------------------------------------------------ taps --

  tapAt(clientX, clientY) {
    if (this.state !== 'playing' || this.paused) return;
    const id = this.scene.pick(clientX, clientY);
    if (id >= 0) this.tap(id);
  }

  tap(id) {
    if (this.state !== 'playing') return;
    const result = this.board.tap(id);
    if (!result) return;
    this.idle = 0;
    if (!result.ok) {
      // Something is in the way: nothing leaves and nothing is lost.
      this.scene.bump(id, result.blockers);
      this.sfx.thud();
      return;
    }

    this.sfx.whoosh();
    this.scene.release(result);
    this.peak = Math.max(this.peak, Math.min(this.board.waitingCount(), this.board.capacity));
    if (this.tutorial > 0) {
      this.tutorial -= 1;
      this.hud.hideHint();
      if (this.tutorial > 0) this.scene.after(1.1, () => this.showTutorial());
    }

    if (result.state === 'won') {
      this.state = 'winning';
      this.hud.hideHint();
    } else if (result.state === 'lost') {
      this.state = 'losing';
      this.hud.hideHint();
      // The fail card normally follows the first person who finds no room;
      // this is the backstop in case that walk is interrupted.
      this.scene.after(7, () => this.lose());
    }
  }

  onWaiting(count) {
    const capacity = this.board.capacity;
    const before = this.shownWaiting;
    this.shownWaiting = count;
    this.hud.setWaiting(Math.min(count, capacity), capacity, count > before);
    this.scene.setCrowding(count / capacity);
    const line = Math.ceil(capacity * WARN_FROM);
    if (before < line && count >= line) this.sfx.warn();
  }

  onOverflow() {
    if (this.state !== 'losing') return;
    this.sfx.thud();
    this.sfx.warn();
    this.scene.after(FAIL_CARD_DELAY, () => this.lose());
  }

  win() {
    if (this.state !== 'winning') return;
    this.state = 'ended';
    const level = LEVELS[this.levelIndex];
    this.save.done[level.id] = true;
    this.save.coins += level.reward;
    storeSave(this.save);
    this.fx.confetti();
    this.sfx.win();
    this.hud.setCoins(this.save.coins, true);
    this.scene.after(0.75, () => {
      this.hud.showWin({
        reward: level.reward,
        peak: this.peak,
        capacity: this.board.capacity,
        hasNext: this.levelIndex < LEVELS.length - 1,
      });
    });
  }

  lose() {
    if (this.state !== 'losing') return;
    this.state = 'ended';
    this.sfx.lose();
    this.hud.showFail(this.board.busesLeft);
  }

  // Debug helper: plays the hinted tap.
  autoTap() {
    if (this.state !== 'playing') return -1;
    const move = this.hintMove();
    if (move >= 0) this.tap(move);
    return move;
  }
}

function boot() {
  const params = new URLSearchParams(location.search);
  const loading = document.getElementById('loading');

  if (params.has('sim')) {
    const target = document.getElementById('sim-report');
    target.classList.add('show');
    loading.classList.add('hidden');
    import('./sim.js').then((sim) => sim.renderReport(target));
    return;
  }

  let game;
  try {
    game = new Game();
  } catch (error) {
    console.error(error);
    loading.textContent = 'This device could not start WebGL.';
    return;
  }
  window.CC = game;

  const level = Number.parseInt(params.get('level') ?? '', 10);
  if (Number.isInteger(level) && level >= 1 && level <= LEVELS.length) game.startLevel(level - 1);
  else game.showMenu();
  requestAnimationFrame(() => game.hud.hideLoading());
}

boot();
