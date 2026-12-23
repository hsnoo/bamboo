import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fadeSunShadowsAtEdge } from '../stableSunShadows';

/** Shared low-poly geometry, batching and material helpers for landmark proxies. */
export const point = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = point(0, 1, 0);

/** Scale world-space proxy geometry about its foundation without moving its anchor. */
export function scaleAbout(object: THREE.Object3D, pivot: THREE.Vector3, scale: number) {
  const group = new THREE.Group();
  group.position.copy(pivot).multiplyScalar(1 - scale);
  group.scale.setScalar(scale);
  group.add(object);
  return group;
}

/** Batches coloured proxy pieces and owns only resources created through the kit. */
export function createProxyKit() {
  const geometries = new Set<THREE.BufferGeometry>();
  const instances = new Set<THREE.InstancedMesh>();
  const solid = fadeSunShadowsAtEdge(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide }));
  const glow = fadeSunShadowsAtEdge(new THREE.MeshStandardMaterial({
    vertexColors: true, emissive: '#ffad4e', emissiveIntensity: 1.2, roughness: 0.7,
  }));
  const own = <T extends THREE.BufferGeometry>(g: T) => { geometries.add(g); return g; };
  function batch(parts: THREE.BufferGeometry[], material: THREE.Material = solid) {
    if (!parts.length) return new THREE.Group();
    const geometry = mergeGeometries(parts, false);
    for (const part of parts) part.dispose();
    if (!geometry) throw new Error('Unable to merge proxy geometry');
    const mesh = new THREE.Mesh(own(geometry), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
  function model() {
    const parts: THREE.BufferGeometry[] = [];
    function add(g: THREE.BufferGeometry, color: string, at = point(0, 0, 0), rotation = new THREE.Quaternion(), scale = point(1, 1, 1)) {
      const p = g.index ? g.toNonIndexed() : g;
      p.applyMatrix4(new THREE.Matrix4().compose(at, rotation, scale));
      if (!p.getAttribute('normal')) p.computeVertexNormals();
      for (const key of Object.keys(p.attributes)) if (key !== 'position' && key !== 'normal') p.deleteAttribute(key);
      const c = new THREE.Color(color), n = p.getAttribute('position').count;
      const values = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { values[i * 3] = c.r; values[i * 3 + 1] = c.g; values[i * 3 + 2] = c.b; }
      p.setAttribute('color', new THREE.BufferAttribute(values, 3));
      p.clearGroups();
      parts.push(p);
    }
    const box = (size: THREE.Vector3, at: THREE.Vector3, color: string, rotation = new THREE.Quaternion()) =>
      add(new THREE.BoxGeometry(size.x, size.y, size.z), color, at, rotation);
    const pole = (a: THREE.Vector3, b: THREE.Vector3, bottom: number, top: number, color: string, sides = 7) => {
      const d = b.clone().sub(a), length = d.length();
      if (length < 0.001) return;
      add(new THREE.CylinderGeometry(top, bottom, length, sides), color, a.clone().lerp(b, 0.5),
        new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
    };
    const rock = (at: THREE.Vector3, scale: THREE.Vector3, color: string, detail = 0) =>
      add(new THREE.IcosahedronGeometry(1, detail), color, at, new THREE.Quaternion(), scale);
    const finish = (material: THREE.Material = solid) => batch(parts, material);
    return { add, box, pole, rock, finish };
  }
  return {
    solid, glow, own, model,
    trackInstance(mesh: THREE.InstancedMesh) { instances.add(mesh); return mesh; },
    dispose() {
      for (const instance of instances) instance.dispose();
      for (const g of geometries) g.dispose();
      solid.dispose(); glow.dispose();
    },
  };
}
export type ProxyKit = ReturnType<typeof createProxyKit>;
export type ProxyModel = ReturnType<ProxyKit['model']>;

export const WOOD = '#805333', DARK_WOOD = '#59402e', TILE = '#455d60', STONE = '#918e79';

export function addLantern(model: ProxyModel, glow: ProxyModel, at: THREE.Vector3, size = 1) {
  const p = (x: number, y: number, z: number) => at.clone().add(point(x * size, y * size, z * size));
  model.pole(p(0, 0.42, 0), p(0, 0.8, 0), 0.025 * size, 0.025 * size, DARK_WOOD, 5);
  model.pole(p(0, 0.28, 0), p(0, 0.43, 0), 0.32 * size, 0.09 * size, DARK_WOOD, 8);
  model.pole(p(0, -0.34, 0), p(0, -0.25, 0), 0.24 * size, 0.27 * size, DARK_WOOD, 8);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4, x = Math.cos(a) * 0.22, z = Math.sin(a) * 0.22;
    model.pole(p(x, -0.25, z), p(x, 0.28, z), 0.025 * size, 0.025 * size, WOOD, 5);
  }
  glow.rock(p(0, 0, 0), point(0.17 * size, 0.25 * size, 0.17 * size), '#ffd782', 1);
}

/** Curved eaves and a short ridge give the small roofs a Korean pavilion profile. */
export function addRoof(model: ProxyModel, at: THREE.Vector3, width: number, depth: number, height: number, roofColor = TILE) {
  const vertices: number[] = [], indices: number[] = [];
  const roofPoint = (side: number, u: number, t: number) => {
    const x = width / 2 * (1 - t) + width * 0.18 * t;
    const z = depth / 2 * (1 - t) + 0.015 * t;
    const y = height * Math.pow(t, 1.4) + height * 0.19 * Math.pow(1 - t, 3) * Math.pow(Math.abs(u), 5);
    if (side === 0) return point(u * x, y, z).add(at);
    if (side === 1) return point(x, y, -u * z).add(at);
    if (side === 2) return point(-u * x, y, -z).add(at);
    return point(-x, y, u * z).add(at);
  };
  for (let side = 0; side < 4; side++) {
    const offset = vertices.length / 3;
    for (let j = 0; j <= 3; j++) for (let i = 0; i <= 8; i++) {
      vertices.push(...roofPoint(side, i / 4 - 1, j / 3).toArray());
      if (i < 8 && j < 3) {
        const a = offset + j * 9 + i;
        indices.push(a, a + 1, a + 9, a + 1, a + 10, a + 9);
      }
    }
    const ribs = side % 2 ? 5 : 10;
    for (let i = 0; i <= ribs; i++) for (let j = 0; j < 3; j++) {
      const a = roofPoint(side, i / ribs * 2 - 1, j / 3), b = roofPoint(side, i / ribs * 2 - 1, (j + 1) / 3);
      model.pole(a, b, 0.038, 0.038, roofColor === TILE ? '#617777' : '#b29057', 5);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  model.add(g, roofColor);
  model.pole(at.clone().add(point(-width * 0.22, height + 0.06, 0)),
    at.clone().add(point(width * 0.22, height + 0.06, 0)), 0.11, 0.11, roofColor);
}

export function addPavilion(model: ProxyModel, at: THREE.Vector3, size = 5) {
  const p = (x: number, y: number, z: number) => at.clone().add(point(x, y, z));
  const postScale = size / 5;
  model.box(point(size, 0.42, size * 0.85), p(0, 0.05, 0), STONE);
  model.box(point(size * 0.94, 0.16, size * 0.8), p(0, 0.33, 0), WOOD);
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const px = x * size * 0.34, pz = z * size * 0.27;
    model.pole(p(px, 0.4, pz), p(px, size * 0.62, pz), 0.14 * postScale, 0.12 * postScale, WOOD);
  }
  model.box(point(size * 0.78, 0.23, size * 0.62), p(0, size * 0.60, 0), DARK_WOOD);
  addRoof(model, p(0, size * 0.63, 0), size * 1.18, size * 1.03, size * 0.28);
}
