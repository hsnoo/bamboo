import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildHealingBasinScene } from './buildHealingBasinScene';
import type { HealingBasinOptions, TimeOfDay } from './types';
import './basinDemo.css';

/** Mount a self-contained Three.js preview. The caller owns the container. */
export function mountHealingBasinDemo(container: HTMLElement, options: Omit<HealingBasinOptions, 'layout' | 'sampleHeight'> = {}) {
  const wrapper = document.createElement('div');
  wrapper.className = 'basin-demo';
  container.append(wrapper);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.domElement.className = 'basin-demo-canvas';
  renderer.domElement.setAttribute('aria-label', '힐링 분지 3D 미리보기');
  wrapper.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 1800);
  camera.position.set(115, 19, 137);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(100, 1.5, 100);
  controls.enableDamping = true;
  controls.maxDistance = 380;
  controls.minDistance = 3;
  controls.maxPolarAngle = Math.PI * 0.49;

  const basin = buildHealingBasinScene(scene, { ...options, originOffset: [0, 0, 0], camera });

  const panel = document.createElement('div');
  panel.className = 'basin-demo-panel';
  const title = document.createElement('strong');
  title.textContent = '힐링 분지 검수';
  panel.append(title);
  function addSelect(labelText: string, entries: [string, string][]) {
    const label = document.createElement('label');
    label.append(labelText);
    const select = document.createElement('select');
    for (const [value, text] of entries) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = text;
      select.append(option);
    }
    label.append(select);
    panel.append(label);
    return select;
  }
  const time = addSelect('시간대', [['morning', '아침'], ['sunset', '노을'], ['night', '밤']]);
  time.value = options.timeOfDay ?? 'morning';
  const corner = addSelect('검수 위치', [['0', '0, 0'], ['1', '0, 200'], ['2', '200, 0'], ['3', '200, 200'], ['4', '중앙']]);
  const direction = addSelect('방향', Array.from({ length: 8 }, (_, i) => [String(i), i * 45 + '°']));
  const hint = document.createElement('small');
  hint.textContent = '드래그로 회전 · 휠로 확대 및 축소';
  panel.append(hint);
  wrapper.append(panel);
  const events = new AbortController();
  time.addEventListener('change', () => basin.setTimeOfDay(time.value as TimeOfDay, 1.5), { signal: events.signal });
  const inspect = () => {
    const preset = basin.cameraController?.inspectionPresets()[Number(corner.value) * 8 + Number(direction.value)];
    if (!preset) return;
    basin.cameraController?.applyPreset(preset);
    controls.target.copy(preset.target);
    controls.update();
  };
  corner.addEventListener('change', inspect, { signal: events.signal });
  direction.addEventListener('change', inspect, { signal: events.signal });

  const resize = () => {
    const width = Math.max(1, wrapper.clientWidth), height = Math.max(1, wrapper.clientHeight);
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(wrapper);
  resize();
  let frame = 0, last = 0, disposed = false;
  const render = (now: number) => {
    if (disposed) return;
    const delta = last ? Math.min((now - last) / 1000, 0.1) : 0;
    last = now;
    controls.update();
    basin.update(delta, camera, controls.target);
    renderer.render(scene, camera);
    frame = requestAnimationFrame(render);
  };
  frame = requestAnimationFrame(render);
  return {
    basin,
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      events.abort();
      controls.dispose();
      basin.dispose();
      renderer.dispose();
      wrapper.remove();
    },
  };
}
