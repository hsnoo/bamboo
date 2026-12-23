import * as THREE from 'three';

/** Camera limits and inspection views. Tune overscan and clearance in CameraBoundaryOptions. */
export const BASIN_CAMERA_FAR = 1800;
export const BASIN_SIZE = 200;

export type CameraBoundaryOptions = {
  playerMargin?: number;
  cameraOverscan?: number;
  groundClearance?: number;
  /** Canonical coordinates. May be sampled outside the playable square for camera overscan. */
  sampleCameraFloor?: (x: number, z: number) => number;
};

export type CameraInspectionPreset = {
  name: string;
  /** Logical layout coordinates, with +Z pointing north. */
  mapPosition: THREE.Vector2;
  player: THREE.Vector3;
  position: THREE.Vector3;
  target: THREE.Vector3;
};

/** Camera positions may extend beyond the playable square to keep corner orbits smooth. */
export function clampBasinPlayer(position: THREE.Vector3, margin = 4) {
  const inset = THREE.MathUtils.clamp(margin, 0, BASIN_SIZE / 2);
  position.x = THREE.MathUtils.clamp(position.x, inset, BASIN_SIZE - inset);
  position.z = THREE.MathUtils.clamp(position.z, inset, BASIN_SIZE - inset);
  return position;
}

export function clampBasinCamera(position: THREE.Vector3, options: CameraBoundaryOptions = {}) {
  const overscan = Math.max(0, options.cameraOverscan ?? 32);
  position.x = THREE.MathUtils.clamp(position.x, -overscan, BASIN_SIZE + overscan);
  position.z = THREE.MathUtils.clamp(position.z, -overscan, BASIN_SIZE + overscan);
  const floor = options.sampleCameraFloor?.(position.x, position.z) ?? 0;
  position.y = Math.max(position.y, floor + (options.groundClearance ?? 0.4));
  return position;
}

/** Eight orbit views at each corner, plus the center, for checking the horizon. */
export function createCameraInspectionPresets(options: CameraBoundaryOptions = {}) {
  const margin = THREE.MathUtils.clamp(options.playerMargin ?? 4, 0, 100);
  const anchors: [string, number, number][] = [
    ['0,0', margin, margin], ['0,200', margin, 200 - margin],
    ['200,0', 200 - margin, margin], ['200,200', 200 - margin, 200 - margin],
    ['center', 100, 100],
  ];
  const presets: CameraInspectionPreset[] = [];
  for (const [name, mapX, mapZ] of anchors) {
    const x = mapX, z = BASIN_SIZE - mapZ;
    const floor = options.sampleCameraFloor?.(x, z) ?? 0;
    const player = new THREE.Vector3(x, floor, z);
    const target = player.clone().add(new THREE.Vector3(0, 1.55, 0));
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      const position = target.clone().add(new THREE.Vector3(Math.sin(angle) * 15, 4.2, Math.cos(angle) * 15));
      clampBasinCamera(position, options);
      presets.push({ name: name + ' / ' + i * 45 + '°', mapPosition: new THREE.Vector2(mapX,mapZ),
        player: player.clone(), position, target: target.clone() });
    }
  }
  return presets;
}

export function setupThirdPersonCamera(camera: THREE.PerspectiveCamera, options: CameraBoundaryOptions = {}) {
  const previousFar = camera.far;
  const far = Math.max(previousFar, BASIN_CAMERA_FAR);
  camera.far = far;
  camera.updateProjectionMatrix();
  return {
    clampPlayer: (position: THREE.Vector3) => clampBasinPlayer(position, options.playerMargin),
    clampCamera: (position: THREE.Vector3) => clampBasinCamera(position, options),
    inspectionPresets: () => createCameraInspectionPresets(options),
    applyPreset(preset: CameraInspectionPreset) {
      camera.position.copy(preset.position);
      camera.lookAt(preset.target);
    },
    dispose() {
      if (camera.far === far) {
        camera.far = previousFar;
        camera.updateProjectionMatrix();
      }
    },
  };
}
