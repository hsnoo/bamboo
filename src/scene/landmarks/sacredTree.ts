import * as THREE from 'three';
import type { AnchorContext } from './anchors';
import { addLantern, point, STONE } from './proxyKit';

/** Central tree, lanterns and the ring of standing stones. */
export function buildSacredTree({ kit, height, random }: AnchorContext) {
  const root = new THREE.Group(), model = kit.model(), glow = kit.model();
  const x = 100, z = 105, y = height(x, z);
  const p = (a: number, b: number, c: number) => point(x + a, y + b, z + c);
  const bark = '#70503a';
  model.pole(p(0,-0.3,0), p(-0.5,2.8,0.2), 1.15, 0.73, bark, 10);
  model.pole(p(-0.5,2.8,0.2), p(0.35,5.5,0), 0.73, 0.45, '#815d40', 9);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, dx = Math.cos(a), dz = Math.sin(a);
    model.pole(p(dx * 2.9, -0.12, dz * 2.9), p(-0.2, 0.85, 0), 0.09, 0.4, bark, 6);
    const end = p(dx * (3.5 + random() * 0.7), 5.3 + random() * 1.2, dz * 3.7);
    model.pole(p(-0.2, 2.8 + i % 3 * 0.42, 0), end, 0.44, 0.13, bark, 8);
    const leaf = ['#658b43','#76984b','#89a455'][i % 3];
    model.rock(end.clone().add(point(0,0.55,0)), point(1.8,1.18,1.8), leaf, 1);
    model.rock(end.clone().add(point(dx * 0.9,0.5,dz * 0.9)), point(1.1,0.85,1.1), leaf, 1);
    if (i % 2 === 0) {
      model.pole(end.clone().add(point(0,-0.1,0)), end.clone().add(point(0,-1.05,0)), 0.025, 0.025, '#5c4933', 5);
      addLantern(model, glow, end.clone().add(point(0,-1.3,0)), 0.8);
    }
  }
  model.rock(p(0,6.8,0), point(2.7,1.55,2.6), '#88a451', 1);
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6, px = x + Math.cos(a) * 8.6, pz = z + Math.sin(a) * 8.6;
    const py = height(px,pz);
    if (i % 3 === 0) {
      model.box(point(1.25,0.25,1.15), point(px,py + 0.08,pz), '#817e6b');
      model.pole(point(px,py + 0.15,pz), point(px + 0.12,py + 1.9 + random() * 0.5,pz), 0.55, 0.39, STONE, 5);
    } else {
      model.rock(point(px,py + 0.22,pz), point(0.55,0.38,0.55), STONE);
    }
  }
  root.add(model.finish(), glow.finish(kit.glow));
  return root;
}
