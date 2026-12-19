import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type MutableRefObject, type PointerEvent as ReactPointerEvent } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Callbacks, Client, type Room } from '@colyseus/sdk';
import { Html, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BambooWorldState, NetworkPlayer } from './shared/worldState';
import { PLAYER_WORLD_LIMIT, WORLD_SIZE } from './shared/worldConstants';
import './App.css';

const WORLD = WORLD_SIZE;

function terrainHeight(x: number, z: number) {
  let height = 0.58 * Math.sin(x * 0.043) * Math.cos(z * 0.037)
    + 0.34 * Math.sin((x + z) * 0.073)
    + 0.16 * Math.cos(x * 0.12 + z * 0.08);
  const mounds: [number, number, number, number, number][] = [
    [-58, 42, 0.62, 25, 22], [58, -38, 0.74, 27, 23],
    [-30, -72, 0.48, 24, 18], [66, 68, 0.56, 22, 25],
  ];
  for (const [cx, cz, peak, sx, sz] of mounds) {
    height += peak * Math.exp(-0.5 * (((x - cx) / sx) ** 2 + ((z - cz) / sz) ** 2));
  }
  return height;
}

function pathCenter(z: number) {
  return Math.sin(z * 0.052) * 7 + Math.sin(z * 0.115) * 2;
}

function seededRandom(initial: number) {
  let seed = initial;
  return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
}

function BlenderWorldMap() {
  const { scene } = useGLTF('/models/environment/bamboo-world-map.glb');
  useLayoutEffect(() => {
    scene.traverse(object => {
      if (object instanceof THREE.Mesh) {
        object.receiveShadow = true;
        object.castShadow = object.name === 'Forest Path';
      }
    });
  }, [scene]);
  return <primitive object={scene} />;
}

type BambooTemplate = {
  name: string;
  variant: number;
  height: number;
  radius: number;
  stem: THREE.BufferGeometry;
  branches: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
  nodes: THREE.BufferGeometry;
  stemMaterial: THREE.Material;
  branchMaterial: THREE.Material;
  leafMaterial: THREE.Material;
  nodeMaterial: THREE.Material;
};
type BambooPlacement = { x: number; z: number; y: number; scale: number; rotation: number; variant: number };

function BambooGroves() {
  const { scene } = useGLTF('/models/environment/bamboo-design.glb');
  const stemMeshes = useRef<(THREE.InstancedMesh | null)[]>([]);
  const nodeMeshes = useRef<(THREE.InstancedMesh | null)[]>([]);
  const branchMeshes = useRef<(THREE.InstancedMesh | null)[]>([]);
  const leafMeshes = useRef<(THREE.InstancedMesh | null)[]>([]);
  const templates = useMemo<BambooTemplate[]>(() => {
    scene.updateMatrixWorld(true);
    const allMeshes: THREE.Mesh[] = [];
    scene.traverse(object => { if (object instanceof THREE.Mesh) allMeshes.push(object); });
    const names = ['01 | slender young bamboo', '02 | mature bamboo', '03 | tall broad bamboo'];
    return names.flatMap((name, variant) => {
      const matches = allMeshes.filter(mesh => mesh.name.startsWith(name));
      const find = (...suffixes: string[]) => matches.find(mesh => suffixes.some(suffix => mesh.name.includes(suffix)));
      const stemSource = find('segmented culm', 'internodes and fiber surface');
      const branchSource = find('fine branches', 'twigs');
      const leafSource = find('pointed leaf sprays', 'pointed foliage');
      const collarSources = matches.filter(mesh => mesh.name.includes('raised node collar'));
      if (!stemSource || !branchSource || !leafSource || collarSources.length === 0) {
        console.error(`Incomplete bamboo GLB variant: ${name}`, matches.map(mesh => mesh.name));
        return [];
      }
      const stemBounds = new THREE.Box3().setFromObject(stemSource);
      const base = new THREE.Vector3(
        (stemBounds.min.x + stemBounds.max.x) * 0.5,
        stemBounds.min.y,
        (stemBounds.min.z + stemBounds.max.z) * 0.5,
      );
      const localGeometry = (mesh: THREE.Mesh) => {
        const geometry = mesh.geometry.clone();
        geometry.applyMatrix4(mesh.matrixWorld);
        geometry.translate(-base.x, -base.y, -base.z);
        return geometry;
      };
      const collarGeometries = collarSources.map(localGeometry);
      const nodes = mergeGeometries(collarGeometries, false);
      if (!nodes) {
        console.error(`Unable to combine bamboo node collars: ${name}`);
        return [];
      }
      const leafMaterial = leafSource.material instanceof THREE.Material ? leafSource.material.clone() : leafSource.material[0].clone();
      if (leafMaterial instanceof THREE.MeshStandardMaterial) leafMaterial.side = THREE.DoubleSide;
      const size = stemBounds.getSize(new THREE.Vector3());
      return {
        name,
        variant,
        height: size.y,
        radius: Math.max(size.x, size.z) * 0.5,
        stem: localGeometry(stemSource),
        branches: localGeometry(branchSource),
        leaves: localGeometry(leafSource),
        nodes,
        stemMaterial: stemSource.material instanceof THREE.Material ? stemSource.material : stemSource.material[0],
        branchMaterial: branchSource.material instanceof THREE.Material ? branchSource.material : branchSource.material[0],
        leafMaterial,
        nodeMaterial: collarSources[0].material instanceof THREE.Material ? collarSources[0].material : collarSources[0].material[0],
      };
    });
  }, [scene]);

  const data = useMemo(() => {
    const rand = seededRandom(4821);
    const mapScale = WORLD / 150;
    const clusters: [number, number, number][] = [
      [-43, -42, 15], [-14, -48, 12], [29, -40, 16],
      [-46, 13, 15], [-12, 35, 13], [35, 27, 17], [-3, -1, 12],
    ].map(([x, z, radius]) => [x * mapScale, z * mapScale, radius]);
    const stalks: BambooPlacement[] = [];
    for (const [cx, cz, radius] of clusters) {
      const attempts = Math.round(radius * radius * 2.9);
      for (let i = 0; i < attempts; i++) {
        const angle = rand() * Math.PI * 2;
        const distance = Math.sqrt(rand()) * radius;
        const x = cx + Math.cos(angle) * distance + (rand() - 0.5) * 1.5;
        const z = cz + Math.sin(angle) * distance + (rand() - 0.5) * 1.5;
        if (Math.abs(x) > 72 || Math.abs(z) > 72) continue;
        if (Math.abs(x - pathCenter(z)) < 5.4) continue;
        if (Math.hypot(x - 2.15, z - 1.7) < 9) continue;
        if (Math.hypot(x - cx, z - cz) < 2 && rand() < 0.3) continue;
        if (rand() > 0.38) continue;
        stalks.push({ x, z, y: terrainHeight(x, z), scale: 0.82 + rand() * 0.58, rotation: rand() * Math.PI * 2, variant: Math.floor(rand() * 3) });
      }
    }
    return stalks;
  }, []);

  const placementsByVariant = useMemo(() => templates.map(template => data.filter(stalk => stalk.variant === template.variant)), [data, templates]);

  useLayoutEffect(() => {
    if (stemMeshes.current.length < templates.length) return;
    const stem = new THREE.Object3D();
    placementsByVariant.forEach((placements, variant) => {
      const stemMesh = stemMeshes.current[variant];
      const nodeMesh = nodeMeshes.current[variant];
      const branchMesh = branchMeshes.current[variant];
      const leafMesh = leafMeshes.current[variant];
      if (!stemMesh || !nodeMesh || !branchMesh || !leafMesh) return;
      placements.forEach((stalk, index) => {
        stem.position.set(stalk.x, stalk.y, stalk.z);
        stem.rotation.set(0, stalk.rotation, 0);
        stem.scale.setScalar(stalk.scale);
        stem.updateMatrix();
        stemMesh.setMatrixAt(index, stem.matrix);
        nodeMesh.setMatrixAt(index, stem.matrix);
        branchMesh.setMatrixAt(index, stem.matrix);
        leafMesh.setMatrixAt(index, stem.matrix);
      });
      for (const mesh of [stemMesh, nodeMesh, branchMesh, leafMesh]) {
        mesh.count = placements.length;
        mesh.instanceMatrix.needsUpdate = true;
      }
    });
  }, [placementsByVariant, templates.length]);

  return <group>
    {templates.map((template, index) => {
      const count = placementsByVariant[index].length;
      return <group key={template.name}>
        <instancedMesh ref={mesh => { stemMeshes.current[index] = mesh; }} args={[template.stem, template.stemMaterial, count]} castShadow receiveShadow />
        <instancedMesh ref={mesh => { nodeMeshes.current[index] = mesh; }} args={[template.nodes, template.nodeMaterial, count]} castShadow receiveShadow />
        <instancedMesh ref={mesh => { branchMeshes.current[index] = mesh; }} args={[template.branches, template.branchMaterial, count]} />
        <instancedMesh ref={mesh => { leafMeshes.current[index] = mesh; }} args={[template.leaves, template.leafMaterial, count]} />
      </group>;
    })}
  </group>;
}

function createGrassGeometry() {
  const geometry = new THREE.BufferGeometry();
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const base = new THREE.Color('#82985a');
  const tip = new THREE.Color('#b2ba78');
  const bladeCount = 5;
  const segments = 3;
  for (let blade = 0; blade < bladeCount; blade++) {
    const angle = (blade / bladeCount) * Math.PI * 2;
    const outwardX = Math.cos(angle);
    const outwardZ = Math.sin(angle);
    const sideX = -outwardZ;
    const sideZ = outwardX;
    const width = 0.11 + (blade % 2) * 0.018;
    const offset = positions.length / 3;
    for (let segment = 0; segment <= segments; segment++) {
      const t = segment / segments;
      const centerX = outwardX * 0.3 * t * t;
      const centerZ = outwardZ * 0.3 * t * t;
      const halfWidth = width * (1 - t) + 0.003;
      positions.push(centerX - sideX * halfWidth, t * 0.92, centerZ - sideZ * halfWidth);
      positions.push(centerX + sideX * halfWidth, t * 0.92, centerZ + sideZ * halfWidth);
      const color = base.clone().lerp(tip, t * 0.72);
      colors.push(color.r, color.g, color.b, color.r, color.g, color.b);
      if (segment < segments) {
        const a = offset + segment * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function ForestFloor() {
  const grass = useRef<THREE.InstancedMesh>(null);
  const leaves = useRef<THREE.InstancedMesh>(null);
  const rocks = useRef<THREE.InstancedMesh>(null);
  const grassGeometry = useMemo(() => createGrassGeometry(), []);
  const scatter = useMemo(() => {
    const rand = seededRandom(831);
    const blades: { x: number; z: number; y: number; size: number; rotation: number; color: THREE.Color }[] = [];
    const litter: { x: number; z: number; y: number; size: number; rotation: number; color: THREE.Color }[] = [];
    const stones: { x: number; z: number; y: number; size: number; rotation: number; color: THREE.Color }[] = [];
    const colors = ['#879d5d', '#789452', '#9ca968', '#6d894b', '#a8ad70'];
    for (let i = 0; i < 16000; i++) {
      const x = (rand() - 0.5) * (WORLD - 4);
      const z = (rand() - 0.5) * (WORLD - 4);
      if (Math.abs(x - pathCenter(z)) < 4.2) continue;
      const size = 0.14 + rand() * 0.4;
      blades.push({ x, z, y: terrainHeight(x, z), size, rotation: rand() * Math.PI * 2, color: new THREE.Color(colors[Math.floor(rand() * colors.length)]).multiplyScalar(0.94 + rand() * 0.12) });
      if (i < 3000) litter.push({ x: x + (rand() - 0.5) * 0.55, z: z + (rand() - 0.5) * 0.55, y: terrainHeight(x, z) + 0.025, size: 0.12 + rand() * 0.28, rotation: rand() * Math.PI, color: new THREE.Color(['#a88755', '#c2a96c', '#8e9a59', '#b69a61'][Math.floor(rand() * 4)]).multiplyScalar(0.9 + rand() * 0.16) });
      if (i < 300) stones.push({ x, z, y: terrainHeight(x, z), size: 0.13 + rand() * 0.3, rotation: rand() * Math.PI, color: new THREE.Color(['#b6ad96', '#c7b99c', '#9e9d88', '#aaa184'][Math.floor(rand() * 4)]) });
    }
    return { blades, litter, stones };
  }, []);

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    const place = (mesh: THREE.InstancedMesh | null, items: typeof scatter.blades, type: 'grass' | 'leaf' | 'rock') => {
      if (!mesh) return;
      items.forEach((item, index) => {
        dummy.position.set(item.x, item.y + (type === 'grass' ? 0.006 : item.size * (type === 'rock' ? 0.13 : 0.025)), item.z);
        dummy.rotation.set(type === 'leaf' ? -Math.PI / 2 : 0, item.rotation, type === 'leaf' ? (item.rotation % 0.4) : 0);
        if (type === 'grass') dummy.scale.set(item.size, item.size * 1.1, item.size);
        else if (type === 'leaf') dummy.scale.set(item.size * 0.55, item.size * 0.18, item.size);
        else dummy.scale.set(item.size * 1.35, item.size * 0.48, item.size);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
        mesh.setColorAt(index, item.color);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };
    place(grass.current, scatter.blades, 'grass');
    place(leaves.current, scatter.litter, 'leaf');
    place(rocks.current, scatter.stones, 'rock');
  }, [scatter]);

  return <>
    <instancedMesh ref={grass} args={[undefined, undefined, scatter.blades.length]}>
      <primitive object={grassGeometry} attach="geometry" /><meshStandardMaterial color="#ffffff" vertexColors roughness={0.88} side={THREE.DoubleSide} />
    </instancedMesh>
    <instancedMesh ref={leaves} args={[undefined, undefined, scatter.litter.length]} receiveShadow>
      <planeGeometry args={[1, 1]} /><meshStandardMaterial color="#ffffff" roughness={1} side={THREE.DoubleSide} />
    </instancedMesh>
    <instancedMesh ref={rocks} args={[undefined, undefined, scatter.stones.length]} castShadow receiveShadow>
      <icosahedronGeometry args={[1, 1]} /><meshStandardMaterial color="#ffffff" roughness={0.96} />
    </instancedMesh>
  </>;
}

type PlayerSample = { time: number; x: number; z: number; rotation: number };
type PlayerSnapshot = { id: string; name: string; x: number; z: number; rotation: number; samples: PlayerSample[] };
type ChatMessage = { id: string; name: string; text: string; sentAt: number };
type MovementInput = { forward: number; strafe: number };

function displayWandererName(name: string) {
  return name.replace(/^탐색자(?=\s|$)/u, '산책자');
}

function Wanderer({
  onMove,
  onPosition,
  startPosition,
  touchInput,
}: {
  onMove: () => void;
  onPosition: (x: number, z: number, rotation: number) => void;
  startPosition: { x: number; z: number };
  touchInput: MutableRefObject<MovementInput>;
}) {
  const { scene } = useGLTF('/models/characters/explorer.glb');
  const player = useRef<THREE.Group>(null);
  const keys = useRef(new Set<string>());
  const heading = useRef(0);
  const cameraYaw = useRef(0);
  const cameraPitch = useRef(0.28);
  const cameraDistance = useRef(8.5);
  const dragging = useRef(false);
  const previousPointer = useRef({ x: 0, y: 0 });
  const moved = useRef(false);
  const networkAccumulator = useRef(0);
  const networkDirty = useRef(false);
  const { camera, gl } = useThree();
  const model = useMemo(() => {
    const clone = scene.clone(true);
    clone.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(clone);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    clone.position.set(-center.x, -bounds.min.y, -center.z);
    clone.traverse(object => {
      if (object instanceof THREE.Mesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    return { clone, scale: 3.05 / Math.max(size.y, 0.001) };
  }, [scene]);
  useEffect(() => {
    if (!player.current) return;
    player.current.position.set(startPosition.x, terrainHeight(startPosition.x, startPosition.z), startPosition.z);
  }, [startPosition.x, startPosition.z]);

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select, [role="textbox"]'))) return;
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(event.code)) {
        event.preventDefault();
        keys.current.add(event.code);
      }
    };
    const up = (event: KeyboardEvent) => keys.current.delete(event.code);
    const clear = () => keys.current.clear();
    const pointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      dragging.current = true;
      previousPointer.current = { x: event.clientX, y: event.clientY };
      gl.domElement.setPointerCapture(event.pointerId);
    };
    const pointerMove = (event: PointerEvent) => {
      if (!dragging.current) return;
      const dx = event.clientX - previousPointer.current.x;
      const dy = event.clientY - previousPointer.current.y;
      previousPointer.current = { x: event.clientX, y: event.clientY };
      cameraYaw.current -= dx * 0.005;
      cameraPitch.current = THREE.MathUtils.clamp(cameraPitch.current + dy * 0.004, 0.08, 0.72);
    };
    const pointerUp = () => { dragging.current = false; };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      cameraDistance.current = THREE.MathUtils.clamp(cameraDistance.current + event.deltaY * 0.008, 3.5, 15);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clear);
    gl.domElement.addEventListener('pointerdown', pointerDown);
    gl.domElement.addEventListener('pointermove', pointerMove);
    gl.domElement.addEventListener('pointerup', pointerUp);
    gl.domElement.addEventListener('pointercancel', pointerUp);
    gl.domElement.addEventListener('wheel', wheel, { passive: false });
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clear);
      gl.domElement.removeEventListener('pointerdown', pointerDown);
      gl.domElement.removeEventListener('pointermove', pointerMove);
      gl.domElement.removeEventListener('pointerup', pointerUp);
      gl.domElement.removeEventListener('pointercancel', pointerUp);
      gl.domElement.removeEventListener('wheel', wheel);
    };
  }, [gl]);

  useFrame((_, delta) => {
    const group = player.current;
    if (!group) return;
    const input = keys.current;
    const touch = touchInput.current;
    const touchStrength = Math.min(Math.hypot(touch.forward, touch.strafe), 1);
    const forward = Number(input.has('KeyW') || input.has('ArrowUp')) - Number(input.has('KeyS') || input.has('ArrowDown')) + touch.forward;
    const strafe = Number(input.has('KeyD') || input.has('ArrowRight')) - Number(input.has('KeyA') || input.has('ArrowLeft')) + touch.strafe;
    if (forward || strafe) {
      networkDirty.current = true;
      const magnitude = Math.hypot(forward, strafe);
      const f = forward / magnitude;
      const s = strafe / magnitude;
      const speed = input.has('ShiftLeft') || input.has('ShiftRight') || touchStrength >= 0.82 ? 7.2 : 4.1;
      const dx = (-Math.sin(cameraYaw.current) * f + Math.cos(cameraYaw.current) * s) * speed * delta;
      const dz = (-Math.cos(cameraYaw.current) * f - Math.sin(cameraYaw.current) * s) * speed * delta;
      group.position.x = THREE.MathUtils.clamp(group.position.x + dx, -PLAYER_WORLD_LIMIT, PLAYER_WORLD_LIMIT);
      group.position.z = THREE.MathUtils.clamp(group.position.z + dz, -PLAYER_WORLD_LIMIT, PLAYER_WORLD_LIMIT);
      heading.current = Math.atan2(dx, dz);
      const angleDelta = THREE.MathUtils.euclideanModulo(heading.current - group.rotation.y + Math.PI, Math.PI * 2) - Math.PI;
      group.rotation.y += angleDelta * (1 - Math.exp(-12 * delta));
      group.position.y = terrainHeight(group.position.x, group.position.z);
      if (!moved.current) { moved.current = true; onMove(); }
    }
    networkAccumulator.current += Math.min(delta, 0.1);
    if (networkDirty.current && networkAccumulator.current >= 1 / 15) {
      networkAccumulator.current = 0;
      networkDirty.current = false;
      onPosition(group.position.x, group.position.z, group.rotation.y);
    }
    const focus = new THREE.Vector3(group.position.x, group.position.y + 1.55, group.position.z);
    const horizontal = cameraDistance.current * Math.cos(cameraPitch.current);
    const desired = new THREE.Vector3(
      focus.x + Math.sin(cameraYaw.current) * horizontal,
      focus.y + cameraDistance.current * Math.sin(cameraPitch.current),
      focus.z + Math.cos(cameraYaw.current) * horizontal,
    );
    camera.position.lerp(desired, 1 - Math.exp(-5 * delta));
    camera.lookAt(focus);
  });

  return <group ref={player} position={[startPosition.x, terrainHeight(startPosition.x, startPosition.z), startPosition.z]} scale={model.scale} dispose={null}>
    <primitive object={model.clone} />
    <Html position={[0, 1.15, 0]} center distanceFactor={12} zIndexRange={[10, 0]} style={{ pointerEvents: 'none', whiteSpace: 'nowrap' }}>
      <span className="player-name-tag">나</span>
    </Html>
  </group>;
}

function RemoteWanderer({ player }: { player: PlayerSnapshot }) {
  const { scene } = useGLTF('/models/characters/explorer.glb');
  const group = useRef<THREE.Group>(null);
  const model = useMemo(() => {
    const clone = scene.clone(true);
    clone.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(clone);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    clone.position.set(-center.x, -bounds.min.y, -center.z);
    clone.traverse(object => {
      if (object instanceof THREE.Mesh) { object.castShadow = true; object.receiveShadow = true; }
    });
    return { clone, scale: 3.05 / Math.max(size.y, 0.001) };
  }, [scene]);
  useFrame(() => {
    if (!group.current) return;
    const samples = player.samples;
    const playbackTime = performance.now() - 100;
    let left = samples[0];
    let right = samples[samples.length - 1];
    for (let index = 1; index < samples.length; index++) {
      if (samples[index].time >= playbackTime) {
        left = samples[index - 1];
        right = samples[index];
        break;
      }
    }
    const span = Math.max(right.time - left.time, 1);
    const alpha = THREE.MathUtils.clamp((playbackTime - left.time) / span, 0, 1);
    const x = THREE.MathUtils.lerp(left.x, right.x, alpha);
    const z = THREE.MathUtils.lerp(left.z, right.z, alpha);
    const angleDelta = THREE.MathUtils.euclideanModulo(right.rotation - left.rotation + Math.PI, Math.PI * 2) - Math.PI;
    const rotation = left.rotation + angleDelta * alpha;
    group.current.position.set(x, terrainHeight(x, z), z);
    group.current.rotation.y = rotation;
  });
  return <group ref={group} position={[player.x, terrainHeight(player.x, player.z), player.z]} scale={model.scale} dispose={null}>
    <primitive object={model.clone} />
    <Html position={[0, 1.15, 0]} center distanceFactor={12} zIndexRange={[10, 0]} style={{ pointerEvents: 'none', whiteSpace: 'nowrap' }}>
      <span className="player-name-tag">{displayWandererName(player.name)}</span>
    </Html>
  </group>;
}

function Scene({
  onPlayerMove,
  onPosition,
  remotePlayers,
  startPosition,
  touchInput,
}: {
  onPlayerMove: () => void;
  onPosition: (x: number, z: number, rotation: number) => void;
  remotePlayers: PlayerSnapshot[];
  startPosition: { x: number; z: number };
  touchInput: MutableRefObject<MovementInput>;
}) {
  return <>
    <color attach="background" args={['#899a80']} />
    <fog attach="fog" args={['#899a80', 55, 178]} />
    <ambientLight intensity={0.48} color="#dce4c9" />
    <hemisphereLight args={['#dce8d5', '#3d4931', 1.05]} />
    <directionalLight position={[-35, 48, 24]} intensity={2.35} color="#ffe9bd" castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-88} shadow-camera-right={88} shadow-camera-top={88} shadow-camera-bottom={-88} shadow-bias={-0.00018} shadow-normalBias={0.025} />
    <BlenderWorldMap /><ForestFloor /><BambooGroves />
    <Suspense fallback={null}>
      <Wanderer onMove={onPlayerMove} onPosition={onPosition} startPosition={startPosition} touchInput={touchInput} />
      {remotePlayers.map(player => <RemoteWanderer key={player.id} player={player} />)}
    </Suspense>
  </>;
}

function App() {
  const [hasMoved, setHasMoved] = useState(false);
  const [connection, setConnection] = useState<'solo' | 'connecting' | 'connected' | 'offline'>('solo');
  const [joinRequest, setJoinRequest] = useState<{ roomName: string; attempt: number } | null>(null);
  const [serverPickerOpen, setServerPickerOpen] = useState(false);
  const [playerIds, setPlayerIds] = useState<string[]>([]);
  const playersRef = useRef(new Map<string, PlayerSnapshot>());
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [startPosition, setStartPosition] = useState({ x: 2.15, z: 1.7 });
  const touchInput = useRef<MovementInput>({ forward: 0, strafe: 0 });
  const joystickPointer = useRef<number | null>(null);
  const [joystickVisual, setJoystickVisual] = useState({ x: 0, y: 0 });
  const roomRef = useRef<Room<BambooWorldState> | null>(null);
  const selfSpawned = useRef(false);
  const intentionalLeaveRef = useRef(false);
  const markMoved = useCallback(() => setHasMoved(true), []);
  useEffect(() => {
    if (!joinRequest) return;
    let active = true;
    let joinedRoom: Room<BambooWorldState> | undefined;
    const connect = async () => {
      let connectedRoom: Room<BambooWorldState>;
      try {
        const endpoint = import.meta.env.VITE_MULTIPLAYER_URL || 'http://localhost:2567';
        const client = new Client(endpoint);
        connectedRoom = await client.joinOrCreate<BambooWorldState>(joinRequest.roomName);
      } catch (error) {
        console.error('Could not connect to Bamboo World multiplayer server.', error);
        if (active) setConnection('offline');
        return;
      }
      joinedRoom = connectedRoom;
      if (!active) { await connectedRoom.leave(); return; }
      roomRef.current = connectedRoom;
      intentionalLeaveRef.current = false;
      setConnection('connected');
      setServerPickerOpen(false);
      connectedRoom.onLeave(() => {
        if (active && !intentionalLeaveRef.current) {
          roomRef.current = null;
          setConnection('offline');
        }
      });
      connectedRoom.onMessage('chat', (message: ChatMessage) => {
        if (typeof message.text !== 'string' || typeof message.name !== 'string') return;
        setChatMessages(current => [...current, message].slice(-6));
      });
      try {
        const callbacks = Callbacks.get(connectedRoom);
        const observedPlayers = new Set<string>();
        const syncPlayer = (player: NetworkPlayer, id: string) => {
          if (id === connectedRoom.sessionId) {
            if (!selfSpawned.current) {
              selfSpawned.current = true;
              setStartPosition({ x: player.x, z: player.z });
            }
            return;
          }
          const now = performance.now();
          const existing = playersRef.current.get(id);
          if (existing) {
            if (existing.x === player.x && existing.z === player.z && existing.rotation === player.rotation && existing.name === player.name) return;
            existing.name = player.name;
            existing.x = player.x;
            existing.z = player.z;
            existing.rotation = player.rotation;
            existing.samples.push({ time: now, x: player.x, z: player.z, rotation: player.rotation });
            if (existing.samples.length > 8) existing.samples.shift();
          } else {
            const first = { time: now - 100, x: player.x, z: player.z, rotation: player.rotation };
            const latest = { time: now, x: player.x, z: player.z, rotation: player.rotation };
            playersRef.current.set(id, { id, name: player.name, x: player.x, z: player.z, rotation: player.rotation, samples: [first, latest] });
            setPlayerIds([...playersRef.current.keys()]);
          }
        };
        const observePlayer = (player: NetworkPlayer, id: string) => {
          syncPlayer(player, id);
          if (id !== connectedRoom.sessionId && !observedPlayers.has(id)) {
            observedPlayers.add(id);
            callbacks.onChange(player, () => syncPlayer(player, id));
          }
        };
        callbacks.onAdd('players', observePlayer);
        callbacks.onRemove('players', (_player, id) => {
          observedPlayers.delete(id);
          playersRef.current.delete(id);
          setPlayerIds([...playersRef.current.keys()]);
        });
        connectedRoom.state.players.forEach(observePlayer);
      } catch (error) {
        console.error('Multiplayer room joined, but player synchronization could not be initialized.', error);
      }
    };
    void connect();
    return () => {
      active = false;
      roomRef.current = null;
      if (joinedRoom) void joinedRoom.leave();
    };
  }, [joinRequest]);
  const chooseServer = useCallback((roomName: string) => {
    setConnection('connecting');
    setJoinRequest(current => ({ roomName, attempt: (current?.attempt ?? 0) + 1 }));
  }, []);
  const returnToSolo = useCallback(() => {
    intentionalLeaveRef.current = true;
    roomRef.current = null;
    playersRef.current.clear();
    setPlayerIds([]);
    setChatMessages([]);
    setJoinRequest(null);
    setConnection('solo');
  }, []);
  const publishPosition = useCallback((x: number, z: number, rotation: number) => {
    roomRef.current?.send('move', { x, z, rotation });
  }, []);
  const remotePlayers = useMemo(() => playerIds.flatMap(id => {
    const player = playersRef.current.get(id);
    return player ? [player] : [];
  }), [playerIds]);
  const sendChat = useCallback((event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = chatText.trim().slice(0, 160);
    if (!text || !roomRef.current) return;
    roomRef.current.send('chat', { text });
    setChatText('');
  }, [chatText]);
  const updateJoystick = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (joystickPointer.current !== event.pointerId) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const radius = bounds.width * 0.34;
    const dx = event.clientX - (bounds.left + bounds.width / 2);
    const dy = event.clientY - (bounds.top + bounds.height / 2);
    const length = Math.hypot(dx, dy);
    const deadZone = 0.12;
    const radialStrength = Math.min(length / radius, 1);
    const inputStrength = Math.max(0, (radialStrength - deadZone) / (1 - deadZone));
    touchInput.current.strafe = length > 0 ? (dx / length) * inputStrength : 0;
    touchInput.current.forward = length > 0 ? (-dy / length) * inputStrength : 0;
    setJoystickVisual({ x: touchInput.current.strafe * 23, y: -touchInput.current.forward * 23 });
  }, []);
  const startJoystick = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    joystickPointer.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    updateJoystick(event);
  }, [updateJoystick]);
  const stopJoystick = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (joystickPointer.current !== event.pointerId) return;
    joystickPointer.current = null;
    touchInput.current.forward = 0;
    touchInput.current.strafe = 0;
    setJoystickVisual({ x: 0, y: 0 });
  }, []);
  return <main className="world-shell">
    <Canvas shadows dpr={[1, 1.5]} camera={{ position: [17, 18, 25], fov: 52, near: 0.1, far: 240 }}>
      <Scene onPlayerMove={markMoved} onPosition={publishPosition} remotePlayers={remotePlayers} startPosition={startPosition} touchInput={touchInput} />
    </Canvas>
    <div className="mobile-controls" aria-label="모바일 이동 조작">
      <div className="mobile-joystick" role="application" aria-label="움직일 방향을 조작하세요" onPointerDown={startJoystick} onPointerMove={updateJoystick} onPointerUp={stopJoystick} onPointerCancel={stopJoystick} onLostPointerCapture={stopJoystick}>
        <span className="joystick-knob" style={{ transform: `translate(${joystickVisual.x}px, ${joystickVisual.y}px)` }}>●</span>
        <small className="joystick-hint">끝까지 밀면 뛰기</small>
      </div>
    </div>
    <header className="world-brand"><span className="brand-mark">竹</span><div><strong>BAMBOO</strong><small>대나무숲 · 첫 번째 산책</small></div></header>
    <div className="world-status">
      <span className={`status-dot ${connection}`} />
      <span className="status-copy">{connection === 'connected' ? '온라인 · 숲을 탐험하고 있어요' : connection === 'connecting' ? '숲에 연결 중…' : connection === 'offline' ? '서버 연결 실패' : '혼자 산책 중'}</span>
      {connection === 'connected' && <span className="status-player-count"><i /> 함께 걷는 사람 {remotePlayers.length}명</span>}
      {(connection === 'solo' || connection === 'offline') && <button className="status-action" onClick={() => setServerPickerOpen(true)}>서버 선택</button>}
      {connection === 'connected' && <button className="status-action" onClick={returnToSolo}>혼자 산책</button>}
    </div>
    <section className={`world-caption${hasMoved ? ' is-hidden' : ''}`}><span className="caption-kicker">A QUIET PLACE TO WANDER</span><h1>천천히 걸으며,<br /><em>이야기를 발견하세요.</em></h1><p>대나무 사이로 난 오솔길을 따라 숲을 둘러보세요.</p></section>
    {connection === 'connected' && <aside className="world-chat" aria-label="숲 속 채팅">
      <div className="chat-heading"><span>숲 속 대화</span><small>{connection === 'connected' ? '실시간' : '연결 대기 중'}</small></div>
      <div className="chat-messages" aria-live="polite">
        {chatMessages.length === 0 ? <p className="chat-empty">첫 인사를 남겨보세요.</p> : chatMessages.map((message, index) => <p className="chat-message" key={`${message.id}-${message.sentAt}-${index}`}><b>{message.id === roomRef.current?.sessionId ? '나' : displayWandererName(message.name)}</b><span>{message.text}</span></p>)}
      </div>
      <form onSubmit={sendChat} className="chat-form">
        <input value={chatText} onChange={event => setChatText(event.target.value.slice(0, 160))} maxLength={160} placeholder={connection === 'connected' ? '조용히 한마디…' : '서버 연결 후 채팅 가능'} disabled={connection !== 'connected'} aria-label="채팅 메시지" />
        <button type="submit" disabled={connection !== 'connected' || !chatText.trim()}>보내기</button>
      </form>
    </aside>}
    {serverPickerOpen && <div className="server-picker-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setServerPickerOpen(false); }}>
      <section className="server-picker" role="dialog" aria-modal="true" aria-labelledby="server-picker-title">
        <button className="server-picker-close" onClick={() => setServerPickerOpen(false)} aria-label="닫기">×</button>
        <span className="caption-kicker">BAMBOO WORLD</span>
        <h2 id="server-picker-title">함께 걸을 숲을 선택하세요</h2>
        <p>서버에 입장하면 같은 숲에 있는 플레이어와 만날 수 있어요.</p>
        <button className="server-option" onClick={() => chooseServer('bamboo_forest')} disabled={connection === 'connecting'}>
          <span className="server-option-icon">竹</span>
          <span className="server-option-copy"><b>대나무숲 01</b><small>공개 서버 · 최대 10명</small></span>
          <span className="server-option-enter">{connection === 'connecting' ? '접속 중…' : connection === 'offline' ? '다시 연결' : '입장하기'}</span>
        </button>
      </section>
    </div>}
    <div className="world-controls"><span><b>W A S D</b> 카메라 방향 이동</span><span><b>Shift</b> 달리기</span><span><b>마우스 드래그</b> 시점 회전</span><span><b>스크롤</b> 거리 조절</span><span className="live-label">WORLD PREVIEW</span></div>
    <div className="world-vignette" />
  </main>;
}

export default App;
