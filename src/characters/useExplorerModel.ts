import { useEffect, useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';

/** Lantern center in explorer.glb's original, Y-up coordinates. */
export const EXPLORER_LANTERN = new THREE.Vector3(0.300, 0.618, 0.274);

/** Clone materials so the shared GLB remains unchanged. Only the lantern region emits light. */
export function createExplorerModel(scene: THREE.Object3D) {
  const clone = scene.clone(true);
  clone.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(clone);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  clone.position.set(-center.x, -bounds.min.y, -center.z);

  const glow = { value: 0 };
  const materials = new Map<THREE.Material, THREE.Material>();
  function copyMaterial(source: THREE.Material) {
    if (!(source instanceof THREE.MeshStandardMaterial)) return source;
    const existing = materials.get(source);
    if (existing) return existing;
    const material = source.clone();
    material.onBeforeCompile = (shader, renderer) => {
      source.onBeforeCompile(shader, renderer);
      shader.uniforms.uExplorerLanternGlow = glow;
      shader.uniforms.uExplorerLanternCenter = { value: EXPLORER_LANTERN };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vExplorerPosition;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvExplorerPosition = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uExplorerLanternGlow;\nuniform vec3 uExplorerLanternCenter;\nvarying vec3 vExplorerPosition;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          vec3 lanternOffset = ( vExplorerPosition - uExplorerLanternCenter ) / vec3( 0.040, 0.047, 0.040 );
          float lanternMask = 1.0 - smoothstep( 0.65, 1.0, length( lanternOffset ) );
          totalEmissiveRadiance += vec3( 1.0, 0.46, 0.12 ) * lanternMask * uExplorerLanternGlow;`);
    };
    materials.set(source, material);
    return material;
  }
  clone.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    object.castShadow = true;
    object.receiveShadow = true;
    object.material = Array.isArray(object.material) ? object.material.map(copyMaterial) : copyMaterial(object.material);
  });
  return {
    clone, glow, scale: 3.05 / Math.max(size.y, 0.001),
    lanternPosition: EXPLORER_LANTERN.clone().add(clone.position),
    setLanternGlow(value: number) { glow.value = value; },
    dispose() { for (const material of materials.values()) material.dispose(); },
  };
}

export type ExplorerModel = ReturnType<typeof createExplorerModel>;

export function useExplorerModel() {
  const { scene } = useGLTF('/models/characters/explorer.glb');
  const model = useMemo(() => createExplorerModel(scene), [scene]);
  useEffect(() => () => model.dispose(), [model]);
  return model;
}
