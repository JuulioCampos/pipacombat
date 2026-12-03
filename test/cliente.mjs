// Roda o cliente online de verdade (NetGame) no Node contra o servidor: entra numa sala, recebe
// snapshots, interpola os bonecos, manda comandos e desenha (updateVisual) sem erro.
import * as THREE from 'three';

const gradStub = { addColorStop() {} };
const ctxStub = new Proxy({}, { get: (_, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => gradStub : () => {}), set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctxStub }) };
globalThis.location = { protocol: 'http:', host: process.env.HOST || 'localhost:8080' };

const { NetGame } = await import('../src/net/netGame.js');
const { cityLayout, makeGroundAt, SPOTS } = await import('../src/game/layout.js');

let failures = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? 'OK  ' : 'FALHA'} ${msg}`);
  if (!ok) failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const scene = new THREE.Scene();
const groundAt = makeGroundAt(cityLayout(SPOTS).heights);
const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 5000);
camera.position.set(0, 10, -5);
const room = 'cli-' + Math.floor(Math.random() * 1e6);
const game = new NetGame(scene, groundAt, { room, name: 'Cliente', create: true, max: 8, npcs: true, npcCount: 5 });

async function run(ms, each) {
  const t0 = performance.now();
  let last = t0;
  while (performance.now() - t0 < ms) {
    await sleep(16);
    const now = performance.now();
    const dt = (now - last) / 1000;
    last = now;
    if (each) each();
    game.update(dt);
    if (game.player) game.render(camera, dt);
  }
}

await run(1500);
check(!!game.player, `entrou na sala e tem o próprio boneco (status: "${game.status}")`);
check(game.isHost, 'é o dono da sala');
check(game.flyers.length === 6, `vê ${game.flyers.length} empinadores (você + 5 NPCs)`);
check(game.snaps.length > 5, `snapshots chegando (${game.snaps.length} no buffer)`);

// os bonecos dos NPCs se mexem (interpolação de snapshots)
const npc = game.flyers.find((f) => f.isNpc);
const p0 = npc.sim.kp.clone();
await run(1500);
check(npc.sim.kp.distanceTo(p0) > 0.05, `a pipa do NPC se move na tela (${npc.sim.kp.distanceTo(p0).toFixed(2)} m em 1,5 s)`);
check(game.player.sim.kp.y > 15, `a sua pipa está no ar (${game.player.sim.kp.y.toFixed(1)} m)`);

// comandos: descarregar pelo cliente
const L0 = game.player.sim.lineOut;
await run(1200, () => (game.input.release = true));
game.input.release = false;
check(game.player.sim.lineOut > L0 + 2, `descarregando pelo cliente a linha sai (${L0.toFixed(1)} → ${game.player.sim.lineOut.toFixed(1)} m)`);

// placar e inventário pela meta
await run(500);
check(game.player.inv.kiteCount('pipao') === 3 && game.player.stats.pontos === 0, 'inventário e placar chegam do servidor');

// dono liga/desliga NPCs
game.setNpcs(true, 2);
await run(800);
check(game.flyers.filter((f) => f.isNpc).length === 2, `o dono reduziu para 2 NPCs (${game.flyers.filter((f) => f.isNpc).length})`);

// trocar de pipa
check(game.launch('arraia', 'cerol'), 'pede para empinar uma arraia');
await run(900);
check(game.player.kiteKey === 'arraia', `o boneco passou a empinar a arraia (${game.player.kiteKey})`);

game.leave();
console.log(failures ? `\n${failures} falha(s)` : '\ntodos os cenários OK');
process.exit(failures ? 1 : 0);
