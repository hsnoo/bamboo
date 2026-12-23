import * as THREE from 'three';
import { fractalNoise2D } from './noise';
import { ANCHORS, type AnchorBuilder, type AnchorId, type AnchorRegistry } from './landmarks/anchors';
import { createProxyKit } from './landmarks/proxyKit';
import { buildSacredTree } from './landmarks/sacredTree';
import { buildBambooTrail } from './landmarks/bambooTrail';
import { createBambooGrove } from './landmarks/bambooGrove';
import { fadeSunShadowsAtEdge } from './stableSunShadows';
import { buildHotSpring } from './landmarks/hotSpring';
import { buildVillageDock } from './landmarks/villageDock';
import { buildMeadowGazebo } from './landmarks/meadowGazebo';
import { basinTerrainHeight, createRiverAndPaths, nearLayoutPath, POOLS, riverSample } from './terrain/riverAndPaths';

/** Builds the playable map. Override individual landmarks through the anchor registry. */
const DEFAULT_BUILDERS: Record<AnchorId, AnchorBuilder> = {
  sacredTree: buildSacredTree, bambooTrail: buildBambooTrail, hotSpring: buildHotSpring,
  villageDock: buildVillageDock, meadowGazebo: buildMeadowGazebo,
};

export function createBasinLayout(options: { seed?: number; anchors?: AnchorRegistry } = {}) {
  const seed = options.seed ?? 1847;
  let state = seed >>> 0;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const root = new THREE.Group(), kit = createProxyKit();
  root.name = 'Playable healing basin layout';
  const terrain = kit.own(new THREE.PlaneGeometry(200, 200, 180, 180));
  terrain.rotateX(-Math.PI / 2);
  terrain.translate(100, 0, 100);
  const positions = terrain.getAttribute('position'), colors: number[] = [];
  const moss = new THREE.Color('#718650'), grassColor = new THREE.Color('#95a361');
  const bank = new THREE.Color('#9a8866'), bed = new THREE.Color('#748674'), color = new THREE.Color();
  for (let i=0;i<positions.count;i++) {
    const x=positions.getX(i), z=positions.getZ(i), r=riverSample(x,z);
    positions.setY(i,basinTerrainHeight(x,z));
    color.copy(moss).lerp(grassColor,fractalNoise2D(x/13,z/13,seed));
    if (r && r.distance < r.width+3.8) {
      const d=r.distance-r.width;
      color.lerp(d < -0.6 ? bed : bank,1-THREE.MathUtils.smoothstep(d,0.4,3.8));
    }
    for (const p of POOLS) {
      const d=Math.hypot((x-p.x)/p.rx,(z-p.z)/p.rz);
      if (d<1.4) color.lerp(bank,1-THREE.MathUtils.smoothstep(d,1,1.4));
    }
    colors.push(color.r,color.g,color.b);
  }
  terrain.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  terrain.computeVertexNormals();
  const landMaterial = fadeSunShadowsAtEdge(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
  const land = new THREE.Mesh(terrain,landMaterial);
  land.receiveShadow=true; root.add(land);
  const network=createRiverAndPaths(kit);
  root.add(network.root);
  const context={ kit, height: basinTerrainHeight, random };
  for (const id of Object.keys(DEFAULT_BUILDERS) as AnchorId[]) {
    const object=(options.anchors?.[id] ?? DEFAULT_BUILDERS[id])(context);
    object.name=object.name || 'Anchor: '+id;
    root.add(object);
  }
  const bamboo = createBambooGrove(kit, basinTerrainHeight, seed);
  root.add(bamboo.root);

  // Small folded grass blades, instanced only on land away from paths and buildings.
  const grass=kit.model();
  for (let i=0;i<5;i++) {
    const a=i*Math.PI*2/5, dx=Math.cos(a),dz=Math.sin(a);
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute([
      -dz*0.045,0,dx*0.045, dz*0.045,0,-dx*0.045, dx*0.18,0.35+random()*0.2,dz*0.18,
    ],3));
    g.computeVertexNormals(); grass.add(g,i%2 ? '#82974e' : '#9aa65d');
  }
  const source=grass.finish(), transforms: THREE.Matrix4[]=[], dummy=new THREE.Object3D();
  for (let i=0;i<6500;i++) {
    const x=2+random()*196,z=2+random()*196,r=riverSample(x,z);
    if ((r && r.distance<r.width+1.2) || nearLayoutPath(x,z,1.5)
      || POOLS.some(p=>Math.hypot((x-p.x)/p.rx,(z-p.z)/p.rz)<1.3)
      || Object.values(ANCHORS).some(a=>Math.hypot(x-a.x,z-a.z)<a.radius*0.62)) continue;
    dummy.position.set(x,basinTerrainHeight(x,z)-0.015,z);
    dummy.rotation.set(0,random()*Math.PI*2,0); dummy.scale.setScalar(0.65+random()*0.75);
    dummy.updateMatrix(); transforms.push(dummy.matrix.clone());
  }
  if (source instanceof THREE.Mesh) {
    const inst=kit.trackInstance(new THREE.InstancedMesh(source.geometry,source.material,transforms.length));
    transforms.forEach((m,i)=>inst.setMatrixAt(i,m));
    inst.instanceMatrix.needsUpdate=true; inst.computeBoundingSphere(); root.add(inst);
  }
  let time=0, disposed=false;
  return {
    root,
    glowMaterial: kit.glow,
    update(delta: number, horizon?: THREE.Color, camera?: THREE.Camera) {
      if (disposed) return;
      time+=Math.max(0,delta);
      network.update(time,horizon);
      bamboo.update(camera);
      const wheel=root.getObjectByName('BasinWaterwheel');
      if (wheel) wheel.rotation.z=-time*0.35;
    },
    dispose() {
      if (disposed) return;
      disposed=true; root.removeFromParent();
      bamboo.dispose(); network.dispose(); landMaterial.dispose(); kit.dispose(); root.clear();
    },
  };
}
