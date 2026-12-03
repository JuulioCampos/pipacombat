// Uma linha varrida através da outra precisa sempre entrar em relo (nunca atravessar sem contato).
import { Vector3 } from 'three';
import { Wind } from '../src/physics/wind.js';
import { KiteSim } from '../src/physics/sim.js';
import { KITE_TYPES } from '../src/physics/kiteTypes.js';
import { LINE_TYPES } from '../src/physics/lineTypes.js';
import { ReloSystem } from '../src/physics/relo.js';

const dt = 1 / 60;
let failures = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? 'OK  ' : 'FALHA'} ${msg}`);
  if (!ok) failures++;
};

function run(speed, dir, kite) {
  const wind = new Wind();
  const mk = (id, hand, el) => {
    const sim = new KiteSim(wind, () => 0);
    sim.setType(KITE_TYPES[kite]);
    sim.setLine(LINE_TYPES.cerol);
    sim.reset(hand, 40, el);
    return { id, sim, alive: true, hand };
  };
  // A 3 m atrás e mais baixa: no plano y-z as linhas se cruzam a ~24 m de A. A é arrastada de lado.
  const wd = new Vector3();
  wind.sample(new Vector3(0, 7, 0), wd);
  const A = mk('A', new Vector3(-8 * dir, 7, -3), 40);
  const B = mk('B', new Vector3(0, 7, 0), 45);
  const flyers = [A, B];
  const relo = new ReloSystem();
  relo.update(flyers, dt);
  let started = false;
  let ended = null;
  let after = 0;
  let frames = 0;
  const shift = new Vector3(speed * dir * (dt / 16), 0, 0);
  while (frames < 60 * 10 && !ended && (!started || after < 60 * 4)) {
    A.hand.add(new Vector3(speed * dir * dt, 0, 0));
    for (const F of flyers) F.sim.beginStep(dt, F === A ? A.hand.clone().addScaledVector(shift, -16) : F.hand, F.hand, {});
    for (let s = 0; s < 16; s++) {
      for (const F of flyers) F.sim.subStep(s);
      relo.constrain();
      for (let i = 1; i <= A.sim.N; i++) A.sim.lp[i].add(shift);
      if (s % 4 === 3) relo.update(flyers, dt / 4);
    }
    for (const F of flyers) F.sim.endStep();
    for (const ev of relo.events) {
      if (ev.type === 'inicio') started = true;
      if (ev.type === 'fim' && started) ended = ev.reason || 'corte';
      if (ev.type === 'corte') ended = 'corte';
    }
    if (started) after++;
    relo.events.length = 0;
    frames++;
    if (A.hand.x * dir > 30) break;
  }
  return { started, ended: ended || (started ? 'continua em relo' : '-') };
}

if (process.env.ONE) {
  let k = 0;
  globalThis.RELO_DEBUG = (c, d) => {
    if (k++ % 4 === 0) console.log(`  t=${c.time.toFixed(3)} ua=${d.ua.toFixed(2)} ub=${d.ub.toFixed(2)} sep=${d.sep.toFixed(3)} dist=${d.dist.toFixed(3)} n=(${c.n.x.toFixed(2)},${c.n.y.toFixed(2)},${c.n.z.toFixed(2)})`);
  };
  console.log(run(4, 1, 'pipa'));
  process.exit(0);
}
for (const kite of ['pipa', 'arraia']) {
  for (const speed of [1, 4, 10, 20]) {
    for (const dir of [1, -1]) {
      const r = run(speed, dir, kite);
      const label = `${kite} a ${speed} m/s ${dir > 0 ? '->' : '<-'}`;
      check(r.started, `${label}: entra em relo (depois: ${r.ended})`);
      check(r.ended === 'corte', `${label}: cruzou e foi cada uma pra um lado: alguém cortou`);
    }
  }
}
console.log(failures ? `\n${failures} falha(s)` : '\ntodos os cenários OK');
process.exitCode = failures ? 1 : 0;
