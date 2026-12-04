// Procedural toy models: the cube people, open-top buses, block pads and
// arrows, the board tray, the waiting area and the road. No model files.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/BufferGeometryUtils.js';
import { BUS_CAP, BUS_L, BUS_W, COLORS, PERSON_H, PERSON_W, PLATE_H, SEAT_Y } from './config.js';
import { seatOffset } from './layout.js';

const EYE = '#20212c';
const GLASS = '#1d2740';
const TYRE = '#262831';
const HUB = '#dfe3ea';
const HEADLIGHT = '#fff3c4';
const TAILLIGHT = '#d5213a';
const BUMPER = '#c9ced8';

const TRAY_FLOOR = '#ecd6b3';
const TRAY_RIM = '#fff3dc';
const PLATFORM = '#fffaf0';
const SLOT = '#ecdcc3';
const ROAD = '#a3a8b6';
const ROAD_LINE = '#ffffff';

const geometryCache = new Map();
function cached(key, build) {
  if (!geometryCache.has(key)) geometryCache.set(key, build());
  return geometryCache.get(key);
}

let environmentMap = null;
export function setEnvironmentMap(texture) {
  environmentMap = texture;
}

// ------------------------------------------------------------- helpers ----

function paint(geometry, color) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const count = g.attributes.position.count;
  const data = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    data[i * 3] = c.r;
    data[i * 3 + 1] = c.g;
    data[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(data, 3));
  return g;
}

function lighten(color, amount) {
  return new THREE.Color(color).lerp(new THREE.Color('#ffffff'), amount);
}

function darken(color, amount) {
  return new THREE.Color(color).lerp(new THREE.Color('#1a1626'), amount);
}

function box(w, h, d, radius, x, y, z, color, segments = 3) {
  const g = new RoundedBoxGeometry(w, h, d, segments, Math.min(radius, w / 2, h / 2, d / 2));
  g.translate(x, y, z);
  return paint(g, color);
}

function rectOutline(x0, z0, x1, z1) {
  return [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
}

function roundedShape(points, radius) {
  const shape = new THREE.Shape();
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const prev = points[(i - 1 + n) % n];
    const next = points[(i + 1) % n];
    const toPrev = new THREE.Vector2(prev[0] - p[0], prev[1] - p[1]);
    const toNext = new THREE.Vector2(next[0] - p[0], next[1] - p[1]);
    const r = Math.min(radius, toPrev.length() / 2, toNext.length() / 2);
    toPrev.setLength(r);
    toNext.setLength(r);
    const ax = p[0] + toPrev.x;
    const ay = p[1] + toPrev.y;
    if (i === 0) shape.moveTo(ax, ay);
    else shape.lineTo(ax, ay);
    shape.quadraticCurveTo(p[0], p[1], p[0] + toNext.x, p[1] + toNext.y);
  }
  shape.closePath();
  return shape;
}

// Extrudes a shape drawn in (x, -z) so it lies flat and spans y in [y0, y0 + height].
function extrudeFlat(shape, y0, height, bevel) {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: height - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 3,
    curveSegments: 8,
  });
  geometry.translate(0, 0, bevel);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, y0, 0);
  return geometry;
}

function slab(points, radius, y0, height, bevel) {
  return extrudeFlat(roundedShape(points.map(([x, z]) => [x, -z]), radius), y0, height, bevel);
}

// A flat arrow pointing along +x, one unit long, centred on the origin.
function arrowShape() {
  return roundedShape(
    [
      [-0.5, -0.13],
      [0.04, -0.13],
      [0.04, -0.33],
      [0.5, 0],
      [0.04, 0.33],
      [0.04, 0.13],
      [-0.5, 0.13],
    ],
    0.055,
  );
}

function plasticMaterial(extra = {}) {
  return new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.4,
    metalness: 0,
    clearcoat: 0.7,
    clearcoatRoughness: 0.25,
    envMap: environmentMap,
    envMapIntensity: 0.3,
    ...extra,
  });
}

function matteMaterial(extra = {}) {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    metalness: 0,
    envMap: environmentMap,
    envMapIntensity: 0.15,
    ...extra,
  });
}

// --------------------------------------------------------------- people ----

// A rounded cube with two eyes on top, looking up at the player. The body is
// white so the per-instance colour tints it; the front of a person is +z.
function personGeometry() {
  const body = new RoundedBoxGeometry(PERSON_W, PERSON_H, PERSON_W, 3, 0.085);
  body.translate(0, PERSON_H / 2, 0);
  const parts = [paint(body, '#ffffff')];
  for (const side of [-1, 1]) {
    const eye = new THREE.SphereGeometry(0.043, 12, 8);
    eye.scale(1, 0.4, 1.2);
    eye.translate(side * 0.083, PERSON_H + 0.002, 0.05);
    parts.push(paint(eye, EYE));
  }
  return mergeGeometries(parts);
}

// One instanced mesh for the whole crowd of a level.
export function createCrowd(count) {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.45,
    metalness: 0,
    envMap: environmentMap,
    envMapIntensity: 0.28,
  });
  const mesh = new THREE.InstancedMesh(cached('person', personGeometry), material, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

// ---------------------------------------------------------------- blocks ----

// The pad under a block of w x h cells, and the white arrow on top of it.
export function createBlockParts(block) {
  const hex = COLORS[block.color];
  const plate = new THREE.Mesh(
    cached(`plate:${block.w}x${block.h}`, () => {
      const m = 0.045;
      return slab(rectOutline(-block.w / 2 + m, -block.h / 2 + m, block.w / 2 - m, block.h / 2 - m), 0.16, 0, PLATE_H, 0.015);
    }),
    new THREE.MeshStandardMaterial({ color: darken(hex, 0.22), roughness: 0.7, envMap: environmentMap, envMapIntensity: 0.2 }),
  );
  plate.receiveShadow = true;

  const arrow = new THREE.Mesh(
    cached('arrow', () => extrudeFlat(arrowShape(), 0, 0.045, 0.012)),
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55, emissive: '#ffffff', emissiveIntensity: 0.22 }),
  );
  arrow.castShadow = true;

  // As big as the block allows, whichever way it points.
  const sideways = block.dir === 'left' || block.dir === 'right';
  const along = sideways ? block.w : block.h;
  const across = sideways ? block.h : block.w;
  arrow.scale.setScalar(Math.min(along * 0.78, (across * 0.82) / 0.66, 1.5));
  arrow.scale.y = 1;
  arrow.rotation.y = { right: 0, down: -Math.PI / 2, left: Math.PI, up: Math.PI / 2 }[block.dir];
  arrow.position.y = PLATE_H + PERSON_H + 0.012;
  return { plate, arrow };
}

// ----------------------------------------------------------------- buses ----

// An open-top toy bus facing -z, so the seated crowd shows from above.
function busGeometry(hex) {
  const parts = [];
  const light = lighten(hex, 0.22);
  const half = BUS_L / 2;

  parts.push(box(BUS_W, 0.4, BUS_L, 0.13, 0, 0.3, 0, hex, 4)); // body, y 0.10..0.50

  // Tub walls round the seats.
  const wallH = 0.17;
  const wallY = SEAT_Y + wallH / 2 - 0.03;
  for (const side of [-1, 1]) parts.push(box(0.1, wallH, BUS_L - 0.52, 0.045, side * (BUS_W / 2 - 0.05), wallY, 0.24, light));
  parts.push(box(BUS_W, wallH, 0.1, 0.045, 0, wallY, half - 0.05, light));

  // Cab: bonnet and windscreen at the front.
  parts.push(box(BUS_W, 0.21, 0.5, 0.08, 0, 0.555, -half + 0.25, light));
  parts.push(box(BUS_W - 0.2, 0.2, 0.07, 0.03, 0, 0.74, -half + 0.47, GLASS));

  // Floor of the tub and a pad for every seat.
  parts.push(box(BUS_W - 0.2, 0.03, BUS_L - 0.64, 0.012, 0, SEAT_Y - 0.01, 0.22, darken(hex, 0.5), 1));
  for (let i = 0; i < BUS_CAP; i++) {
    const s = seatOffset(i);
    parts.push(box(0.23, 0.02, 0.23, 0.009, s.x, SEAT_Y + 0.008, s.z, darken(hex, 0.3), 1));
  }

  for (const x of [-1, 1]) {
    for (const z of [-0.58, 0.58]) {
      const tyre = new THREE.CylinderGeometry(0.17, 0.17, 0.14, 18);
      tyre.rotateZ(Math.PI / 2);
      tyre.translate(x * (BUS_W / 2 - 0.01), 0.17, z);
      parts.push(paint(tyre, TYRE));
      const hub = new THREE.CylinderGeometry(0.08, 0.08, 0.02, 14);
      hub.rotateZ(Math.PI / 2);
      hub.translate(x * (BUS_W / 2 + 0.065), 0.17, z);
      parts.push(paint(hub, HUB));
    }
  }

  for (const x of [-0.37, 0.37]) {
    parts.push(box(0.2, 0.1, 0.05, 0.024, x, 0.33, -half - 0.005, HEADLIGHT, 2));
    parts.push(box(0.18, 0.09, 0.05, 0.022, x, 0.36, half + 0.005, TAILLIGHT, 2));
  }
  parts.push(box(BUS_W - 0.12, 0.09, 0.07, 0.03, 0, 0.17, half + 0.01, BUMPER, 2));
  parts.push(box(BUS_W - 0.12, 0.09, 0.07, 0.03, 0, 0.17, -half - 0.01, BUMPER, 2));
  return mergeGeometries(parts);
}

export function createBus(color) {
  const mesh = new THREE.Mesh(cached(`bus:${color}`, () => busGeometry(COLORS[color])), plasticMaterial());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const group = new THREE.Group();
  group.add(mesh);
  return group;
}

// ------------------------------------------------------------ the scene ----

// Everything that does not move: tray, waiting area, road and bus bays.
// Returns { group, platform } where platform is the waiting area mesh, whose
// material colour is tinted when it gets crowded.
export function createGround(layout) {
  const group = new THREE.Group();
  const { W, H, plat, road } = layout;

  // Board tray: a floor with a low rim.
  const rimOuter = roundedShape(rectOutline(-W / 2 - 0.3, -0.3, W / 2 + 0.3, H + 0.3), 0.34);
  rimOuter.holes.push(roundedShape(rectOutline(-W / 2 - 0.07, -0.07, W / 2 + 0.07, H + 0.07), 0.16));
  const tray = new THREE.Mesh(
    mergeGeometries([
      paint(slab(rectOutline(-W / 2 - 0.3, -H - 0.3, W / 2 + 0.3, 0.3), 0.34, -0.06, 0.064, 0.012), TRAY_FLOOR),
      paint(extrudeFlat(rimOuter, 0, 0.1, 0.022), TRAY_RIM),
    ]),
    matteMaterial(),
  );
  tray.receiveShadow = true;
  tray.castShadow = true;
  group.add(tray);

  // Waiting area with one pad per slot.
  const platParts = [paint(slab(rectOutline(plat.x0, plat.z0, plat.x1, plat.z1), 0.3, 0, 0.05, 0.015), PLATFORM)];
  for (let i = 0; i < layout.slotCount; i++) {
    const s = layout.slot(i);
    platParts.push(box(0.37, 0.014, 0.37, 0.006, s.x, 0.052, s.z, SLOT, 1));
  }
  const platform = new THREE.Mesh(mergeGeometries(platParts), matteMaterial());
  platform.receiveShadow = true;
  group.add(platform);

  // Road: runs off the right edge of the screen, with a stub down to each bay.
  const left = -layout.halfWidth - 0.15;
  const roadParts = [paint(slab(rectOutline(left, road.z0, 16, road.z1), 0.32, 0, 0.022, 0.006), ROAD)];
  for (let c = 0; c < layout.cols; c++) {
    const x = layout.colX(c);
    roadParts.push(
      paint(slab(rectOutline(x - BUS_W / 2 - 0.13, road.z1 - 0.4, x + BUS_W / 2 + 0.13, layout.bayZ + BUS_L / 2 + 0.14), 0.26, 0, 0.022, 0.006), ROAD),
    );
  }
  const arrowX = layout.halfWidth - 0.95;
  for (let x = left + 0.75; x < 15; x += 0.95) {
    if (Math.abs(x + 0.25 - arrowX) < 0.85) continue; // leave room for the arrow
    roadParts.push(box(0.5, 0.008, 0.075, 0.003, x + 0.25, 0.026, road.mid, ROAD_LINE, 1));
  }
  const roadArrow = extrudeFlat(arrowShape(), 0.023, 0.008, 0);
  roadArrow.scale(0.95, 1, 0.8);
  roadArrow.translate(arrowX, 0, road.mid);
  roadParts.push(paint(roadArrow, ROAD_LINE));
  const roadMesh = new THREE.Mesh(mergeGeometries(roadParts), matteMaterial());
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  return { group, platform };
}
