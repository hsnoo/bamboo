import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BRIDGES, POND, SHELTERS, WATER_LEVEL, bridgeHeight, canWalk, riverCenter,
  shelterHeight, terrainHeight, walkHeight,
} from '../../src/world/terrain';
import { makeBroadleafTree, makeBridge, makeReeds, makeShelter, makeShoreRock } from '../../src/world/landmarkGeometry';

test('water is below its surface and blocks walking outside bridges', () => {
  assert.ok(terrainHeight(POND.x, POND.z) < WATER_LEVEL);
  assert.equal(canWalk(POND.x, POND.z), false);
  assert.equal(canWalk(0, riverCenter(0)), false);
  assert.equal(canWalk(2.15, 1.7), true);
});

test('bridges and shelter floors support walking', () => {
  for (const bridge of BRIDGES) {
    assert.equal(canWalk(bridge.x, bridge.z), true);
    assert.ok(bridgeHeight(bridge, bridge.z) > WATER_LEVEL);
    assert.equal(walkHeight(bridge.x, bridge.z), bridgeHeight(bridge, bridge.z));
    assert.equal(canWalk(bridge.x + bridge.width, bridge.z), false);
  }
  for (const shelter of SHELTERS) {
    assert.equal(canWalk(shelter.x, shelter.z), true);
    assert.ok(Math.abs(walkHeight(shelter.x, shelter.z) - shelterHeight(shelter)) < 0.01);
    assert.equal(canWalk(shelter.x + 1.82, shelter.z), false);
  }
});

test('landmark meshes contain finite positions and matching attributes', () => {
  const geometries = [
    makeBroadleafTree(0), makeBroadleafTree(1), makeShelter(),
    ...BRIDGES.map(makeBridge), makeShoreRock(0), makeReeds(),
  ];
  for (const geometry of geometries) {
    const position = geometry.getAttribute('position');
    assert.ok(position.count > 0);
    assert.ok(Array.from(position.array).every(Number.isFinite));
    for (const attribute of ['normal', 'uv', 'color']) {
      assert.equal(geometry.getAttribute(attribute)?.count, position.count);
    }
    geometry.dispose();
  }
});
