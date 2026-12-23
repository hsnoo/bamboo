import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { WorldClock } from '../shared/worldClock';
import type { ExplorerModel } from './useExplorerModel';
import { lanternNightFactor } from './lanternSettings';

const LIGHT_COUNT = 4;
const LIGHT_RANGE = 7;
const LIGHT_INTENSITY = 14;
const MAX_VIEW_DISTANCE = 26;

type LanternEntry = { id: symbol; anchor: THREE.Object3D; local: boolean; position: THREE.Vector3; distance: number };
export type LanternRegistry = Map<symbol, LanternEntry>;

function makeGlowTexture() {
  const size = 64, pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (x + 0.5) / size * 2 - 1, dy = (y + 0.5) / size * 2 - 1;
    const alpha = Math.pow(Math.max(0, 1 - dx * dx - dy * dy), 3);
    const i = (y * size + x) * 4;
    pixels[i] = pixels[i + 1] = pixels[i + 2] = 255;
    pixels[i + 3] = Math.round(alpha * 255);
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function createHalo() {
  const texture = makeGlowTexture();
  const material = new THREE.SpriteMaterial({
    map: texture, color: '#ffb45b', transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true, toneMapped: false,
  });
  return {
    material,
    setIntensity(night: number) { material.opacity = night * 0.32; },
    dispose() { material.dispose(); texture.dispose(); },
  };
}

export function LanternMarker({ model, registry, clock, local = false }: {
  model: ExplorerModel; registry: LanternRegistry; clock: WorldClock; local?: boolean;
}) {
  const anchor = useRef<THREE.Group>(null);
  const sprite = useRef<THREE.Sprite>(null);
  const id = useRef(Symbol('lantern'));
  const halo = useMemo(() => createHalo(), []);
  useLayoutEffect(() => {
    if (!anchor.current) return;
    const key = id.current;
    registry.set(key, { id: key, anchor: anchor.current, local, position: new THREE.Vector3(), distance: 0 });
    return () => { registry.delete(key); };
  }, [registry, local]);
  useEffect(() => () => halo.dispose(), [halo]);
  useFrame(() => {
    const night = lanternNightFactor(clock.phaseAt());
    model.setLanternGlow(night * 2.4);
    halo.setIntensity(night);
    if (sprite.current) sprite.current.visible = night > 0.001;
  }, -1);
  return <group ref={anchor} position={model.lanternPosition}>
    <sprite ref={sprite} material={halo.material} scale={[0.20, 0.20, 1]} />
  </group>;
}

/** A fixed light pool keeps nearby multiplayer lanterns affordable. */
export function LanternLightPool({ registry, clock }: { registry: LanternRegistry; clock: WorldClock }) {
  const lights = useRef<(THREE.PointLight | null)[]>([]);
  const slots = useRef<{ id?: symbol; level: number }[]>(Array.from({ length: LIGHT_COUNT }, () => ({ level: 0 })));
  const cameraPosition = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }, delta) => {
    camera.getWorldPosition(cameraPosition);
    const dt = Math.min(delta, 0.1), night = lanternNightFactor(clock.phaseAt());
    const assigned = new Set(slots.current.map(slot => slot.id));
    const candidates = [...registry.values()];
    for (const entry of candidates) {
      entry.anchor.getWorldPosition(entry.position);
      entry.distance = entry.position.distanceTo(cameraPosition);
    }
    candidates.sort((a, b) => Number(b.local) - Number(a.local)
      || a.distance * (assigned.has(a.id) ? 0.85 : 1) - b.distance * (assigned.has(b.id) ? 0.85 : 1));
    const wanted = candidates.filter(entry => entry.local || entry.distance < MAX_VIEW_DISTANCE).slice(0, LIGHT_COUNT);
    const ids = new Set(wanted.map(entry => entry.id));
    for (const slot of slots.current) {
      if (slot.id && !ids.has(slot.id)) {
        slot.level = THREE.MathUtils.damp(slot.level, 0, 8, dt);
        if (slot.level < 0.01) { slot.id = undefined; slot.level = 0; }
      }
    }
    for (const entry of wanted) {
      if (slots.current.some(slot => slot.id === entry.id)) continue;
      const empty = slots.current.find(slot => !slot.id);
      if (empty) { empty.id = entry.id; empty.level = 0; }
    }
    slots.current.forEach((slot, index) => {
      const light = lights.current[index];
      if (!light) return;
      const entry = slot.id ? registry.get(slot.id) : undefined;
      if (slot.id && ids.has(slot.id)) slot.level = THREE.MathUtils.damp(slot.level, 1, 8, dt);
      if (entry) light.position.copy(entry.position);
      const distanceFade = entry?.local ? 1 : 1 - THREE.MathUtils.smoothstep(entry?.distance ?? MAX_VIEW_DISTANCE, 18, MAX_VIEW_DISTANCE);
      light.intensity = LIGHT_INTENSITY * night * slot.level * distanceFade;
    });
  });
  return <>
    {Array.from({ length: LIGHT_COUNT }, (_, index) => <pointLight key={index}
      ref={light => { lights.current[index] = light; }} color="#ffb45e" distance={LIGHT_RANGE} decay={2}
      intensity={0} position={[0, -1000, 0]} />)}
  </>;
}
