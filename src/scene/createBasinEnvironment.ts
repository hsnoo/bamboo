import * as THREE from 'three';
import { fractalNoise2D, valueNoise2D } from './noise';
import type { BasinEnvironmentOptions, WaterOutlet } from './types';
import { fadeSunShadowsAtEdge } from './stableSunShadows';

/** Exterior terrain. Tune ridge layers below and outlet angles through waterOutlets. */
const CENTER = 100;
const TAU = Math.PI * 2;
const smoothstep = THREE.MathUtils.smoothstep;
const DEFAULT_OUTLETS: readonly WaterOutlet[] = [{ angle: Math.PI / 4, halfWidth: 7, gorgeAngle: 0.22 }];

type Outlet = Required<WaterOutlet>;

function resolveOutlets(outlets: readonly WaterOutlet[]): Outlet[] {
  return outlets.slice(0, 3).filter(o => Number.isFinite(o.angle)).map(o => ({
    angle: o.angle,
    halfWidth: Math.max(1, o.halfWidth ?? 7),
    gorgeAngle: THREE.MathUtils.clamp(o.gorgeAngle ?? 0.22, 0.06, 0.65),
    waterLevel: o.waterLevel ?? -1.35,
  }));
}

function squareEdge(angle: number) {
  return CENTER / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)));
}

function outletDirection(outlet: Outlet, radius: number) {
  const bend = Math.sin((radius - 140) * 0.024) * 0.018 * smoothstep(radius, 145, 210);
  return outlet.angle + bend;
}

function angularDistance(a: number, b: number) {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

function ridgeHeight(x: number, z: number, r: number, angle: number, seed: number,
                     outlets: Outlet[]) {
  const layers = [
    { radius: 230, width: 51, height: 49, wander: 35, scale: 43 },
    { radius: 430, width: 80, height: 125, wander: 65, scale: 70 },
    { radius: 680, width: 108, height: 215, wander: 90, scale: 105 },
  ];
  let height = -2 + fractalNoise2D(x / 38, z / 38, seed + 7) * 7;
  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i];
    const wave = fractalNoise2D(Math.cos(angle) * 3.8 + 9, Math.sin(angle) * 3.8 - 4, seed + i * 83);
    const crest = layer.radius + (wave - 0.5) * layer.wander * 2;
    const profile = Math.exp(-Math.pow(Math.abs(r - crest) / layer.width, 1.7));
    const texture = fractalNoise2D(x / layer.scale, z / layer.scale, seed + i * 37);
    const ridges = 1 - Math.abs(2 * valueNoise2D(x / (layer.scale * 0.39), z / (layer.scale * 0.39), seed + 151 + i) - 1);
    height += layer.height * profile * (0.47 + texture * 0.53 + ridges * 0.23);
  }
  // Gorge cuts taper in the far distance so the horizon stays continuous.
  for (const outlet of outlets) {
    const delta = angularDistance(angle, outletDirection(outlet, r));
    const valley = 1 - smoothstep(delta, outlet.gorgeAngle * 0.22, outlet.gorgeAngle);
    const strength = valley * (1 - 0.42 * smoothstep(r, 500, 820));
    height = THREE.MathUtils.lerp(height, outlet.waterLevel + 2.5, strength);
    const lateral = Math.abs(Math.sin(delta) * r);
    const bed = valley * (1 - smoothstep(lateral, outlet.halfWidth * 0.72, outlet.halfWidth * 1.9))
      * (1 - smoothstep(r, 510, 580));
    height = THREE.MathUtils.lerp(height, outlet.waterLevel - 0.65, bed);
  }
  return height;
}

function makeSilhouette() {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const stem = new THREE.Color('#526745'), leaf = new THREE.Color('#638358'), tip = new THREE.Color('#84996a');
  const add = (x: number, y: number, z: number, c: THREE.Color) => {
    positions.push(x, y, z);
    colors.push(c.r, c.g, c.b);
    return positions.length / 3 - 1;
  };
  const sides = 6;
  for (let j = 0; j <= 5; j++) for (let i = 0; i <= sides; i++) {
    const a = TAU * i / sides, y = j * 1.08, radius = 0.085 * (1 - j * 0.12);
    add(Math.cos(a) * radius + j * j * 0.006, y, Math.sin(a) * radius, stem);
    if (j < 5 && i < sides) {
      const n = j * (sides + 1) + i;
      indices.push(n, n + 1, n + sides + 1, n + 1, n + sides + 2, n + sides + 1);
    }
  }
  // Each spray is folded in 3D around the culm, visible from every direction.
  for (let tier = 0; tier < 4; tier++) for (let i = 0; i < 5; i++) {
    const a = i * TAU / 5 + tier * 0.87, dx = Math.cos(a), dz = Math.sin(a);
    const y = 3.1 + tier * 0.56, cx = 0.05 * tier;
    const length = 0.72 - tier * 0.075, w = 0.13;
    const base = add(cx, y, 0, stem);
    const left = add(cx + dx * length * 0.55 - dz * w, y + 0.27, dz * length * 0.55 + dx * w, leaf);
    const ridge = add(cx + dx * length * 0.55, y + 0.32, dz * length * 0.55, leaf);
    const right = add(cx + dx * length * 0.55 + dz * w, y + 0.27, dz * length * 0.55 - dx * w, leaf);
    const end = add(cx + dx * length, y + 0.23, dz * length, tip);
    indices.push(base, left, ridge, base, ridge, right, left, end, ridge, ridge, end, right);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function createBasinEnvironment(options: BasinEnvironmentOptions = {}) {
  const seed = options.seed ?? 1847;
  const outlets = resolveOutlets(options.waterOutlets ?? DEFAULT_OUTLETS);
  const sampleHeight = options.sampleHeight ?? (() => 0);
  const root = new THREE.Group();
  root.name = 'Healing basin terrain';
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const instances: THREE.InstancedMesh[] = [];
  const ownGeometry = <T extends THREE.BufferGeometry>(g: T) => { geometries.add(g); return g; };
  const ownMaterial = <T extends THREE.Material>(m: T) => { materials.add(m); return m; };

  const nearA = new THREE.Color('#526c55'), nearB = new THREE.Color('#77866a');
  const midA = new THREE.Color('#627980'), midB = new THREE.Color('#82969a');
  const farA = new THREE.Color('#a2b5bb'), farB = new THREE.Color('#bbc9cb');
  const cNear = new THREE.Color(), cMid = new THREE.Color(), cFar = new THREE.Color(), color = new THREE.Color();
  const landMaterial = ownMaterial(fadeSunShadowsAtEdge(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1, flatShading: true, side: THREE.FrontSide,
  })));

  function landHeight(r: number, angle: number) {
    const dx = Math.cos(angle), dz = Math.sin(angle), edge = squareEdge(angle);
    const edgeX = THREE.MathUtils.clamp(CENTER + dx * edge, 0, 200);
    const edgeZ = THREE.MathUtils.clamp(CENTER + dz * edge, 0, 200);
    const edgeHeight = sampleHeight(edgeX, edgeZ) - 0.045;
    const blend = smoothstep(Math.max(0, r - edge), 0, 50);
    return THREE.MathUtils.lerp(edgeHeight, ridgeHeight(CENTER + dx * r, CENTER + dz * r, r, angle, seed, outlets), blend);
  }

  function makeBand(start: number | 'edge', end: number, rows: number) {
    const segments = 256;
    const positions: number[] = [], colors: number[] = [], indices: number[] = [];
    for (let row = 0; row <= rows; row++) for (let i = 0; i <= segments; i++) {
      const angle = (i % segments) / segments * TAU;
      const dx = Math.cos(angle), dz = Math.sin(angle);
      const edge = squareEdge(angle), first = start === 'edge' ? edge - 0.35 : start;
      const t = row / rows;
      // Jitter only interior rows. Shared band boundaries remain watertight.
      const jitter = row > 0 && row < rows ? (valueNoise2D(i % segments * 1.71, row * 2.13, seed + 22) - 0.5) * 0.55 / rows : 0;
      const r = THREE.MathUtils.lerp(first, end, t + jitter);
      const x = CENTER + dx * r, z = CENTER + dz * r;
      const h = landHeight(r, angle);
      positions.push(x, h, z);
      const variation = fractalNoise2D(x / 19, z / 19, seed + 311);
      cNear.copy(nearA).lerp(nearB, variation);
      cMid.copy(midA).lerp(midB, variation);
      cFar.copy(farA).lerp(farB, variation);
      color.copy(cNear).lerp(cMid, smoothstep(r, 295, 510)).lerp(cFar, smoothstep(r, 520, 790));
      colors.push(color.r, color.g, color.b);
      if (row < rows && i < segments) {
        const a = row * (segments + 1) + i, b = a + segments + 1;
        if ((row + i) % 2) indices.push(a, a + 1, b, a + 1, b + 1, b);
        else indices.push(a, a + 1, b + 1, a, b + 1, b);
      }
    }
    const geometry = ownGeometry(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, landMaterial);
    mesh.name = start === 'edge' ? 'Basin apron' : 'Mountain range ' + start;
    mesh.receiveShadow = start === 'edge';
    root.add(mesh);
  }
  makeBand('edge', 190, 22);
  makeBand(190, 330, 24);
  makeBand(330, 580, 30);
  makeBand(580, 900, 36);
  makeBand(900, 1080, 12);

  const waterMaterial = ownMaterial(new THREE.MeshStandardMaterial({
    vertexColors: true, transparent: true, opacity: 0.78, depthWrite: false,
    roughness: 0.26, metalness: 0.12, side: THREE.DoubleSide,
  }));
  const waterDeep = new THREE.Color('#43868a'), waterEdge = new THREE.Color('#86b6a5');
  for (const outlet of outlets) {
    const positions: number[] = [], colors: number[] = [], indices: number[] = [];
    const end = 580, rows = 95, columns = 6;
    for (let row = 0; row <= rows; row++) {
      const t = row / rows, initialX = Math.cos(outlet.angle), initialZ = Math.sin(outlet.angle);
      for (let col = 0; col <= columns; col++) {
        const side = col / columns * 2 - 1;
        const offsetX = -initialZ * side * outlet.halfWidth, offsetZ = initialX * side * outlet.halfWidth;
        const edgeX = Math.abs(initialX) < 1e-6 ? Infinity : ((initialX > 0 ? CENTER : -CENTER) - offsetX) / initialX;
        const edgeZ = Math.abs(initialZ) < 1e-6 ? Infinity : ((initialZ > 0 ? CENTER : -CENTER) - offsetZ) / initialZ;
        const r = THREE.MathUtils.lerp(Math.min(edgeX, edgeZ) - 0.03, end, t);
        const angle = outletDirection(outlet, r), dx = Math.cos(angle), dz = Math.sin(angle);
        const width = outlet.halfWidth * (1 + 0.18 * t);
        positions.push(CENTER + dx * r - dz * side * width, outlet.waterLevel, CENTER + dz * r + dx * side * width);
        color.copy(waterDeep).lerp(waterEdge, side * side * 0.7);
        colors.push(color.r, color.g, color.b, 1 - smoothstep(r, 480, end));
        if (row < rows && col < columns) {
          const a = row * (columns + 1) + col, b = a + columns + 1;
          indices.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    }
    const geometry = ownGeometry(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const water = new THREE.Mesh(geometry, waterMaterial);
    water.name = 'Water leaving the gorge';
    water.renderOrder = 1;
    root.add(water);
  }

  if (options.outerBamboo !== false) {
    const bamboo = ownGeometry(makeSilhouette());
    const material = ownMaterial(new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.95, side: THREE.DoubleSide,
    }));
    let randomState = seed >>> 0;
    const random = () => {
      randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
      return randomState / 4294967296;
    };
    const sectors: THREE.Matrix4[][] = Array.from({ length: 8 }, () => []);
    const dummy = new THREE.Object3D();
    for (let cluster = 0; cluster < 30; cluster++) {
      const a = (cluster + random() * 0.7) / 30 * TAU;
      const radius = squareEdge(a) + 8 + random() * 32;
      for (let j = 0; j < 7; j++) {
        const x = CENTER + Math.cos(a) * radius + (random() - 0.5) * 7;
        const z = CENTER + Math.sin(a) * radius + (random() - 0.5) * 7;
        const angle = Math.atan2(z - CENTER, x - CENTER), r = Math.hypot(x - CENTER, z - CENTER);
        if (r < squareEdge(angle) + 2 || outlets.some(o => angularDistance(angle, o.angle) < o.gorgeAngle * 1.25)) continue;
        dummy.position.set(x, landHeight(r, angle) - 0.16, z);
        dummy.rotation.set((random() - 0.5) * 0.07, random() * TAU, (random() - 0.5) * 0.07);
        // Match the slender, medium and broad silhouettes used inside the basin.
        const kind = Math.floor(random() * 3), variation = 0.9 + random() * 0.2;
        const width = [1.15, 1.9, 2.8][kind] * variation;
        const height = [1.7, 2.15, 2.55][kind] * variation;
        dummy.scale.set(width, height, width);
        dummy.updateMatrix();
        const sector = Math.floor(((angle + TAU) % TAU) / TAU * sectors.length) % sectors.length;
        sectors[sector].push(dummy.matrix.clone());
      }
    }
    for (const matrices of sectors) {
      if (!matrices.length) continue;
      const mesh = new THREE.InstancedMesh(bamboo, material, matrices.length);
      matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.name = 'Outer bamboo grove';
      instances.push(mesh);
      root.add(mesh);
    }
  }

  // Injected objects keep their original local transforms and ownership.
  const featureParents = Object.values(options.features ?? {}).filter((object): object is THREE.Object3D => !!object)
    .map(object => ({ object, parent: object.parent }));
  for (const { object } of featureParents) root.add(object);
  let disposed = false;
  return {
    root,
    sampleHeight(x: number, z: number) {
      if (x >= 0 && x <= 200 && z >= 0 && z <= 200) return sampleHeight(x, z);
      const dx = x - CENTER, dz = z - CENTER;
      return landHeight(Math.hypot(dx, dz), Math.atan2(dz, dx));
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      root.removeFromParent();
      for (const { object, parent } of featureParents) {
        object.removeFromParent();
        parent?.add(object);
      }
      for (const mesh of instances) mesh.dispose();
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      root.clear();
    },
  };
}
