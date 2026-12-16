import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Callbacks, Client, type Room } from '@colyseus/sdk';
import { Html, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import type { BambooWorldState, NetworkPlayer } from './shared/worldState';
import { PLAYER_WORLD_LIMIT, WORLD_SIZE } from './shared/worldConstants';
import './App.css';

const WORLD = WORLD_SIZE;

function terrainHeight(x: number, z: number) {
  return 0.58 * Math.sin(x * 0.043) * Math.cos(z * 0.037) + 0.34 * Math.sin((x + z) * 0.073) + 0.16 * Math.cos(x * 0.12 + z * 0.08);
}

function pathCenter(z: number) {
  return Math.sin(z * 0.052) * 7 + Math.sin(z * 0.115) * 2;
}

function seededRandom(initial: number) {
  let seed = initial;
  return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
}

function Terrain() {
  const geometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(WORLD, WORLD, 190, 190);
    const pos = geo.attributes.position;
    const colors: number[] = [];
    const base = new THREE.Color();
    const grass = new THREE.Color('#66754a');
    const soil = new THREE.Color('#65543c');
    const moss = new THREE.Color('#778052');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = -pos.getY(i);
      const y = terrainHeight(x, z);
      // PlaneGeometry's local Z becomes world Y after the rotation below.
      pos.setZ(i, y);
      const variation = Math.sin(x * 0.29 + Math.cos(z * 0.18)) * Math.cos(z * 0.31) * 0.055;
      const blend = 0.5 + 0.5 * Math.sin(x * 0.08) * Math.cos(z * 0.095) + variation;
      base.copy(grass).lerp(moss, THREE.MathUtils.clamp(blend * 0.45, 0, 0.45));
      const pathDistance = Math.abs(x - pathCenter(z));
      if (pathDistance < 2.9) base.lerp(soil, 1 - THREE.MathUtils.smoothstep(pathDistance, 2.25, 2.9));
      base.multiplyScalar(0.94 + variation * 0.7);
      colors.push(base.r, base.g, base.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }, []);
  return <mesh geometry={geometry} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
    <meshStandardMaterial vertexColors roughness={0.96} metalness={0} />
  </mesh>;
}

function Path() {
  const geometry = useMemo(() => {
    const rand = seededRandom(1917);
    const vertices: number[] = [];
    const indices: number[] = [];
    const color = new THREE.Color();
    const colors: number[] = [];
    const steps = 360;
    for (let i = 0; i <= steps; i++) {
      const z = -WORLD / 2 + (WORLD * i) / steps;
      const center = pathCenter(z);
      const width = 3.6 + Math.sin(z * 0.12) * 0.45 + (rand() - 0.5) * 0.18;
      for (const side of [-1, 1]) {
        const x = center + side * width * (0.5 + (rand() - 0.5) * 0.07);
        vertices.push(x, terrainHeight(x, z) + 0.035, z);
        const tint = 0.9 + rand() * 0.19;
        color.set('#8c7655').multiplyScalar(tint);
        colors.push(color.r, color.g, color.b);
      }
      if (i < steps) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }, []);
  return <mesh geometry={geometry} receiveShadow>
    <meshStandardMaterial vertexColors roughness={1} side={THREE.DoubleSide} />
  </mesh>;
}

type BambooTransform = { x: number; z: number; y: number; height: number; radius: number; leanX: number; leanZ: number; rotation: number; color: THREE.Color };

function BambooGroves() {
  const culms = useRef<THREE.InstancedMesh>(null);
  const nodes = useRef<THREE.InstancedMesh>(null);
  const branches = useRef<THREE.InstancedMesh>(null);
  const leaves = useRef<THREE.InstancedMesh>(null);
  const data = useMemo(() => {
    const rand = seededRandom(4821);
    const mapScale = WORLD / 150;
    const clusters: [number, number, number][] = [
      [-43, -42, 15], [-14, -48, 12], [29, -40, 16],
      [-46, 13, 15], [-12, 35, 13], [35, 27, 17], [-3, -1, 12],
    ].map(([x, z, radius]) => [x * mapScale, z * mapScale, radius]);
    const colors = ['#557443', '#68834b', '#789257', '#4e6d3e', '#84965d'].map(c => new THREE.Color(c));
    const stalks: BambooTransform[] = [];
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
        const color = colors[Math.floor(rand() * colors.length)].clone().multiplyScalar(0.92 + rand() * 0.15);
        stalks.push({ x, z, y: terrainHeight(x, z), height: 9 + rand() * 7.5, radius: 0.085 + rand() * 0.045, leanX: (rand() - 0.5) * 0.12, leanZ: (rand() - 0.5) * 0.12, rotation: rand() * Math.PI * 2, color });
      }
    }
    return stalks;
  }, []);

  const internodeHeights = useMemo(() => data.map(stalk => {
    const step = 1.45 + (stalk.height - 9) * 0.035;
    const heights: number[] = [];
    for (let h = step; h < stalk.height - 0.5; h += step) heights.push(h);
    return heights;
  }), [data]);

  const stemGeometry = useMemo(() => {
    const geometry = new THREE.CylinderGeometry(0.12, 0.145, 1, 24, 36, false);
    const positions = geometry.attributes.position;
    const colors: number[] = [];
    const color = new THREE.Color();
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i);
      const y = positions.getY(i) + 0.5;
      const z = positions.getZ(i);
      const angle = Math.atan2(z, x);
      const fiber = 0.94 + 0.035 * Math.sin(angle * 37 + 1.2) + 0.018 * Math.sin(angle * 91 + y * 7);
      const nodeBand = Math.max(0, Math.cos((y * 7.2 + 0.02) * Math.PI * 2)) ** 16 * 0.12;
      color.setRGB(fiber + nodeBand, fiber + nodeBand, fiber + nodeBand);
      colors.push(color.r, color.g, color.b);
      const taper = 1 - y * 0.075 + Math.sin(y * Math.PI * 14) * 0.008;
      positions.setXYZ(i, x * taper, positions.getY(i), z * taper);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    return geometry;
  }, []);

  const leafGeometry = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    const positions: number[] = [];
    const indices: number[] = [];
    const colors: number[] = [];
    const rows = 8;
    for (let row = 0; row <= rows; row++) {
      const t = row / rows;
      const width = 0.14 * Math.sin(Math.PI * t) ** 0.8;
      const bend = 0.12 * Math.sin(Math.PI * t);
      positions.push(-width, t, bend, 0, t, bend + 0.025, width, t, bend);
      const shade = 0.84 + 0.16 * Math.sin(Math.PI * t);
      for (let side = 0; side < 3; side++) colors.push(shade * (side === 1 ? 1.1 : 1), shade * (side === 1 ? 1.1 : 1), shade * (side === 1 ? 1.1 : 1));
      if (row < rows) {
        const a = row * 3;
        indices.push(a, a + 1, a + 3, a + 1, a + 4, a + 3, a + 1, a + 2, a + 4, a + 2, a + 5, a + 4);
      }
    }
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
  }, []);

  const fiberTexture = useMemo(() => {
    const width = 128;
    const height = 256;
    const pixels = new Uint8Array(width * height * 4);
    const rand = seededRandom(9201);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const stripe = Math.sin((x / width) * Math.PI * 2 * 21 + Math.sin(x * 0.17) * 0.35);
        const fleck = (rand() - 0.5) * 13;
        const value = THREE.MathUtils.clamp(221 + stripe * 8 + fleck, 180, 255);
        const offset = (y * width + x) * 4;
        pixels[offset] = value;
        pixels[offset + 1] = value;
        pixels[offset + 2] = value;
        pixels[offset + 3] = 255;
      }
    }
    const texture = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(1.3, 1);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return texture;
  }, []);

  useLayoutEffect(() => {
    if (!culms.current || !nodes.current || !branches.current || !leaves.current) return;
    const culmMesh = culms.current;
    const nodeMesh = nodes.current;
    const branchMesh = branches.current;
    const leafMesh = leaves.current;
    const stem = new THREE.Object3D();
    const node = new THREE.Object3D();
    const branch = new THREE.Object3D();
    const leaf = new THREE.Object3D();
    let nodeIndex = 0;
    let branchIndex = 0;
    let leafIndex = 0;
    data.forEach((stalk, stalkIndex) => {
      stem.position.set(stalk.x, stalk.y + stalk.height / 2, stalk.z);
      stem.rotation.set(stalk.leanX, stalk.rotation, stalk.leanZ);
      stem.scale.set(stalk.radius / 0.12, stalk.height, stalk.radius / 0.12);
      stem.updateMatrix();
      culmMesh.setMatrixAt(stalkIndex, stem.matrix);
      culmMesh.setColorAt(stalkIndex, stalk.color);
      for (const h of internodeHeights[stalkIndex]) {
        node.position.set(stalk.x, stalk.y + h, stalk.z);
        node.rotation.set(stalk.leanX, stalk.rotation, stalk.leanZ);
        node.scale.set(stalk.radius / 0.12, 1, stalk.radius / 0.12);
        node.updateMatrix();
        nodeMesh.setMatrixAt(nodeIndex, node.matrix);
        nodeMesh.setColorAt(nodeIndex++, stalk.color.clone().multiplyScalar(1.16));
        if (h > stalk.height * 0.48) {
          for (let j = 0; j < 3; j++) {
            const angle = stalk.rotation + j * 2.1 + (stalk.x * 0.11);
            const direction = new THREE.Vector3(Math.cos(angle) * (0.72 + j * 0.12), 0.68 + j * 0.13, Math.sin(angle) * (0.72 + j * 0.12)).normalize();
            if (j === 0) {
              branch.position.set(stalk.x, stalk.y + h + 0.22, stalk.z);
              branch.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
              branch.scale.set(stalk.radius * 0.2, 0.9 + j * 0.14, stalk.radius * 0.2);
              branch.position.addScaledVector(direction, (0.9 + j * 0.14) * 0.5);
              branch.updateMatrix();
              branchMesh.setMatrixAt(branchIndex, branch.matrix);
              branchMesh.setColorAt(branchIndex++, stalk.color.clone().multiplyScalar(0.8));
            }
            const tip = new THREE.Vector3(stalk.x, stalk.y + h + 0.2, stalk.z).addScaledVector(direction, 0.48 + j * 0.13);
            const leafDirection = direction.clone().add(new THREE.Vector3(Math.cos(angle + j) * 0.5, 0.2 - j * 0.08, Math.sin(angle + j) * 0.5)).normalize();
            leaf.position.copy(tip);
            leaf.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), leafDirection);
            leaf.rotateY(j * 0.11);
            leaf.scale.set(0.78 + j * 0.1, 0.9 + ((nodeIndex + j) % 4) * 0.13, 0.78 + j * 0.1);
            leaf.updateMatrix();
            leafMesh.setMatrixAt(leafIndex, leaf.matrix);
            leafMesh.setColorAt(leafIndex++, new THREE.Color(j === 1 ? '#7a9654' : '#587843').multiplyScalar(0.88 + ((nodeIndex + j) % 5) * 0.045));
          }
        }
      }
    });
    culmMesh.instanceMatrix.needsUpdate = true;
    nodeMesh.instanceMatrix.needsUpdate = true;
    branchMesh.instanceMatrix.needsUpdate = true;
    leafMesh.instanceMatrix.needsUpdate = true;
    if (culmMesh.instanceColor) culmMesh.instanceColor.needsUpdate = true;
    if (nodeMesh.instanceColor) nodeMesh.instanceColor.needsUpdate = true;
    if (branchMesh.instanceColor) branchMesh.instanceColor.needsUpdate = true;
    if (leafMesh.instanceColor) leafMesh.instanceColor.needsUpdate = true;
  }, [data, internodeHeights]);

  const nodeCount = internodeHeights.reduce((sum, heights) => sum + heights.length, 0);
  const branchCount = internodeHeights.reduce((sum, heights, index) => sum + heights.filter(h => h > data[index].height * 0.48).length, 0);
  const leafCount = branchCount * 3;
  return <>
    <instancedMesh ref={culms} args={[undefined, undefined, data.length]} castShadow receiveShadow>
      <primitive object={stemGeometry} attach="geometry" />
      <meshStandardMaterial map={fiberTexture} color="#ffffff" roughness={0.56} metalness={0.01} vertexColors />
    </instancedMesh>
    <instancedMesh ref={nodes} args={[undefined, undefined, nodeCount]} castShadow>
      <torusGeometry args={[0.132, 0.026, 8, 18]} />
      <meshStandardMaterial color="#ffffff" roughness={0.52} vertexColors />
    </instancedMesh>
    <instancedMesh ref={branches} args={[undefined, undefined, branchCount]}>
      <cylinderGeometry args={[0.022, 0.038, 1, 7]} />
      <meshStandardMaterial color="#ffffff" roughness={0.69} vertexColors />
    </instancedMesh>
    <instancedMesh ref={leaves} args={[undefined, undefined, leafCount]}>
      <primitive object={leafGeometry} attach="geometry" />
      <meshStandardMaterial color="#ffffff" roughness={0.72} vertexColors side={THREE.DoubleSide} />
    </instancedMesh>
  </>;
}

function ForestFloor() {
  const grass = useRef<THREE.InstancedMesh>(null);
  const leaves = useRef<THREE.InstancedMesh>(null);
  const rocks = useRef<THREE.InstancedMesh>(null);
  const scatter = useMemo(() => {
    const rand = seededRandom(831);
    const blades: { x: number; z: number; y: number; size: number; rotation: number; color: THREE.Color }[] = [];
    const litter: { x: number; z: number; y: number; size: number; rotation: number; color: THREE.Color }[] = [];
    const stones: { x: number; z: number; y: number; size: number; rotation: number; color: THREE.Color }[] = [];
    const colors = ['#79864d', '#627947', '#8c8c55', '#536d40'];
    for (let i = 0; i < 16000; i++) {
      const x = (rand() - 0.5) * (WORLD - 4);
      const z = (rand() - 0.5) * (WORLD - 4);
      if (Math.abs(x - pathCenter(z)) < 4.2) continue;
      const size = 0.14 + rand() * 0.4;
      blades.push({ x, z, y: terrainHeight(x, z), size, rotation: rand() * Math.PI * 2, color: new THREE.Color(colors[Math.floor(rand() * colors.length)]).multiplyScalar(0.8 + rand() * 0.35) });
      if (i < 3000) litter.push({ x: x + (rand() - 0.5) * 0.55, z: z + (rand() - 0.5) * 0.55, y: terrainHeight(x, z) + 0.025, size: 0.12 + rand() * 0.28, rotation: rand() * Math.PI, color: new THREE.Color(rand() > 0.5 ? '#95744c' : '#b19a65').multiplyScalar(0.82 + rand() * 0.3) });
      if (i < 300) stones.push({ x, z, y: terrainHeight(x, z), size: 0.18 + rand() * 0.48, rotation: rand() * Math.PI, color: new THREE.Color(rand() > 0.5 ? '#777769' : '#8a826e') });
    }
    return { blades, litter, stones };
  }, []);

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    const place = (mesh: THREE.InstancedMesh | null, items: typeof scatter.blades, type: 'grass' | 'leaf' | 'rock') => {
      if (!mesh) return;
      items.forEach((item, index) => {
        dummy.position.set(item.x, item.y + (type === 'grass' ? item.size * 0.32 : item.size * (type === 'rock' ? 0.23 : 0.08)), item.z);
        dummy.rotation.set(type === 'leaf' ? -Math.PI / 2 : 0, item.rotation, type === 'leaf' ? (item.rotation % 0.4) : 0);
        if (type === 'grass') dummy.scale.set(item.size * 0.46, item.size, item.size * 0.46);
        else if (type === 'leaf') dummy.scale.set(item.size * 0.55, item.size * 0.18, item.size);
        else dummy.scale.set(item.size * 1.35, item.size * 0.68, item.size);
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
      <coneGeometry args={[0.7, 1, 4]} /><meshStandardMaterial color="#ffffff" vertexColors roughness={1} />
    </instancedMesh>
    <instancedMesh ref={leaves} args={[undefined, undefined, scatter.litter.length]} receiveShadow>
      <planeGeometry args={[1, 1]} /><meshStandardMaterial color="#ffffff" vertexColors roughness={1} side={THREE.DoubleSide} />
    </instancedMesh>
    <instancedMesh ref={rocks} args={[undefined, undefined, scatter.stones.length]} castShadow receiveShadow>
      <dodecahedronGeometry args={[1, 1]} /><meshStandardMaterial color="#ffffff" vertexColors roughness={0.96} />
    </instancedMesh>
  </>;
}

type PlayerSample = { time: number; x: number; z: number; rotation: number };
type PlayerSnapshot = { id: string; name: string; x: number; z: number; rotation: number; samples: PlayerSample[] };
type ChatMessage = { id: string; name: string; text: string; sentAt: number };

function Wanderer({
  onMove,
  onPosition,
  startPosition,
}: {
  onMove: () => void;
  onPosition: (x: number, z: number, rotation: number) => void;
  startPosition: { x: number; z: number };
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
  const [firstPerson, setFirstPerson] = useState(false);
  const firstPersonRef = useRef(false);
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
      if (event.code === 'KeyV' && !event.repeat) {
        firstPersonRef.current = !firstPersonRef.current;
        setFirstPerson(firstPersonRef.current);
        return;
      }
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
    const forward = Number(input.has('KeyW') || input.has('ArrowUp')) - Number(input.has('KeyS') || input.has('ArrowDown'));
    const strafe = Number(input.has('KeyD') || input.has('ArrowRight')) - Number(input.has('KeyA') || input.has('ArrowLeft'));
    if (forward || strafe) {
      networkDirty.current = true;
      const magnitude = Math.hypot(forward, strafe);
      const f = forward / magnitude;
      const s = strafe / magnitude;
      const speed = input.has('ShiftLeft') || input.has('ShiftRight') ? 7.2 : 4.1;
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
    if (firstPersonRef.current) {
      const eye = new THREE.Vector3(group.position.x, group.position.y + 2.35, group.position.z);
      const viewDirection = new THREE.Vector3(
        -Math.sin(cameraYaw.current) * Math.cos(cameraPitch.current),
        -Math.sin(cameraPitch.current),
        -Math.cos(cameraYaw.current) * Math.cos(cameraPitch.current),
      );
      camera.position.lerp(eye, 1 - Math.exp(-12 * delta));
      camera.lookAt(eye.clone().add(viewDirection));
    } else {
      const focus = new THREE.Vector3(group.position.x, group.position.y + 1.55, group.position.z);
      const horizontal = cameraDistance.current * Math.cos(cameraPitch.current);
      const desired = new THREE.Vector3(
        focus.x + Math.sin(cameraYaw.current) * horizontal,
        focus.y + cameraDistance.current * Math.sin(cameraPitch.current),
        focus.z + Math.cos(cameraYaw.current) * horizontal,
      );
      camera.position.lerp(desired, 1 - Math.exp(-5 * delta));
      camera.lookAt(focus);
    }
  });

  return <group ref={player} visible={!firstPerson} position={[startPosition.x, terrainHeight(startPosition.x, startPosition.z), startPosition.z]} scale={model.scale} dispose={null}>
    <primitive object={model.clone} />
    {!firstPerson && <Html position={[0, 1.15, 0]} center distanceFactor={12} zIndexRange={[10, 0]} style={{ pointerEvents: 'none', whiteSpace: 'nowrap' }}>
      <span className="player-name-tag">나</span>
    </Html>}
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
      <span className="player-name-tag">{player.name}</span>
    </Html>
  </group>;
}

function Scene({
  onPlayerMove,
  onPosition,
  remotePlayers,
  startPosition,
}: {
  onPlayerMove: () => void;
  onPosition: (x: number, z: number, rotation: number) => void;
  remotePlayers: PlayerSnapshot[];
  startPosition: { x: number; z: number };
}) {
  return <>
    <color attach="background" args={['#899a80']} />
    <fog attach="fog" args={['#899a80', 55, 178]} />
    <ambientLight intensity={0.48} color="#dce4c9" />
    <hemisphereLight args={['#dce8d5', '#3d4931', 1.05]} />
    <directionalLight position={[-35, 48, 24]} intensity={2.35} color="#ffe9bd" castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-88} shadow-camera-right={88} shadow-camera-top={88} shadow-camera-bottom={-88} shadow-bias={-0.00018} shadow-normalBias={0.025} />
    <Terrain /><Path /><ForestFloor /><BambooGroves />
    <Suspense fallback={null}>
      <Wanderer onMove={onPlayerMove} onPosition={onPosition} startPosition={startPosition} />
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
  const roomRef = useRef<Room<BambooWorldState> | null>(null);
  const selfSpawned = useRef(false);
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
      setConnection('connected');
      setServerPickerOpen(false);
      connectedRoom.onLeave(() => {
        if (active) {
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
  return <main className="world-shell">
    <Canvas shadows dpr={[1, 1.5]} camera={{ position: [17, 18, 25], fov: 52, near: 0.1, far: 240 }}>
      <Scene onPlayerMove={markMoved} onPosition={publishPosition} remotePlayers={remotePlayers} startPosition={startPosition} />
    </Canvas>
    <header className="world-brand"><span className="brand-mark">竹</span><div><strong>BAMBOO</strong><small>대나무숲 · 첫 번째 산책</small></div></header>
    <div className="world-status">
      <span className={`status-dot ${connection}`} />
      {connection === 'connected' ? '온라인 · 숲을 탐험하고 있어요' : connection === 'connecting' ? '숲에 연결 중…' : connection === 'offline' ? '서버 연결 실패' : '혼자 산책 중'}
      {connection === 'connected' && <><i /> 함께 걷는 사람 {remotePlayers.length}명</>}
      {(connection === 'solo' || connection === 'offline') && <button className="status-action" onClick={() => setServerPickerOpen(true)}>서버 선택</button>}
      {connection === 'connected' && <button className="status-action" onClick={returnToSolo}>혼자 산책</button>}
    </div>
    <section className={`world-caption${hasMoved ? ' is-hidden' : ''}`}><span className="caption-kicker">A QUIET PLACE TO WANDER</span><h1>천천히 걸으며,<br /><em>이야기를 발견하세요.</em></h1><p>대나무 사이로 난 오솔길을 따라 숲을 둘러보세요.</p></section>
    {connection === 'connected' && <aside className="world-chat" aria-label="숲 속 채팅">
      <div className="chat-heading"><span>숲 속 대화</span><small>{connection === 'connected' ? '실시간' : '연결 대기 중'}</small></div>
      <div className="chat-messages" aria-live="polite">
        {chatMessages.length === 0 ? <p className="chat-empty">첫 인사를 남겨보세요.</p> : chatMessages.map((message, index) => <p className="chat-message" key={`${message.id}-${message.sentAt}-${index}`}><b>{message.name}</b><span>{message.text}</span></p>)}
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
    <div className="world-controls"><span><b>W A S D</b> 카메라 방향 이동</span><span><b>Shift</b> 달리기</span><span><b>마우스 드래그</b> 시점 회전</span><span><b>V</b> 1·3인칭 전환</span><span><b>스크롤</b> 거리 조절</span><span className="live-label">WORLD PREVIEW</span></div>
    <div className="world-vignette" />
  </main>;
}

export default App;
