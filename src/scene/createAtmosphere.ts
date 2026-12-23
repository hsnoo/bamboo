import * as THREE from 'three';
import type { AtmospherePreset, AtmosphereState, TimeOfDay } from './types';
import { wrapPhase } from '../shared/worldClock';
import { createStableSunShadows, sunDirectionAtPhase } from './stableSunShadows';

/** Lighting and fog presets. Tune palette, fogDensity and emissiveMultiplier here. */
/** Fog density is in inverse meters. Increase it to bring distant ridges forward. */
export const ATMOSPHERE_PRESETS: Record<TimeOfDay, AtmospherePreset> = {
  morning: {
    horizon: '#bdcfbd', zenith: '#82acbc', ground: '#829482', fogDensity: 0.0021,
    sunColor: '#ffe1ad', sunIntensity: 2.2, skyLight: '#d9e8df', groundLight: '#485644',
    hemisphereIntensity: 1.05, sunDirection: [-0.58, 0.72, 0.39], sunDiscStrength: 0.8, emissiveMultiplier: 0.7,
  },
  sunset: {
    horizon: '#dfb99e', zenith: '#71879e', ground: '#786b61', fogDensity: 0.00255,
    sunColor: '#ffb36e', sunIntensity: 1.45, skyLight: '#e9c8b1', groundLight: '#57453f',
    hemisphereIntensity: 0.78, sunDirection: [0.84, 0.29, -0.46], sunDiscStrength: 0.9, emissiveMultiplier: 1.2,
  },
  night: {
    horizon: '#34485a', zenith: '#101c35', ground: '#26343c', fogDensity: 0.0029,
    sunColor: '#a9c6f5', sunIntensity: 0.38, skyLight: '#91acd4', groundLight: '#28333c',
    hemisphereIntensity: 0.44, sunDirection: [-0.42, 0.62, -0.66], sunDiscStrength: 0.32, emissiveMultiplier: 1.65,
  },
};

type LightingState = AtmosphereState & {
  fogDensity: number;
  sunIntensity: number;
  skyLight: THREE.Color;
  groundLight: THREE.Color;
  hemisphereIntensity: number;
  emissiveMultiplier: number;
};

function fromPreset(preset: AtmospherePreset): LightingState {
  return {
    horizon: new THREE.Color(preset.horizon), zenith: new THREE.Color(preset.zenith),
    ground: new THREE.Color(preset.ground), sunColor: new THREE.Color(preset.sunColor),
    sunDirection: new THREE.Vector3(...preset.sunDirection).normalize(),
    sunDiscStrength: preset.sunDiscStrength, fogDensity: preset.fogDensity,
    sunIntensity: preset.sunIntensity, skyLight: new THREE.Color(preset.skyLight),
    groundLight: new THREE.Color(preset.groundLight), hemisphereIntensity: preset.hemisphereIntensity,
    emissiveMultiplier: preset.emissiveMultiplier,
  };
}

function copyState(s: LightingState): LightingState {
  return {
    ...s, horizon: s.horizon.clone(), zenith: s.zenith.clone(), ground: s.ground.clone(),
    sunColor: s.sunColor.clone(), sunDirection: s.sunDirection.clone(),
    skyLight: s.skyLight.clone(), groundLight: s.groundLight.clone(),
  };
}

function blendState(out: LightingState, a: LightingState, b: LightingState, t: number) {
  out.horizon.copy(a.horizon).lerp(b.horizon, t);
  out.zenith.copy(a.zenith).lerp(b.zenith, t);
  out.ground.copy(a.ground).lerp(b.ground, t);
  out.sunColor.copy(a.sunColor).lerp(b.sunColor, t);
  out.sunDirection.copy(a.sunDirection).lerp(b.sunDirection, t).normalize();
  out.skyLight.copy(a.skyLight).lerp(b.skyLight, t);
  out.groundLight.copy(a.groundLight).lerp(b.groundLight, t);
  out.sunDiscStrength = THREE.MathUtils.lerp(a.sunDiscStrength, b.sunDiscStrength, t);
  out.fogDensity = THREE.MathUtils.lerp(a.fogDensity, b.fogDensity, t);
  out.sunIntensity = THREE.MathUtils.lerp(a.sunIntensity, b.sunIntensity, t);
  out.hemisphereIntensity = THREE.MathUtils.lerp(a.hemisphereIntensity, b.hemisphereIntensity, t);
  out.emissiveMultiplier = THREE.MathUtils.lerp(a.emissiveMultiplier, b.emissiveMultiplier, t);
}

// Phase 0 is sunrise, 0.25 is noon, 0.5 is sunset, and 0.75 is midnight.
const sunrise: AtmospherePreset = {
  ...ATMOSPHERE_PRESETS.sunset, horizon: '#d8b9a3', zenith: '#829cad', ground: '#817467',
  sunColor: '#ffd0a0', sunIntensity: 1.05, skyLight: '#e0cfc4', groundLight: '#574d43',
  hemisphereIntensity: 0.85, fogDensity: 0.0024, sunDiscStrength: 0.7, emissiveMultiplier: 0.95,
};
const noon: AtmospherePreset = {
  ...ATMOSPHERE_PRESETS.morning, horizon: '#c3d6c8', zenith: '#78aabd', sunColor: '#fff0d2',
  sunIntensity: 2.35, fogDensity: 0.0019, emissiveMultiplier: 0.6,
};
const dusk: AtmospherePreset = {
  ...ATMOSPHERE_PRESETS.night, horizon: '#a68b86', zenith: '#465a77', ground: '#595557',
  sunColor: '#a9bce8', sunIntensity: 0.48, hemisphereIntensity: 0.58, fogDensity: 0.0028,
  sunDiscStrength: 0, emissiveMultiplier: 1.5,
};
const CYCLE_STOPS = [
  [0, sunrise], [0.13, ATMOSPHERE_PRESETS.morning], [0.25, noon],
  [0.41, ATMOSPHERE_PRESETS.sunset], [0.5, ATMOSPHERE_PRESETS.sunset],
  [0.60, dusk], [0.75, ATMOSPHERE_PRESETS.night], [0.92, dusk], [1, sunrise],
].map(([phase, preset]) => ({ phase: phase as number, state: fromPreset(preset as AtmospherePreset) }));

function sampleCycle(out: LightingState, phase: number) {
  const p = wrapPhase(phase);
  const next = CYCLE_STOPS.findIndex(stop => stop.phase > p);
  const a = CYCLE_STOPS[next - 1], b = CYCLE_STOPS[next];
  const t = (p - a.phase) / (b.phase - a.phase);
  blendState(out, a.state, b.state, t * t * (3 - 2 * t));
  // The sun travels east to west above the horizon during daylight.
  sunDirectionAtPhase(p, out.sunDirection);
  out.sunDiscStrength *= THREE.MathUtils.smoothstep(out.sunDirection.y, -0.055, 0.06);
}

export function createAtmosphere(scene: THREE.Scene, options: {
  timeOfDay?: TimeOfDay;
  onChange?: (state: AtmosphereState) => void;
  shadowCenter?: readonly [number, number, number];
  shadowSize?: number;
  glowMaterials?: readonly THREE.MeshStandardMaterial[];
} = {}) {
  const previousFog = scene.fog, previousBackground = scene.background;
  const state = fromPreset(ATMOSPHERE_PRESETS[options.timeOfDay ?? 'morning']);
  const glows = [...new Set(options.glowMaterials ?? [])].map(material => ({
    material, original: material.emissiveIntensity, last: material.emissiveIntensity,
  }));
  const background = state.horizon.clone();
  const fog = new THREE.FogExp2(background, state.fogDensity);
  scene.background = background;
  scene.fog = fog;

  const lights = new THREE.Group();
  lights.name = 'Healing basin lighting';
  const center = new THREE.Vector3(...(options.shadowCenter ?? [100, 0, 100]));
  const shadows = createStableSunShadows(center, options.shadowSize ?? 1024);
  const hemisphere = new THREE.HemisphereLight();
  for (const sun of shadows.suns) lights.add(sun, sun.target);
  lights.add(hemisphere);
  scene.add(lights);

  let transition: { from: LightingState; to: LightingState; elapsed: number; duration: number } | undefined;
  let activePhase: number | undefined;
  let disposed = false;
  function apply() {
    background.copy(state.horizon);
    fog.color.copy(state.horizon);
    fog.density = state.fogDensity;
    if (activePhase === undefined) shadows.setDirection(state.sunDirection, state.sunColor, state.sunIntensity);
    else shadows.setCycle(activePhase, state.sunColor, state.sunIntensity);
    hemisphere.color.copy(state.skyLight);
    hemisphere.groundColor.copy(state.groundLight);
    hemisphere.intensity = state.hemisphereIntensity;
    for (const glow of glows) {
      glow.last = glow.original * state.emissiveMultiplier;
      glow.material.emissiveIntensity = glow.last;
    }
    options.onChange?.(state);
  }
  apply();

  return {
    lights,
    setShadowFocus(focus: THREE.Vector3) {
      if (!disposed) shadows.setFocus(focus);
    },
    setDayPhase(phase: number) {
      if (disposed || !Number.isFinite(phase)) return;
      transition = undefined;
      activePhase = phase;
      sampleCycle(state, phase);
      apply();
    },
    setTimeOfDay(time: TimeOfDay, seconds = 0) {
      if (disposed) return;
      activePhase = undefined;
      const next = fromPreset(ATMOSPHERE_PRESETS[time]);
      if (seconds > 0) transition = { from: copyState(state), to: next, elapsed: 0, duration: seconds };
      else {
        transition = undefined;
        blendState(state, next, next, 1);
        apply();
      }
    },
    update(deltaSeconds: number) {
      if (!transition || disposed) return;
      transition.elapsed += Math.max(0, deltaSeconds);
      const t = Math.min(transition.elapsed / transition.duration, 1);
      blendState(state, transition.from, transition.to, t * t * (3 - 2 * t));
      apply();
      if (t === 1) transition = undefined;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      lights.removeFromParent();
      shadows.dispose();
      for (const glow of glows) {
        if (glow.material.emissiveIntensity === glow.last) glow.material.emissiveIntensity = glow.original;
      }
      if (scene.fog === fog) scene.fog = previousFog;
      if (scene.background === background) scene.background = previousBackground;
    },
  };
}
