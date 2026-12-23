/** Shared dimensions for landmark meshes and their walking surfaces. Values are in meters. */
export const BUILDING_SCALE = 1.6;
export const SHRINE = { x: 34, z: 163 } as const;
export const VILLAGE_HOUSES = [
  { x: 22, z: 78, tile: false },
  { x: 36, z: 85, tile: true },
  { x: 49, z: 72, tile: true },
] as const;
export const SPRING_PAVILION = { x: 186, z: 157, size: 5 * BUILDING_SCALE } as const;
export const MEADOW_PAVILION = { x: 175, z: 32, size: 5.4 * BUILDING_SCALE } as const;
