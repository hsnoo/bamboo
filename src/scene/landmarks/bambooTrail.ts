import * as THREE from 'three';
import type { AnchorContext } from './anchors';
import { BUILDING_SCALE, SHRINE } from './dimensions';
import { addLantern, addRoof, point, scaleAbout, WOOD, STONE } from './proxyKit';

/** Northwest shrine and its stepping-stone approach. Bamboo is scattered separately. */
export function buildBambooTrail({ kit, height }: AnchorContext) {
  const root = new THREE.Group(), shrine = kit.model(), glow = kit.model(), path = kit.model();
  const { x, z } = SHRINE, y = height(x, z);
  shrine.box(point(6, 0.38, 5.1), point(x, y + 0.1, z), STONE);
  for (const dx of [-2.1, 2.1]) for (const dz of [-1.6, 1.6]) {
    shrine.pole(point(x + dx, y + 0.25, z + dz), point(x + dx, y + 3.35, z + dz), 0.17, 0.14, '#984f32');
  }
  shrine.box(point(5.4, 0.26, 4.1), point(x, y + 3.18, z), WOOD);
  addRoof(shrine, point(x, y + 3.35, z), 7.1, 5.7, 1.65);
  for (const dx of [-3, 3]) {
    shrine.pole(point(x + dx, y, z - 2.4), point(x + dx, y + 3.2, z - 2.4), 0.07, 0.06, WOOD);
    addLantern(shrine, glow, point(x + dx, y + 2.45, z - 2.4), 0.8);
  }
  const structure = new THREE.Group();
  structure.add(shrine.finish(), glow.finish(kit.glow));
  root.add(scaleAbout(structure, point(x, y, z), BUILDING_SCALE));
  for (let i = 0; i < 13; i++) {
    const pz = 140 + i * 1.23, px = 33 + Math.sin(i * 0.42);
    path.box(point(1.5, 0.14, 0.92), point(px, height(px, pz) + 0.05, pz), i % 2 ? STONE : '#a19d88');
  }
  root.add(path.finish());
  return root;
}
