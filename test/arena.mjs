// Partida sem navegador: jogador parado + NPCs, medindo relos, duração, cortes e motivos.
// Uso: node test/arena.mjs [segundos]
import * as THREE from 'three';

const gradStub = { addColorStop() {} };
const ctxStub = new Proxy({}, { get: (_, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => gradStub : () => {}), set: () => true });
globalThis.document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => ctxStub }),
};

const { Wind } = await import('../src/physics/wind.js');
const { Flyer } = await import('../src/game/flyer.js');
const { Arena } = await import('../src/game/arena.js');
const { NpcBrain, NPC_PROFILES, NPC_SPOTS } = await import('../src/game/npc.js');
const { Match } = await import('../src/game/match.js');

const scene = new THREE.Scene();
const wind = new Wind();
const roofs = new Map([[0, 6], ...NPC_SPOTS.map((s) => [s.i * 1000 + s.j, s.h])]);
const groundAt = (x, z) => {
  const i = Math.round(x / 9);
  const j = Math.round(z / 9);
  if (Math.abs(x - i * 9) > 3.8 || Math.abs(z - j * 9) > 3.8) return 0;
  return roofs.get(i * 1000 + j) || 0;
};

let seed = 12345;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const player = new Flyer(scene, wind, groundAt, new THREE.Vector3(0.6, 6, -1.5), { isPlayer: true, kite: 'pipa', line: 'cerol' });
const npcs = NPC_PROFILES.map((p, k) => {
  const s = NPC_SPOTS[k];
  const f = new Flyer(scene, wind, groundAt, new THREE.Vector3(s.i * 9, s.h, s.j * 9), { name: p.name, kite: p.kite, line: p.line });
  return { f, brain: new NpcBrain(f, p, rand) };
});
const flyers = [player, ...npcs.map((n) => n.f)];
const arena = new Arena(flyers);
const match = new Match(flyers);

const secs = Number(process.argv[2] || 180);
const dt = 1 / 60;
let t = 0;
const stats = { relos: 0, cortes: [], fins: {}, aparou: 0, arrebentou: 0, durations: [] };
const starts = new Map();
const t0 = performance.now();
for (let i = 0; i < secs * 60; i++) {
  if (process.env.FUZZ) {
    const pc = player.controls;
    if (i % 20 === 0) {
      pc.pullHeld = rand() < 0.35;
      pc.release = rand() < 0.25;
      pc.reel = rand() < 0.1;
      pc.mouseX = (rand() - 0.5) * 0.6;
      pc.mouseY = (rand() - 0.5) * 0.5;
    }
    if (rand() < 0.03) pc.desbicar = true;
    if (!player.hasKite && player.cutTime > 3) player.launch(player.inv.pickKite(player.kiteKey) || 'pipa', player.inv.pickLine(player.lineKey) || player.lineKey);
    if (i % 300 === 150) wind.baseSpeed = 2 + rand() * 10;
  }
  wind.update(dt);
  for (const n of npcs) n.brain.update(dt, t, flyers, arena.relo);
  arena.step(dt);
  match.apply(arena.events);
  t += dt;
  const cam = { position: new THREE.Vector3(0, 8, -3), fov: 70 };
  for (const f of flyers) {
    for (const ev of f.events) if (ev.type === 'instavel') { console.log(`INSTÁVEL ${f.name} t=${t.toFixed(2)} pipa=${f.kiteKey} linha=${f.lineKey} vento=${wind.baseSpeed.toFixed(1)}`); }
    const bad = !f.sim.isFinite();
    if (bad) {
      console.log(`NaN em ${f.name} t=${t.toFixed(2)} pipa=${f.kiteKey} linha=${f.lineKey} cut=${f.sim.cutSeg} L=${f.sim.lineOut} crashed=${f.sim.crashed} relo=${!!arena.relo.contactOf(f)}`);
      process.exit(2);
    }
    f.updateVisual(cam, t);
  }
  if (i % (process.env.FUZZ ? 120 : 600) === 60) {
    const ks = ['pipa', 'arraia', 'pipao'];
    const ls = ['algodao', 'nylon', 'cerol', 'chilena'];
    player.launch(player.inv.pickKite(ks[Math.floor(rand() * 3)]) || 'pipa', player.inv.pickLine(ls[Math.floor(rand() * 4)]) || player.lineKey);
  }
  for (const ev of arena.events) {
    const key = [ev.a?.name, ev.b?.name].sort().join('-');
    if (ev.type === 'inicio') {
      stats.relos++;
      starts.set(key, t);
    } else if (ev.type === 'fim') {
      stats.fins[ev.reason] = (stats.fins[ev.reason] || 0) + 1;
      if (starts.has(key)) stats.durations.push(t - starts.get(key));
    } else if (ev.type === 'corte') {
      stats.cortes.push(`${t.toFixed(0)}s ${ev.winner.name} cortou ${ev.loser.name} (${ev.entry?.label}) em ${ev.time.toFixed(1)}s`);
    } else if (ev.type === 'aparou') stats.aparou++;
    else if (ev.type === 'arrebentou') {
      stats.arrebentou++;
      console.log(`  ${t.toFixed(0)}s arrebentou: ${ev.flyer.name}`);
    }
  }
  arena.events.length = 0;
  if (i % (60 * 30) === 0) {
    console.log(
      `t=${t.toFixed(0)}s ` +
        flyers.map((f) => `${f.name}:${f.mandada ? 'mandada' : f.sim.crashed ? 'chão' : f.sim.lineOut.toFixed(0) + 'm'}/${npcs.find((n) => n.f === f)?.brain.state ?? '-'}`).join(' '),
    );
  }
}
const ms = performance.now() - t0;
const dur = stats.durations.sort((a, b) => a - b);
console.log(`\n${secs}s simulados em ${(ms / 1000).toFixed(1)}s (${(ms / (secs * 60)).toFixed(2)} ms/passo com ${flyers.length} pipas)`);
console.log(`relos: ${stats.relos}, fins:`, stats.fins, `duração mediana ${dur.length ? dur[dur.length >> 1].toFixed(2) : '-'}s, máx ${dur.length ? dur[dur.length - 1].toFixed(1) : '-'}s`);
console.log(`cortes: ${stats.cortes.length}, aparadas: ${stats.aparou}, arrebentou: ${stats.arrebentou}`);
for (const c of stats.cortes) console.log('  ' + c);
console.log('\nplacar:');
for (const f of match.ranking()) console.log(`  ${f.name.padEnd(8)} ${String(f.stats.pontos).padStart(4)} pts  cortes ${f.stats.cortes}  perdidas ${f.stats.perdidas}  aparadas ${f.stats.aparadas}  relos ${f.stats.relos}  pipas ${f.inv.totalKites() + (f.hasKite ? 1 : 0)}  linha ${f.inv.lineStock(f.lineKey).toFixed(0)} m${match.isOut(f) ? '  FORA' : ''}`);
