// Servidor do jogo: arquivos estáticos + salas online por WebSocket (/ws).
//   npm start  ->  http://localhost:8080  (outros na mesma rede: http://SEU-IP:8080)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

// A simulação usa as mesmas classes do navegador; texturas em canvas viram no-op no servidor.
const gradStub = { addColorStop() {} };
const ctxStub = new Proxy({}, { get: (_, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => gradStub : () => {}), set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctxStub }) };
const { Room } = await import('./src/net/room.js');

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 8080;
const MAX_ROOMS = 20;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.normalize(path.join(root, urlPath === '/' ? 'index.html' : urlPath));
  if (!file.startsWith(root)) {
    res.writeHead(403).end();
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404).end('404');
      return;
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

/** @type {Map<string, Room>} */
const rooms = new Map();
const roomOf = new Map(); // ws -> Room

const send = (ws, obj) => ws.readyState === 1 && ws.send(JSON.stringify(obj));
const roomName = (s) => String(s || '').replace(/[<>&"']/g, '').trim().slice(0, 24);

function leave(ws) {
  const room = roomOf.get(ws);
  if (!room) return;
  room.leave(ws);
  roomOf.delete(ws);
  if (room.humans === 0) {
    room.close();
    rooms.delete(room.name);
  }
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
wss.on('connection', (ws) => {
  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg.t !== 'string') return;
    const current = roomOf.get(ws);
    switch (msg.t) {
      case 'list':
        send(ws, { t: 'rooms', list: [...rooms.values()].map((r) => r.info()) });
        return;
      case 'create': {
        const name = roomName(msg.room);
        if (!name) return send(ws, { t: 'error', msg: 'Dê um nome para a sala' });
        if (rooms.has(name)) return send(ws, { t: 'error', msg: 'Já existe uma sala com esse nome' });
        if (rooms.size >= MAX_ROOMS) return send(ws, { t: 'error', msg: 'Servidor cheio de salas' });
        if (current) leave(ws);
        const room = new Room(name, { max: msg.max, npcs: msg.npcs, npcCount: msg.npcCount });
        rooms.set(name, room);
        const err = room.join(ws, msg.name);
        if (err) return send(ws, { t: 'error', msg: err });
        roomOf.set(ws, room);
        return;
      }
      case 'join': {
        const room = rooms.get(roomName(msg.room));
        if (!room) return send(ws, { t: 'error', msg: 'Sala não encontrada' });
        if (current) leave(ws);
        const err = room.join(ws, msg.name);
        if (err) return send(ws, { t: 'error', msg: err });
        roomOf.set(ws, room);
        return;
      }
      case 'leave':
        leave(ws);
        send(ws, { t: 'left' });
        return;
      default:
        if (current) current.onMessage(ws, msg);
    }
  });
  ws.on('close', () => leave(ws));
});

server.listen(port, () => console.log(`Pipa Combate em http://localhost:${port}`));
