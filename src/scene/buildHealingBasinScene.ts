import * as THREE from 'three';
import { createAtmosphere } from './createAtmosphere';
import { createBasinEnvironment } from './createBasinEnvironment';
import { createSkyDome } from './createSkyDome';
import { createBasinLayout } from './createBasinLayout';
import { basinTerrainHeight, LAYOUT_OUTLETS } from './terrain/riverAndPaths';
import { setupThirdPersonCamera } from './setupThirdPersonCamera';
import type { HealingBasinOptions, TimeOfDay } from './types';

/** Owns the basin lifecycle and connects its independently replaceable modules. */
/** Attach to an existing scene. All child coordinates are canonical 0–200 meters. */
export function buildHealingBasinScene(scene: THREE.Scene, options: HealingBasinOptions & {
  camera?: THREE.PerspectiveCamera;
} = {}) {
  const root = new THREE.Group();
  root.name = 'Healing basin';
  if (options.originOffset) root.position.set(...options.originOffset);
  scene.add(root);

  const sky = createSkyDome();
  const layout = options.layout === false ? undefined : createBasinLayout({ seed: options.seed, anchors: options.anchors });
  const sampleHeight = options.sampleHeight ?? (layout ? (x: number, z: number) => basinTerrainHeight(x, 200 - z) : undefined);
  const waterOutlets = options.waterOutlets ?? (layout ? LAYOUT_OUTLETS.map(p => ({
    angle: Math.atan2(100 - p.z, p.x - 100), halfWidth: p.width, waterLevel: p.level, gorgeAngle: 0.22,
  })) : undefined);
  const environment = createBasinEnvironment({ ...options, sampleHeight, waterOutlets });
  const horizon = new THREE.Color();
  const atmosphere = createAtmosphere(scene, {
    timeOfDay: options.timeOfDay,
    onChange(state) { sky.setAtmosphere(state); horizon.copy(state.horizon); },
    glowMaterials: [...(options.glowMaterials ?? []), ...(layout ? [layout.glowMaterial] : [])],
  });
  root.add(sky.mesh, environment.root, atmosphere.lights);
  if (layout) {
    // Logical +Z is north. Three.js camera space looks north along -Z.
    const northUp = new THREE.Group();
    northUp.position.z = 200;
    northUp.scale.z = -1;
    northUp.add(layout.root);
    root.add(northUp);
  }

  const cameraController = options.camera ? setupThirdPersonCamera(options.camera, {
    sampleCameraFloor: environment.sampleHeight,
  }) : undefined;
  const cameraPosition = new THREE.Vector3();
  const cameraDirection = new THREE.Vector3();
  const shadowFocus = new THREE.Vector3();
  let disposed = false;
  return {
    root,
    cameraController,
    sampleHeight: environment.sampleHeight,
    setTimeOfDay(time: TimeOfDay, seconds = 0) {
      atmosphere.setTimeOfDay(time, seconds);
    },
    setDayPhase(phase: number) {
      atmosphere.setDayPhase(phase);
    },
    update(deltaSeconds: number, camera = options.camera, focusWorld?: THREE.Vector3) {
      if (disposed) return;
      atmosphere.update(deltaSeconds);
      layout?.update(deltaSeconds, horizon, camera);
      if (camera) {
        camera.getWorldPosition(cameraPosition);
        root.worldToLocal(cameraPosition);
        sky.mesh.position.copy(cameraPosition);
        if (focusWorld) {
          root.worldToLocal(shadowFocus.copy(focusWorld));
        } else {
          camera.getWorldDirection(cameraDirection);
          cameraDirection.y = 0;
          if (cameraDirection.lengthSq() > 1e-6) cameraDirection.normalize();
          shadowFocus.copy(cameraPosition).addScaledVector(cameraDirection, 9);
          shadowFocus.y = environment.sampleHeight(shadowFocus.x, shadowFocus.z) + 1.5;
        }
        atmosphere.setShadowFocus(shadowFocus);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cameraController?.dispose();
      atmosphere.dispose();
      layout?.dispose();
      environment.dispose();
      sky.dispose();
      root.removeFromParent();
      root.clear();
    },
  };
}

export type HealingBasinScene = ReturnType<typeof buildHealingBasinScene>;
