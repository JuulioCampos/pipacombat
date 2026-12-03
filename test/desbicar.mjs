// Cenários do desbicar, conferidos contra o comportamento esperado:
//  1) desbicadas seguidas alternam o bico esquerda/direita;
//  2) com o bico parado num lado, sem puxar, a pipa vai devagar para esse lado;
//  3) puxando, ela vai bem mais rápido na direção do bico;
//  4) desbicar não tira linha do carretel.
import { Vector3 } from 'three';
import { Wind } from '../src/physics/wind.js';
import { KiteSim } from '../src/physics/sim.js';
import { KITE_TYPES, KITE_ORDER } from '../src/physics/kiteTypes.js';
import { pullCurve, desbicarCurve, PULL_TIME } from '../src/gesture.js';

const ROOF = 6;
const handBase = new Vector3(0.3, ROOF + 1.4, 0.4);
const dt = 1 / 60;
const deg = (r) => ((r * 180) / Math.PI).toFixed(0).padStart(4);
let failures = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? 'OK  ' : 'FALHA'} ${msg}`);
  if (!ok) failures++;
};

function seeded(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

function makeSim(key) {
  const sim = new KiteSim(new Wind(), (x, z) => (Math.abs(x) < 4 && Math.abs(z) < 4 ? ROOF : 0));
  sim.setType(KITE_TYPES[key]);
  sim.reset(handBase, 40, 45);
  return sim;
}

/** Velocidade da pipa no plano de visão do empinador: x direita, y cima. */
function screenVel(sim) {
  const d = new Vector3().subVectors(sim.kp, handBase).normalize();
  const e1 = new Vector3(0, 1, 0).addScaledVector(d, -d.y).normalize();
  const e2 = new Vector3().crossVectors(d, e1);
  const x = sim.kv.dot(e2);
  const y = sim.kv.dot(e1);
  const hd = sim.heading();
  // componente da velocidade de tela na direção do bico (como o empinador vê)
  return { x, y, along: x * Math.sin(hd) + y * Math.cos(hd) };
}

function runner(sim) {
  const hand = handBase.clone();
  const prev = new Vector3();
  const st = { t: 0, desbT: 10, pullT: 10, pulling: false };
  const toKite = () => new Vector3().subVectors(sim.kp, handBase).normalize();
  return {
    st,
    desbicar(rand) {
      st.desbT = 0;
      return sim.desbicar(rand);
    },
    run(secs, opts = {}) {
      const n = Math.round(secs / dt);
      for (let i = 0; i < n; i++) {
        if (opts.pull && (!st.wasPull || st.pullT > PULL_TIME)) st.pullT = 0;
        st.wasPull = !!opts.pull;
        const dir = toKite();
        prev.copy(hand);
        hand
          .copy(handBase)
          .addScaledVector(dir, 0.45 * desbicarCurve(st.desbT))
          .addScaledVector(dir, -sim.type.pullStroke * pullCurve(st.pullT));
        sim.wind.update(dt);
        sim.step(dt, prev, hand, { release: !!opts.release, pull: !!opts.pull });
        st.t += dt;
        st.desbT += dt;
        st.pullT += dt;
      }
    },
  };
}

for (const key of KITE_ORDER) {
  const type = KITE_TYPES[key];
  console.log(`\n=== ${type.name} ===`);

  {
    const sim = makeSim(key);
    const r = runner(sim);
    r.run(6);
    const L0 = sim.lineOut;
    const rand = seeded(7);
    const heads = [];
    let spins = 0;
    for (let k = 0; k < 6; k++) {
      const res = r.desbicar(() => 0.5);
      if (res.spin) spins++;
      r.run(0.9);
      heads.push(sim.heading());
    }
    void rand;
    console.log('  bico após cada desbicada:', heads.map(deg).join(' '));
    let alternates = true;
    for (let k = 1; k < heads.length; k++) if (Math.sign(heads[k]) === Math.sign(heads[k - 1])) alternates = false;
    check(alternates, 'desbicadas alternam o lado do bico');
    check(Math.abs(sim.lineOut - L0) < 0.01, `desbicar não manda linha (${L0.toFixed(1)} -> ${sim.lineOut.toFixed(1)} m)`);
  }

  {
    const sim = makeSim(key);
    const r = runner(sim);
    r.run(6);
    r.desbicar(() => 0.5);
    r.run(1.6);
    const hd = sim.heading();
    let drift = 0;
    let driftAlong = 0;
    for (let k = 0; k < 60; k++) {
      r.run(1 / 60);
      drift += screenVel(sim).x / 60;
      driftAlong += screenVel(sim).along / 60;
    }
    let fast = 0;
    const Lpull = sim.lineOut;
    const h2 = sim.heading();
    const sim2 = sim;
    for (let k = 0; k < 60; k++) {
      r.run(1 / 60, { pull: true });
      fast += screenVel(sim2).along / 60;
    }
    console.log(
      `  bico ${deg(hd)}° -> parada: ${drift.toFixed(1)} m/s de lado, ${driftAlong.toFixed(1)} m/s no rumo do bico; puxando: ${fast.toFixed(1)} m/s no rumo do bico`,
    );
    check(Math.sign(drift) === Math.sign(hd), 'sem puxar, vai para o lado do bico');
    check(Math.abs(drift) < 4, 'sem puxar, vai devagar');
    check(fast > driftAlong * 1.5 && fast > 2, 'puxando, vai bem mais rápido no rumo do bico');
    check(Math.abs(sim.lineOut - Lpull) < 0.01, `puxar não enrola nem manda linha (${Lpull.toFixed(1)} -> ${sim.lineOut.toFixed(1)} m)`);
  }

  {
    // Reatividade: tempo até o bico completar 80% da virada e ganho de velocidade da 1ª puxada.
    const sim = makeSim(key);
    const r = runner(sim);
    r.run(6);
    const h0 = sim.heading();
    r.desbicar(() => 0.5);
    let tTurn = null;
    const target = sim.swing.remaining;
    for (let k = 0; k < 60 && tTurn === null; k++) {
      r.run(1 / 60);
      if (Math.abs(sim.heading() - h0) >= 0.8 * Math.abs(target)) tTurn = (k + 1) / 60;
    }
    r.run(1.0);
    const v0 = Math.hypot(screenVel(sim).x, screenVel(sim).y);
    let vPeak = 0;
    let tPeak = 0;
    for (let k = 0; k < 18; k++) {
      r.run(1 / 60, { pull: k < 2 });
      const v = Math.hypot(screenVel(sim).x, screenVel(sim).y);
      if (v > vPeak) {
        vPeak = v;
        tPeak = (k + 1) / 60;
      }
    }
    console.log(`  bico vira 80% em ${tTurn ? (tTurn * 1000).toFixed(0) + ' ms' : '>1 s'}; 1 puxada: ${v0.toFixed(1)} -> ${vPeak.toFixed(1)} m/s em ${(tPeak * 1000).toFixed(0)} ms`);
    check(tTurn !== null && tTurn <= 0.25, 'desbicar responde rápido (<= 250 ms)');
    check(vPeak > v0 + 1.5 && tPeak <= 0.2, 'uma puxada dá velocidade na hora');
    r.desbicar(() => 0.5);
    r.run(0.1);
    const d1 = sim.swing ? sim.swing.dir : 0;
    r.desbicar(() => 0.5);
    const d2 = sim.swing ? sim.swing.dir : 0;
    check(d1 !== 0 && d2 === -d1, 'desbicar no meio do giro inverte na hora');
  }

  {
    // Combo: desbicadas rápidas (0,3 s) bombeiam o balanço; o bico abre mais a cada vez.
    const sim = makeSim(key);
    const r = runner(sim);
    r.run(6);
    const heads = [];
    for (let k = 0; k < 6; k++) {
      r.desbicar(() => 0.5);
      r.run(0.3);
      heads.push(sim.heading());
    }
    console.log('  combo rápido, bico:', heads.map(deg).join(' '));
    let alt = true;
    for (let k = 1; k < heads.length; k++) if (Math.sign(heads[k]) === Math.sign(heads[k - 1])) alt = false;
    // cresce até perto de apontar para baixo (~150°), depois satura
    const a = heads.map(Math.abs);
    const growing = a[2] > a[0] + 0.15 && (a[4] > a[2] + 0.1 || a[2] > 2.4);
    check(alt, 'no combo continua alternando o lado');
    check(growing, 'no combo o bico abre cada vez mais');
    check(Math.max(...heads.map(Math.abs)) > 2.0, 'combo leva o bico até apontar para baixo (> 115°)');
  }

  {
    const gain = [];
    for (const ws of [3.5, 9]) {
      const sim = makeSim(key);
      sim.wind.baseSpeed = ws;
      const r = runner(sim);
      r.run(6);
      r.desbicar(() => 0.5);
      r.run(1.6);
      let v = 0;
      for (let k = 0; k < 60; k++) {
        r.run(1 / 60, { pull: true });
        v += screenVel(sim).along / 60;
      }
      gain.push(v);
    }
    console.log(`  puxando com vento fraco ${gain[0].toFixed(1)} m/s, forte ${gain[1].toFixed(1)} m/s`);
    check(gain[1] > gain[0], 'com mais vento a puxada rende mais');
  }

  {
    let spins = 0;
    const trials = 40;
    const sim = makeSim(key);
    const r = runner(sim);
    r.run(4);
    const rand = seeded(11);
    for (let k = 0; k < trials; k++) {
      const res = r.desbicar(rand);
      if (res && res.spin) spins++;
      r.run(0.9);
      if (sim.crashed) {
        sim.reset(handBase, 40, 45);
        r.run(3);
      }
    }
    console.log(`  rodou ${spins} de ${trials} desbicadas`);
  }
}
console.log(failures ? `\n${failures} falha(s)` : '\ntodos os cenários OK');
process.exitCode = failures ? 1 : 0;
