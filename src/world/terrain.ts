import { PLAYER_WORLD_LIMIT } from '../shared/worldConstants';

const smoothstep = (a: number, b: number, value: number) => {
  const t = Math.max(0, Math.min(1, (value - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function pathCenter(z: number) {
  return Math.sin(z * 0.052) * 7 + Math.sin(z * 0.115) * 2;
}

function baseHeight(x: number, z: number) {
  let height = 0.58 * Math.sin(x * 0.043) * Math.cos(z * 0.037)
    + 0.34 * Math.sin((x + z) * 0.073)
    + 0.16 * Math.cos(x * 0.12 + z * 0.08);
  const mounds: [number, number, number, number, number][] = [
    [-58, 42, 0.62, 25, 22], [58, -38, 0.74, 27, 23],
    [-30, -72, 0.48, 24, 18], [66, 68, 0.56, 22, 25],
  ];
  for (const [cx, cz, peak, sx, sz] of mounds) {
    height += peak * Math.exp(-0.5 * (((x - cx) / sx) ** 2 + ((z - cz) / sz) ** 2));
  }
  return height;
}

export const WATER_LEVEL = -1.35;
export const POND = { x: 26, z: 1, rx: 8.6, rz: 6.1 };
export const SHELTERS = [{ x: 11, z: -2, rotation: 0 }, { x: -35, z: 27, rotation: Math.PI }];
export const TREES = [
  [-14, -5, 1.0, 0], [17, 9, 0.95, 1], [36, 4, 1.12, 0],
  [-23, -27, 1.15, 1], [4, -33, 1.05, 0], [28, -24, 0.92, 1],
  [-43, 15, 1.08, 0], [-25, 34, 1.15, 1], [49, -4, 1.1, 0],
  [52, -28, 1.08, 1], [-54, -24, 1.2, 0], [15, 46, 1.12, 1],
  [-11, 58, 1.0, 0], [65, 30, 1.2, 1], [-65, 55, 1.1, 0],
  [44, 58, 1.05, 0], [-55, -58, 1.12, 1], [12, -62, 1.18, 0],
] as const;

export function riverCenter(x: number) {
  return -15 + 2.3 * Math.sin(x * 0.055) + Math.sin(x * 0.14);
}

export function riverWidth(x: number) {
  return 2.9 + 0.45 * Math.sin(x * 0.087 + 0.7) + 0.2 * Math.cos(x * 0.19);
}

export function waterDistance(x: number, z: number) {
  const river = Math.abs(z - riverCenter(x)) - riverWidth(x);
  const px = (x - POND.x) / POND.rx;
  const pz = (z - POND.z) / POND.rz;
  const angle = Math.atan2(pz, px);
  const radius = 1 + 0.05 * Math.sin(3 * angle) + 0.035 * Math.sin(5 * angle + 0.7);
  const pond = (Math.hypot(px, pz) - radius) * POND.rz;
  return Math.min(river, pond);
}

export function terrainHeight(x: number, z: number) {
  const base = baseHeight(x, z);
  const distance = waterDistance(x, z);
  if (distance >= 2.2) return base;
  const bottom = WATER_LEVEL - 0.82 + 0.06 * Math.sin(x * 0.7 + z * 0.4);
  return bottom + (base - bottom) * smoothstep(-1.3, 2.2, distance);
}

export type Bridge = { x: number; z: number; halfLength: number; width: number; kind: 'stone' | 'wood' };
export const BRIDGES: Bridge[] = [-5.6, 43].map((x, index) => ({
  x, z: riverCenter(x), halfLength: riverWidth(x) + (index === 0 ? 2.5 : 2.2),
  width: index === 0 ? 3.4 : 2.5, kind: index === 0 ? 'stone' : 'wood',
}));

export function bridgeHeight(bridge: Bridge, z: number) {
  const t = Math.max(0, Math.min(1, (z - bridge.z + bridge.halfLength) / (2 * bridge.halfLength)));
  const a = baseHeight(bridge.x, bridge.z - bridge.halfLength) + 0.12;
  const b = baseHeight(bridge.x, bridge.z + bridge.halfLength) + 0.12;
  return a + (b - a) * t + Math.sin(Math.PI * t) * (bridge.kind === 'stone' ? 0.65 : 0.35);
}

export function shelterHeight(shelter: typeof SHELTERS[number]) {
  return baseHeight(shelter.x, shelter.z) + 0.34;
}

function inBridge(bridge: Bridge, x: number, z: number, margin = 0) {
  return Math.abs(x - bridge.x) <= bridge.width / 2 + margin && Math.abs(z - bridge.z) <= bridge.halfLength + margin;
}

export function walkHeight(x: number, z: number) {
  for (const bridge of BRIDGES) if (inBridge(bridge, x, z)) return bridgeHeight(bridge, z);
  for (const shelter of SHELTERS) {
    const dx = Math.abs(x - shelter.x), dz = Math.abs(z - shelter.z);
    if (dx <= 2.5 && dz <= 2.25) return Math.max(terrainHeight(x, z), shelterHeight(shelter));
    if (dx <= 1.1 && dz < 2.95) {
      const step = dz <= 2.6 ? 0.21 : 0.10;
      return Math.max(terrainHeight(x, z), shelterHeight(shelter) - 0.34 + step);
    }
  }
  return terrainHeight(x, z);
}

export function canWalk(x: number, z: number) {
  if (Math.abs(x) > PLAYER_WORLD_LIMIT || Math.abs(z) > PLAYER_WORLD_LIMIT) return false;
  const bridge = BRIDGES.find(item => inBridge(item, x, z, 0.12));
  if (waterDistance(x, z) < 0.5 && !bridge) return false;
  if (bridge && Math.abs(x - bridge.x) > bridge.width / 2 - 0.16
      && Math.abs(z - bridge.z) < bridge.halfLength - 0.5) return false;
  for (const shelter of SHELTERS) {
    if (Math.abs(Math.abs(x - shelter.x) - 1.82) < 0.29
        && Math.abs(Math.abs(z - shelter.z) - 1.57) < 0.29) return false;
    if (Math.abs(Math.abs(x - shelter.x) - 1.82) < 0.38
        && Math.abs(z - shelter.z) < 1.3) return false;
  }
  return !TREES.some(([tx, tz, scale]) => Math.hypot(x - tx, z - tz) < 0.58 * scale);
}

export const SPUR_PATHS: [number, number][][] = [
  [[pathCenter(-2), -2], [3, -1.5], [7, -2], [11, -2]],
  [[11, -2], [15, -4.5], [20, -7], [28, -8], [35, -8], [40, -7], [43, -9.1]],
  [[43, -18.3], [39, -21], [32, -22], [23, -24], [10, -26], [pathCenter(-29), -29]],
  [[pathCenter(28), 28], [-10, 29], [-23, 27], [-35, 27]],
];

export function nearSpur(x: number, z: number, distance: number) {
  return SPUR_PATHS.some(path => path.slice(1).some(([bx, bz], i) => {
    const [ax, az] = path[i];
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
    return Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az)) < distance;
  }));
}

export function nearLandmark(x: number, z: number, padding = 0) {
  return waterDistance(x, z) < 1.7 + padding
    || BRIDGES.some(bridge => inBridge(bridge, x, z, 1 + padding))
    || SHELTERS.some(s => Math.hypot(x - s.x, z - s.z) < 4.1 + padding)
    || nearSpur(x, z, 1.5 + padding);
}
