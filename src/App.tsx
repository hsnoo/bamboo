import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MutableRefObject, type PointerEvent as ReactPointerEvent } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Callbacks, Client, type Room } from '@colyseus/sdk';
import { Html, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import type { BambooWorldState, NetworkPlayer } from './shared/worldState';
import { PLAYER_WORLD_LIMIT } from './shared/worldConstants';
import { canWalkGame as canWalk, gameWalkHeight as walkHeight } from './scene/gameCoordinates';
import { HealingBasinEnvironment } from './scene/HealingBasinEnvironment';
import type { HealingBasinScene } from './scene/buildHealingBasinScene';
import { describeWorldTime, WorldClock } from './shared/worldClock';
import './App.css';

const BASIN_OFFSET = new THREE.Vector3(100, 0, 100);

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
  basin,
}: {
  onMove: () => void;
  onPosition: (x: number, z: number, rotation: number) => void;
  startPosition: { x: number; z: number };
  touchInput: MutableRefObject<MovementInput>;
  basin: MutableRefObject<HealingBasinScene | null>;
}) {
  const { scene } = useGLTF('/models/characters/explorer.glb');
  const player = useRef<THREE.Group>(null);
  const keys = useRef(new Set<string>());
  const heading = useRef(0);
  const cameraYaw = useRef(0);
  const cameraPitch = useRef(0.28);
  const cameraDistance = useRef(8.5);
  const cameraCheck = useRef(new THREE.Vector3());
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
    player.current.position.set(startPosition.x, walkHeight(startPosition.x, startPosition.z), startPosition.z);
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
      const nextX = THREE.MathUtils.clamp(group.position.x + dx, -PLAYER_WORLD_LIMIT, PLAYER_WORLD_LIMIT);
      const nextZ = THREE.MathUtils.clamp(group.position.z + dz, -PLAYER_WORLD_LIMIT, PLAYER_WORLD_LIMIT);
      if (canWalk(nextX, nextZ)) {
        group.position.x = nextX;
        group.position.z = nextZ;
      } else {
        if (canWalk(nextX, group.position.z)) group.position.x = nextX;
        if (canWalk(group.position.x, nextZ)) group.position.z = nextZ;
      }
      heading.current = Math.atan2(dx, dz);
      const angleDelta = THREE.MathUtils.euclideanModulo(heading.current - group.rotation.y + Math.PI, Math.PI * 2) - Math.PI;
      group.rotation.y += angleDelta * (1 - Math.exp(-12 * delta));
      group.position.y = walkHeight(group.position.x, group.position.z);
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
    // The legacy game is centered at (0, 0), while the basin uses 0–200 coordinates.
    const clampCamera = basin.current?.cameraController?.clampCamera;
    if (clampCamera) {
      cameraCheck.current.copy(camera.position).add(BASIN_OFFSET);
      clampCamera(cameraCheck.current);
      camera.position.copy(cameraCheck.current).sub(BASIN_OFFSET);
    }
    camera.lookAt(focus);
  });

  return <group ref={player} position={[startPosition.x, walkHeight(startPosition.x, startPosition.z), startPosition.z]} scale={model.scale} dispose={null}>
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
    group.current.position.set(x, walkHeight(x, z), z);
    group.current.rotation.y = rotation;
  });
  return <group ref={group} position={[player.x, walkHeight(player.x, player.z), player.z]} scale={model.scale} dispose={null}>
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
  worldClock,
}: {
  onPlayerMove: () => void;
  onPosition: (x: number, z: number, rotation: number) => void;
  remotePlayers: PlayerSnapshot[];
  startPosition: { x: number; z: number };
  touchInput: MutableRefObject<MovementInput>;
  worldClock: WorldClock;
}) {
  const basin = useRef<HealingBasinScene>(null);
  return <>
    <HealingBasinEnvironment worldClock={worldClock} controllerRef={basin} />
    <Suspense fallback={null}>
      <Wanderer onMove={onPlayerMove} onPosition={onPosition} startPosition={startPosition} touchInput={touchInput} basin={basin} />
      {remotePlayers.map(player => <RemoteWanderer key={player.id} player={player} />)}
    </Suspense>
  </>;
}

function App() {
  const [hasMoved, setHasMoved] = useState(false);
  const [worldClock] = useState(() => new WorldClock());
  const [clockDisplay, setClockDisplay] = useState(() => describeWorldTime(worldClock.phaseAt()));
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
    const timer = window.setInterval(() => {
      const display = describeWorldTime(worldClock.phaseAt());
      setClockDisplay(previous => previous.time === display.time && previous.period === display.period ? previous : display);
    }, 500);
    return () => window.clearInterval(timer);
  }, [worldClock]);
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
      const initializeState = () => {
        if (!active) return;
        try {
          const callbacks = Callbacks.get(connectedRoom);
          let lastDayTime = -1, lastDayLength = -1;
          const syncClock = () => {
            const { dayTimeMs, dayLengthMs } = connectedRoom.state;
            if (dayTimeMs === lastDayTime && dayLengthMs === lastDayLength) return;
            lastDayTime = dayTimeMs;
            lastDayLength = dayLengthMs;
            worldClock.synchronize(dayTimeMs, dayLengthMs);
          };
          syncClock();
          callbacks.onChange(connectedRoom.state, syncClock);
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
      if (connectedRoom.state?.players) initializeState();
      else connectedRoom.onStateChange.once(initializeState);
    };
    void connect();
    return () => {
      active = false;
      roomRef.current = null;
      if (joinedRoom) void joinedRoom.leave();
    };
  }, [joinRequest, worldClock]);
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
    <Canvas shadows="percentage" dpr={[1, 1.5]} camera={{ position: [17, 18, 25], fov: 52, near: 0.1, far: 1800 }}>
      <Scene onPlayerMove={markMoved} onPosition={publishPosition} remotePlayers={remotePlayers} startPosition={startPosition} touchInput={touchInput} worldClock={worldClock} />
    </Canvas>
    <div className="mobile-controls" aria-label="모바일 이동 조작">
      <div className="mobile-joystick" role="application" aria-label="움직일 방향을 조작하세요" onPointerDown={startJoystick} onPointerMove={updateJoystick} onPointerUp={stopJoystick} onPointerCancel={stopJoystick} onLostPointerCapture={stopJoystick}>
        <span className="joystick-knob" style={{ transform: `translate(${joystickVisual.x}px, ${joystickVisual.y}px)` }}>●</span>
        <small className="joystick-hint">끝까지 밀면 뛰기</small>
      </div>
    </div>
    <header className="world-brand"><span className="brand-mark">竹</span><div><strong>BAMBOO</strong><small>대나무숲 · 첫 번째 산책</small></div></header>
    <div className="world-time" aria-label={`숲 시간 ${clockDisplay.time}, ${clockDisplay.period}`}>
      <span>숲 시간</span><b>{clockDisplay.time}</b><span>· {clockDisplay.period}</span>
    </div>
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
