import * as THREE from 'three';
import type { AnchorContext } from './anchors';
import { addLantern, addRoof, point, scaleAbout, STONE, WOOD, DARK_WOOD } from './proxyKit';
import { BUILDING_SCALE, VILLAGE_HOUSES } from './dimensions';
import { dockHeight } from '../terrain/riverAndPaths';

/** Southwest cottages, tea house, fires, waterwheel and walkable dock. */
export function buildVillageDock({ kit, height }: AnchorContext) {
  const root = new THREE.Group(), m = kit.model(), glow = kit.model();
  for (const { x, z, tile } of VILLAGE_HOUSES) {
    const house = kit.model(), houseGlow = kit.model();
    const m = house, glow = houseGlow;
    const y = height(x,z);
    m.box(point(6.2,0.48,5.1),point(x,y+0.08,z),STONE);
    m.box(point(5.5,2.55,4.4),point(x,y+1.55,z),'#b49d75');
    for (const dx of [-2.6,0,2.6]) m.box(point(0.18,2.7,4.5),point(x+dx,y+1.55,z),DARK_WOOD);
    m.box(point(1.5,2.3,0.12),point(x,y+1.37,z-2.28),DARK_WOOD);
    addRoof(m,point(x,y+2.85,z),7.2,6.2,1.7,tile ? '#526968' : '#a88951');
    if (x === 36) {
      // Tea house porch, low tables and hanging lights distinguish it from the cottages.
      m.box(point(6.5,0.23,2),point(x,y+0.25,z-3.2),WOOD);
      for (const dx of [-2.8,2.8]) {
        m.pole(point(x+dx,y+0.3,z-4),point(x+dx,y+3,z-4),0.13,0.11,DARK_WOOD);
        addLantern(m,glow,point(x+dx,y+2.2,z-4),0.75);
      }
      for (const dx of [-1.1,1.1]) {
        m.box(point(1.25,0.13,0.72),point(x+dx,y+0.82,z-3.1),WOOD);
        m.pole(point(x+dx,y+0.35,z-3.1),point(x+dx,y+0.78,z-3.1),0.13,0.11,DARK_WOOD);
      }
    }
    const structure = new THREE.Group();
    structure.add(house.finish(), houseGlow.finish(kit.glow));
    root.add(scaleAbout(structure, point(x, y, z), BUILDING_SCALE));
  }
  for (const [x,z] of [[40,76],[24,59]] as const) {
    const y = height(x,z);
    for (let i=0;i<8;i++) {
      const a=i*Math.PI/4;
      m.rock(point(x+Math.cos(a)*0.9,y+0.14,z+Math.sin(a)*0.9),point(0.34,0.24,0.34),STONE);
    }
    m.pole(point(x-0.6,y+0.15,z),point(x+0.6,y+0.35,z),0.13,0.13,DARK_WOOD);
    m.pole(point(x,y+0.15,z-0.55),point(x,y+0.35,z+0.55),0.13,0.13,DARK_WOOD);
    glow.rock(point(x,y+0.53,z),point(0.34,0.72,0.34),'#ffb64e',1);
    const light = new THREE.PointLight('#ffad56', 10, 8, 2);
    light.position.set(x,y+1,z); root.add(light);
  }
  // The dock projects from the south bank into the western channel.
  const dockY = dockHeight() - 0.09;
  for (let i=0;i<17;i++) m.box(point(2.7,0.18,0.48),point(27,dockY,44-i*0.5),i%3 ? WOOD : '#a17549');
  for (const x of [25.8,28.2]) for (const z of [44,40,36]) {
    m.pole(point(x,-2.6,z),point(x,dockY+0.45,z),0.14,0.12,DARK_WOOD);
  }
  addLantern(m,glow,point(28.3,dockY+1,36.2),0.8);
  root.add(m.finish(),glow.finish(kit.glow));

  const wheel = new THREE.Group(), w = kit.model();
  wheel.name = 'BasinWaterwheel';
  for (let i=0;i<12;i++) {
    const a=i*Math.PI/6, b=(i+1)*Math.PI/6;
    for (const z of [-0.55,0.55]) {
      w.pole(point(Math.cos(a)*1.85,Math.sin(a)*1.85,z),point(Math.cos(b)*1.85,Math.sin(b)*1.85,z),0.11,0.11,WOOD,5);
      w.pole(point(0,0,z),point(Math.cos(a)*1.85,Math.sin(a)*1.85,z),0.075,0.075,DARK_WOOD,5);
    }
    w.pole(point(Math.cos(a)*1.85,Math.sin(a)*1.85,-0.65),point(Math.cos(a)*1.85,Math.sin(a)*1.85,0.65),0.21,0.21,WOOD,5);
  }
  w.pole(point(0,0,-1),point(0,0,1),0.24,0.24,DARK_WOOD);
  wheel.add(w.finish());
  const millY = height(15, 32);
  wheel.position.set(15 + 4.05 * BUILDING_SCALE, millY + 0.75 * BUILDING_SCALE, 32 + 2 * BUILDING_SCALE);
  wheel.scale.setScalar(BUILDING_SCALE);
  const mill = kit.model();
  mill.box(point(4.4,2.5,4.1),point(15,millY+1.25,32),'#a99269');
  addRoof(mill,point(15,millY+2.5,32),5.5,5.2,1.4,'#a88951');
  mill.pole(point(15,millY+0.85,32),point(19.05,millY+0.75,34),0.18,0.18,DARK_WOOD);
  root.add(scaleAbout(mill.finish(), point(15, millY, 32), BUILDING_SCALE));
  root.add(wheel);
  return root;
}
