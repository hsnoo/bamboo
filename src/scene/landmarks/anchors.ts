import type * as THREE from 'three';
import type { ProxyKit } from './proxyKit';

/** Logical map coordinates and replaceable landmark slots. */
export const ANCHORS = {
  sacredTree: { x: 100, z: 105, radius: 12 },
  bambooTrail: { x: 34, z: 158, radius: 19 },
  hotSpring: { x: 170, z: 163, radius: 23 },
  villageDock: { x: 34, z: 75, radius: 19 },
  meadowGazebo: { x: 175, z: 32, radius: 17 },
} as const;

export type AnchorId = keyof typeof ANCHORS;
export type AnchorContext = {
  kit: ProxyKit;
  height: (x: number, z: number) => number;
  random: () => number;
};
export type AnchorBuilder = (context: AnchorContext) => THREE.Object3D;
/** Overrides return objects in logical map coordinates. Caller-owned resources stay caller-owned. */
export type AnchorRegistry = Partial<Record<AnchorId, AnchorBuilder>>;
