// Teste do modo online contra o servidor rodando (npm start): salas, NPCs, snapshots e comandos.
import WebSocket from 'ws';
import { decodeSnapshot } from '../src/net/protocol.js';

const URL = process.env.URL || 'ws://localhost:8080/ws';
let failures = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? 'OK  ' : 'FALHA'} ${msg}`);
  if (!ok) failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function client(name) {
  const ws = new WebSocket(URL);
  const c = { ws, name, msgs: [], snaps: 0, lastSnap: null, roster: null, meta: null, joined: null, events: [] };
  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      c.snaps++;
      const ab = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
      c.lastSnap = decodeSnapshot(ab);
      c.bytes = data.byteLength;
      return;
    }
    const m = JSON.parse(data.toString());
    c.msgs.push(m);
    if (m.t === 'roster') c.roster = m;
    if (m.t === 'meta') c.meta = m;
    if (m.t === 'joined') c.joined = m;
    if (m.t === 'ev') c.events.push(...m.list);
  });
  c.send = (o) => ws.send(JSON.stringify(o));
  c.open = new Promise((r) => ws.on('open', r));
  return c;
}

const room = 'teste-' + Math.floor(Math.random() * 1e6);
const A = client('Ana');
await A.open;
A.send({ t: 'create', room, name: 'Ana', max: 6, npcs: true, npcCount: 4 });
await sleep(800);
check(A.joined && A.joined.host, 'quem cria a sala entra como dono');
check(A.roster && A.roster.flyers.length === 5, `sala com Ana + 4 NPCs (${A.roster?.flyers.length})`);
check(A.snaps >= 10, `recebe snapshots (~20/s): ${A.snaps} em 0,8 s, ${A.bytes} bytes cada`);
check(A.lastSnap && A.lastSnap.flyers.length === 5, 'snapshot tem todos os empinadores');

const B = client('Beto');
await B.open;
B.send({ t: 'list' });
await sleep(300);
const list = B.msgs.find((m) => m.t === 'rooms');
check(list && list.list.some((r) => r.name === room), 'a sala aparece na lista');
B.send({ t: 'join', room, name: 'Beto' });
await sleep(600);
check(B.joined && !B.joined.host, 'segundo jogador entra sem ser dono');
check(A.roster.flyers.length === 6 && A.roster.flyers.filter((f) => f.isNpc).length === 4, 'cabem 2 pessoas + 4 NPCs (máx 6)');

const C = client('Caio');
await C.open;
C.send({ t: 'join', room, name: 'Caio' });
await sleep(600);
const npcAfter = A.roster.flyers.filter((f) => f.isNpc).length;
check(C.joined && A.roster.flyers.length === 6 && npcAfter === 3, `sala cheia de NPC: entra pessoa, sai NPC (${npcAfter} NPCs)`);

// comandos chegam e mexem na física do servidor
const me = A.joined.you;
const lineOut0 = A.lastSnap.flyers.find((f) => f.id === me).lineOut;
for (let k = 0; k < 40; k++) {
  A.send({ t: 'in', p: 0, r: 1, l: 0, mx: 0, my: 0, d: 0 });
  await sleep(33);
}
const lineOut1 = A.lastSnap.flyers.find((f) => f.id === me).lineOut;
check(lineOut1 > lineOut0 + 2, `descarregar pelo online solta linha (${lineOut0.toFixed(1)} → ${lineOut1.toFixed(1)} m)`);

// desbicar por contador
const head = () => {
  const s = A.lastSnap.flyers.find((f) => f.id === me);
  return Math.atan2(s.u[0], s.u[1]);
};
const h0 = head();
A.send({ t: 'in', p: 0, r: 0, l: 0, mx: 0, my: 0, d: 1 });
await sleep(400);
check(Math.abs(head() - h0) > 0.2, 'desbicar pelo online vira o bico');

// só o dono mexe nos NPCs
B.send({ t: 'npcs', on: false });
await sleep(300);
check(A.roster.flyers.filter((f) => f.isNpc).length === 3, 'quem não é dono não mexe nos NPCs');
A.send({ t: 'npcs', on: false });
await sleep(300);
check(A.roster.flyers.filter((f) => f.isNpc).length === 0, 'o dono desliga os NPCs');
A.send({ t: 'npcs', on: true, count: 2 });
await sleep(300);
check(A.roster.flyers.filter((f) => f.isNpc).length === 2, 'o dono liga 2 NPCs');

// trocar de pipa pelo inventário
A.send({ t: 'launch', kite: 'arraia', line: 'cerol' });
await sleep(400);
const launched = A.msgs.filter((m) => m.t === 'launched').pop();
check(launched && launched.ok, 'empinar outra pipa pelo online');
await sleep(400);
const mine = A.meta.flyers.find((f) => f.id === me);
check(mine.kite === 'arraia' && mine.kites.arraia === 3 && mine.kites.pipa === 3, `inventário no servidor: arraia no ar, ${mine.kites.arraia} arraias e ${mine.kites.pipa} pipas guardadas`);

// dono sai: outro vira dono
A.ws.close();
await sleep(500);
check(B.roster.host || C.roster.host, 'dono saiu: outra pessoa vira dona');
check(B.roster.flyers.length === 4, `Ana saiu da lista (${B.roster.flyers.length} restantes)`);

B.ws.close();
C.ws.close();
await sleep(300);
const D = client('Dani');
await D.open;
D.send({ t: 'list' });
await sleep(300);
check(!D.msgs.find((m) => m.t === 'rooms').list.some((r) => r.name === room), 'sala vazia é fechada');
D.ws.close();

console.log(failures ? `\n${failures} falha(s)` : '\ntodos os cenários OK');
process.exit(failures ? 1 : 0);
