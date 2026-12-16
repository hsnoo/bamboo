import { defineRoom, defineServer } from 'colyseus';
import { BambooRoom } from './BambooRoom.js';

const port = Number(process.env.MULTIPLAYER_PORT ?? 2567);
const server = defineServer({
  rooms: {
    bamboo_forest: defineRoom(BambooRoom),
  },
  express: (app) => {
    app.use((request, response, next) => {
      const allowedOrigin = process.env.WEB_ORIGIN ?? 'http://localhost:5173';
      response.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      response.setHeader('Vary', 'Origin');
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      if (request.method === 'OPTIONS') {
        response.sendStatus(204);
        return;
      }
      next();
    });
  },
});

await server.listen(port);
console.log(`Bamboo World multiplayer server listening on :${port}`);
