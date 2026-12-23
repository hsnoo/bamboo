import * as THREE from 'three';
import type { AnchorContext } from './anchors';
import { addPavilion, point, STONE } from './proxyKit';
import { nearLayoutPath, riverSample } from '../terrain/riverAndPaths';
import { MEADOW_PAVILION } from './dimensions';

/** Southeast pavilion, cairns and instanced yellow flower patches. */
export function buildMeadowGazebo({ kit, height, random }: AnchorContext) {
  const root = new THREE.Group(), m = kit.model();
  const pavilion = MEADOW_PAVILION;
  addPavilion(m, point(pavilion.x, height(pavilion.x, pavilion.z), pavilion.z), pavilion.size);
  for (const [x,z] of [[164,35],[184,25],[168,23]] as const) {
    const y=height(x,z);
    for (let j=0;j<4;j++) m.rock(point(x,y+0.19+j*0.29,z),point(0.72-j*0.13,0.25,0.64-j*0.11),STONE);
  }
  for (let i=0;i<22;i++) {
    const x=153+i*1.35,z=24+Math.sin(i*0.38)*1.25;
    m.rock(point(x,height(x,z)+0.06,z),point(0.57,0.16,0.46),i%2 ? STONE : '#a6a087');
  }
  root.add(m.finish());
  const flower = kit.model();
  flower.pole(point(0,0,0),point(0,0.34,0),0.018,0.012,'#778e45',4);
  flower.rock(point(0,0.36,0),point(0.105,0.065,0.105),'#e8b946');
  const flowerMesh = flower.finish();
  if (flowerMesh instanceof THREE.Mesh) {
    const transforms: THREE.Matrix4[] = [], dummy = new THREE.Object3D();
    for (let i=0;i<1250;i++) {
      const x=109+random()*87,z=5+random()*86, river=riverSample(x,z);
      const patch=Math.sin(x*0.23+z*0.08)*Math.cos(z*0.27);
      if (patch<0.12 || nearLayoutPath(x,z,1.7) || (river && river.distance<river.width+2) || Math.hypot(x-pavilion.x,z-pavilion.z)<pavilion.size*0.7) continue;
      dummy.position.set(x,height(x,z),z); dummy.rotation.y=random()*Math.PI*2; dummy.scale.setScalar(0.7+random()*0.7);
      dummy.updateMatrix(); transforms.push(dummy.matrix.clone());
    }
    const inst = kit.trackInstance(new THREE.InstancedMesh(flowerMesh.geometry,flowerMesh.material,transforms.length));
    transforms.forEach((matrix,i)=>inst.setMatrixAt(i,matrix));
    inst.instanceMatrix.needsUpdate=true; inst.computeBoundingSphere(); root.add(inst);
  }
  return root;
}
