import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { bridgeHeight, type Bridge } from './terrain';

const Y = new THREE.Vector3(0, 1, 0);
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function randomSource(seed: number) {
  return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
}

// Bake small pieces into one vertex-coloured mesh per reusable asset.
class Model {
  private pieces: THREE.BufferGeometry[] = [];

  add(geometry: THREE.BufferGeometry, color: string, position = V(0, 0, 0),
      rotation = new THREE.Quaternion(), scale = V(1, 1, 1)) {
    const part = geometry.index ? geometry.toNonIndexed() : geometry;
    part.applyMatrix4(new THREE.Matrix4().compose(position, rotation, scale));
    if (!part.getAttribute('normal')) part.computeVertexNormals();
    const count = part.getAttribute('position').count;
    if (!part.getAttribute('uv')) part.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
    for (const key of Object.keys(part.attributes)) {
      if (!['position', 'normal', 'uv', 'color'].includes(key)) part.deleteAttribute(key);
    }
    const base = new THREE.Color(color);
    const normals = part.getAttribute('normal');
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const shade = 0.94 + Math.max(-0.5, normals.getY(i)) * 0.09;
      colors[i * 3] = base.r * shade;
      colors[i * 3 + 1] = base.g * shade;
      colors[i * 3 + 2] = base.b * shade;
    }
    part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    part.clearGroups();
    this.pieces.push(part);
  }

  box(size: THREE.Vector3, center: THREE.Vector3, color: string, radius = 0.035, rotation = new THREE.Quaternion()) {
    const r = Math.min(radius, size.x / 2, size.y / 2, size.z / 2);
    this.add(new RoundedBoxGeometry(size.x, size.y, size.z, 1, r), color, center, rotation);
  }

  pole(a: THREE.Vector3, b: THREE.Vector3, bottom: number, top: number, color: string, sides = 8) {
    const delta = b.clone().sub(a);
    const length = delta.length();
    if (length < 0.0001) return;
    const rotation = new THREE.Quaternion().setFromUnitVectors(Y, delta.normalize());
    this.add(new THREE.CylinderGeometry(top, bottom, length, sides), color, a.clone().lerp(b, 0.5), rotation);
  }

  beam(a: THREE.Vector3, b: THREE.Vector3, width: number, depth: number, color: string) {
    const delta = b.clone().sub(a);
    const length = delta.length();
    const rotation = new THREE.Quaternion().setFromUnitVectors(Y, delta.normalize());
    this.box(V(width, length + 0.015, depth), a.clone().lerp(b, 0.5), color, 0.025, rotation);
  }

  finish() {
    const result = mergeGeometries(this.pieces, false);
    if (!result) throw new Error('Could not combine landmark geometry');
    result.computeBoundingSphere();
    return result;
  }
}

function leafyLobe(model: Model, center: THREE.Vector3, scale: THREE.Vector3, color: string, phase: number, detail = 2) {
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const p = geo.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const wobble = 1 + 0.075 * Math.sin(x * 12 + phase) * Math.cos(z * 11 - y * 8 + phase);
    p.setXYZ(i, x * wobble, y * wobble, z * wobble);
  }
  model.add(geo, color, center, new THREE.Quaternion(), scale);
}

function canopyLeaves(model: Model, masses: { center: THREE.Vector3; scale: THREE.Vector3 }[],
                      palette: string[], rand: () => number) {
  const vertices: number[][] = palette.map(() => []);
  for (const mass of masses) for (let i = 0; i < 11; i++) {
    const angle = rand() * Math.PI * 2, up = -0.65 + rand() * 1.6;
    const radial = Math.sqrt(1 - up * up);
    const outward = V(Math.cos(angle) * radial, up, Math.sin(angle) * radial);
    const base = mass.center.clone().add(outward.clone().multiply(mass.scale).multiplyScalar(0.87));
    for (let j = -1; j <= 1; j++) {
      const a = angle + j * 0.65 + (rand() - 0.5) * 0.25;
      const dir = V(Math.cos(a), 0.12 + up * 0.35 + rand() * 0.3, Math.sin(a)).normalize();
      const side = V(-Math.sin(a), 0, Math.cos(a));
      const length = 0.25 + rand() * 0.22, width = 0.045 + rand() * 0.035;
      const mid = base.clone().addScaledVector(dir, length * 0.48);
      const left = mid.clone().addScaledVector(side, width);
      const right = mid.clone().addScaledVector(side, -width);
      const ridge = mid.clone().add(V(0, 0.025, 0));
      const tip = base.clone().addScaledVector(dir, length).add(V(0, -0.035, 0));
      const points = [base, left, ridge, right, tip];
      const out = vertices[Math.floor(rand() * palette.length)];
      for (const index of [0, 1, 2, 0, 2, 3, 1, 4, 2, 2, 4, 3]) out.push(...points[index].toArray());
    }
  }
  vertices.forEach((positions, i) => {
    if (!positions.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    model.add(geometry, palette[i]);
  });
}

export function makeBroadleafTree(variant: number) {
  const model = new Model();
  const rand = randomSource(variant ? 9321 : 5317);
  const bark = '#765038', barkLight = '#8c6241';
  const greens = variant ? ['#698c3d', '#80a448', '#91ad54', '#759b42'] : ['#537e3c', '#638d41', '#78a04a', '#6b9245'];
  const masses: { center: THREE.Vector3; scale: THREE.Vector3 }[] = [];
  const trunk = [V(0, -0.12, 0), V(0.08, 1.15, 0.03), V(-0.16, 2.5, 0.12), V(0.08, 3.7, 0.05), V(-0.12, 4.65, 0)];
  const radii = [0.53, 0.40, 0.31, 0.21, 0.10];
  for (let i = 0; i < trunk.length - 1; i++) model.pole(trunk[i], trunk[i + 1], radii[i], radii[i + 1], i % 2 ? bark : barkLight, 10);
  for (let i = 0; i < 9; i++) {
    const a = i * Math.PI * 2 / 9;
    for (let j = 0; j < 3; j++) {
      const r0 = radii[j] * 0.98, r1 = radii[j + 1] * 0.98;
      const start = trunk[j].clone().add(V(Math.cos(a) * r0, 0, Math.sin(a) * r0));
      const end = trunk[j + 1].clone().add(V(Math.cos(a + 0.1) * r1, 0, Math.sin(a + 0.1) * r1));
      model.pole(start, end, 0.018, 0.009, i % 2 ? '#62432f' : '#a17650', 5);
    }
  }
  for (let i = 0; i < 7; i++) {
    const a = i * Math.PI * 2 / 7 + rand() * 0.3;
    model.pole(V(Math.cos(a) * (0.95 + rand() * 0.4), -0.12, Math.sin(a) * (0.95 + rand() * 0.4)), V(0, 0.42, 0), 0.08, 0.23, bark, 7);
  }
  for (let i = 0; i < 7; i++) {
    const a = i * Math.PI * 2 / 7 + rand() * 0.3;
    const reach = 1.65 + rand() * 0.75;
    const start = V(-0.1, 2.1 + i * 0.25, 0.08);
    const elbow = V(Math.cos(a) * reach * 0.55, 3.5 + rand() * 0.55, Math.sin(a) * reach * 0.55);
    const end = V(Math.cos(a) * reach, 4.6 + rand() * 0.8, Math.sin(a) * reach);
    model.pole(start, elbow, 0.19, 0.12, bark);
    model.pole(elbow, end, 0.12, 0.045, barkLight, 7);
    const fork = end.clone().add(V(Math.cos(a + 0.9) * 0.55, 0.45, Math.sin(a + 0.9) * 0.55));
    model.pole(elbow.clone().lerp(end, 0.55), fork, 0.075, 0.025, bark, 6);
    const center = end.clone().add(V(0, 0.48, 0));
    const scale = V(1.1 + rand() * 0.32, 0.8 + rand() * 0.22, 1.05 + rand() * 0.26);
    leafyLobe(model, center, scale, greens[i % 4], i + variant * 5);
    masses.push({ center, scale });
  }
  leafyLobe(model, V(-0.1, 5.52, 0), V(1.6, 1.02, 1.5), greens[2], 4);
  masses.push({ center: V(-0.1, 5.52, 0), scale: V(1.6, 1.02, 1.5) });
  for (let i = 0; i < 22; i++) {
    const a = rand() * Math.PI * 2;
    const r = 1.3 + rand() * 1.5;
    leafyLobe(model, V(Math.cos(a) * r, 4.8 + rand() * 1.0, Math.sin(a) * r),
      V(0.38 + rand() * 0.32, 0.3 + rand() * 0.22, 0.4 + rand() * 0.3), greens[Math.floor(rand() * 4)], i * 2.7, 1);
  }
  canopyLeaves(model, masses, greens, rand);
  return model.finish();
}

const WOOD = '#865435', WOOD_LIGHT = '#a87549', WOOD_DARK = '#64432e';
const STONE = ['#958e7a', '#a49a84', '#888572', '#ada18b'];
const ROOF = '#485b59';

function roofPoint(side: number, u: number, v: number) {
  const x = 3.05 * (1 - v) + 0.92 * v;
  const z = 2.8 * (1 - v) + 0.035 * v;
  const height = 3.35 + 1.36 * Math.pow(v, 1.38) + 0.25 * Math.pow(1 - v, 3) * Math.pow(Math.abs(u), 5);
  if (side === 0) return V(u * x, height, z);
  if (side === 1) return V(x, height, -u * z);
  if (side === 2) return V(-u * x, height, -z);
  return V(-x, height, u * z);
}

export function makeShelter() {
  const m = new Model();
  m.box(V(5.08, 0.52, 4.55), V(0, -0.34, 0), '#817b69', 0.12);
  m.box(V(5.16, 0.16, 4.62), V(0, -0.15, 0), '#aba28b', 0.055);
  for (let i = 0; i < 17; i++) {
    m.box(V(4.62, 0.08, 0.235), V(0, -0.04, -2.02 + i * 0.252), i % 3 ? WOOD_LIGHT : '#98663f', 0.018);
  }
  for (const s of [-1, 1]) {
    m.box(V(2.25, 0.32, 0.46), V(0, -0.29, s * 2.43), '#9e9682');
    m.box(V(2.4, 0.18, 0.42), V(0, -0.36, s * 2.82), '#918975');
  }
  for (const x of [-1.82, 1.82]) for (const z of [-1.57, 1.57]) {
    m.pole(V(x, 0, z), V(x, 0.23, z), 0.27, 0.23, '#918875', 10);
    m.pole(V(x, 0.2, z), V(x, 3.33, z), 0.17, 0.145, WOOD, 10);
    m.box(V(0.43, 0.17, 0.43), V(x, 3.12, z), WOOD_LIGHT);
  }
  for (const z of [-1.57, 1.57]) {
    m.box(V(4.25, 0.28, 0.22), V(0, 3.14, z), WOOD_DARK);
    m.box(V(4.45, 0.09, 0.27), V(0, 3.28, z), WOOD_LIGHT);
  }
  for (const x of [-1.82, 1.82]) {
    m.box(V(0.22, 0.28, 3.7), V(x, 3.14, 0), WOOD_DARK);
    // Side benches leave the two entrances open.
    m.box(V(0.48, 0.14, 2.48), V(x, 0.58, 0), WOOD_LIGHT);
    for (const z of [-0.94, 0.94]) m.box(V(0.17, 0.51, 0.17), V(x, 0.27, z), WOOD_DARK);
  }
  for (let side = 0; side < 4; side++) {
    const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
    const nu = 16, nv = 9;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const p = roofPoint(side, i / nu * 2 - 1, j / nv);
      positions.push(p.x, p.y, p.z); uvs.push(i / nu, j / nv);
      if (i < nu && j < nv) {
        const a = j * (nu + 1) + i;
        indices.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1);
      }
    }
    const roof = new THREE.BufferGeometry();
    roof.setIndex(indices);
    roof.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    roof.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    roof.computeVertexNormals();
    m.add(roof, ROOF);
    const ribs = side % 2 ? 11 : 19;
    for (let i = 0; i <= ribs; i++) {
      const u = i / ribs * 2 - 1;
      for (let j = 0; j < 7; j++) {
        const a = roofPoint(side, u, j / 7).add(V(0, 0.027, 0));
        const b = roofPoint(side, u, (j + 1) / 7).add(V(0, 0.027, 0));
        m.pole(a, b, 0.035, 0.035, '#627370', 6);
      }
    }
    for (let i = 0; i < 8; i++) m.pole(roofPoint(side, i / 4 - 1, 0), roofPoint(side, (i + 1) / 4 - 1, 0), 0.085, 0.085, '#384b49');
  }
  m.pole(V(-1.08, 4.76, 0), V(1.08, 4.76, 0), 0.12, 0.12, '#3d504e');
  for (const s of [-1, 1]) m.pole(V(s * 1.06, 4.76, 0), V(s * 1.30, 4.93, 0), 0.11, 0.065, '#3d504e');
  return m.finish();
}

function wedge(model: Model, x0: number, x1: number, z0: number, z1: number,
               top0: number, top1: number, bottom0: number, bottom1: number, color: string) {
  const points = [V(x0, bottom0, z0), V(x1, bottom0, z0), V(x1, bottom1, z1), V(x0, bottom1, z1),
    V(x0, top0, z0), V(x1, top0, z0), V(x1, top1, z1), V(x0, top1, z1)];
  const faces = [0, 3, 2, 0, 2, 1, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5,
    2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(faces.flatMap(i => points[i].toArray()), 3));
  geo.computeVertexNormals();
  model.add(geo, color);
}

export function makeBridge(bridge: Bridge) {
  const model = new Model();
  const rand = randomSource(bridge.kind === 'stone' ? 844 : 526);
  const half = bridge.halfLength, width = bridge.width;
  const deck = (z: number) => bridgeHeight(bridge, z + bridge.z);
  const n = bridge.kind === 'stone' ? 24 : 30;
  const step = half * 2 / n;
  for (let i = 0; i < n; i++) {
    const z0 = -half + i * step, z1 = z0 + step;
    const mid = (z0 + z1) / 2;
    const slope = (deck(z1) - deck(z0)) / step;
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.atan(slope), 0, 0));
    const color = bridge.kind === 'stone' ? STONE[Math.floor(rand() * STONE.length)] : (i % 3 ? WOOD_LIGHT : '#966440');
    model.box(V(width - 0.12, 0.20, step - 0.018), V(0, deck(mid) - 0.10, mid), color, 0.035, rotation);
    if (bridge.kind === 'stone') for (const s of [-1, 1]) {
      const x = s * (width / 2 - 0.12);
      wedge(model, x - 0.19, x + 0.19, z0 + 0.008, z1 - 0.008,
        deck(z0) - 0.12, deck(z1) - 0.12,
        deck(z0) - 0.35 - 1.2 * Math.pow(Math.abs(z0 / half), 1.8),
        deck(z1) - 0.35 - 1.2 * Math.pow(Math.abs(z1 / half), 1.8), color);
      model.box(V(0.29, 0.47, step - 0.015), V(x, deck(mid) + 0.21, mid), color, 0.035, rotation);
      model.box(V(0.36, 0.11, step - 0.01), V(x, deck(mid) + 0.46, mid), '#a69e89', 0.025, rotation);
    }
  }
  if (bridge.kind === 'wood') for (const s of [-1, 1]) {
    const x = s * (width / 2 - 0.12);
    for (let i = 0; i <= 8; i++) {
      const z = -half + 2 * half * i / 8;
      model.box(V(0.15, 1.3, 0.15), V(x, deck(z) + 0.36, z), WOOD_DARK);
      if (i < 8) {
        const next = -half + 2 * half * (i + 1) / 8;
        model.beam(V(x, deck(z) + 0.94, z), V(x, deck(next) + 0.94, next), 0.13, 0.13, WOOD_LIGHT);
        model.beam(V(x, deck(z) + 0.38, z), V(x, deck(next) + 0.38, next), 0.075, 0.075, WOOD);
        model.beam(V(x * 0.76, deck(z) - 0.28, z), V(x * 0.76, deck(next) - 0.28, next), 0.20, 0.20, WOOD_DARK);
      }
    }
    for (const z of [-half * 0.65, half * 0.65]) model.pole(V(x, -2.4, z), V(x, deck(z) - 0.15, z), 0.18, 0.15, WOOD_DARK);
  }
  return model.finish();
}

export function makeShoreRock(variant: number) {
  const m = new Model();
  leafyLobe(m, V(0, 0.14, 0), V(1, 0.64, 0.79), variant ? '#908b78' : '#a09a84', variant * 3.5, 1);
  leafyLobe(m, V(-0.36, 0.36, 0.12), V(0.53, 0.39, 0.52), variant ? '#858771' : '#99977d', 2, 1);
  return m.finish();
}

export function makeReeds() {
  const m = new Model();
  const rand = randomSource(9541);
  for (let i = 0; i < 11; i++) {
    const a = rand() * Math.PI * 2, r = rand() * 0.20;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = 0.4 + rand() * 0.65;
    const bend = V(Math.cos(a) * 0.17, 0, Math.sin(a) * 0.17);
    const p = V(x, -0.08, z), q = V(x + bend.x * 0.4, h * 0.56, z + bend.z * 0.4), end = V(x + bend.x, h, z + bend.z);
    m.pole(p, q, 0.025, 0.019, i % 2 ? '#83934b' : '#6c8842', 5);
    m.pole(q, end, 0.019, 0.003, '#a0a65a', 5);
    if (i < 3) {
      const tip = V(x + bend.x * 0.3, h + 0.16, z + bend.z * 0.3);
      m.pole(p, tip, 0.015, 0.012, '#8c9850', 5);
      m.pole(tip, tip.clone().add(V(0, 0.17, 0)), 0.044, 0.037, '#866039', 7);
    }
  }
  return m.finish();
}
