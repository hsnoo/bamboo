import { useLayoutEffect, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { buildHealingBasinScene, type HealingBasinScene } from './buildHealingBasinScene';
import type { WorldClock } from '../shared/worldClock';

/** Bridges the existing origin-centered game to the canonical 0–200 basin. */
export function HealingBasinEnvironment({ worldClock, controllerRef }: {
  worldClock: WorldClock;
  controllerRef: MutableRefObject<HealingBasinScene | null>;
}) {
  const { scene, camera } = useThree();
  useLayoutEffect(() => {
    const basin = buildHealingBasinScene(scene, {
      camera: camera instanceof THREE.PerspectiveCamera ? camera : undefined,
      originOffset: [-100, 0, -100],
    });
    controllerRef.current = basin;
    basin.setDayPhase(worldClock.phaseAt());
    basin.update(0, camera instanceof THREE.PerspectiveCamera ? camera : undefined);
    return () => {
      if (controllerRef.current === basin) controllerRef.current = null;
      basin.dispose();
    };
  }, [scene, camera, controllerRef, worldClock]);
  useFrame((_, delta) => {
    controllerRef.current?.setDayPhase(worldClock.phaseAt());
    controllerRef.current?.update(delta, camera instanceof THREE.PerspectiveCamera ? camera : undefined);
  });
  return null;
}
