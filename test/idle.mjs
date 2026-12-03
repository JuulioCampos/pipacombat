import { Vector3 } from 'three';
import { Wind } from '../src/physics/wind.js';
import { KiteSim } from '../src/physics/sim.js';
import { KITE_TYPES } from '../src/physics/kiteTypes.js';

const hand = new Vector3(0.3, 7.4, 0.4);
const dt = 1 / 60;
for (const key of ['pipa', 'arraia']) {
  const sim = new KiteSim(new Wind(), (x, z) => (Math.abs(x) < 4 && Math.abs(z) < 4 ? 6 : 0));
  sim.setType(KITE_TYPES[key]);
  sim.reset(hand, 40, 45);
  console.log('==', key);
  for (let i = 0; i < 60 * 12; i++) {
    sim.wind.update(dt);
    sim.step(dt, hand, hand, {});
    if (i % 30 === 0) {
      const n = sim.n, nose = sim.nose, va = sim.va;
      const side = new Vector3().crossVectors(n, nose);
      const vin = va.clone().addScaledVector(sim.d, -va.dot(sim.d)).negate();
      const ds = new Vector3().crossVectors(sim.d, sim.u);
      const err = Math.atan2(vin.dot(ds), vin.dot(sim.u));
      const rel = sim.kp.clone().sub(hand);
      console.log(
        (i * dt).toFixed(1),
        'bico', ((sim.heading() * 180) / Math.PI).toFixed(0),
        'err', ((err * 180) / Math.PI).toFixed(0),
        'vin', vin.length().toFixed(2),
        'ω', sim.omega.toFixed(2),
        'el', ((Math.atan2(rel.y, Math.hypot(rel.x, rel.z)) * 180) / Math.PI).toFixed(0),
        'T', sim.tension.toFixed(2),
        'tail', sim.tailForce.length().toFixed(2),
      );
    }
  }
}
