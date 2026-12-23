import { schema, t, type SchemaType } from '@colyseus/schema';

export const NetworkPlayer = schema({
  name: t.string(),
  x: t.number(),
  z: t.number(),
  rotation: t.number(),
}, 'NetworkPlayer');

export type NetworkPlayer = SchemaType<typeof NetworkPlayer>;

export const BambooWorldState = schema({
  players: t.map(NetworkPlayer),
  dayTimeMs: t.number(),
  dayLengthMs: t.number(),
}, 'BambooWorldState');

export type BambooWorldState = SchemaType<typeof BambooWorldState>;
