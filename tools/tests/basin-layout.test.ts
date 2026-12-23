import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBasinLayout } from '../../src/scene/createBasinLayout';
import { buildHealingBasinScene } from '../../src/scene/buildHealingBasinScene';
import { ANCHORS } from '../../src/scene/landmarks/anchors';
import { canWalkGame, gameWalkHeight } from '../../src/scene/gameCoordinates';
import {
  BASIN_BRIDGES, DOCK, LAYOUT_ROUTES, POOLS, basinTerrainHeight, canWalkLayout, dockHeight,
  layoutWalkHeight, nearLayoutPath, riverSample,
} from '../../src/scene/terrain/riverAndPaths';
import { createCameraInspectionPresets } from '../../src/scene/setupThirdPersonCamera';

test('six crossings and the dock use the same walking surface as their geometry', () => {
  assert.equal(BASIN_BRIDGES.length, 6);
  for (const b of BASIN_BRIDGES) {
    assert.ok(nearLayoutPath(b.x,b.z));
    assert.ok(canWalkLayout(b.x,b.z));
    assert.ok(layoutWalkHeight(b.x,b.z) > b.level);
    assert.equal(canWalkLayout(b.x+b.normal.y*1.8,b.z-b.normal.x*1.8),false);
  }
  assert.ok(canWalkLayout(DOCK.x,DOCK.z));
  assert.equal(layoutWalkHeight(DOCK.x,DOCK.z),dockHeight());
  for (const p of POOLS) {
    assert.ok(basinTerrainHeight(p.x,p.z)<p.level);
    assert.equal(canWalkLayout(p.x,p.z),false);
  }
});

test('logical north maps to negative game Z and all anchor positions are in bounds', () => {
  for (const a of Object.values(ANCHORS)) {
    assert.ok(a.x >= 0 && a.x <= 200 && a.z >= 0 && a.z <= 200);
    assert.equal(canWalkGame(a.x-100,100-a.z),canWalkLayout(a.x,a.z));
    assert.equal(gameWalkHeight(a.x-100,100-a.z),layoutWalkHeight(a.x,a.z));
  }
  const corner = createCameraInspectionPresets()[0];
  assert.deepEqual(corner.mapPosition.toArray(),[4,4]);
  assert.equal(corner.player.z,196);
});

test('road centerlines cross water only at walkable bridges or the dock', () => {
  for (const route of LAYOUT_ROUTES) {
    const curve = new THREE.CatmullRomCurve3(route.map(([x,z])=>new THREE.Vector3(x,0,z)));
    for (const p of curve.getPoints(Math.ceil(curve.getLength()*4))) {
      const river = riverSample(p.x,p.z);
      const inWater = (river && river.distance < river.width+0.3)
        || POOLS.some(pool=>Math.hypot((p.x-pool.x)/pool.rx,(p.z-pool.z)/pool.rz)<1.02);
      if (inWater) assert.ok(canWalkLayout(p.x,p.z), 'Road crosses unbridged water');
    }
  }
});

test('anchor overrides remain caller-owned and the layout has finite geometry', () => {
  const custom = new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial());
  let disposed = false;
  custom.geometry.addEventListener('dispose',()=>{ disposed=true; });
  const layout = createBasinLayout({ anchors: { sacredTree:()=>custom } });
  assert.ok(layout.root.children.includes(custom));
  layout.root.traverse(object=>{
    if (object instanceof THREE.Mesh) {
      const p=object.geometry.getAttribute('position');
      assert.ok(Array.from(p.array).every(Number.isFinite));
    }
  });
  layout.dispose();
  assert.equal(disposed,false);
  custom.geometry.dispose();
  custom.material.dispose();
});

test('scene places logical north at the top of the rendered map', () => {
  const scene=new THREE.Scene(), custom=new THREE.Group();
  custom.position.set(100,0,200);
  const basin=buildHealingBasinScene(scene,{ originOffset:[-100,0,-100],
    anchors:{ sacredTree:()=>custom }, outerBamboo:false });
  scene.updateMatrixWorld(true);
  assert.ok(custom.getWorldPosition(new THREE.Vector3()).distanceTo(new THREE.Vector3(0,0,-100))<0.001);
  basin.dispose();
});
