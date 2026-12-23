import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createExplorerModel, EXPLORER_LANTERN } from '../../src/characters/useExplorerModel';
import { lanternNightFactor } from '../../src/characters/lanternSettings';

test('lantern fades on through dusk and off after sunrise', () => {
  assert.equal(lanternNightFactor(0.25), 0);
  assert.equal(lanternNightFactor(0.75), 1);
  assert.ok(lanternNightFactor(0.5) > 0.5);
  assert.ok(lanternNightFactor(0.46) < lanternNightFactor(0.50));
  assert.ok(lanternNightFactor(0.01) < lanternNightFactor(0.99));
});

test('the lantern stays in model space and uses a private material', () => {
  const source = new THREE.Group();
  const material = new THREE.MeshStandardMaterial();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  source.add(new THREE.Mesh(geometry, material));
  const model = createExplorerModel(source);
  const mesh = model.clone.children[0];
  assert.ok(mesh instanceof THREE.Mesh && mesh.material !== material);
  assert.ok(model.lanternPosition.distanceTo(EXPLORER_LANTERN.clone().add(model.clone.position)) < 1e-9);
  assert.equal(model.glow.value, 0);
  if (mesh instanceof THREE.Mesh && mesh.material instanceof THREE.Material) {
    const shader = { vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} } as Parameters<typeof mesh.material.onBeforeCompile>[0];
    mesh.material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    assert.equal(shader.uniforms.uExplorerLanternGlow, model.glow);
    assert.ok(shader.fragmentShader.includes('lanternMask'));
  }
  model.dispose();
  geometry.dispose();
  material.dispose();
});
