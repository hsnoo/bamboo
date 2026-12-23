import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { defineRoom, defineServer, WebSocketTransport } from 'colyseus';
import { Callbacks, Client, type Room } from '@colyseus/sdk';
import { BambooRoom } from '../../server/BambooRoom.js';
import type { BambooWorldState } from '../../src/shared/worldState.js';
import { WorldClock, wrapPhase } from '../../src/shared/worldClock.js';

test('two players receive and follow the same advancing room clock', { timeout: 20_000 }, async () => {
  const http = createServer();
  const server = defineServer({
    rooms: { bamboo_forest: defineRoom(BambooRoom) },
    transport: new WebSocketTransport({ server: http }),
    gracefullyShutdown: false,
  });
  const rooms: Room<BambooWorldState>[] = [];
  try {
    await server.serverless();
    http.listen(0, '127.0.0.1');
    await once(http, 'listening');
    const address = http.address();
    assert.ok(address && typeof address !== 'string');
    const client = new Client(`http://127.0.0.1:${address.port}`);
    const first = await client.joinOrCreate<BambooWorldState>('bamboo_forest');
    rooms.push(first);
    if (!first.state?.dayLengthMs) await new Promise<void>(resolve => first.onStateChange.once(() => resolve()));
    const second = await client.joinOrCreate<BambooWorldState>('bamboo_forest');
    rooms.push(second);
    if (!second.state?.dayLengthMs) await new Promise<void>(resolve => second.onStateChange.once(() => resolve()));
    assert.equal(first.roomId, second.roomId);
    assert.equal(first.state.dayLengthMs, second.state.dayLengthMs);
    const clock = new WorldClock();
    clock.synchronize(second.state.dayTimeMs, second.state.dayLengthMs);
    const initial = second.state.dayTimeMs;
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Clock update was not received')), 9_000);
      Callbacks.get(second).onChange(second.state, () => {
        if (second.state.dayTimeMs === initial) return;
        clearTimeout(timeout);
        clock.synchronize(second.state.dayTimeMs, second.state.dayLengthMs);
        resolve();
      });
    });
    const serverPhase = second.state.dayTimeMs / second.state.dayLengthMs;
    const distance = Math.abs(wrapPhase(clock.phaseAt(performance.now()) - serverPhase + 0.5) - 0.5);
    assert.ok(distance < 0.015);
  } finally {
    await Promise.all(rooms.map(room => room.leave()));
    await server.gracefullyShutdown(false);
    if (http.listening) await new Promise<void>(resolve => http.close(() => resolve()));
  }
});
