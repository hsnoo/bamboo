import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createAtmosphere } from '../../src/scene/createAtmosphere';
import { dayTimeMs, DEFAULT_DAY_LENGTH_MS, describeWorldTime, resolveDayLengthMs, WorldClock, wrapPhase } from '../../src/shared/worldClock';

const DAY = DEFAULT_DAY_LENGTH_MS;
const close = (a: number, b: number, epsilon = 0.000001) => assert.ok(Math.abs(a - b) < epsilon, `${a} != ${b}`);

test('day length and clock labels cover the requested five to ten minute range', () => {
  assert.equal(resolveDayLengthMs(), 480_000);
  assert.equal(resolveDayLengthMs('300'), 300_000);
  assert.equal(resolveDayLengthMs('600'), 600_000);
  assert.equal(resolveDayLengthMs('bad'), DAY);
  assert.equal(resolveDayLengthMs('20'), DAY);
  assert.equal(dayTimeMs(DAY + 123, DAY), 123);
  assert.equal(dayTimeMs(-1, DAY), DAY - 1);
  assert.deepEqual(describeWorldTime(0), { time: '06:00', period: '새벽' });
  assert.deepEqual(describeWorldTime(0.25), { time: '12:00', period: '낮' });
  assert.deepEqual(describeWorldTime(0.5), { time: '18:00', period: '노을' });
  assert.deepEqual(describeWorldTime(0.75), { time: '00:00', period: '밤' });
});

test('client clocks advance smoothly and converge across the day boundary', () => {
  const clock = new WorldClock(470_000, 1_000, DAY);
  close(clock.phaseAt(2_000), 471_000 / DAY);
  clock.synchronize(10_000, DAY, 2_000);
  close(clock.phaseAt(2_000), 471_000 / DAY);
  close(clock.phaseAt(3_500), wrapPhase((10_000 + 1_500) / DAY));
  clock.synchronize(180_000, 600_000, 4_000);
  close(clock.phaseAt(4_000), 0.3);
  close(clock.phaseAt(5_000), 0.3 + 1_000 / 600_000);
});

test('the sun crosses the sky and disappears below the horizon at night', () => {
  const scene = new THREE.Scene();
  const direction = new THREE.Vector3();
  let strength = 0;
  const sky = createAtmosphere(scene, { onChange: state => {
    direction.copy(state.sunDirection);
    strength = state.sunDiscStrength;
  } });
  sky.setDayPhase(0.25);
  assert.ok(direction.y > 0.8);
  assert.ok(strength > 0.5);
  sky.setDayPhase(0.5);
  assert.ok(direction.x < -0.99);
  sky.setDayPhase(0.75);
  assert.ok(direction.y < -0.8);
  assert.equal(strength, 0);
  sky.setDayPhase(0.99999);
  const before = scene.fog;
  const color = before instanceof THREE.FogExp2 ? before.color.clone() : new THREE.Color();
  sky.setDayPhase(0.00001);
  assert.ok(scene.fog instanceof THREE.FogExp2 && Math.abs(scene.fog.color.r - color.r) < 0.0001
    && Math.abs(scene.fog.color.g - color.g) < 0.0001 && Math.abs(scene.fog.color.b - color.b) < 0.0001);
  sky.dispose();
});
