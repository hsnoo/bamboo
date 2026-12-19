import { defineRoom, defineServer } from 'colyseus';
import { BambooRoom } from './BambooRoom.js';

const port = Number(process.env.MULTIPLAYER_PORT ?? 2567);
const allowedOrigins = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'https://bamboo-ruby-nine.vercel.app',
  'https://bamboo-c1h2.vercel.app',
  ...(process.env.WEB_ORIGIN ?? '').split(',').map((origin) => origin.trim()).filter(Boolean),
]);
const server = defineServer({
  rooms: {
    bamboo_forest: defineRoom(BambooRoom),
  },
  express: (app) => {
    app.use((request, response, next) => {
      const origin = request.headers.origin;
      if (origin && allowedOrigins.has(origin)) {
        response.setHeader('Access-Control-Allow-Origin', origin);
      }
      response.setHeader('Vary', 'Origin');
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      if (request.method === 'OPTIONS') {
        response.sendStatus(!origin || allowedOrigins.has(origin) ? 204 : 403);
        return;
      }
      next();
    });
  },
});

await server.listen(port);
console.log(`Bamboo World multiplayer server listening on :${port}`);
