// Relo entre duas linhas cruzadas, comparando entradas e tipos de linha.
import { Vector3 } from 'three';
import { Wind } from '../src/physics/wind.js';
import { KiteSim } from '../src/physics/sim.js';
import { KITE_TYPES } from '../src/physics/kiteTypes.js';
import { LINE_TYPES } from '../src/physics/lineTypes.js';
import { ReloSystem } from '../src/physics/relo.js';
import { pullCurve } from '../src/gesture.js';

const dt = 1 / 60;
const times = [];
let failures = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? 'OK  ' : 'FALHA'} ${msg}`);
  if (!ok) failures++;
};

function aim(sim, hand, yawDeg, elDeg, len) {
  const y = (yawDeg * Math.PI) / 180;
  const e = (elDeg * Math.PI) / 180;
  const dir = new Vector3(Math.sin(y) * Math.cos(e), Math.sin(e), Math.cos(y) * Math.cos(e));
  sim.reset(hand, len, elDeg);
  for (let i = 0; i <= sim.N; i++) sim.lp[i].copy(hand).addScaledVector(dir, (len * i) / sim.N);
  for (let i = 0; i <= sim.N; i++) sim.lprev[i].copy(sim.lp[i]);
  sim.d.copy(dir);
  sim.u.set(0, 1, 0).addScaledVector(dir, -dir.y).normalize();
}

function scenario(label, cfg) {
  const wind = new Wind();
  wind.baseSpeed = 6;
  const mk = (id, line, hand) => {
    const sim = new KiteSim(wind, () => 0);
    sim.setType(KITE_TYPES[(id === 'A' ? cfg.kiteA : cfg.kiteB) || cfg.kite || 'pipa']);
    sim.setLine(typeof line === 'string' ? LINE_TYPES[line] : line);
    return { id, sim, alive: true, hand: hand.clone(), base: hand.clone(), pullT: 10 };
  };
  // Linhas já cruzadas no meio (~19 m das mãos). aAbove: A passa 4 cm acima de B.
  const dy = cfg.aAbove === false ? -0.04 : 0.04;
  const A = mk('A', cfg.lineA, new Vector3(-6, 7 + dy, 0));
  const B = mk('B', cfg.lineB, new Vector3(6, 7, 0));
  aim(A.sim, A.hand, 26, 45, 40);
  aim(B.sim, B.hand, -26, 45, 40);
  let seed = cfg.seed ?? 99;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const relo = new ReloSystem(rand);
  const flyers = [A, B];
  const prev = new Vector3();
  let started = null;
  let cut = null;
  let ended = null;
  let maxWear = { A: 0, B: 0 };
  for (let f = 0; f < 60 * 25 && !cut && !(ended && started !== null); f++) {
    wind.update(dt);
    const inContact = relo.contacts.length > 0;
    const tt = f * dt;
    const attackPull = false;
    if (cfg.liftA && started !== null) A.base.y += cfg.liftA * dt;
    // Entrada: A empurra a linha dele contra a de B (arrasta o braço/anda para o lado de B).
    if (inContact) A.base.x = Math.min(A.base.x + 1.2 * dt, 4);
    for (const F of flyers) {
      const act = inContact ? cfg[F.id] || 'parado' : F === A && attackPull ? 'puxando' : 'parado';
      if (act === 'puxando' && F.pullT > 0.42) F.pullT = 0;
      const dir = new Vector3().subVectors(F.sim.kp, F.base).normalize();
      prev.copy(F.hand);
      F.hand.copy(F.base).addScaledVector(dir, -0.5 * pullCurve(F.pullT));
      F.pullT += dt;
      F.sim.beginStep(dt, prev.clone(), F.hand.clone(), {
        release: act === 'descarregando',
        reel: act === 'puxando',
      });
    }
    for (let s = 0; s < 16; s++) {
      for (const F of flyers) F.sim.subStep(s);
      relo.constrain();
      if (s % 4 === 3) relo.update(flyers, dt / 4);
    }
    for (const F of flyers) F.sim.endStep();
    for (const ev of relo.events) {
      if (ev.type === 'inicio' && !started) {
        started = f * dt;
        if (process.env.DEBUG) console.log('    início: A por cima?', ev.contact.aAbove, 'ua', ev.contact.ua.toFixed(1), 'ub', ev.contact.ub.toFixed(1));
      }
      if (ev.type === 'corte') {
        cut = ev;
        if (process.env.DEBUG) console.log('    corte:', (globalThis.__ring || []).slice(-6).join(' | '));
      }
      if (ev.type === 'fim') ended = ev.reason;
      if (ev.type === 'fim' && process.env.DEBUG) console.log('    fim do relo:', ev.reason, (globalThis.__ring || []).slice(-8).join(' | '));
    }
    relo.events.length = 0;
    const c = relo.contacts[0];
    if (c && process.env.DEBUG && f % 15 === 0) console.log(`    t=${(f * dt).toFixed(2)} N=${c.normal.toFixed(2)} slide=${c.slide.toFixed(2)} uA=${c.speedA.toFixed(2)} uB=${c.speedB.toFixed(2)} bendA=${c.bendA.toFixed(3)} bendB=${c.bendB.toFixed(3)} TA=${A.sim.segTension[Math.floor(c.ua)].toFixed(1)} TB=${B.sim.segTension[Math.floor(c.ub)].toFixed(1)} ua=${c.ua.toFixed(1)} ub=${c.ub.toFixed(1)} wA=${c.wearA.toFixed(2)} wB=${c.wearB.toFixed(2)}`);
    if (!c && process.env.DEBUG && f % 15 === 0) {
      let md = 1e9, mi = 0, mj = 0;
      for (let i = 0; i < 48; i++) for (let j = 0; j < 48; j++) { const d = A.sim.lp[i].distanceTo(B.sim.lp[j]); if (d < md) { md = d; mi = i; mj = j; } }
      const pa = A.sim.lp[mi], pb = B.sim.lp[mj];
      console.log(`    dist mín entre nós ${md.toFixed(2)} em i=${mi} j=${mj} dy=${(pa.y - pb.y).toFixed(2)}`);
    }
    if (!c && process.env.DEBUG && f % 30 === 0) console.log(`    t=${(f * dt).toFixed(2)} sem contato A=(${A.sim.kp.x.toFixed(1)},${A.sim.kp.y.toFixed(1)},${A.sim.kp.z.toFixed(1)}) hdA=${(A.sim.heading() * 57.3).toFixed(0)} L=${A.sim.lineOut.toFixed(0)} B=(${B.sim.kp.x.toFixed(1)},${B.sim.kp.y.toFixed(1)},${B.sim.kp.z.toFixed(1)})`);
    if (c) {
      maxWear.A = Math.max(maxWear.A, c.wearA);
      maxWear.B = Math.max(maxWear.B, c.wearB);
    }
  }
  const t = cut ? (cut.time ?? 0).toFixed(1) : '-';
  if (cut) times.push(cut.time);
  if (cfg.quiet) return { started, cut, ended };
  console.log(
    `\n${label}\n  relo começou: ${started !== null ? started.toFixed(1) + ' s' : 'não'}; ` +
      (cut ? `cortou ${cut.loser.id} em ${t} s de relo (vencedor ${cut.winner.id}: ${cut.entry.label})` : 'ninguém cortou') +
      `; desgaste máx A=${maxWear.A.toFixed(2)} B=${maxWear.B.toFixed(2)}`,
  );
  return { started, cut, ended };
}

if (process.env.DUEL) {
  const [a, b, kb] = process.env.DUEL.split(',');
  duelOnly(a, b, kb);
}
if (process.env.DEBUG) {
  globalThis.__ring = [];
  globalThis.RELO_DEBUG = (c, d) => {
    globalThis.__ring.push(`sep=${d.sep.toFixed(3)} ua=${d.ua.toFixed(1)} ub=${d.ub.toFixed(1)} eng=${c.engaged ? 1 : 0} esc=${c.escaping ? 1 : 0} f=${c.forced ? 1 : 0} fl=${c.flowA.toFixed(1)} up=${c.aAbove ? 1 : 0}`);
    if (globalThis.__ring.length > 40) globalThis.__ring.shift();
  };
}
if (process.env.ONLY) { scenario('debug', JSON.parse(process.env.ONLY)); process.exit(0); }
if (globalThis.__duel) {} else {
var r = scenario('Cerol x cerol: A por cima descarregando, B parado', { lineA: 'cerol', lineB: 'cerol', A: 'descarregando' });
check(r.started !== null, 'linhas cruzadas entram em relo');
check(r.cut && r.cut.loser.id === 'B', 'por cima descarregando corta quem está parado');

r = scenario('Cerol x cerol: A por baixo puxando, B parado', { lineA: 'cerol', lineB: 'cerol', aAbove: false, A: 'puxando' });
check(r.cut && r.cut.loser.id === 'B', 'por baixo puxando corta quem está parado');

r = scenario('Cerol x cerol: B por baixo descarregando, A por cima parado', { lineA: 'cerol', lineB: 'cerol', B: 'descarregando' });
console.log('  (por baixo descarregando: a linha frouxa dobra em volta da esticada de cima e costuma perder)');

r = scenario('Desgrudar: A por cima recolhe e levanta o braço rápido (4 m/s)', { lineA: 'cerol', lineB: 'cerol', A: 'puxando', liftA: 4 });
check(r.ended === 'desgrudou', `levantando a linha rápido por cima, desgruda antes do corte (fim: ${r.ended})`);
r = scenario('Sem desgrudar: A por cima parado, B parado', { lineA: 'cerol', lineB: 'cerol' });
check(!!r.cut, `parados, alguém corta (fim: ${r.ended})`);

r = scenario('Cerol x cerol: A por cima descarregando, B por baixo puxando', { lineA: 'cerol', lineB: 'cerol', A: 'descarregando', B: 'puxando' });
console.log('  (duelo: os dois correndo linha, decide quem corre mais e dobra menos)');

r = scenario('Chilena (A, por cima) x algodão (B), A descarregando devagar', { lineA: 'chilena', lineB: 'algodao', A: 'descarregando' });
check(r.cut && r.cut.loser.id === 'B', 'linha chilena corta algodão');

r = scenario('Algodão (A) por cima descarregando x chilena (B) parada', { lineA: 'algodao', lineB: 'chilena', A: 'descarregando' });
console.log('  (linha fraca contra chilena: mesmo descarregando pode perder)');

r = scenario('Nylon x nylon: A por cima descarregando', { lineA: 'nylon', lineB: 'nylon', A: 'descarregando' });
check(r.cut && r.cut.time >= 1.0, 'nylon liso decide devagar (perto de 1,5 s)');
}

function duelOnly(a, b, kb) {
  setTimeout(() => {}, 0);
  globalThis.__duel = [a, b, kb];
}
// Duelos repetidos: A por cima descarregando x B por baixo puxando, com sorteio do trecho da linha.
function duelGen(label, cfg, actA, actB, runs = 14) {
  let aw = 0;
  let bw = 0;
  for (let k = 0; k < runs; k++) {
    const r = scenario(label, { ...cfg, A: actA, B: actB, seed: 5000 + k * 7919, quiet: true });
    if (r.cut && r.cut.winner.id === 'A') aw++;
    else if (r.cut) bw++;
  }
  console.log(`\n${label}\n  A venceu ${aw}/${runs}, B venceu ${bw}/${runs}`);
  return aw / runs;
}

function duel(label, cfg, runs = 14) {
  let bWins = 0;
  let aWins = 0;
  for (let k = 0; k < runs; k++) {
    const r = scenario(label, { ...cfg, aAbove: true, A: 'descarregando', B: 'puxando', seed: 1000 + k * 7919, quiet: true });
    if (r.cut && r.cut.winner.id === 'B') bWins++;
    else if (r.cut) aWins++;
  }
  console.log(`\n${label}\n  por baixo puxando venceu ${bWins}/${runs}, descarregando venceu ${aWins}/${runs}`);
  return bWins / runs;
}

if (globalThis.__duel) {
  const [a, b, kb] = globalThis.__duel;
  duel(`${a} x ${b}${kb ? ' (' + kb + ')' : ''}`, { lineA: a, lineB: b, kiteB: kb || undefined });
  process.exit(0);
}
let p = duel('Cerol (descarrega, por cima) x cerol (puxa, por baixo)', { lineA: 'cerol', lineB: 'cerol' });
check(p > 0 && p < 0.6, 'linha igual: puxando por baixo tem chance, mas não é favorito');
p = duel('Cerol (descarrega) x chilena (puxa por baixo)', { lineA: 'cerol', lineB: 'chilena' });
check(p >= 0.5, 'chilena puxando por baixo corta fácil quem descarrega com cerol');
p = duel('Chilena (descarrega) x algodão (puxa por baixo)', { lineA: 'chilena', lineB: 'algodao' });
check(p <= 0.15, 'algodão puxando por baixo quase nunca vence chilena');
p = duel('Cerol (descarrega) x chilena num PIPÃO (puxa por baixo)', { lineA: 'cerol', lineB: 'chilena', kiteB: 'pipao' });
check(p >= 0.5, 'puxar por baixo com linha boa corta mesmo sem ser arraia');

// Espessura x entrada.
{
  let p = duelGen('A cerol GROSSO descarregando x B cerol FINO descarregando', { lineA: 'cerol', lineB: 'cerolfino' }, 'descarregando', 'descarregando');
  check(p >= 0.6, 'descarregando, a linha grossa leva vantagem');
  const p1 = duelGen('A cerol GROSSO puxando (por baixo) x B cerol FINO puxando (por cima)', { lineA: 'cerol', lineB: 'cerolfino', aAbove: false }, 'puxando', 'puxando');
  const p2 = duelGen('A cerol GROSSO puxando (por cima) x B cerol FINO puxando (por baixo)', { lineA: 'cerol', lineB: 'cerolfino' }, 'puxando', 'puxando');
  check((p1 + p2) / 2 <= 0.4, `puxando, o cerol fininho leva vantagem (grosso venceu ${Math.round(((p1 + p2) / 2) * 100)}% na média)`);
  p = duelGen('A PIPÃO cerol grosso descarregando x B ARRAIA cerol fino puxando por baixo', { lineA: 'cerol', lineB: 'cerolfino', kiteA: 'pipao', kiteB: 'arraia' }, 'descarregando', 'puxando');
  check(p >= 0.25 && p <= 0.75, 'rabiola grande + linha grossa descarregando x arraia puxando com cerol fino: briga equilibrada');
  p = duelGen('A PIPÃO cerol grosso descarregando x B ARRAIA chilena puxando por baixo', { lineA: 'cerol', lineB: 'chilena', kiteA: 'pipao', kiteB: 'arraia' }, 'descarregando', 'puxando');
  check(p <= 0.45, 'arraia puxando com chilena é muito forte');
}

// Linha mais pesada ganha mais: mesma pipa e mesmo cerol, mas a linha de A tem o dobro do peso.
{
  let aw = 0;
  let bw = 0;
  const runs = 14;
  for (let k = 0; k < runs; k++) {
    const heavy = { ...LINE_TYPES.cerol, density: LINE_TYPES.cerol.density * 2 };
    const r = scenario('forca', { lineA: heavy, lineB: 'cerol', seed: 3000 + k * 7919, quiet: true });
    if (r.cut && r.cut.winner.id === 'A') aw++;
    else if (r.cut) bw++;
  }
  console.log(`\nCerol pesado (2x) x cerol normal, parados\n  pesada venceu ${aw}/${runs}, normal venceu ${bw}/${runs}`);
  check(aw > bw, 'a linha mais forte ganha mais relos');
}

const tmin = Math.min(...times);
const tmax = Math.max(...times);
console.log(`\ntempo de relo até o corte: ${tmin.toFixed(2)} a ${tmax.toFixed(2)} s em ${times.length} cortes`);
check(tmin >= 0.45 && tmax <= 1.55, 'todo relo corta entre 0,5 e 1,5 s');
console.log(failures ? `\n${failures} falha(s)` : '\ntodos os cenários OK');
process.exitCode = failures ? 1 : 0;
