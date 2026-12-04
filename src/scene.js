// Three.js view of a Board: the tray of blocks, the crowd, the buses and every
// animation. The Board decides what happens; this file only shows it.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/RoomEnvironment.js';
import { DIR_VEC } from './board.js';
import { BUS_L, COLORS, PER_SIDE, PERSON_H, PLATE_H, SEAT_SCALE, SEAT_Y } from './config.js';
import { makeLayout } from './layout.js';
import { createBlockParts, createBus, createCrowd, createGround, setEnvironmentMap } from './models.js';

const PITCH = THREE.MathUtils.degToRad(60);
const FOV = 24;
const GAME_BAND = { top: 0.105, bottom: 0.985 }; // share of the frame the level may use
const MENU_BAND = { top: 0.335, bottom: 0.585 }; // on the menu the board is a showpiece

const WALK_SPEED = 6.5; // cells per second
const ROW_DELAY = 0.075; // seconds between rows of a block setting off
const HOP_TIME = 0.3; // the jump into a seat
const PLATFORM_Y = 0.05;
const DANGER_FROM = 0.7; // the waiting area starts to glow red at this fill

export const ease = {
  linear: (t) => t,
  outCubic: (t) => 1 - (1 - t) ** 3,
  inCubic: (t) => t * t * t,
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outBack: (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
};

const lerp = (a, b, t) => a + (b - a) * t;
const jitter = (amount) => (Math.random() * 2 - 1) * amount;

// Turns `from` toward `to` by the shortest way round.
function turn(from, to, amount) {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return from + diff * Math.min(1, amount);
}

export class GameScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = THREE.NoToneMapping; // keeps the toy colours fully saturated
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.envMap = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    setEnvironmentMap(this.envMap);

    this.scene.add(new THREE.HemisphereLight('#ffffff', '#f3dcc0', 1.15));
    this.keyLight = new THREE.DirectionalLight('#ffffff', 1.9);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.03;
    this.keyLight.shadow.radius = 3;
    const shadowCam = this.keyLight.shadow.camera;
    shadowCam.near = 1;
    shadowCam.far = 50;
    shadowCam.left = shadowCam.bottom = -12;
    shadowCam.right = shadowCam.top = 12;
    this.scene.add(this.keyLight, this.keyLight.target);

    // Catches the shadows that fall on the page background.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.ShadowMaterial({ opacity: 0.16 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    this.camera = new THREE.PerspectiveCamera(FOV, 9 / 16, 1, 400);
    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.pickPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(PLATE_H + PERSON_H * 0.6));

    this.world = new THREE.Group();
    this.scene.add(this.world);

    this.board = null;
    this.layout = null;
    this.menu = false;
    this.people = [];
    this.views = new Map(); // block id -> block view
    this.busViews = [];
    this.cols = []; // per column, the bus views still queued, front first
    this.crowd = null;
    this.platform = null;
    this.waitingShown = 0;
    this.busesShown = 0;
    this.overflowed = false;
    this.danger = 0;
    this.crowding = 0;

    // Hooks for sound and HUD; main.js fills these in.
    this.on = { seat: null, busLeave: null, waiting: null, overflow: null };

    this.tweens = [];
    this.time = 0;
    this.width = 360;
    this.height = 640;
    this.onFrame = null;
    this.raf = 0;

    this.m4 = new THREE.Matrix4();
    this.v3 = new THREE.Vector3();
    this.s3 = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.up = new THREE.Vector3(0, 1, 0);
    this.white = new THREE.Color('#ffffff');
    this.red = new THREE.Color('#ff7a7a');
  }

  // ------------------------------------------------------------ sizing ----

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.fitCamera();
  }

  // Backs the camera off until the level (or, on the menu, just the board)
  // fits its band of the frame, then slides the picture to centre it there.
  fitCamera() {
    const L = this.layout;
    if (!L) return;
    const points = [];
    let band = GAME_BAND;
    if (this.menu) {
      band = MENU_BAND;
      const hw = L.W / 2 + 0.45;
      for (const x of [-hw, hw]) points.push([x, 0.4, -L.H - 0.4], [x, 0, 0.4]);
    } else {
      const rows = Math.min(3, Math.max(...this.board.columns.map((c) => c.length)));
      const near = L.busZ(rows - 1) + BUS_L / 2 + 0.2;
      const far = -L.H - 0.45;
      for (const x of [-L.halfWidth, L.halfWidth]) points.push([x, 0.5, far], [x, 0, far], [x, 0, near], [x, 0.7, near]);
    }
    const zs = points.map((p) => p[2]);
    const target = new THREE.Vector3(0, 0, (Math.min(...zs) + Math.max(...zs)) / 2);
    const back = new THREE.Vector3(0, Math.sin(PITCH), Math.cos(PITCH));
    const camera = this.camera;
    camera.aspect = this.width / this.height;
    camera.clearViewOffset();

    const probe = new THREE.Vector3();
    const measure = (distance) => {
      camera.position.copy(target).addScaledVector(back, distance);
      camera.lookAt(target);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      let maxX = 0;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const [x, y, z] of points) {
        probe.set(x, y, z).project(camera);
        maxX = Math.max(maxX, Math.abs(probe.x));
        minY = Math.min(minY, probe.y);
        maxY = Math.max(maxY, probe.y);
      }
      return { maxX, minY, maxY };
    };

    let lo = 4;
    let hi = 300;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      const m = measure(mid);
      if (m.maxX <= 0.965 && m.maxY - m.minY <= 2 * (band.bottom - band.top)) hi = mid;
      else lo = mid;
    }
    const m = measure(hi);
    const wanted = 1 - (band.top + band.bottom); // where the middle of the band is, in NDC
    const shift = (((m.maxY + m.minY) / 2 - wanted) / 2) * this.height;
    camera.setViewOffset(this.width, this.height, 0, -shift, this.width, this.height);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);

    this.keyLight.target.position.copy(target);
    this.keyLight.position.copy(target).add(new THREE.Vector3(-5, 15, 6));
  }

  // ------------------------------------------------------------- level ----

  clearWorld() {
    this.tweens.length = 0;
    this.world.traverse((o) => {
      if (!o.isMesh) return;
      // Shared geometries live in the cache in models.js; the per-level ground does not.
      if (o.userData.ownGeometry) o.geometry.dispose();
      o.material.dispose();
    });
    this.world.clear();
    if (this.crowd) this.crowd.dispose();
    this.crowd = null;
    this.people = [];
    this.views.clear();
    this.busViews = [];
    this.cols = [];
    this.waitingShown = 0;
    this.overflowed = false;
    this.danger = 0;
    this.crowding = 0;
  }

  // Builds the view of a fresh board. Returns the seconds the intro takes.
  loadBoard(board, { intro = true, menu = false } = {}) {
    this.clearWorld();
    this.board = board;
    this.menu = menu;
    const L = (this.layout = makeLayout(board));

    const ground = createGround(L);
    ground.group.traverse((o) => {
      if (o.isMesh) o.userData.ownGeometry = true;
    });
    this.world.add(ground.group);
    this.platform = ground.platform;

    this.crowd = createCrowd(board.peopleCount);
    this.world.add(this.crowd);
    this.people = new Array(board.peopleCount);
    const tint = new THREE.Color();

    for (const block of board.blocks) {
      const [dx, dy] = DIR_VEC[block.dir];
      const nx = block.w * PER_SIDE;
      const ny = block.h * PER_SIDE;
      const centre = L.blockCenter(block);
      const group = new THREE.Group();
      group.position.set(centre.x, 0, centre.z);
      const { plate, arrow } = createBlockParts(block);
      group.add(plate, arrow);
      this.world.add(group);
      const view = {
        block,
        group,
        plate,
        arrow,
        arrowScale: arrow.scale.x,
        centre,
        dir: [dx, dy],
        off: new THREE.Vector3(),
        lift: 0,
        scale: 1,
        gone: false,
        phase: Math.random() * Math.PI * 2,
      };
      this.views.set(block.id, view);

      // People are numbered from the side the block leaves by, so the first
      // ones the Board seats are the first ones out.
      const minis = [];
      for (let iy = 0; iy < ny; iy++) {
        for (let ix = 0; ix < nx; ix++) {
          const depth = dx > 0 ? nx - 1 - ix : dx < 0 ? ix : dy > 0 ? ny - 1 - iy : iy;
          minis.push({ ix, iy, depth, tie: Math.random() });
        }
      }
      minis.sort((a, b) => a.depth - b.depth || a.tie - b.tie);
      tint.set(COLORS[block.color]);
      minis.forEach((mini, i) => {
        const home = L.miniPos(block, mini.ix, mini.iy);
        const id = block.first + i;
        this.people[id] = {
          id,
          view,
          hx: home.x,
          hz: home.z,
          x: home.x,
          y: PLATE_H,
          z: home.z,
          yaw: 0,
          heading: 0,
          scale: 1,
          depth: mini.depth,
          state: 'block', // block | walk | slot | door | hop | seated | panic | gone
          delay: 0,
          speed: WALK_SPEED * (0.92 + Math.random() * 0.16),
          phase: Math.random() * Math.PI,
          path: null,
          pi: 0,
          legs: 0,
          target: null,
          hop: null,
        };
        this.crowd.setColorAt(id, tint);
      });
    }
    this.crowd.instanceColor.needsUpdate = true;

    board.columns.forEach((column, c) => {
      this.cols.push(
        column.map((bus, row) => {
          const group = createBus(bus.color);
          group.position.set(L.colX(c), 0, L.busZ(row));
          this.world.add(group);
          const view = { bus, group, state: row === 0 ? 'docked' : 'queue', seated: 0, dockTime: 0 };
          this.busViews[bus.id] = view;
          return view;
        }),
      );
    });
    this.busesShown = board.buses.length;

    this.fitCamera();
    if (!intro) return 0;

    for (const view of this.views.values()) {
      view.scale = 0.001;
      view.group.scale.setScalar(0.001);
      this.tween({
        delay: (view.block.y + view.block.x * 0.6) * 0.045 + Math.random() * 0.05,
        dur: 0.4,
        ease: ease.outBack,
        update: (k) => {
          view.scale = Math.max(0.001, k);
          view.group.scale.setScalar(view.scale);
        },
      });
    }
    this.cols.forEach((queue, c) => {
      queue.forEach((view, row) => {
        const z = L.busZ(row);
        view.group.position.z = z + 9;
        this.tween({
          delay: 0.1 + c * 0.05 + row * 0.07,
          dur: 0.6,
          ease: ease.outCubic,
          update: (k) => {
            view.group.position.z = z + 9 * (1 - k);
          },
        });
      });
    });
    return 0.95;
  }

  // ---------------------------------------------------------- the crowd ----

  // The way out of the board for a person, then round it to the bottom side.
  exitLegs(p) {
    const L = this.layout;
    const [dx, dy] = p.view.dir;
    const side = L.W / 2 + L.lane + jitter(0.16);
    const below = L.lane * 0.7 + jitter(0.14);
    if (dy > 0) return [{ x: p.hx, z: below }];
    if (dx !== 0) {
      return [
        { x: dx * side, z: p.hz },
        { x: dx * side, z: below },
      ];
    }
    const top = -L.H - L.lane - jitter(0.16);
    const turnTo = p.hx < 0 || (p.hx === 0 && Math.random() < 0.5) ? -1 : 1;
    return [
      { x: p.hx, z: top },
      { x: turnTo * side, z: top },
      { x: turnTo * side, z: below },
    ];
  }

  // The last stretch of a walk: to a waiting slot, to the queue beside a bus,
  // or (with nowhere left to stand) to the crush in front of the waiting area.
  targetLegs(target) {
    const L = this.layout;
    if (target.kind === 'slot') return [L.slot(target.slot)];
    if (target.kind === 'overflow') {
      return [{ x: lerp(L.plat.x0, L.plat.x1, Math.random()), z: L.plat.z0 - 0.12 - Math.random() * 0.3 }];
    }
    const col = target.bus.bus.col;
    const x = L.doorX(col) - Math.random() * 0.28;
    return [
      { x, z: L.road.z1 - 0.2 + jitter(0.1) },
      { x, z: L.bayZ - 0.65 + Math.random() * 1.2 },
    ];
  }

  // Sends a person to a new target from wherever they are.
  assign(p, target) {
    const legs = this.targetLegs(target);
    if (p.state === 'block') {
      p.path = [...this.exitLegs(p), ...legs];
      p.delay = p.depth * ROW_DELAY + Math.random() * 0.06;
    } else if (p.state === 'walk') {
      // Still on the way to the waiting area: keep going, to the new place.
      p.path = [...p.path.slice(p.pi, p.path.length - p.legs), ...legs];
    } else {
      if (p.state === 'slot') this.setWaiting(this.waitingShown - 1);
      p.path = legs;
      p.delay = Math.random() * 0.12;
    }
    p.state = 'walk';
    p.pi = 0;
    p.legs = legs.length;
    p.target = target;
  }

  setWaiting(count) {
    this.waitingShown = count;
    this.on.waiting?.(count);
  }

  walk(p, dt) {
    let left = p.speed * dt;
    while (left > 0 && p.pi < p.path.length) {
      const to = p.path[p.pi];
      const dx = to.x - p.x;
      const dz = to.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= left) {
        p.x = to.x;
        p.z = to.z;
        left -= dist;
        p.pi++;
      } else {
        p.x += (dx / dist) * left;
        p.z += (dz / dist) * left;
        p.heading = Math.atan2(dx, dz);
        left = 0;
      }
    }
    p.phase += dt * 17;
    p.y = Math.abs(Math.sin(p.phase)) * 0.13;
    p.yaw = turn(p.yaw, p.heading, dt * 14);
    p.scale = lerp(p.scale, 1, Math.min(1, dt * 10));
    if (p.pi < p.path.length) return;

    const kind = p.target.kind;
    if (kind === 'slot') {
      p.state = 'slot';
      this.setWaiting(this.waitingShown + 1);
    } else if (kind === 'overflow') {
      p.state = 'panic';
      if (!this.overflowed) {
        this.overflowed = true;
        this.on.overflow?.();
      }
    } else {
      p.state = 'door';
    }
  }

  hopIn(p, dt) {
    const hop = p.hop;
    hop.t = Math.min(1, hop.t + dt / HOP_TIME);
    const k = hop.t;
    const e = k * k * (3 - 2 * k);
    const view = p.target.bus;
    const seat = this.layout.seat(p.target.seat);
    p.x = lerp(hop.x, view.group.position.x + seat.x, e);
    p.z = lerp(hop.z, view.group.position.z + seat.z, e);
    p.y = lerp(hop.y, SEAT_Y, e) + Math.sin(Math.PI * k) * 0.7;
    p.scale = lerp(1, SEAT_SCALE, e);
    p.yaw = turn(p.yaw, Math.PI, dt * 12);
    if (k < 1) return;

    p.state = 'seated';
    view.seated++;
    this.on.seat?.(view.seated, view.bus.color);
    this.tween({
      key: `bounce:${view.bus.id}`,
      dur: 0.2,
      update: (t) => {
        const b = Math.sin(t * Math.PI);
        view.group.scale.set(1 + b * 0.035, 1 - b * 0.07, 1 + b * 0.035);
      },
    });
    if (view.seated === this.board.busCap) {
      view.state = 'full';
      this.after(0.24, () => this.leave(view));
    }
  }

  stepPeople(dt) {
    if (!this.crowd) return;
    const { m4, v3, s3, quat, up } = this;
    const L = this.layout;
    for (const view of this.busViews) if (view.state !== 'gone') view.group.updateMatrix();
    const crushed = this.overflowed;

    for (const p of this.people) {
      switch (p.state) {
        case 'gone':
          continue;
        case 'block': {
          const view = p.view;
          p.x = p.hx + view.off.x;
          p.z = p.hz + view.off.z;
          p.y = PLATE_H + view.lift;
          p.scale = view.scale;
          break;
        }
        case 'walk':
          if (p.delay > 0) p.delay -= dt;
          else this.walk(p, dt);
          break;
        case 'slot':
          p.y = PLATFORM_Y + (crushed ? Math.abs(Math.sin(this.time * 13 + p.id * 1.3)) * 0.07 : 0);
          p.yaw = turn(p.yaw, 0, dt * 8);
          break;
        case 'door': {
          const view = p.target.bus;
          p.y = Math.abs(Math.sin(this.time * 8 + p.id * 1.7)) * 0.05;
          p.yaw = turn(p.yaw, Math.PI / 2, dt * 8);
          // Whoever was already queueing when the bus pulled up hops in seat by seat.
          if (view.state === 'docked' && this.time >= view.dockTime + p.target.seat * 0.04) {
            p.state = 'hop';
            p.hop = { t: 0, x: p.x, y: p.y, z: p.z };
          }
          break;
        }
        case 'hop':
          this.hopIn(p, dt);
          break;
        case 'panic':
          p.y = Math.abs(Math.sin(this.time * 12 + p.id * 2.1)) * 0.28;
          break;
        default:
          break;
      }

      if (p.state === 'seated') {
        const seat = L.seat(p.target.seat);
        v3.set(seat.x, SEAT_Y, seat.z);
        quat.setFromAxisAngle(up, Math.PI);
        s3.setScalar(SEAT_SCALE);
        m4.compose(v3, quat, s3).premultiply(p.target.bus.group.matrix);
      } else {
        v3.set(p.x, p.y, p.z);
        quat.setFromAxisAngle(up, p.yaw);
        s3.setScalar(p.scale);
        m4.compose(v3, quat, s3);
      }
      this.crowd.setMatrixAt(p.id, m4);
    }
    this.crowd.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- buses ----

  // A full bus pulls out onto the road, turns right and drives off; the rest
  // of its column rolls forward.
  leave(view) {
    const L = this.layout;
    const queue = this.cols[view.bus.col];
    view.state = 'leaving';
    queue.shift();
    this.on.busLeave?.(view.bus.color, this.toClient(view.group.position));

    const g = view.group;
    const x0 = g.position.x;
    const z0 = g.position.z;
    const r = 0.8;
    const straight = z0 - (L.road.mid + r);
    const arc = (Math.PI * r) / 2;
    const total = straight + arc + (L.halfWidth + 5 - (x0 + r));
    this.cancel(`bounce:${view.bus.id}`);
    g.scale.set(1, 1, 1);
    this.tween({
      dur: 1.25,
      update: (k) => {
        const s = total * (0.18 * k + 0.82 * k * k);
        let heading = 0;
        if (s < straight) {
          g.position.set(x0, 0, z0 - s);
        } else if (s < straight + arc) {
          heading = (s - straight) / r;
          g.position.set(x0 + r - r * Math.cos(heading), 0, L.road.mid + r - r * Math.sin(heading));
        } else {
          heading = Math.PI / 2;
          g.position.set(x0 + r + (s - straight - arc), 0, L.road.mid);
        }
        g.rotation.y = -heading;
        g.position.y = Math.abs(Math.sin(k * 26)) * 0.025; // a little engine wobble
      },
      done: () => {
        view.state = 'gone';
        g.removeFromParent();
        g.traverse((o) => o.isMesh && o.material.dispose());
        const zero = this.m4.makeScale(0, 0, 0);
        for (const p of this.people) {
          if (p.state === 'seated' && p.target.bus === view) {
            p.state = 'gone';
            this.crowd.setMatrixAt(p.id, zero);
          }
        }
        this.busesShown--;
      },
    });

    queue.forEach((next, row) => {
      const from = next.group.position.z;
      const to = L.busZ(row);
      this.tween({
        delay: 0.3 + row * 0.06,
        dur: 0.45,
        ease: ease.inOutCubic,
        update: (k) => {
          next.group.position.z = lerp(from, to, k);
        },
        done: () => {
          if (row !== 0) return;
          next.state = 'docked';
          next.dockTime = this.time;
        },
      });
    });
  }

  // ---------------------------------------------------------- block moves ----

  // The crowd of a tapped block walks out; every person gets where the Board
  // sent them. `result` is what Board.tap returned.
  release(result) {
    const view = this.views.get(result.block.id);
    if (view) {
      view.gone = true;
      this.cancel(`off:${view.block.id}`);
      view.off.set(0, 0, 0);
      view.lift = 0;
      const [dx, dy] = view.dir;
      const { group, plate, arrow } = view;
      group.position.set(view.centre.x, 0, view.centre.z);
      const ax = arrow.position.x;
      const az = arrow.position.z;
      this.tween({
        dur: 0.32,
        ease: ease.inCubic,
        update: (k) => {
          const s = Math.max(0.001, 1 - k);
          plate.scale.set(s, 1, s);
          arrow.scale.set(view.arrowScale * s, 1, view.arrowScale * s);
          arrow.position.set(ax + dx * k * 1.1, arrow.position.y, az + dy * k * 1.1);
        },
        done: () => {
          group.removeFromParent();
          plate.material.dispose();
          arrow.material.dispose();
        },
      });
    }
    for (const step of result.steps) {
      if (step.type === 'depart') continue; // buses leave once their riders have hopped in
      const p = this.people[step.person];
      if (step.type === 'board') this.assign(p, { kind: 'bus', bus: this.busViews[step.bus], seat: step.seat });
      else this.assign(p, step.slot >= 0 ? { kind: 'slot', slot: step.slot } : { kind: 'overflow' });
    }
  }

  // A stuck block jolts against whatever holds it; the blockers jolt back.
  bump(id, blockers = []) {
    const view = this.views.get(id);
    if (!view || view.gone) return;
    const [dx, dy] = view.dir;
    const shake = (target, size) =>
      this.tween({
        key: `off:${target.block.id}`,
        dur: 0.38,
        update: (k) => {
          const jolt = Math.sin(k * Math.PI * 3) * (1 - k) * size;
          target.off.set(dx * jolt, 0, dy * jolt);
        },
        done: () => target.off.set(0, 0, 0),
      });
    shake(view, 0.15);
    for (const other of blockers) {
      const blocker = this.views.get(other);
      if (blocker && !blocker.gone) shake(blocker, 0.05);
    }
  }

  // Idle hint: the block hops toward its exit.
  nudge(id) {
    const view = this.views.get(id);
    if (!view || view.gone) return;
    const [dx, dy] = view.dir;
    this.tween({
      key: `off:${id}`,
      dur: 0.65,
      update: (k) => {
        const hop = Math.sin(k * Math.PI);
        view.lift = hop * 0.22;
        view.off.set(dx * hop * 0.14, 0, dy * hop * 0.14);
      },
      done: () => {
        view.lift = 0;
        view.off.set(0, 0, 0);
      },
    });
  }

  // 0..1: how full the waiting area is. Past DANGER_FROM it glows red.
  setCrowding(ratio) {
    this.crowding = ratio;
  }

  stepBlocks(dt) {
    for (const view of this.views.values()) {
      if (view.gone) continue;
      view.group.position.set(view.centre.x + view.off.x, view.lift, view.centre.z + view.off.z);
      // The arrow keeps nodding the way the crowd will go.
      const nod = Math.sin(this.time * 3.4 + view.phase) * 0.045;
      view.arrow.position.x = view.dir[0] * nod;
      view.arrow.position.z = view.dir[1] * nod;
    }
    if (this.platform) {
      let glow = 0;
      if (this.overflowed) glow = 0.55 + 0.45 * Math.sin(this.time * 16);
      else if (this.crowding >= DANGER_FROM) glow = (0.3 + 0.25 * Math.sin(this.time * 7)) * Math.min(1, (this.crowding - DANGER_FROM) / (1 - DANGER_FROM) + 0.4);
      this.danger = lerp(this.danger, glow, Math.min(1, dt * 12));
      this.platform.material.color.copy(this.white).lerp(this.red, this.danger);
    }
  }

  // True once nothing is walking, hopping or driving any more.
  get settled() {
    if (this.busViews.some((v) => v.state === 'leaving' || v.state === 'full')) return false;
    return !this.people.some((p) => p.state === 'walk' || p.state === 'hop');
  }

  // --------------------------------------------------------- projection ----

  canvasRect() {
    return this.canvas.getBoundingClientRect();
  }

  // The block under a client position, or -1.
  pick(clientX, clientY) {
    if (!this.board) return -1;
    const rect = this.canvasRect();
    this.ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.pickPlane, this.v3);
    if (!hit) return -1;
    const cx = Math.floor(hit.x + this.board.w / 2);
    const cy = Math.floor(hit.z + this.board.h);
    if (cx < 0 || cy < 0 || cx >= this.board.w || cy >= this.board.h) return -1;
    return this.board.grid[cy * this.board.w + cx];
  }

  toClient(world) {
    const rect = this.canvasRect();
    const v = new THREE.Vector3(world.x, world.y ?? 0, world.z).project(this.camera);
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
  }

  blockClientPos(id) {
    const view = this.views.get(id);
    return view ? this.toClient({ x: view.centre.x, y: PLATE_H + PERSON_H, z: view.centre.z }) : null;
  }

  // Where the waiting counter goes, and how many CSS px one cell is there.
  labelClientPos() {
    const L = this.layout;
    const at = this.toClient({ x: L.label.x, y: PLATFORM_Y, z: L.label.z });
    const next = this.toClient({ x: L.label.x + 1, y: PLATFORM_Y, z: L.label.z });
    return { ...at, cell: next.x - at.x };
  }

  // ---------------------------------------------------------- animation ----

  tween({ key = null, delay = 0, dur = 0.3, ease: fn = ease.linear, update, done }) {
    if (key) this.cancel(key);
    this.tweens.push({ key, t: -delay, dur, fn, update, done });
  }

  cancel(key) {
    this.tweens = this.tweens.filter((tw) => tw.key !== key);
  }

  after(seconds, done) {
    this.tween({ delay: seconds, dur: 0.0001, update: () => {}, done });
  }

  step(dt) {
    this.time += dt;
    const active = this.tweens;
    this.tweens = [];
    const finished = [];
    for (const tw of active) {
      tw.t += dt;
      if (tw.t < 0) {
        this.tweens.push(tw);
        continue;
      }
      const k = Math.min(1, tw.t / tw.dur);
      tw.update(tw.fn(k), k);
      if (k < 1) this.tweens.push(tw);
      else if (tw.done) finished.push(tw.done);
    }
    for (const done of finished) done();
    this.stepBlocks(dt);
    this.stepPeople(dt);
  }

  start() {
    let last = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this.step(dt);
      this.renderer.render(this.scene, this.camera);
      if (this.onFrame) this.onFrame(dt);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }
}
