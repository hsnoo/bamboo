import * as THREE from 'three';
import { ANCHORS } from '../landmarks/anchors';
import { point, WOOD, DARK_WOOD, type ProxyKit } from '../landmarks/proxyKit';
import { BUILDING_SCALE, SHRINE, VILLAGE_HOUSES, SPRING_PAVILION, MEADOW_PAVILION } from '../landmarks/dimensions';

/** Logical north-up terrain. River knots, pool levels, bridge knots and routes tune the network. */
type Knot = readonly [number, number, number];
type RiverSpec = { knots: readonly Knot[]; width: number };
const RIVERS: readonly RiverSpec[] = [
  { width: 3.1, knots: [[85,200,1.8],[78,172,1.3],[73,150,1],[61,132,0.7],[67,113,0.4],[55,96,0.1],[60,80,-0.2],[48,64,-0.5],[37,49,-0.8],[25,35,-1.1],[13,0,-1.5]] },
  { width: 3.2, knots: [[182,194,6.5],[179,180,6.2],[178,179,4.1],[175,175,4.1],[170,165,3.9],[169,164,1.3],[165,159,1.3],[155,145,1.2],[151,135,1.1],[147,120,0.9],[150,107,0.6],[160,93,0.3],[161,80,0],[149,67,-0.2],[134,51,-0.5],[118,37,-0.8],[105,25,-1],[80,23,-1.05],[57,27,-1.1],[38,35,-1.15],[25,35,-1.1]] },
  { width: 2.2, knots: [[149,67,-0.2],[166,54,-0.55],[180,38,-0.85],[186,17,-1.2],[187,0,-1.4]] },
];
export const POOLS = [
  { x: 176, z: 173, rx: 5.3, rz: 4.1, level: 4.1 },
  { x: 164, z: 155, rx: 10, rz: 7.2, level: 1.3 },
] as const;

function riverCurve(spec: RiverSpec) {
  return new THREE.CatmullRomCurve3(spec.knots.map(([x, z, y]) => point(x, y, z)), false, 'centripetal');
}
const curves = RIVERS.map(riverCurve);
type Segment = { a: THREE.Vector3; b: THREE.Vector3; width: number; river: number };
const buckets = new Map<string, Segment[]>();
const CELL = 12;
for (let r = 0; r < curves.length; r++) {
  const points = curves[r].getPoints((RIVERS[r].knots.length - 1) * 18);
  const width = RIVERS[r].width, pad = width + 5;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1], segment = { a, b, width, river: r };
    for (let x = Math.floor((Math.min(a.x, b.x) - pad) / CELL); x <= Math.floor((Math.max(a.x, b.x) + pad) / CELL); x++) {
      for (let z = Math.floor((Math.min(a.z, b.z) - pad) / CELL); z <= Math.floor((Math.max(a.z, b.z) + pad) / CELL); z++) {
        const key = x + ',' + z;
        const list = buckets.get(key) ?? [];
        list.push(segment);
        buckets.set(key, list);
      }
    }
  }
}
export function riverSample(x: number, z: number) {
  let best: { distance: number; width: number; level: number; river: number } | undefined;
  for (const { a, b, width, river } of buckets.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) ?? []) {
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = THREE.MathUtils.clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
    const distance = Math.hypot(x - a.x - t * dx, z - a.z - t * dz);
    if (!best || distance - width < best.distance - best.width) {
      best = { distance, width, level: THREE.MathUtils.lerp(a.y, b.y, t), river };
    }
  }
  return best;
}
const smooth = THREE.MathUtils.smoothstep;
function hill(x: number, z: number, cx: number, cz: number, height: number, sx: number, sz: number) {
  return height * Math.exp(-0.5 * (((x - cx) / sx) ** 2 + ((z - cz) / sz) ** 2));
}
/** Logical map coordinates have +Z north. Terrain, water, paths and walking share this function. */
export function basinTerrainHeight(x: number, z: number) {
  let h = 0.28 * Math.sin(x * 0.075) * Math.cos(z * 0.062) + 0.15 * Math.sin((x + z) * 0.13);
  h += hill(x, z, 177, 184, 6.7, 23, 20) + hill(x, z, 174, 33, 3.8, 21, 16);
  h += hill(x, z, 30, 165, 2.4, 22, 25) + hill(x, z, 102, 106, 0.8, 23, 23);
  h += hill(x, z, 85, 197, 2.1, 15, 12);
  for (const p of POOLS) {
    const d = (Math.hypot((x - p.x) / p.rx, (z - p.z) / p.rz) - 1) * Math.min(p.rx, p.rz);
    const bank = Math.max(h, p.level + 0.28);
    const carved = THREE.MathUtils.lerp(bank, p.level - 0.72, 1 - smooth(d, -1.1, 0.25));
    h = THREE.MathUtils.lerp(h, carved, 1 - smooth(d, 0.3, 3.5));
  }
  const river = riverSample(x, z);
  if (river) {
    const d = river.distance - river.width;
    const bank = Math.max(h, river.level + 0.28);
    const carved = THREE.MathUtils.lerp(bank, river.level - 0.72, 1 - smooth(d, -1.1, 0.25));
    h = THREE.MathUtils.lerp(h, carved, 1 - smooth(d, 0.3, 3.8));
  }
  return h;
}

const BRIDGE_KNOTS = [[0,2],[0,4],[0,6],[0,8],[1,8],[1,14]] as const;
export const BASIN_BRIDGES = BRIDGE_KNOTS.map(([river, knot], id) => {
  const spec = RIVERS[river], curve = curves[river], t = knot / (spec.knots.length - 1);
  const center = curve.getPoint(t), tangent = curve.getTangent(t);
  const normal = new THREE.Vector2(-tangent.z, tangent.x).normalize();
  return { id, x: center.x, z: center.z, level: center.y, normal, half: spec.width + 2.4, width: 2.15 };
});
function bridgeCoordinates(b: typeof BASIN_BRIDGES[number], x: number, z: number) {
  const dx = x - b.x, dz = z - b.z;
  return { along: dx * b.normal.x + dz * b.normal.y, across: -dx * b.normal.y + dz * b.normal.x };
}
function bridgeDeck(b: typeof BASIN_BRIDGES[number], along: number) {
  const t = THREE.MathUtils.clamp((along + b.half) / (2 * b.half), 0, 1);
  const x0 = b.x - b.normal.x * b.half, z0 = b.z - b.normal.y * b.half;
  const x1 = b.x + b.normal.x * b.half, z1 = b.z + b.normal.y * b.half;
  return Math.max(b.level + 0.38, THREE.MathUtils.lerp(basinTerrainHeight(x0, z0), basinTerrainHeight(x1, z1), t) + 0.12)
    + Math.sin(Math.PI * t) * 0.48;
}
export const DOCK = { x: 27, z: 40, halfX: 1.35, halfZ: 4.25 };
export function dockHeight() {
  return Math.max(basinTerrainHeight(27,43), -0.45) + 0.33;
}
const PLATFORMS = [
  { ...SHRINE, halfX: 3 * BUILDING_SCALE, halfZ: 2.55 * BUILDING_SCALE,
    rise: 0.29 * BUILDING_SCALE, postX: 2.1 * BUILDING_SCALE, postZ: 1.6 * BUILDING_SCALE },
  ...[SPRING_PAVILION, MEADOW_PAVILION].map(p => ({ x: p.x, z: p.z, halfX: p.size / 2,
    halfZ: p.size * 0.425, rise: 0.41, postX: p.size * 0.34, postZ: p.size * 0.27 })),
  { x: 179, z: 151, halfX: 3.95, halfZ: 3.6, rise: 0.31, postX: 0, postZ: 0 },
] as const;
function onDock(x: number, z: number) {
  return Math.abs(x-DOCK.x) <= DOCK.halfX && Math.abs(z-DOCK.z) <= DOCK.halfZ;
}
function onPlatform(x: number, z: number) {
  return PLATFORMS.find(p => Math.abs(x-p.x) <= p.halfX && Math.abs(z-p.z) <= p.halfZ);
}
export function layoutWalkHeight(x: number, z: number) {
  for (const b of BASIN_BRIDGES) {
    const p = bridgeCoordinates(b, x, z);
    if (Math.abs(p.along) <= b.half && Math.abs(p.across) <= b.width / 2) return bridgeDeck(b, p.along);
  }
  if (onDock(x,z)) return dockHeight();
  const platform = onPlatform(x,z);
  if (platform) return Math.max(basinTerrainHeight(x,z), basinTerrainHeight(platform.x,platform.z)+platform.rise);
  return basinTerrainHeight(x, z);
}
const OBSTACLES: readonly [number, number, number][] = [
  [100,105,2.2],[170,163,2.2],[178,178,2.5],[172,162,1.8],
];
export function canWalkLayout(x: number, z: number) {
  if (x < 4 || x > 196 || z < 4 || z > 196) return false;
  for (const b of BASIN_BRIDGES) {
    const p = bridgeCoordinates(b, x, z);
    if (Math.abs(p.along) <= b.half + 0.15 && Math.abs(p.across) <= b.width / 2) return true;
  }
  const platform = onPlatform(x,z);
  if (platform && platform.postX > 0 && Math.abs(Math.abs(x-platform.x)-platform.postX)<0.28
    && Math.abs(Math.abs(z-platform.z)-platform.postZ)<0.28) return false;
  if (onDock(x,z) || platform) return true;
  const river = riverSample(x, z);
  if (river && river.distance < river.width + 0.3) return false;
  if (POOLS.some(p => Math.hypot((x - p.x) / p.rx, (z - p.z) / p.rz) < 1.02)) return false;
  if (VILLAGE_HOUSES.some(h => Math.abs(x - h.x) < 2.75 * BUILDING_SCALE + 0.35
    && Math.abs(z - h.z) < 2.2 * BUILDING_SCALE + 0.35)) return false;
  if (Math.abs(x - 15) < 2.2 * BUILDING_SCALE + 0.35
    && Math.abs(z - 32) < 2.05 * BUILDING_SCALE + 0.35) return false;
  if (Math.abs(x - (15 + 4.05 * BUILDING_SCALE)) < 2 * BUILDING_SCALE
    && Math.abs(z - (32 + 2 * BUILDING_SCALE)) < 0.8 * BUILDING_SCALE) return false;
  return !OBSTACLES.some(([cx, cz, radius]) => Math.hypot(x - cx, z - cz) < radius);
}

function bridgeSide(id: number, sign: number): [number, number] {
  const b = BASIN_BRIDGES[id], d = (b.half + 1.3) * sign;
  return [b.x + b.normal.x * d, b.z + b.normal.y * d];
}
function crossing(id: number, from: [number, number], to: [number, number]): [number, number][] {
  const a = bridgeSide(id, -1), b = bridgeSide(id, 1), c = BASIN_BRIDGES[id];
  const forward = Math.hypot(from[0] - a[0], from[1] - a[1]) < Math.hypot(from[0] - b[0], from[1] - b[1]);
  return [from, forward ? a : b, [c.x, c.z], forward ? b : a, to];
}
export const LAYOUT_ROUTES: [number, number][][] = [
  crossing(0, [34,158], [95,154]),
  crossing(1, [34,151], [100,105]),
  crossing(2, [34,75], [100,105]),
  crossing(3, [27,44], [78,42]),
  crossing(4, [100,105], [179,151]),
  crossing(5, [116,73], [175,32]),
  [[100,105],[110,91],[116,73],[110,51],[99,32],[78,42]],
  [[34,75],[24,68],[23,53],[27,44]],
  [[95,154],[93,130],[100,105]],
  [[106,105],[104.2,109.2],[100,111],[95.8,109.2],[94,105],[95.8,100.8],[100,99],[104.2,100.8],[106,105]],
];
const roadCurves = LAYOUT_ROUTES.map(route => new THREE.CatmullRomCurve3(route.map(([x,z]) => point(x, 0, z))));
export function nearLayoutPath(x: number, z: number, radius = 2.2) {
  return roadSamples.some(route => route.some(p => Math.abs(p.x - x) < radius && Math.hypot(p.x - x, p.z - z) < radius));
}
const roadSamples = roadCurves.map(c => c.getPoints(Math.ceil(c.getLength() / 1.1)));

function waterMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uHorizon: { value: new THREE.Color('#bdcfbd') },
      uDeep: { value: new THREE.Color('#3f8588') }, uShallow: { value: new THREE.Color('#80b7a5') },
    }]),
    fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec3 vWorld;
      varying vec2 vLocal;
      void main() {
        vLocal = position.xz;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform float uTime;
      uniform vec3 uHorizon;
      uniform vec3 uDeep;
      uniform vec3 uShallow;
      varying vec3 vWorld;
      varying vec2 vLocal;
      void main() {
        float a = sin(vLocal.x * 2.4 + vLocal.y * 1.1 + uTime * 0.8);
        float b = cos(vLocal.y * 3.1 - vLocal.x * 0.7 + uTime * 0.65);
        vec3 n = normalize(vec3(a * 0.075, 1.0, b * 0.075));
        vec3 viewDir = normalize(cameraPosition - vWorld);
        float fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0);
        vec3 base = mix(uDeep, uShallow, 0.35 + (a + b) * 0.08);
        gl_FragColor = vec4(mix(base, uHorizon, fresnel * 0.65), 0.86);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
}

export function createRiverAndPaths(kit: ProxyKit) {
  const root = new THREE.Group(), water = waterMaterial();
  const owned: THREE.BufferGeometry[] = [];
  const own = <T extends THREE.BufferGeometry>(g: T) => { owned.push(g); return g; };
  function strip(points: THREE.Vector3[], width: number, isWater: boolean) {
    const positions: number[] = [], indices: number[] = [];
    points.forEach((p, i) => {
      const d = points[Math.min(i + 1, points.length - 1)].clone().sub(points[Math.max(0, i - 1)]);
      const len = Math.hypot(d.x, d.z) || 1, nx = -d.z / len, nz = d.x / len;
      for (let j = 0; j <= 4; j++) {
        const s = (j / 2 - 1) * width, x = p.x + nx * s, z = p.z + nz * s;
        positions.push(x, isWater ? p.y + 0.025 : basinTerrainHeight(x, z) + 0.065, z);
        if (i < points.length - 1 && j < 4) {
          const k = i * 5 + j, next = k + 5;
    const testX = (x + points[i + 1].x) / 2, testZ = (z + points[i + 1].z) / 2;
          if (isWater || canPlaceRoad(testX, testZ)) indices.push(k, k + 1, next, k + 1, next + 1, next);
        }
      }
    });
    const g = own(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }
  function canPlaceRoad(x: number, z: number) {
    const r = riverSample(x, z);
    return (!r || r.distance > r.width + 0.45) && !BASIN_BRIDGES.some(b => {
      const p = bridgeCoordinates(b, x, z);
      return Math.abs(p.along) < b.half && Math.abs(p.across) < b.width / 2 + 0.2;
    });
  }
  curves.forEach((curve, i) => {
    const mesh = new THREE.Mesh(strip(curve.getPoints((RIVERS[i].knots.length - 1) * 18), RIVERS[i].width, true), water);
    mesh.renderOrder = 1;
    root.add(mesh);
  });
  for (const p of POOLS) {
    const g = own(new THREE.CircleGeometry(1, 48));
    g.rotateX(-Math.PI / 2);
    g.scale(p.rx, 1, p.rz);
    g.translate(p.x, p.level + 0.035, p.z);
    const mesh = new THREE.Mesh(g, water);
    mesh.renderOrder = 1;
    root.add(mesh);
  }
  const roadMat = new THREE.MeshStandardMaterial({ color: '#a58a60', roughness: 1, side: THREE.DoubleSide });
  for (const curve of roadCurves) {
    const mesh = new THREE.Mesh(strip(curve.getPoints(Math.ceil(curve.getLength() * 2)), 1.05, false), roadMat);
    mesh.receiveShadow = true;
    root.add(mesh);
  }
  const model = kit.model();
  for (const b of BASIN_BRIDGES) {
    const nx = b.normal.x, nz = b.normal.y, q = new THREE.Quaternion().setFromAxisAngle(point(0,1,0), Math.atan2(nx, nz));
    const at = (along: number, across: number, y: number) => point(b.x + nx * along + nz * across, y, b.z + nz * along - nx * across);
    const n = Math.ceil(b.half * 2 / 0.55), step = b.half * 2 / n;
    for (let i = 0; i < n; i++) {
      const d = -b.half + (i + 0.5) * step;
      model.box(point(b.width, 0.18, step - 0.025), at(d, 0, bridgeDeck(b, d) - 0.09), i % 3 ? WOOD : '#9a6b43', q);
    }
    for (const side of [-1, 1]) {
      for (let i = 0; i <= 6; i++) {
        const d = -b.half + i * b.half / 3, y = bridgeDeck(b, d), s = side * (b.width / 2 - 0.08);
        model.pole(at(d, s, y - 0.22), at(d, s, y + 0.95), 0.085, 0.075, DARK_WOOD, 6);
        if (i < 6) {
          const next = d + b.half / 3;
          model.pole(at(d, s, y + 0.85), at(next, s, bridgeDeck(b, next) + 0.85), 0.075, 0.075, WOOD, 6);
        }
      }
    }
  }
  root.add(model.finish());
  return {
    root,
    update(time: number, horizon?: THREE.Color) {
      water.uniforms.uTime.value = time;
      if (horizon) water.uniforms.uHorizon.value.copy(horizon);
    },
    dispose() {
      root.removeFromParent();
      for (const g of owned) g.dispose();
      water.dispose();
      roadMat.dispose();
    },
  };
}

export const LAYOUT_OUTLETS = [
  { x: 85, z: 200, width: 3.1, level: 1.8 },
  { x: 13, z: 0, width: 3.1, level: -1.5 },
  { x: 187, z: 0, width: 2.2, level: -1.4 },
] as const;
export const HUB = ANCHORS.sacredTree;
