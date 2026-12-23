import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fadeSunShadowsAtEdge } from '../stableSunShadows';

/** Restores the three Blender-authored bamboo types, including their embedded PBR maps. */
const VARIANT_NAMES = ['01 | slender young bamboo', '02 | mature bamboo', '03 | tall broad bamboo'];
export type BambooPart = { geometry: THREE.BufferGeometry; material: THREE.Material };
export type BambooModels = { variants: BambooPart[][]; dispose: () => void };

function disposeSource(scene: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  scene.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    geometries.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
  });
  for (const material of materials) {
    for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
    material.dispose();
  }
  for (const texture of textures) texture.dispose();
  for (const geometry of geometries) geometry.dispose();
}

export async function loadBambooModels(url = '/models/environment/bamboo-design.glb'): Promise<BambooModels> {
  const { scene } = await new GLTFLoader().loadAsync(url);
  return extractBambooModels(scene);
}

/** Extracts reusable local-space parts from a loaded Blender scene. Owns the source scene. */
export function extractBambooModels(scene: THREE.Object3D): BambooModels {
  const owned = new Set<THREE.BufferGeometry>();
  scene.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  scene.traverse(object => { if (object instanceof THREE.Mesh) meshes.push(object); });
  try {
    const variants = VARIANT_NAMES.map(name => {
      // GLTFLoader sanitizes Blender spaces into underscores for object names.
      const meshName = (mesh: THREE.Mesh) => mesh.name.replace(/_/g, ' ');
      const matches = meshes.filter(mesh => meshName(mesh).startsWith(name));
      const stem = matches.find(mesh => meshName(mesh).includes('segmented culm') || meshName(mesh).includes('internodes and fiber surface'));
      const leaves = matches.find(mesh => meshName(mesh).includes('pointed leaf sprays') || meshName(mesh).includes('pointed foliage'));
      const branches = matches.find(mesh => meshName(mesh).includes('fine branches') || meshName(mesh).includes('twigs'));
      const collars = matches.filter(mesh => meshName(mesh).includes('raised node collar'));
      if (!stem || !leaves || !branches || !collars.length) throw new Error(`Incomplete bamboo variant: ${name}`);
      const bounds = new THREE.Box3().setFromObject(stem);
      const base = bounds.getCenter(new THREE.Vector3());
      base.y = bounds.min.y;
      const localGeometry = (mesh: THREE.Mesh) => {
        const geometry = mesh.geometry.clone();
        geometry.applyMatrix4(mesh.matrixWorld);
        geometry.translate(-base.x, -base.y, -base.z);
        owned.add(geometry);
        return geometry;
      };
      const materialOf = (mesh: THREE.Mesh) => {
        const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        return material instanceof THREE.MeshStandardMaterial ? fadeSunShadowsAtEdge(material) : material;
      };
      // Branches and node collars share a solid material. Normalize their attributes for batching.
      const twigParts = [branches, ...collars].map(mesh => {
        const source = localGeometry(mesh);
        const geometry = source.index ? source.toNonIndexed() : source;
        owned.add(geometry);
        for (const key of Object.keys(geometry.attributes)) if (key !== 'position' && key !== 'normal') geometry.deleteAttribute(key);
        return geometry;
      });
      const twigs = mergeGeometries(twigParts, false);
      if (!twigs) throw new Error(`Unable to batch bamboo branches: ${name}`);
      owned.add(twigs);
      return [
        { geometry: localGeometry(stem), material: materialOf(stem) },
        { geometry: localGeometry(leaves), material: materialOf(leaves) },
        { geometry: twigs, material: materialOf(branches) },
      ];
    });
    let disposed = false;
    return { variants, dispose() {
      if (disposed) return;
      disposed = true;
      for (const geometry of owned) geometry.dispose();
      disposeSource(scene);
    } };
  } catch (error) {
    for (const geometry of owned) geometry.dispose();
    disposeSource(scene);
    throw error;
  }
}
