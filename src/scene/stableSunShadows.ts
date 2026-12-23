import * as THREE from 'three';
import { wrapPhase } from '../shared/worldClock';

/** Two adjacent sun samples blend continuously. One sample spans a tenth of a degree. */
export const SUN_SHADOW_STEPS = 3600;
const SHADOW_EXTENT = 32;
const fadedMaterials = new WeakSet<THREE.Material>();

/** Fade the local shadow map at its edges so the camera-following area has no hard border. */
export function fadeSunShadowsAtEdge<T extends THREE.MeshStandardMaterial>(material: T): T {
  if (fadedMaterials.has(material)) return material;
  fadedMaterials.add(material);
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    if (!shader.fragmentShader.includes('#include <lights_fragment_begin>')) return;
    const lights = THREE.ShaderChunk.lights_fragment_begin.replace(
      'directionalLightShadow.shadowIntensity',
      'directionalLightShadow.shadowIntensity * basinShadowEdgeFade( vDirectionalShadowCoord[ i ] )',
    );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        float basinShadowEdgeFade( vec4 coord ) {
          vec2 uv = coord.xy / coord.w;
          vec2 edge = min( uv, 1.0 - uv );
          return smoothstep( 0.0, 0.15, min( edge.x, edge.y ) );
        }`)
      .replace('#include <lights_fragment_begin>', lights);
  };
  return material;
}

export function sunDirectionAtPhase(phase: number, out: THREE.Vector3) {
  const angle = wrapPhase(phase) * Math.PI * 2;
  return out.set(Math.cos(angle), Math.sin(angle) * 0.9, -Math.sin(angle) * 0.45).normalize();
}

/** Alternating slots retain the dominant shadow map as the next sample takes over. */
export function sunShadowSamples(phase: number) {
  const position = wrapPhase(phase) * SUN_SHADOW_STEPS;
  const index = Math.floor(position);
  const blend = position - index;
  return {
    current: index / SUN_SHADOW_STEPS,
    next: ((index + 1) % SUN_SHADOW_STEPS) / SUN_SHADOW_STEPS,
    currentSlot: index % 2,
    blend,
  };
}

function aboveHorizon(direction: THREE.Vector3, out: THREE.Vector3) {
  out.copy(direction);
  if (out.y < 0.12) {
    out.y = Math.max(0.12, -out.y * 0.72);
    out.normalize();
  }
  return out;
}

/** Align the light-space projection to whole shadow texels as the camera moves. */
export function snapShadowFocus(
  focus: THREE.Vector3, direction: THREE.Vector3, texel: number,
  out: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3,
) {
  right.set(direction.z, 0, -direction.x);
  if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
  else right.normalize();
  up.crossVectors(direction, right).normalize();
  const x = focus.dot(right), y = focus.dot(up);
  return out.copy(focus)
    .addScaledVector(right, Math.round(x / texel) * texel - x)
    .addScaledVector(up, Math.round(y / texel) * texel - y);
}

export function createStableSunShadows(center: THREE.Vector3, mapSize = 1024) {
  const suns = [0, 1].map(index => {
    const light = new THREE.DirectionalLight();
    light.name = index ? 'Basin sun blend' : 'Basin sun';
    light.target.name = light.name + ' target';
    light.castShadow = true;
    light.shadow.mapSize.set(mapSize, mapSize);
    Object.assign(light.shadow.camera, {
      left: -SHADOW_EXTENT, right: SHADOW_EXTENT, top: SHADOW_EXTENT, bottom: -SHADOW_EXTENT, near: 1, far: 600,
    });
    light.shadow.camera.updateProjectionMatrix();
    light.shadow.bias = -0.000035;
    light.shadow.normalBias = 0.015;
    light.shadow.radius = 1.25;
    return light;
  });
  suns[1].visible = false;
  const focus = center.clone(), snapped = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
  const directions = [new THREE.Vector3(), new THREE.Vector3()];
  const sunDirection = new THREE.Vector3();
  const texel = 2 * SHADOW_EXTENT / mapSize;

  function place(index: number) {
    const light = suns[index], direction = directions[index];
    snapShadowFocus(focus, direction, texel, snapped, right, up);
    light.target.position.copy(snapped);
    light.position.copy(snapped).addScaledVector(direction, 240);
  }
  function configure(index: number, direction: THREE.Vector3, color: THREE.Color, intensity: number) {
    aboveHorizon(direction, directions[index]);
    const light = suns[index];
    light.color.copy(color);
    light.intensity = intensity;
    // Long, low-angle shadows are softer and less distracting near sunrise and sunset.
    light.shadow.intensity = 0.2 + 0.75 * THREE.MathUtils.smoothstep(Math.abs(direction.y), 0.08, 0.4);
    place(index);
  }
  return {
    suns,
    setFocus(next: THREE.Vector3) {
      focus.copy(next);
      place(0);
      if (suns[1].visible) place(1);
    },
    setDirection(direction: THREE.Vector3, color: THREE.Color, intensity: number) {
      suns[1].visible = false;
      configure(0, direction, color, intensity);
    },
    setCycle(phase: number, color: THREE.Color, intensity: number) {
      const sample = sunShadowSamples(phase);
      const a = sample.currentSlot, b = 1 - a;
      suns[1].visible = true;
      sunDirectionAtPhase(sample.current, sunDirection);
      configure(a, sunDirection, color, intensity * (1 - sample.blend));
      sunDirectionAtPhase(sample.next, sunDirection);
      configure(b, sunDirection, color, intensity * sample.blend);
    },
    dispose() {
      for (const sun of suns) sun.shadow.dispose();
    },
  };
}
