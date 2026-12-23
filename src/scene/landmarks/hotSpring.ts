import * as THREE from 'three';
import type { AnchorContext } from './anchors';
import { addPavilion, point, STONE, WOOD, DARK_WOOD } from './proxyKit';
import { POOLS } from '../terrain/riverAndPaths';
import { SPRING_PAVILION } from './dimensions';

/** Northeast terraces, cliff faces, deck and pavilion. Pool levels live in riverAndPaths. */
export function buildHotSpring({ kit, height, random }: AnchorContext) {
  const root = new THREE.Group(), m = kit.model();
  // Cliff outcrops frame the two drops while leaving their water faces visible.
  for (const [x,z,y,s] of [[182,177,5,2.5],[172,176,4.7,2.2],[181,173,4.5,2.3],
    [172,162,2.4,2.3],[174,160,2.8,2.1],[161,162,2.3,2.1],[155,151,1.4,2.0]] as const) {
    for (let i = 0; i < 3; i++) {
      m.rock(point(x+(random()-0.5)*s,y+(random()-0.5)*0.6,z+(random()-0.5)*s),
        point(s*(0.7+random()*0.4),s*(0.75+random()*0.5),s*(0.7+random()*0.4)),i%2 ? '#737e72' : '#879083');
    }
  }
  for (const p of POOLS) for (let i = 0; i < 15; i++) {
    const a = i * Math.PI * 2 / 15, x = p.x + Math.cos(a)*p.rx*1.06, z = p.z + Math.sin(a)*p.rz*1.06;
    m.rock(point(x,Math.min(height(x,z),p.level+0.5),z),point(0.7+random()*0.6,0.4+random()*0.5,0.7+random()*0.5),i%3 ? STONE : '#778174');
  }
  const deckX = 179, deckZ = 151, y = height(deckX,deckZ);
  for (let i = 0; i < 14; i++) m.box(point(0.56,0.18,7.2),point(deckX-3.7+i*0.57,y+0.22,deckZ),i%3 ? WOOD : '#9b7047');
  for (const z of [deckZ-3.4,deckZ+3.4]) {
    for (let i = 0; i < 5; i++) m.pole(point(deckX-3.5+i*1.75,y,z),point(deckX-3.5+i*1.75,y+1.3,z),0.09,0.07,DARK_WOOD,6);
    m.pole(point(deckX-3.5,y+1.1,z),point(deckX+3.5,y+1.1,z),0.07,0.07,WOOD,6);
  }
  const pavilion = SPRING_PAVILION;
  addPavilion(m, point(pavilion.x, height(pavilion.x, pavilion.z), pavilion.z), pavilion.size);
  // Narrow pale streaks accent the two steep water faces.
  for (const [x,z,top,bottom] of [[178.5,179.5,6.2,4.1],[169.5,164.5,3.9,1.3]] as const) {
    for (let i=0;i<6;i++) {
      const s=(i-2.5)*0.68;
      m.pole(point(x+s*0.7,top+0.04,z-s*0.7),point(x-0.9+s*0.7,bottom+0.07,z-0.9-s*0.7),
        0.035,0.02,'#a8d3c8',5);
    }
  }
  // Pale stones at the bases of the two falls read as foam.
  for (const [x,z,y0] of [[175,175,4.1],[165,159,1.3]] as const) {
    for (let i = 0; i < 9; i++) m.rock(point(x+(random()-0.5)*4,y0+0.06,z+(random()-0.5)*1.5),
      point(0.48,0.09,0.39), '#b6d4c8');
  }
  root.add(m.finish());
  return root;
}
