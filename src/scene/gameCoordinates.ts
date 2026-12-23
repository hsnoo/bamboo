import { canWalkLayout, layoutWalkHeight } from './terrain/riverAndPaths';

/** Convert the existing centered Three.js game coordinates to the north-up layout. */
export function gameWalkHeight(x: number, z: number) {
  return layoutWalkHeight(x + 100, 100 - z);
}
export function canWalkGame(x: number, z: number) {
  return canWalkLayout(x + 100, 100 - z);
}
