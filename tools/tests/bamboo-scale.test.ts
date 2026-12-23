import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Box3, Vector3 } from 'three';
import { extractBambooModels } from '../../src/scene/landmarks/bambooModels';
import { BAMBOO_SCALE } from '../../src/scene/landmarks/bambooGrove';
import { BUILDING_SCALE, SHRINE, VILLAGE_HOUSES } from '../../src/scene/landmarks/dimensions';
import { canWalkLayout } from '../../src/scene/terrain/riverAndPaths';

test('the original Blender asset supplies three distinct reusable bamboo models', async () => {
  const source = await readFile('public/models/environment/bamboo-design.glb');
  const jsonLength = source.readUInt32LE(12);
  const document = JSON.parse(source.subarray(20, 20 + jsonLength).toString()) as {
    materials: Record<string, unknown>[]; images?: unknown; textures?: unknown; samplers?: unknown;
  };
  assert.ok(Array.isArray(document.images) && document.images.length > 0);
  // Node does not decode browser images. Keep the original geometry and strip only texture references.
  const stripTextures = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (key.endsWith('Texture')) delete record[key];
      else stripTextures(record[key]);
    }
  };
  document.materials.forEach(stripTextures);
  delete document.images; delete document.textures; delete document.samplers;
  const json = Buffer.from(JSON.stringify(document));
  const paddedLength = Math.ceil(json.length / 4) * 4;
  const binary = source.subarray(20 + jsonLength);
  const glb = Buffer.alloc(20 + paddedLength + binary.length, 0x20);
  source.copy(glb, 0, 0, 12);
  glb.writeUInt32LE(glb.length, 8);
  glb.writeUInt32LE(paddedLength, 12);
  glb.writeUInt32LE(0x4e4f534a, 16);
  json.copy(glb, 20);
  binary.copy(glb, 20 + paddedLength);
  const data = new Uint8Array(glb.length);
  data.set(glb);
  const { scene } = await new GLTFLoader().parseAsync(data.buffer, '');
  const models = extractBambooModels(scene);
  assert.equal(models.variants.length, 3);
  const heights = models.variants.map(parts => {
    assert.equal(parts.length, 3);
    const bounds = new Box3().setFromBufferAttribute(parts[0].geometry.getAttribute('position'));
    return bounds.getSize(new Vector3()).y * BAMBOO_SCALE;
  });
  assert.ok(heights[0] < heights[1] && heights[1] < heights[2]);
  assert.ok(heights[0] > 9);
  models.dispose();
});

test('enlarged buildings retain their walking surfaces and solid house footprints', () => {
  assert.ok(BUILDING_SCALE > 1);
  assert.equal(canWalkLayout(SHRINE.x, SHRINE.z), true);
  for (const house of VILLAGE_HOUSES) {
    assert.equal(canWalkLayout(house.x, house.z), false);
    assert.equal(canWalkLayout(house.x + 3.5, house.z), false);
  }
});
