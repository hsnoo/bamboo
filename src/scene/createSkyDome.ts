import * as THREE from 'three';
import type { AtmosphereState } from './types';

/** Camera-following sky shader. Gradient and sun colors come from the atmosphere presets. */
/** The dome follows the camera. Its gradient is independent of world position. */
export function createSkyDome(radius = 1200) {
  const geometry = new THREE.SphereGeometry(radius, 48, 24);
  const uniforms = {
    uHorizon: { value: new THREE.Color('#b8cbbd') },
    uZenith: { value: new THREE.Color('#769eaa') },
    uGround: { value: new THREE.Color('#819183') },
    uSunDirection: { value: new THREE.Vector3(-0.5, 0.7, 0.3).normalize() },
    uSunColor: { value: new THREE.Color('#ffe1ad') },
    uSunStrength: { value: 0.7 },
  };
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vDirection = world.xyz - cameraPosition;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uHorizon;
      uniform vec3 uZenith;
      uniform vec3 uGround;
      uniform vec3 uSunDirection;
      uniform vec3 uSunColor;
      uniform float uSunStrength;
      varying vec3 vDirection;
      void main() {
        vec3 dir = normalize(vDirection);
        vec3 color = mix(uHorizon, uZenith, smoothstep(0.0, 0.72, dir.y));
        color = mix(color, uGround, 1.0 - smoothstep(-0.34, 0.0, dir.y));
        float alignment = max(dot(dir, normalize(uSunDirection)), 0.0);
        float halo = pow(alignment, 48.0) * 0.13;
        float disc = smoothstep(0.99972, 0.99990, alignment) * 0.65;
        color += uSunColor * (halo + disc) * uSunStrength;
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Healing basin sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return {
    mesh,
    setAtmosphere(state: AtmosphereState) {
      uniforms.uHorizon.value.copy(state.horizon);
      uniforms.uZenith.value.copy(state.zenith);
      uniforms.uGround.value.copy(state.ground);
      uniforms.uSunDirection.value.copy(state.sunDirection);
      uniforms.uSunColor.value.copy(state.sunColor);
      uniforms.uSunStrength.value = state.sunDiscStrength;
    },
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
