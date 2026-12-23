import * as THREE from 'three';
import { ANCHORS } from './anchors';
import { SHRINE, BUILDING_SCALE } from './dimensions';
import { point, type ProxyKit } from './proxyKit';
import { nearLayoutPath, riverSample } from '../terrain/riverAndPaths';
import { loadBambooModels, type BambooModels } from './bambooModels';

/** The Blender variants are 6.65, 8.35 and 9.55 m tall before this scale. */
export const BAMBOO_SCALE = 1.55;
const HIGH_DETAIL_DISTANCE = 42;
const CLUSTERS: readonly [number, number, number, number][] = [
  [17, 146, 14, 82], [49, 183, 14, 92], [57, 124, 10, 57], [110, 178, 10, 48],
  [190, 132, 7, 34], [12, 99, 8, 39], [63, 60, 8, 40], [192, 79, 6, 30],
];

/** Lightweight, fully 3D distance and loading fallback for each original bamboo type. */
function makeDistanceVariant(kit: ProxyKit, variant: number) {
  const model = kit.model();
  const height = [6.65, 8.35, 9.55][variant];
  const radius = [0.08, 0.11, 0.145][variant];
  const stemColor = ['#71904d', '#63823e', '#557839'][variant];
  const center = (t: number) => point(t * t * 0.22, t * height, -t * t * 0.09);
  for (let i = 0; i < 8; i++) {
    const a = i / 8, b = (i + 1) / 8;
    const start = center(a), end = center(b);
    if (!i) start.y -= 0.2;
    model.pole(start, end, radius * (1 - a * 0.3), radius * (1 - b * 0.3), stemColor, 7);
    if (i) {
      const ring = center(a), r = radius * (1 - a * 0.3) * 1.23;
      model.pole(ring.clone().add(point(0, -0.035, 0)), ring.clone().add(point(0, 0.035, 0)), r, r, '#a3a665', 7);
    }
  }
  for (let j = 0; j < 7; j++) {
    const t = 0.49 + j * 0.072, angle = j * 2.4 + variant * 0.7;
    const start = center(t), end = start.clone().add(point(Math.cos(angle) * 0.85, 0.53, Math.sin(angle) * 0.85));
    model.pole(start, end, 0.025, 0.009, '#798a46', 5);
    for (let k = -1; k <= 1; k++) {
      const a = angle + k * 0.7, dx = Math.cos(a), dz = Math.sin(a);
      const mid = end.clone().add(point(dx * 0.25, 0.06, dz * 0.25));
      const left = mid.clone().add(point(-dz * 0.07, 0, dx * 0.07));
      const right = mid.clone().add(point(dz * 0.07, 0, -dx * 0.07));
      const ridge = mid.clone().add(point(0, 0.035, 0));
      const tip = end.clone().add(point(dx * 0.55, -0.06, dz * 0.55));
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(
        [end, left, ridge, end, ridge, right, left, tip, ridge, ridge, tip, right].flatMap(p => p.toArray()), 3,
      ));
      geometry.computeVertexNormals();
      model.add(geometry, (j + k) % 2 ? '#719647' : '#89a557');
    }
  }
  return model.finish();
}

export function createBambooGrove(kit: ProxyKit, height: (x: number, z: number) => number, seed: number) {
  const root = new THREE.Group();
  root.name = 'Three bamboo thicknesses';
  let state = (seed ^ 0x62ac18) >>> 0;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const lowModels = [0, 1, 2].map(v => makeDistanceVariant(kit, v));
  const dummy = new THREE.Object3D();
  const clusters = CLUSTERS.map(([cx, cz, radius, count]) => {
    const group = new THREE.Group(), low = new THREE.Group(), high = new THREE.Group();
    const matrices: THREE.Matrix4[][] = [[], [], []];
    const occupied: THREE.Vector2[] = [];
    for (let attempt = 0; attempt < count * 6 && occupied.length < count; attempt++) {
      const a = random() * Math.PI * 2, r = Math.sqrt(random()) * radius;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      const river = riverSample(x, z);
      if (x < 4 || x > 196 || z < 4 || z > 196 || nearLayoutPath(x, z, 3.3)
        || (river && river.distance < river.width + 2.5)
        || Math.hypot(x - SHRINE.x, z - SHRINE.z) < 5 * BUILDING_SCALE
        || Object.entries(ANCHORS).some(([id, p]) => id !== 'bambooTrail' && Math.hypot(x - p.x, z - p.z) < p.radius)
        || occupied.some(p => Math.hypot(x - p.x, z - p.y) < 1.4)) continue;
      occupied.push(new THREE.Vector2(x, z));
      const choice = random(), variant = choice < 0.30 ? 0 : choice < 0.75 ? 1 : 2;
      const scale = BAMBOO_SCALE * (0.86 + random() * 0.28);
      dummy.position.set(x, height(x, z) - 0.08, z);
      dummy.rotation.set((random() - 0.5) * 0.055, random() * Math.PI * 2, (random() - 0.5) * 0.055);
      dummy.scale.set(scale * (0.92 + random() * 0.16), scale, scale * (0.92 + random() * 0.16));
      dummy.updateMatrix();
      matrices[variant].push(dummy.matrix.clone());
    }
    matrices.forEach((transforms, v) => {
      const source = lowModels[v];
      if (!(source instanceof THREE.Mesh) || !transforms.length) return;
      const mesh = kit.trackInstance(new THREE.InstancedMesh(source.geometry, source.material, transforms.length));
      transforms.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      low.add(mesh);
    });
    high.visible = false;
    group.add(low, high);
    root.add(group);
    return { center: point(cx, height(cx, cz), cz), radius, matrices, low, high };
  });

  let models: BambooModels | undefined, disposed = false;
  const highInstances: THREE.InstancedMesh[] = [];
  // The CPU-only scene builder also works in tests and server-side tools.
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    void loadBambooModels().then(loaded => {
      if (disposed) { loaded.dispose(); return; }
      models = loaded;
      for (const cluster of clusters) for (let v = 0; v < loaded.variants.length; v++) {
        const transforms = cluster.matrices[v];
        if (!transforms.length) continue;
        for (const part of loaded.variants[v]) {
          const mesh = new THREE.InstancedMesh(part.geometry, part.material, transforms.length);
          transforms.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
          mesh.instanceMatrix.needsUpdate = true;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.computeBoundingSphere();
          highInstances.push(mesh);
          cluster.high.add(mesh);
        }
      }
    }).catch(error => { if (!disposed) console.warn('Bamboo model unavailable; using 3D fallback.', error); });
  }
  const cameraPosition = new THREE.Vector3();
  return {
    root,
    update(camera?: THREE.Camera) {
      if (!camera || !models || disposed) return;
      camera.getWorldPosition(cameraPosition);
      root.worldToLocal(cameraPosition);
      for (const cluster of clusters) {
        const near = cameraPosition.distanceToSquared(cluster.center) < (HIGH_DETAIL_DISTANCE + cluster.radius) ** 2;
        cluster.high.visible = near;
        cluster.low.visible = !near;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const mesh of highInstances) mesh.dispose();
      models?.dispose();
      root.removeFromParent();
      root.clear();
    },
  };
}
