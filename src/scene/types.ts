import type * as THREE from 'three';
import type { AnchorRegistry } from './landmarks/anchors';

export type TimeOfDay = 'morning' | 'sunset' | 'night';

export type AtmospherePreset = {
  horizon: string;
  zenith: string;
  ground: string;
  fogDensity: number;
  sunColor: string;
  sunIntensity: number;
  skyLight: string;
  groundLight: string;
  hemisphereIntensity: number;
  /** Direction from the scene toward the sun, in local coordinates. */
  sunDirection: readonly [number, number, number];
  sunDiscStrength: number;
  emissiveMultiplier: number;
};

export type AtmosphereState = {
  horizon: THREE.Color;
  zenith: THREE.Color;
  ground: THREE.Color;
  sunColor: THREE.Color;
  sunDirection: THREE.Vector3;
  sunDiscStrength: number;
};

/** Angle is measured from +X toward +Z around (100, 0, 100), in radians. */
export type WaterOutlet = {
  angle: number;
  /** Half the visible water width in meters. */
  halfWidth?: number;
  /** Angular half-width of the surrounding valley, in radians. */
  gorgeAngle?: number;
  waterLevel?: number;
};

export type HealingBasinFeatures = {
  bambooTrail?: THREE.Object3D;
  hotSpring?: THREE.Object3D;
  teaHouse?: THREE.Object3D;
  ancientTree?: THREE.Object3D;
  watercourse?: THREE.Object3D;
};

export type BasinEnvironmentOptions = {
  seed?: number;
  waterOutlets?: readonly WaterOutlet[];
  /** Height of the playable terrain at canonical 0–200 coordinates. */
  sampleHeight?: (x: number, z: number) => number;
  outerBamboo?: boolean;
  /** Objects use canonical coordinates and are never disposed by this module. */
  features?: HealingBasinFeatures;
};

export type HealingBasinOptions = BasinEnvironmentOptions & {
  timeOfDay?: TimeOfDay;
  /** Set false when supplying a separate playable terrain. */
  layout?: false;
  anchors?: AnchorRegistry;
  /** Explicitly emissive eye or lantern materials. Their intensities are restored on dispose. */
  glowMaterials?: readonly THREE.MeshStandardMaterial[];
  /** Translate canonical coordinates when attaching to a differently centered world. */
  originOffset?: readonly [number, number, number];
};
