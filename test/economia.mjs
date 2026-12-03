// Inventário, pontuação e posse de pipa aparada, com Flyer + Arena + Match reais.
import * as THREE from 'three';

const gradStub = { addColorStop() {} };
const ctxStub = new Proxy({}, { get: (_, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => gradStub : () => {}), set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctxStub }) };

const { Wind } = await import('../src/physics/wind.js');
const { Flyer } = await import('../src/game/flyer.js');
const { Arena, HOLD_TIME } = await import('../src/game/arena.js');
const { Match, POINTS } = await import('../src/game/match.js');
const { START_KITES, START_LINE_M } = await import('../src/game/inventory.js');

const dt = 1 / 60;
let failures = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? 'OK  ' : 'FALHA'} ${msg}`);
  if (!ok) failures++;
};

function world() {
  const scene = new THREE.Scene();
  const wind = new Wind();
  const A = new Flyer(scene, wind, () => 0, new THREE.Vector3(-6, 7, 0), { name: 'A', kite: 'pipa', line: 'cerol' });
  const B = new Flyer(scene, wind, () => 0, new THREE.Vector3(6, 7, 0), { name: 'B', kite: 'arraia', line: 'cerolfino' });
  const arena = new Arena([A, B]);
  const match = new Match([A, B]);
  const step = (secs) => {
    for (let i = 0; i < Math.round(secs / dt); i++) {
      arena.step(dt);
      match.apply(arena.events);
      arena.events.length = 0;
    }
  };
  return { A, B, arena, match, step };
}

console.log('=== Estoque inicial ===');
{
  const { A } = world();
  check(A.hasKite && A.kiteKey === 'pipa', 'começa com uma pipa no ar');
  check(A.inv.kiteCount('pipao') === START_KITES.pipao && A.inv.kiteCount('pipa') === START_KITES.pipa - 1 && A.inv.kiteCount('arraia') === START_KITES.arraia,
    `guardadas: ${A.inv.kiteCount('pipao')} pipões, ${A.inv.kiteCount('pipa')} pipas (+1 no ar), ${A.inv.kiteCount('arraia')} arraias`);
  check(A.inv.lineStock('cerol') === START_LINE_M, `${START_LINE_M} m de linha`);
  check(A.sim.lineMax === START_LINE_M, 'o carretel não solta mais que a linha que tem');
}

console.log('\n=== Cortado: perde a pipa e a linha do lado dela ===');
{
  const { A, B, arena, match, step } = world();
  step(4);
  const lineBefore = A.inv.lineStock('cerol');
  A.sim.cutSeg = Math.floor(A.sim.N * 0.5);
  arena.events.push({ type: 'corte', winner: B, loser: A, entry: null, time: 1 });
  match.apply(arena.events);
  arena.events.length = 0;
  step(0.1);
  const lost = lineBefore - A.inv.lineStock('cerol');
  console.log(`  linha antes ${lineBefore.toFixed(1)} m, perdeu ${lost.toFixed(1)} m (linha solta ${A.sim.lineOut.toFixed(1)} m)`);
  check(!A.hasKite, 'ficou sem pipa no ar');
  check(Math.abs(lost - A.sim.lineOut * 0.48) < 2, 'perdeu o trecho da linha que foi com a pipa');
  check(B.stats.cortes === 1 && B.stats.pontos === POINTS.corte && A.stats.perdidas === 1, `placar: B ${B.stats.cortes} corte/${B.stats.pontos} pts, A ${A.stats.perdidas} perdida`);
  check(A.relaunch() === false, 'sem pipa, não dá para relançar a mesma');
  check(A.launch('pipao', 'cerol') && A.inv.kiteCount('pipao') === START_KITES.pipao - 1, 'empinar outra gasta uma do inventário');
}

console.log(`\n=== Aparou e segurou ${HOLD_TIME} s: a pipa é dele ===`);
{
  const { A, B, arena, step } = world();
  step(4);
  A.sim.cutSeg = 10;
  step(0.1);
  const trail = A.lostTrail;
  const lineB = B.inv.lineStock('cerol');
  const pipasB = B.inv.kiteCount('pipa');
  arena._catch(A, B, 20, 'linha');
  step(HOLD_TIME - 1);
  check(B.inv.kiteCount('pipa') === pipasB && A.caughtBy === B, `com ${HOLD_TIME - 1} s ainda está segurando, não é dele ainda`);
  step(1.2);
  check(B.inv.kiteCount('pipa') === pipasB + 1, 'depois do tempo, +1 pipa do tipo aparado');
  check(Math.abs(B.inv.lineStock('cerol') - (lineB + trail)) < 0.01, `ganhou os ${trail.toFixed(1)} m de cerol grosso que a pipa arrastava`);
  check(B.stats.aparadas === 1 && B.stats.pontos === POINTS.aparada.pipa, `aparada conta no placar (+${POINTS.aparada.pipa} pts)`);
  check(!A.alive && !A.caughtBy, 'a pipa sai do céu');
}

console.log('\n=== Cortaram quem segurava: a pipa volta a boiar ===');
{
  const { A, B, arena, step } = world();
  step(4);
  A.sim.cutSeg = 10;
  step(0.1);
  const pipasB = B.inv.kiteCount('pipa');
  arena._catch(A, B, 20, 'linha');
  step(4);
  B.sim.cutSeg = 10;
  let freed = false;
  for (let i = 0; i < 30; i++) {
    arena.step(dt);
    for (const ev of arena.events) if (ev.type === 'aparada_perdida') freed = true;
    arena.events.length = 0;
  }
  check(freed && !A.caughtBy && A.alive, 'soltou a pipa aparada, ela continua no céu');
  check(B.inv.kiteCount('pipa') === pipasB, 'quem soltou não ganhou nada');
}

console.log('\n=== Acabaram as pipas ===');
{
  const { A, match, step } = world();
  for (const k of ['pipao', 'pipa', 'arraia']) A.inv.kites[k] = 0;
  check(!match.isOut(A), 'com a pipa no ar ainda está no jogo');
  A.sim.cutSeg = 10;
  step(0.1);
  check(match.isOut(A), 'sem pipa no ar e sem guardadas: fora');
}

console.log(failures ? `\n${failures} falha(s)` : '\ntodos os cenários OK');
process.exitCode = failures ? 1 : 0;
