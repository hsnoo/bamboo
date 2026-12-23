import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildHealingBasinScene } from '../../src/scene/buildHealingBasinScene';
import { createBasinEnvironment } from '../../src/scene/createBasinEnvironment';
import { clampBasinCamera, clampBasinPlayer, createCameraInspectionPresets } from '../../src/scene/setupThirdPersonCamera';

test('the skirt meets the square and a seeded gorge lowers its ridge', () => {
  const environment = createBasinEnvironment({
    seed: 42, outerBamboo: false, waterOutlets: [{ angle: 0, gorgeAngle: 0.22 }],
    sampleHeight: (x, z) => Math.sin(x / 30) + Math.cos(z / 30),
  });
  const edge = Math.sin(200 / 30) + Math.cos(100 / 30);
  assert.ok(Math.abs(environment.sampleHeight(200.0001, 100) - edge) < 0.05);
  assert.ok(environment.sampleHeight(340, 100) < environment.sampleHeight(-140, 100) - 15);
  environment.root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const positions = object.geometry.getAttribute('position');
    assert.ok(Array.from(positions.array).every(Number.isFinite));
  });
  environment.dispose();
  environment.dispose();
});

test('time transitions, sky following and cleanup preserve caller-owned resources', () => {
  const scene = new THREE.Scene();
  const oldBackground = new THREE.Color('#123456');
  const oldFog = new THREE.Fog('#123456', 10, 30);
  scene.background = oldBackground;
  scene.fog = oldFog;
  const parent = new THREE.Group(), feature = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const glow = new THREE.MeshStandardMaterial({ emissive: '#ffd080', emissiveIntensity: 0.8 });
  parent.add(feature);
  let featureDisposed = false;
  feature.geometry.addEventListener('dispose', () => { featureDisposed = true; });
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 240);
  camera.position.set(10, 7, 20);
  const basin = buildHealingBasinScene(scene, {
    camera, originOffset: [-100, 0, -100], outerBamboo: false,
    waterOutlets: [], features: { ancientTree: feature }, glowMaterials: [glow],
  });
  assert.equal(camera.far, 1800);
  assert.ok(scene.fog instanceof THREE.FogExp2);
  const morningDensity = scene.fog.density;
  basin.setTimeOfDay('night', 2);
  basin.update(1, camera);
  assert.ok(scene.fog.density > morningDensity && scene.fog.density < 0.0029);
  basin.update(1, camera);
  assert.equal(scene.fog.density, 0.0029);
  assert.ok(Math.abs(glow.emissiveIntensity - 1.32) < 0.001);
  assert.ok(scene.background instanceof THREE.Color && scene.background.equals(scene.fog.color));
  const sky = scene.getObjectByName('Healing basin sky');
  assert.ok(sky);
  scene.updateMatrixWorld(true);
  assert.ok(sky.getWorldPosition(new THREE.Vector3()).distanceTo(camera.position) < 0.001);
  basin.dispose();
  assert.equal(scene.background, oldBackground);
  assert.equal(scene.fog, oldFog);
  assert.equal(camera.far, 240);
  assert.equal(feature.parent, parent);
  assert.equal(featureDisposed, false);
  assert.equal(glow.emissiveIntensity, 0.8);
  glow.dispose();
  feature.geometry.dispose();
  feature.material.dispose();
});

test('corner orbit presets allow camera overscan and clamp players', () => {
  const player = clampBasinPlayer(new THREE.Vector3(-20, 0, 230));
  assert.deepEqual(player.toArray(), [4, 0, 196]);
  const camera = clampBasinCamera(new THREE.Vector3(-60, -3, 250));
  assert.deepEqual(camera.toArray(), [-32, 0.4, 232]);
  const presets = createCameraInspectionPresets();
  assert.equal(presets.length, 40);
  assert.ok(presets.some(p => p.position.x < 0 || p.position.z < 0));
});
