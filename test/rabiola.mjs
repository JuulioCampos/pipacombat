// Rabiola e pipa boiando, com a física completa da arena (Flyer + Arena).
import * as THREE from 'three';

const gradStub = { addColorStop() {} };
const ctxStub = new Proxy({}, { get: (_, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => gradStub : () => {}), set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctxStub }) };

const { Wind } = await import('../src/physics/wind.js');
const { Flyer } = await import('../src/game/flyer.js');
const { Arena } = await import('../src/game/arena.js');

const dt = 1 / 60;
let failures = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? 'OK  ' : 'FALHA'} ${msg}`);
  if (!ok) failures++;
};

function setup(seed, lineA = 'cerol', lineB = 'cerol') {
  let s = seed;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const scene = new THREE.Scene();
  const wind = new Wind();
  const A = new Flyer(scene, wind, () => 0, new THREE.Vector3(-25, 7, 0), { name: 'A', kite: 'pipa', line: lineA });
  const B = new Flyer(scene, wind, () => 0, new THREE.Vector3(0, 7, 0), { name: 'B', kite: 'pipa', line: lineB });
  const arena = new Arena([A, B], rand);
  return { A, B, arena, wind };
}

/** Coloca a linha de A reta, passando à frente (+z) da rabiola de B, e a arrasta em -z. */
function sweepIntoTail(A, B, arena, speed = 3) {
  for (let f = 0; f < 240; f++) arena.step(dt);
  const T = B.sim.tp[Math.floor(B.sim.type.tail.nodes * 0.6)].clone();
  const start = new THREE.Vector3(T.x, T.y, T.z + 3);
  const hand = A.sim.lp[0].clone();
  const dir = start.clone().sub(hand).normalize();
  const len = hand.distanceTo(start) * 1.5;
  A.sim.lineOut = len;
  for (let i = 0; i <= A.sim.N; i++) {
    A.sim.lp[i].copy(hand).addScaledVector(dir, (len * 1.0 * i) / A.sim.N);
    A.sim.lprev[i].copy(A.sim.lp[i]);
    A.sim.lv[i].set(0, 0, 0);
  }
  const shift = new THREE.Vector3(0, 0, -speed * (dt / 16));
  const target = start.clone();
  const d2 = new THREE.Vector3();
  const placeA = () => {
    const o = A.sim.lp[0];
    d2.subVectors(target, o).normalize();
    for (let i = 1; i <= A.sim.N; i++) {
      A.sim.lp[i].copy(o).addScaledVector(d2, (len * 0.98 * i) / A.sim.N);
      A.sim.lv[i].set(0, 0, 0);
    }
  };
  const log = { rabiola: false, inicio: null, corte: null, aparou: null };
  for (let f = 0; f < 60 * 8; f++) {
    for (const F of arena.flyers) F.beginStep(dt);
    for (let s = 0; s < 16; s++) {
      for (const F of arena.flyers) F.sim.subStep(s);
      if (!log.rabiola) {
        target.add(shift);
        const tn = B.sim.tp[Math.floor(B.sim.type.tail.nodes * 0.6)];
        target.x = tn.x;
        target.y = tn.y;
        placeA();
      }
      arena.relo.constrain();
      arena._constrainTails();
      arena._constrainCaught();
      if (s % 4 === 3) {
        arena.relo.update(arena.flyers, dt / 4);
        arena._detectTailHooks();
      }
    }
    for (const F of arena.flyers) F.endStep();
    arena.frame++;
    arena._collectEvents();
    arena._updateTailHooks(dt);
    if (arena.frame % 3 === 0) arena._checkAparar();
    arena._updateCaught(dt);
    if (process.env.DEBUG && f % 10 === 0) {
      let md = 1e9;
      for (let i = 1; i < A.sim.N; i++) for (let k = 1; k <= B.sim.type.tail.nodes; k++) md = Math.min(md, B.sim.tp[k].distanceTo(A.sim.lp[i]));
      console.log(`    t=${(f * dt).toFixed(2)} dist linha-rabiola mín=${md.toFixed(2)} Tz=${B.sim.tp[9].z.toFixed(1)} Az(meio)=${A.sim.lp[30].z.toFixed(1)}`);
    }
    for (const ev of arena.events) {
      if (ev.type === 'rabiola') log.rabiola = true;
      if (ev.type === 'inicio' && !log.inicio) log.inicio = { via: !!(ev.contact && ev.contact.viaRabiola), t: f * dt };
      if (ev.type === 'corte' && !log.corte) log.corte = { winner: ev.winner.name, time: ev.time };
      if (ev.type === 'aparou' && !log.aparou) log.aparou = { by: ev.winner.name, how: ev.how };
    }
    arena.events.length = 0;
    if (log.corte && (log.aparou || f > 60 * 6)) break;
  }
  return log;
}

console.log('=== Entrar pela rabiola ===');
let hooked = 0;
let viaRelo = 0;
let aWins = 0;
let caughtViaTail = 0;
const runs = process.env.DEBUG ? 1 : 12;
for (let k = 0; k < runs; k++) {
  const { A, B, arena } = setup(500 + k * 104729);
  const r = sweepIntoTail(A, B, arena);
  if (r.rabiola) hooked++;
  if (r.inicio && r.inicio.via) viaRelo++;
  if (r.corte && r.corte.winner === 'A') aWins++;
  if (r.aparou && r.aparou.by === 'A' && r.aparou.how === 'rabiola') caughtViaTail++;
  console.log(`  rodada ${k + 1}: rabiola=${r.rabiola} relo=${r.inicio ? (r.inicio.via ? 'pela rabiola' : 'linha') : '-'} corte=${r.corte ? r.corte.winner + ' em ' + r.corte.time.toFixed(2) + ' s' : '-'} aparou=${r.aparou ? r.aparou.by + ' (' + r.aparou.how + ')' : '-'}`);
}
check(hooked >= runs * 0.8, `a linha pega a rabiola quando passa por ela (${hooked}/${runs})`);
check(viaRelo >= hooked * 0.8, `rabiola presa arrasta a pipa e vira relo (${viaRelo}/${hooked})`);
check(aWins >= runs * 0.65, `quem entrou pela rabiola ganha a maioria dos relos (${aWins}/${runs})`);
check(caughtViaTail >= aWins * 0.8, `cortando pela rabiola, a pipa já sai aparada (${caughtViaTail}/${aWins})`);

console.log('\n=== Pipa mandada boiando ===');
function floatTime(lineLen) {
  const { B, arena } = setup(7);
  B.sim.reset(B.sim.lp[0].clone(), lineLen, 45);
  for (let f = 0; f < 300; f++) arena.step(dt);
  B.sim.cutSeg = 2;
  const y0 = B.sim.kp.y;
  let t = 0;
  while (t < 40 && B.sim.kp.y > Math.max(2, y0 * 0.35)) {
    arena.step(dt);
    t += dt;
  }
  return t;
}
const t20 = floatTime(20);
const t70 = floatTime(70);
console.log(`  tempo até descer a 35% da altura: 20 m de linha ${t20.toFixed(1)} s, 70 m de linha ${t70.toFixed(1)} s`);
check(t20 >= 3, 'mandada boia alguns segundos');
check(t70 > t20 * 1.4, 'com muita linha pendurada, boia bem mais');

console.log(failures ? `\n${failures} falha(s)` : '\ntodos os cenários OK');
process.exitCode = failures ? 1 : 0;
