import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createStableSunShadows, fadeSunShadowsAtEdge, snapShadowFocus, sunShadowSamples, SUN_SHADOW_STEPS } from '../../src/scene/stableSunShadows';

test('shadow projection stays on the same light-space texel grid', () => {
  const direction = new THREE.Vector3(0.6, 0.7, -0.3).normalize();
  const right = new THREE.Vector3(), up = new THREE.Vector3(), snapped = new THREE.Vector3();
  const texel = 0.0625;
  snapShadowFocus(new THREE.Vector3(), direction, texel, snapped, right, up);
  const moved = right.clone().multiplyScalar(texel * 0.2).addScaledVector(up, texel * 0.2);
  snapShadowFocus(moved, direction, texel, snapped, right, up);
  assert.ok(snapped.length() < 1e-10);
  moved.addScaledVector(right, texel);
  snapShadowFocus(moved, direction, texel, snapped, right, up);
  assert.ok(Math.abs(snapped.dot(right) - texel) < 1e-10);
});

test('adjacent sun shadows crossfade without a direction jump at sample boundaries', () => {
  const rig = createStableSunShadows(new THREE.Vector3(100, 0, 100));
  const color = new THREE.Color('white');
  rig.setCycle(10.999 / SUN_SHADOW_STEPS, color, 2);
  const dominant = rig.suns[1].position.clone().sub(rig.suns[1].target.position).normalize();
  assert.ok(Math.abs(rig.suns[0].intensity + rig.suns[1].intensity - 2) < 1e-10);
  rig.setCycle(11.001 / SUN_SHADOW_STEPS, color, 2);
  const nextDominant = rig.suns[1].position.clone().sub(rig.suns[1].target.position).normalize();
  assert.ok(dominant.distanceTo(nextDominant) < 1e-10);
  assert.equal(sunShadowSamples(1).current, 0);
  rig.dispose();
});

test('terrain materials fade directional shadows near the projection edge', () => {
  const material = fadeSunShadowsAtEdge(new THREE.MeshStandardMaterial());
  const shader = { fragmentShader: THREE.ShaderLib.standard.fragmentShader } as Parameters<typeof material.onBeforeCompile>[0];
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  assert.ok(shader.fragmentShader.includes('basinShadowEdgeFade( vDirectionalShadowCoord[ i ] )'));
  assert.ok(shader.fragmentShader.includes('smoothstep( 0.0, 0.15'));
  assert.equal(shader.fragmentShader.includes('#include <lights_fragment_begin>'), false);
  material.dispose();
});
