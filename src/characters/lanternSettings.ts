import * as THREE from 'three';

/** The lantern fades in at dusk and out after sunrise. */
export function lanternNightFactor(phase: number) {
  const elevation = Math.sin(phase * Math.PI * 2);
  return 1 - THREE.MathUtils.smoothstep(elevation, -0.12, 0.38);
}
