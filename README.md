# Bamboo World

React + TypeScript + Vite client and a Colyseus multiplayer server.

## Run locally

Install dependencies once with `npm install`, then use two terminals:

```powershell
npm run dev:server
```

```powershell
npm run dev
```

Open the Vite URL in two browser tabs. Each client starts in solo mode; choose **서버 선택 → 대나무숲 01 입장하기** to join the shared `bamboo_forest` room. The multiplayer server listens on port `2567`; set `MULTIPLAYER_PORT` to change it. Set `VITE_MULTIPLAYER_URL` when the server runs on another host, and set `WEB_ORIGIN` to the exact client origin for cross-origin deployments.

## Current multiplayer slice

- The walkable map is 200 × 200 meters, with a four-meter edge margin.
- Up to 10 anonymous players share one forest room.
- The server assigns a temporary display name and spawn position.
- Player positions and facing are synchronized; remote avatars are smoothed on each client.
- Room chat is relayed live, with messages limited to 160 characters.
- Room state and chat history are temporary. They are not persisted after the room empties or the server restarts.
- The 200 × 200 meter terrain and winding trail are authored in Blender and exported to `public/models/environment/bamboo-world-map.glb`. Regenerate them with Blender 5.3 using `tools/blender/create_world_map.py`.
