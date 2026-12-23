import { Room, type Client } from 'colyseus';
import { BambooWorldState, NetworkPlayer } from '../src/shared/worldState.js';
import { PLAYER_WORLD_LIMIT } from '../src/shared/worldConstants.js';
import { CLOCK_SYNC_INTERVAL_MS, dayTimeMs, resolveDayLengthMs } from '../src/shared/worldClock.js';

type PositionMessage = { x: number; z: number; rotation: number };

function isPositionMessage(payload: unknown): payload is PositionMessage {
  if (typeof payload !== 'object' || payload === null) return false;
  const candidate = payload as Record<string, unknown>;
  return typeof candidate.x === 'number'
    && Number.isFinite(candidate.x)
    && typeof candidate.z === 'number'
    && Number.isFinite(candidate.z)
    && typeof candidate.rotation === 'number'
    && Number.isFinite(candidate.rotation);
}

export class BambooRoom extends Room<{ state: BambooWorldState }> {
  maxClients = 10;
  patchRate = 50;
  maxMessagesPerSecond = 24;
  state = new BambooWorldState();
  private readonly lastPositionAt = new Map<string, number>();

  private syncDayClock() {
    this.state.dayTimeMs = dayTimeMs(Date.now(), this.state.dayLengthMs);
  }

  onJoin(client: Client) {
    // New arrivals receive a fresh clock sample in the initial room state.
    this.syncDayClock();
    const slot = this.state.players.size;
    const player = new NetworkPlayer();
    player.name = `산책자 ${String(Math.floor(Math.random() * 9000) + 1000)}`;
    player.x = -4 + (slot % 6) * 1.6;
    player.z = 1.7 + Math.floor(slot / 6) * 1.6;
    player.rotation = 0;
    this.state.players.set(client.sessionId, player);
    this.lastPositionAt.set(client.sessionId, Date.now());
  }

  onLeave(client: Client) {
    this.state.players.delete(client.sessionId);
    this.lastPositionAt.delete(client.sessionId);
  }

  onCreate() {
    // The wall-clock epoch keeps the cycle aligned across rooms and server restarts.
    this.state.dayLengthMs = resolveDayLengthMs(process.env.WORLD_DAY_LENGTH_SECONDS);
    this.syncDayClock();
    this.clock.setInterval(() => this.syncDayClock(), CLOCK_SYNC_INTERVAL_MS);

    this.onMessage('move', (client, payload: unknown) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || !isPositionMessage(payload)) return;

      const now = Date.now();
      const elapsed = Math.max(0.05, Math.min((now - (this.lastPositionAt.get(client.sessionId) ?? now)) / 1000, 0.25));
      this.lastPositionAt.set(client.sessionId, now);

      const targetX = Math.max(-PLAYER_WORLD_LIMIT, Math.min(PLAYER_WORLD_LIMIT, payload.x));
      const targetZ = Math.max(-PLAYER_WORLD_LIMIT, Math.min(PLAYER_WORLD_LIMIT, payload.z));
      const dx = targetX - player.x;
      const dz = targetZ - player.z;
      const distance = Math.hypot(dx, dz);
      const maxDistance = 9 * elapsed;
      const scale = distance > maxDistance ? maxDistance / distance : 1;
      player.x += dx * scale;
      player.z += dz * scale;
      player.rotation = Math.atan2(Math.sin(payload.rotation), Math.cos(payload.rotation));
    });

    this.onMessage('chat', (client, payload: unknown) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || typeof payload !== 'object' || payload === null) return;
      const text = (payload as Record<string, unknown>).text;
      if (typeof text !== 'string') return;
      const message = text.trim().slice(0, 160);
      if (!message) return;
      this.broadcast('chat', {
        id: client.sessionId,
        name: player.name,
        text: message,
        sentAt: Date.now(),
      });
    });
  }
}
