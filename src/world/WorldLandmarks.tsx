import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { makeBroadleafTree, makeBridge, makeReeds, makeShelter, makeShoreRock } from './landmarkGeometry';
import {
  BRIDGES, POND, SHELTERS, SPUR_PATHS, TREES, WATER_LEVEL, nearSpur, pathCenter,
  riverCenter, riverWidth, shelterHeight, terrainHeight, waterDistance,
} from './terrain';

type Placement = {
  x: number;
  y: number;
  z: number;
  rotation: number;
  scale: number | [number, number, number];
};

function randomSource(seed: number) {
  return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
}

function Instances({ geometry, material, placements, shadows = false, flat = false, renderOrder = 0 }: {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  placements: Placement[];
  shadows?: boolean;
  flat?: boolean;
  renderOrder?: number;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    placements.forEach((p, index) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rotation, 0);
      if (flat) dummy.rotateX(-Math.PI / 2);
      if (typeof p.scale === 'number') dummy.scale.setScalar(p.scale);
      else dummy.scale.set(...p.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [placements, flat]);
  if (!placements.length) return null;
  return <instancedMesh ref={ref} args={[geometry, material, placements.length]} castShadow={shadows} receiveShadow renderOrder={renderOrder} />;
}

function waterNormalTexture() {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * Math.PI * 2, v = y / size * Math.PI * 2;
    const dx = 0.18 * Math.cos(5 * u + 3 * v) + 0.10 * Math.cos(11 * u - 7 * v);
    const dy = 0.14 * Math.cos(3 * u + 7 * v) - 0.09 * Math.cos(9 * u - 5 * v);
    const normal = new THREE.Vector3(-dx, -dy, 1).normalize();
    const i = (y * size + x) * 4;
    data[i] = (normal.x * 0.5 + 0.5) * 255;
    data[i + 1] = (normal.y * 0.5 + 0.5) * 255;
    data[i + 2] = (normal.z * 0.5 + 0.5) * 255;
    data[i + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function waterGeometry(pond: boolean) {
  const positions: number[] = [], colors: number[] = [], uvs: number[] = [], indices: number[] = [];
  const deep = new THREE.Color('#43868a'), shallow = new THREE.Color('#86b6a5'), color = new THREE.Color();
  const add = (x: number, z: number, edge: number) => {
    positions.push(x, WATER_LEVEL, z);
    color.copy(deep).lerp(shallow, Math.min(1, edge * edge * 0.85));
    colors.push(color.r, color.g, color.b);
    uvs.push(x * 0.22, z * 0.22);
  };
  if (pond) {
    const rings = 14, segments = 80;
    for (let r = 0; r <= rings; r++) for (let i = 0; i <= segments; i++) {
      const angle = i / segments * Math.PI * 2, radius = r / rings * 1.38;
      add(POND.x + Math.cos(angle) * POND.rx * radius, POND.z + Math.sin(angle) * POND.rz * radius, radius);
      if (r < rings && i < segments) {
        const a = r * (segments + 1) + i, b = a + segments + 1;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  } else {
    const segments = 280, across = 10;
    for (let i = 0; i <= segments; i++) for (let j = 0; j <= across; j++) {
      const x = -100 + 200 * i / segments, t = j / across * 2 - 1;
      add(x, riverCenter(x) + t * (riverWidth(x) + 2.2), Math.abs(t));
      if (i < segments && j < across) {
        const a = i * (across + 1) + j, b = a + across + 1;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function Water() {
  const water = useMemo(() => {
    const normal = waterNormalTexture();
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true, transparent: true, opacity: 0.78, roughness: 0.26, metalness: 0.12,
      normalMap: normal, normalScale: new THREE.Vector2(0.65, 0.65),
      side: THREE.DoubleSide, depthWrite: false,
    });
    return { normal, material, river: waterGeometry(false), pond: waterGeometry(true) };
  }, []);
  useFrame(({ clock }) => {
    water.normal.offset.set(clock.elapsedTime * 0.012 % 1, clock.elapsedTime * 0.007 % 1);
  });
  return <group>
    <mesh geometry={water.river} material={water.material} receiveShadow renderOrder={1} />
    <mesh geometry={water.pond} material={water.material} receiveShadow renderOrder={1} />
  </group>;
}

function spurGeometry() {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const edge = new THREE.Color('#858257'), soil = new THREE.Color('#a28a60'), color = new THREE.Color();
  for (const path of SPUR_PATHS) {
    const curve = new THREE.CatmullRomCurve3(path.map(([x, z]) => new THREE.Vector3(x, 0, z)));
    const segments = Math.ceil(curve.getLength() * 3);
    const offset = positions.length / 3;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments, p = curve.getPoint(t), tangent = curve.getTangent(t);
      const width = 0.93 + 0.07 * Math.sin(i * 0.72);
      for (let j = 0; j <= 4; j++) {
        const side = (j / 2 - 1) * width;
        const x = p.x + tangent.z * side, z = p.z - tangent.x * side;
        positions.push(x, terrainHeight(x, z) + 0.055, z);
        color.copy(soil).lerp(edge, Math.pow(Math.abs(j / 2 - 1), 4) * 0.85);
        color.multiplyScalar(0.96 + 0.04 * Math.sin(i * 1.7 + j * 2.3));
        colors.push(color.r, color.g, color.b);
        if (i < segments && j < 4 && waterDistance(x, z) > 1.3) {
          const a = offset + i * 5 + j, b = a + 5;
          indices.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function Lantern() {
  return <group position={[0, 3.16, 1.52]}>
    <mesh position={[0, -0.14, 0]}>
      <cylinderGeometry args={[0.018, 0.018, 0.28, 6]} />
      <meshStandardMaterial color="#58452e" metalness={0.5} roughness={0.55} />
    </mesh>
    <mesh position={[0, -0.32, 0]} castShadow>
      <cylinderGeometry args={[0.08, 0.25, 0.13, 8]} />
      <meshStandardMaterial color="#655138" metalness={0.5} roughness={0.5} />
    </mesh>
    <mesh position={[0, -0.56, 0]}>
      <cylinderGeometry args={[0.16, 0.14, 0.34, 8]} />
      <meshStandardMaterial color="#f5c874" emissive="#ffad42" emissiveIntensity={0.75} roughness={0.38} />
    </mesh>
    <mesh position={[0, -0.76, 0]}>
      <cylinderGeometry args={[0.21, 0.18, 0.09, 8]} />
      <meshStandardMaterial color="#655138" metalness={0.5} roughness={0.5} />
    </mesh>
    <pointLight position={[0, -0.55, 0]} color="#ffd18a" intensity={8} distance={7} decay={2} />
  </group>;
}

export function WorldLandmarks() {
  const assets = useMemo(() => ({
    trees: [makeBroadleafTree(0), makeBroadleafTree(1)],
    shelter: makeShelter(),
    bridges: BRIDGES.map(makeBridge),
    rocks: [makeShoreRock(0), makeShoreRock(1)],
    reeds: makeReeds(),
    paths: spurGeometry(),
    pad: new THREE.CircleGeometry(1, 24, 0, Math.PI * 1.84),
    ring: new THREE.RingGeometry(0.96, 1, 32),
    petal: new THREE.SphereGeometry(1, 8, 6),
    solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, side: THREE.DoubleSide }),
    path: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }),
    padMaterial: new THREE.MeshStandardMaterial({ color: '#749848', roughness: 0.65, side: THREE.DoubleSide }),
    ringMaterial: new THREE.MeshBasicMaterial({ color: '#c5e2cc', transparent: true, opacity: 0.27, depthWrite: false, side: THREE.DoubleSide }),
    petalMaterial: new THREE.MeshStandardMaterial({ color: '#f7d7cb', roughness: 0.72 }),
    centerMaterial: new THREE.MeshStandardMaterial({ color: '#e9bd53', roughness: 0.7 }),
  }), []);
  const layout = useMemo(() => {
    const rand = randomSource(72633);
    const trees: Placement[][] = [[], []], rocks: Placement[][] = [[], []];
    const reeds: Placement[] = [], rings: Placement[] = [], pads: Placement[] = [];
    const petals: Placement[] = [], centers: Placement[] = [];
    TREES.forEach(([x, z, scale, variant]) => {
      trees[variant].push({ x, z, y: terrainHeight(x, z) - 0.03, rotation: rand() * Math.PI * 2, scale });
    });
    const shore = (x: number, z: number) => {
      if (Math.abs(x - pathCenter(z)) < 4.5 || nearSpur(x, z, 1.7)
        || BRIDGES.some(b => Math.abs(x - b.x) < b.width / 2 + 1.2 && Math.abs(z - b.z) < b.halfLength + 1)
        || SHELTERS.some(s => Math.hypot(x - s.x, z - s.z) < 4.5)) return;
      if (rand() < 0.61) {
        const scale = 0.32 + rand() * 0.65;
        rocks[Math.floor(rand() * 2)].push({ x, z, y: terrainHeight(x, z) - 0.07, rotation: rand() * Math.PI * 2, scale });
      } else {
        reeds.push({ x, z, y: terrainHeight(x, z) - 0.04, rotation: rand() * Math.PI * 2, scale: 0.68 + rand() * 0.65 });
      }
    };
    for (let x = -92; x <= 92; x += 1.05) for (const s of [-1, 1]) {
      shore(x + rand() * 0.7, riverCenter(x) + s * (riverWidth(x) + rand() * 1.9));
    }
    for (let i = 0; i < 80; i++) {
      const a = i / 80 * Math.PI * 2, r = 0.98 + rand() * 0.22;
      shore(POND.x + Math.cos(a) * POND.rx * r, POND.z + Math.sin(a) * POND.rz * r);
    }
    for (let i = 0; i < 90; i++) {
      const x = -88 + rand() * 176, z = riverCenter(x) + (rand() - 0.5) * riverWidth(x) * 1.4;
      if (terrainHeight(x, z) < WATER_LEVEL - 0.12) {
        rings.push({ x, z, y: WATER_LEVEL + 0.018, rotation: rand() * Math.PI, scale: [0.18 + rand() * 0.4, 0.055 + rand() * 0.10, 1] });
      }
    }
    for (let i = 0; i < 27; i++) {
      const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * 0.78;
      const x = POND.x + Math.cos(a) * POND.rx * r, z = POND.z + Math.sin(a) * POND.rz * r;
      if (waterDistance(x, z) > -1.2) continue;
      const scale = 0.22 + rand() * 0.24;
      pads.push({ x, z, y: WATER_LEVEL + 0.027, rotation: rand() * Math.PI * 2, scale: [scale, scale * 0.86, 1] });
      if (i % 5 === 0) {
        for (let j = 0; j < 6; j++) {
          const angle = j * Math.PI / 3;
          petals.push({ x: x + Math.cos(angle) * 0.075, z: z + Math.sin(angle) * 0.075,
            y: WATER_LEVEL + 0.12, rotation: -angle, scale: [0.12, 0.10, 0.065] });
        }
        centers.push({ x, z, y: WATER_LEVEL + 0.15, rotation: 0, scale: [0.06, 0.07, 0.06] });
      }
    }
    return { trees, rocks, reeds, rings, pads, petals, centers };
  }, []);
  const shelters = useMemo(() => SHELTERS.map(s => ({
    x: s.x, z: s.z, y: shelterHeight(s), rotation: s.rotation, scale: 1,
  })), []);
  return <>
    <Water />
    <mesh geometry={assets.paths} material={assets.path} receiveShadow />
    {assets.trees.map((geometry, i) => <Instances key={'tree' + i} geometry={geometry} material={assets.solid} placements={layout.trees[i]} shadows />)}
    {assets.rocks.map((geometry, i) => <Instances key={'rock' + i} geometry={geometry} material={assets.solid} placements={layout.rocks[i]} shadows />)}
    <Instances geometry={assets.reeds} material={assets.solid} placements={layout.reeds} />
    <Instances geometry={assets.shelter} material={assets.solid} placements={shelters} shadows />
    {BRIDGES.map((bridge, i) => <mesh key={bridge.kind} geometry={assets.bridges[i]} material={assets.solid}
      position={[bridge.x, 0, bridge.z]} castShadow receiveShadow />)}
    {SHELTERS.map(s => <group key={s.x} position={[s.x, shelterHeight(s), s.z]} rotation={[0, s.rotation, 0]}><Lantern /></group>)}
    <Instances geometry={assets.ring} material={assets.ringMaterial} placements={layout.rings} flat renderOrder={2} />
    <Instances geometry={assets.pad} material={assets.padMaterial} placements={layout.pads} flat />
    <Instances geometry={assets.petal} material={assets.petalMaterial} placements={layout.petals} />
    <Instances geometry={assets.petal} material={assets.centerMaterial} placements={layout.centers} />
  </>;
}
