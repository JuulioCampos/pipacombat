import { Vector3 } from 'three';
import { ReloSystem } from '../physics/relo.js';

const RELO_EVERY = 4;
const CATCH_DIST = 0.6; // pipa mandada encostando numa linha: enrosca
const TRAIL_CATCH_DIST = 0.35; // linha pendurada da mandada cruzando outra linha: enrosca
// linha encostando na rabiola pega: a de sacola com laços é larga, a fita da arraia é estreita
const tailCatchDist = (type) => (type.tail.bows ? 0.32 : 0.2);
const TAIL_PULL_TIME = 0.35; // s com a rabiola presa até a pipa ser arrastada para a linha
const TAIL_BREAK_TIME = 3.0; // a rabiola rasga/solta se ficar presa muito tempo sem relo
export const HOLD_TIME = 10; // s segurando a pipa aparada na linha até ela ser dele
export const HAND_REACH = 3.5; // m de linha até a mão: recolheu a aparada até aqui, ela é dele (lineMin é 3 m)

const _p = new Vector3();
const _q = new Vector3();

/**
 * Laje com vários empinadores: avança todas as físicas juntas, resolve o relo entre as
 * linhas a cada poucos subpassos e transforma o que acontece em eventos de jogo.
 *
 * Rabiola: quando a linha de alguém pega a rabiola de outra pipa, a rabiola escorrega pela linha
 * e arrasta a pipa até ela. O relo começa já enganchado no pé da pipa do outro, com vantagem
 * para quem pegou, e se ele cortar a pipa já sai aparada na linha dele.
 */
export class Arena {
  constructor(flyers, rand = Math.random) {
    this.flyers = flyers;
    this.relo = new ReloSystem(rand);
    this.events = [];
    this.frame = 0;
    this.tailHooks = [];
    for (const f of flyers) f.onBeforeLaunch = (lost) => this.resolveLost(lost);
  }

  /** Alguém entrou no meio da partida (online). */
  addFlyer(f) {
    if (!this.flyers.includes(f)) this.flyers.push(f);
    f.onBeforeLaunch = (lost) => this.resolveLost(lost);
  }

  /** Alguém saiu: some com ele de relos, rabiolas e pipas seguradas. */
  removeFlyer(f) {
    const k = this.flyers.indexOf(f);
    if (k >= 0) this.flyers.splice(k, 1);
    this.relo.contacts = this.relo.contacts.filter((c) => c.a !== f && c.b !== f);
    this.relo._snap.delete(f);
    this.tailHooks = this.tailHooks.filter((t) => t.hooker !== f && t.victim !== f);
    for (const o of this.flyers) if (o.caughtBy === f) o.caughtBy = null;
  }

  /**
   * O dono vai empinar outra pipa enquanto a perdida ainda está no céu: se alguém a segura, ela
   * fica com ele na hora; se está só boiando, some.
   */
  resolveLost(lost) {
    if (lost.caughtBy) this._grant(lost);
    lost.caughtBy = null;
  }

  step(dt) {
    const flyers = this.flyers;
    for (const f of flyers) f.beginStep(dt);
    const S = flyers[0].sim.substeps;
    for (let s = 0; s < S; s++) {
      for (const f of flyers) f.sim.subStep(s);
      this.relo.constrain(dt / S);
      this._constrainTails();
      this._constrainCaught();
      if (s % RELO_EVERY === RELO_EVERY - 1) {
        this.relo.update(flyers, (dt * RELO_EVERY) / S);
        this._detectTailHooks();
      }
    }
    for (const f of flyers) f.endStep();
    this.frame++;
    this._collectEvents();
    this._updateTailHooks(dt);
    if (this.frame % 3 === 0) this._checkAparar();
    this._updateCaught(dt);
  }

  tailHookOf(flyer) {
    return this.tailHooks.find((t) => t.hooker === flyer || t.victim === flyer) || null;
  }

  _collectEvents() {
    for (const ev of this.relo.events) {
      if (ev.type === 'corte') {
        // Cortou quem estava com a rabiola presa na linha dele: a pipa já vem aparada.
        const hook = this.tailHooks.find((t) => t.hooker === ev.winner && t.victim === ev.loser);
        if (hook) {
          ev.viaRabiola = true;
          this._catch(ev.loser, ev.winner, hook.seg, 'rabiola');
        }
        this.tailHooks = this.tailHooks.filter((t) => t.victim !== ev.loser && t.hooker !== ev.loser);
      }
      this.events.push(ev);
    }
    this.relo.events.length = 0;
    for (const f of this.flyers) {
      for (const ev of f.events) {
        this.events.push({ ...ev, flyer: f });
      }
      f.events.length = 0;
    }
  }

  // ---------- rabiola ----------

  _detectTailHooks() {
    for (const hooker of this.flyers) {
      if (!hooker.alive || hooker.mandada) continue;
      for (const victim of this.flyers) {
        if (victim === hooker || !victim.alive || victim.mandada) continue;
        if (this.tailHooks.some((t) => t.hooker === hooker && t.victim === victim)) continue;
        const hit = this._tailTouch(hooker, victim);
        if (hit) {
          this.tailHooks.push({ hooker, victim, seg: hit.seg, node: hit.node, time: 0 });
          this.events.push({ type: 'rabiola', hooker, victim });
        }
      }
    }
  }

  _updateTailHooks(dt) {
    for (let k = this.tailHooks.length - 1; k >= 0; k--) {
      const t = this.tailHooks[k];
      t.time += dt;
      const gone = !t.hooker.alive || t.hooker.mandada || !t.victim.alive || t.victim.mandada;
      const inRelo = this.relo.contacts.some(
        (c) => (c.a === t.hooker && c.b === t.victim) || (c.a === t.victim && c.b === t.hooker),
      );
      if (gone) {
        this.tailHooks.splice(k, 1);
        continue;
      }
      if (!inRelo && t.time > TAIL_PULL_TIME) {
        // A rabiola presa puxou a pipa até a linha: as linhas se encontram perto da pipa dele.
        const vs = t.victim.sim;
        const ub = vs.N - 0.6;
        const c = this.relo.forceContact(t.hooker, t.victim, t.seg + 0.5, ub, t.hooker);
        if (c) {
          t.relo = true;
          c.viaRabiola = true;
        }
      }
      if (!inRelo && t.time > TAIL_BREAK_TIME) {
        this.tailHooks.splice(k, 1);
        this.events.push({ type: 'rabiola_soltou', hooker: t.hooker, victim: t.victim });
      }
    }
  }

  _tailTouch(hooker, victim) {
    const hs = hooker.sim;
    const vs = victim.sim;
    const M = vs.type.tail.nodes;
    const R = tailCatchDist(vs.type);
    const r2 = R * R;
    // caixa da rabiola para descartar rápido
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let k = 1; k <= M; k++) {
      const p = vs.tp[k];
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
      if (p.z < minZ) minZ = p.z; if (p.z > maxZ) maxZ = p.z;
    }
    const m = R;
    for (let i = 1; i < hs.N - 1; i++) {
      const a = hs.lp[i];
      const b = hs.lp[i + 1];
      if (Math.max(a.x, b.x) < minX - m || Math.min(a.x, b.x) > maxX + m) continue;
      if (Math.max(a.y, b.y) < minY - m || Math.min(a.y, b.y) > maxY + m) continue;
      if (Math.max(a.z, b.z) < minZ - m || Math.min(a.z, b.z) > maxZ + m) continue;
      for (let k = 2; k <= M; k++) {
        if (distPointSeg2(vs.tp[k], a, b) < r2) return { seg: i, node: k };
      }
    }
    return null;
  }

  /** A rabiola presa acompanha a linha de quem pegou (escorrega até o ponto mais próximo). */
  _constrainTails() {
    for (const t of this.tailHooks) {
      const hs = t.hooker.sim;
      const vs = t.victim.sim;
      const p = vs.tp[t.node];
      let best = Infinity;
      let bi = t.seg;
      for (let i = Math.max(1, t.seg - 3); i <= Math.min(hs.N - 1, t.seg + 3); i++) {
        const d = distPointSeg2(p, hs.lp[i], hs.lp[i + 1]);
        if (d < best) {
          best = d;
          bi = i;
        }
      }
      t.seg = bi;
      closestOnSeg(p, hs.lp[bi], hs.lp[bi + 1], _q);
      p.lerp(_q, 0.6);
    }
  }

  // ---------- aparar ----------

  /**
   * Pipa mandada que encosta numa linha (a pipa ou a linha que ela arrasta) enrosca: quem pegou
   * aparou. Enquanto boia, a linha pendurada é o que mais costuma enroscar.
   */
  _checkAparar() {
    for (const lost of this.flyers) {
      if (!lost.mandada || !lost.alive || lost.caughtBy || lost.cutTime < 0.5) continue;
      const ls = lost.sim;
      for (const f of this.flyers) {
        if (f === lost || f.mandada || !f.alive) continue;
        const lp = f.sim.lp;
        let caught = -1;
        for (let i = 3; i < f.sim.N && caught < 0; i++) {
          if (distPointSeg2(ls.kp, lp[i], lp[i + 1]) < CATCH_DIST * CATCH_DIST) caught = i;
        }
        for (let j = ls.cutSeg + 2; j < ls.N && caught < 0; j += 2) {
          for (let i = 3; i < f.sim.N; i++) {
            if (distPointSeg2(ls.lp[j], lp[i], lp[i + 1]) < TRAIL_CATCH_DIST * TRAIL_CATCH_DIST) {
              caught = i;
              break;
            }
          }
        }
        if (caught >= 0) {
          this._catch(lost, f, caught, 'linha');
          break;
        }
      }
    }
  }

  _catch(lost, by, seg, how) {
    lost.caughtBy = by;
    lost.caughtSeg = seg;
    lost.caughtTime = 0;
    this.events.push({ type: 'aparou', winner: by, loser: lost, how, kite: lost.lostKite });
  }

  /** Pipa aparada fica pendurada na linha de quem aparou, até ele recolher. */
  _constrainCaught() {
    for (const lost of this.flyers) {
      const by = lost.caughtBy;
      if (!by) continue;
      const bs = by.sim;
      const i = Math.min(bs.N - 1, lost.caughtSeg);
      _p.copy(bs.lp[i]).lerp(bs.lp[i + 1], 0.5);
      lost.sim.kp.lerp(_p, 0.5);
      lost.sim.kv.copy(bs.lv[i]);
    }
  }

  /** Segurou o tempo todo: a pipa e a linha que ela arrastava passam a ser de quem aparou. */
  _grant(lost) {
    const by = lost.caughtBy;
    lost.caughtBy = null;
    lost.alive = false;
    lost.model.root.visible = false;
    this.events.push({ type: 'pipa_ganha', winner: by, loser: lost, kite: lost.lostKite, line: lost.lostLine, meters: lost.lostTrail });
  }

  _updateCaught(dt) {
    for (const lost of this.flyers) {
      const by = lost.caughtBy;
      if (!by) continue;
      lost.caughtTime += dt;
      if (by.mandada || !by.alive) {
        // Cortaram quem estava segurando: a pipa aparada volta a boiar e outro pode pegar.
        lost.caughtBy = null;
        this.events.push({ type: 'aparada_perdida', winner: by, loser: lost, kite: lost.lostKite });
      } else if (lost.caughtTime >= HOLD_TIME || (lost.caughtTime > 1 && caughtReach(lost) <= HAND_REACH)) {
        this._grant(lost);
      }
    }
  }
}

/** Metros de linha entre a mão de quem aparou e o ponto onde a pipa aparada está presa. */
export function caughtReach(lost) {
  const s = lost.caughtBy.sim;
  return (Math.min(s.N, lost.caughtSeg + 0.5) / s.N) * s.lineOut;
}

function closestOnSeg(p, a, b, out) {
  out.subVectors(b, a);
  const L = out.lengthSq();
  let t = L > 0 ? _p.subVectors(p, a).dot(out) / L : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return out.multiplyScalar(t).add(a);
}

function distPointSeg2(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
  const L = abx * abx + aby * aby + abz * abz;
  let t = L > 0 ? (apx * abx + apy * aby + apz * abz) / L : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
  return dx * dx + dy * dy + dz * dz;
}
