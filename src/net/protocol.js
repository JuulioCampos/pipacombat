// Protocolo do modo online (servidor autoritativo).
//
// Cliente → servidor (JSON):
//   { t:'list' }                                    salas abertas
//   { t:'create', room, name, max, npcs, npcCount }  cria e entra (vira o dono)
//   { t:'join', room, name }
//   { t:'leave' }
//   { t:'in', p, r, l, mx, my, d }                  comandos: puxar, descarregar, recolher, mão, nº de desbicadas
//   { t:'launch', kite, line }  { t:'relaunch' }    empinar outra / relançar a mesma
//   { t:'npcs', on, count }  { t:'restart' }        só o dono
//
// Servidor → cliente:
//   { t:'rooms', list }  { t:'joined', you, room, host }  { t:'roster', host, max, npcs, npcCount, flyers }
//   { t:'meta', ... }  4×/s: placar, inventário, relos, quem segura pipa
//   { t:'ev', list }     eventos do jogo (relo, corte, aparou...) com ids no lugar dos empinadores
//   binário              20×/s: estado físico de todas as pipas (snapshot)

import { KITE_ORDER } from '../physics/kiteTypes.js';
import { LINE_ORDER } from '../physics/lineTypes.js';
import { pullCurve } from '../gesture.js';

export const SNAPSHOT_HZ = 20;
export const META_HZ = 4;
export const INPUT_HZ = 30;
export const MAX_TAIL = 20;
const LINE_SCALE = 50; // 2 cm por unidade, relativo à mão (±655 m)
const TAIL_SCALE = 200; // 5 mm por unidade, relativo ao nó do cabresto
const FLOATS = 18;

const q16 = (v, s) => Math.max(-32767, Math.min(32767, Math.round(v * s)));

/** Bytes de um empinador no snapshot. */
function flyerBytes(N) {
  return 2 + 1 + 1 + 1 + 1 + 1 + 1 + FLOATS * 4 + (N + 1) * 6 + MAX_TAIL * 6;
}

export function encodeSnapshot(flyers, time, seq) {
  const N = flyers.length ? flyers[0].sim.N : 48;
  const size = 4 + 8 + 1 + flyers.length * flyerBytes(N);
  const buf = new ArrayBuffer(size);
  const v = new DataView(buf);
  let o = 0;
  v.setUint32(o, seq); o += 4;
  v.setFloat64(o, time); o += 8;
  v.setUint8(o, flyers.length); o += 1;
  for (const f of flyers) {
    const s = f.sim;
    v.setUint16(o, f.id); o += 2;
    const flags = (f.alive ? 1 : 0) | (f.hasKite ? 2 : 0) | (s.crashed ? 4 : 0);
    v.setUint8(o, flags); o += 1;
    v.setInt8(o, s.cutSeg); o += 1;
    v.setUint8(o, KITE_ORDER.indexOf(f.kiteKey)); o += 1;
    v.setUint8(o, LINE_ORDER.indexOf(f.lineKey)); o += 1;
    const M = Math.min(MAX_TAIL - 1, s.type.tail.nodes);
    v.setUint8(o, M); o += 1;
    v.setUint8(o, s.N); o += 1;
    const fl = [
      s.lineOut, s.payoutSpeed, s.tf, s.handTension, s.tensionSmooth,
      f.body.yaw, f.body.lean, pullCurve(f.pullT),
      s.d.x, s.d.y, s.d.z, s.u.x, s.u.y, s.u.z,
      f.hand.x, f.hand.y, f.hand.z, s.lineMax,
    ];
    for (const x of fl) {
      v.setFloat32(o, x); o += 4;
    }
    const h = f.hand;
    for (let i = 0; i <= s.N; i++) {
      const p = s.lp[i];
      v.setInt16(o, q16(p.x - h.x, LINE_SCALE)); o += 2;
      v.setInt16(o, q16(p.y - h.y, LINE_SCALE)); o += 2;
      v.setInt16(o, q16(p.z - h.z, LINE_SCALE)); o += 2;
    }
    const kp = s.lp[s.N];
    for (let i = 0; i < MAX_TAIL; i++) {
      const p = s.tp[Math.min(i, M)];
      v.setInt16(o, q16(p.x - kp.x, TAIL_SCALE)); o += 2;
      v.setInt16(o, q16(p.y - kp.y, TAIL_SCALE)); o += 2;
      v.setInt16(o, q16(p.z - kp.z, TAIL_SCALE)); o += 2;
    }
  }
  return buf;
}

/** Decodifica em arrays planos (rápidos de interpolar no cliente). */
export function decodeSnapshot(buf) {
  const v = new DataView(buf);
  let o = 0;
  const seq = v.getUint32(o); o += 4;
  const time = v.getFloat64(o); o += 8;
  const count = v.getUint8(o); o += 1;
  const flyers = [];
  for (let k = 0; k < count; k++) {
    const id = v.getUint16(o); o += 2;
    const flags = v.getUint8(o); o += 1;
    const cutSeg = v.getInt8(o); o += 1;
    const kite = KITE_ORDER[v.getUint8(o)]; o += 1;
    const line = LINE_ORDER[v.getUint8(o)]; o += 1;
    const M = v.getUint8(o); o += 1;
    const N = v.getUint8(o); o += 1;
    const fl = new Float32Array(FLOATS);
    for (let i = 0; i < FLOATS; i++) {
      fl[i] = v.getFloat32(o); o += 4;
    }
    const hx = fl[14], hy = fl[15], hz = fl[16];
    const lp = new Float32Array((N + 1) * 3);
    for (let i = 0; i <= N; i++) {
      lp[i * 3] = hx + v.getInt16(o) / LINE_SCALE; o += 2;
      lp[i * 3 + 1] = hy + v.getInt16(o) / LINE_SCALE; o += 2;
      lp[i * 3 + 2] = hz + v.getInt16(o) / LINE_SCALE; o += 2;
    }
    const kx = lp[N * 3], ky = lp[N * 3 + 1], kz = lp[N * 3 + 2];
    const tp = new Float32Array(MAX_TAIL * 3);
    for (let i = 0; i < MAX_TAIL; i++) {
      tp[i * 3] = kx + v.getInt16(o) / TAIL_SCALE; o += 2;
      tp[i * 3 + 1] = ky + v.getInt16(o) / TAIL_SCALE; o += 2;
      tp[i * 3 + 2] = kz + v.getInt16(o) / TAIL_SCALE; o += 2;
    }
    flyers.push({
      id, alive: !!(flags & 1), hasKite: !!(flags & 2), crashed: !!(flags & 4), cutSeg, kite, line, M, N,
      lineOut: fl[0], payout: fl[1], tf: fl[2], handTension: fl[3], tensionSmooth: fl[4],
      yaw: fl[5], lean: fl[6], pull: fl[7], d: [fl[8], fl[9], fl[10]], u: [fl[11], fl[12], fl[13]],
      hand: [hx, hy, hz], lineMax: fl[17], lp, tp,
    });
  }
  return { seq, time, flyers };
}

// ---------- eventos e meta (JSON) ----------

const isFlyer = (x) => x && typeof x === 'object' && x.sim && typeof x.id === 'number';

/** Troca empinadores por { _f: id } e tira objetos pesados (contato) do evento. */
export function serializeEvent(ev) {
  const out = {};
  for (const [k, val] of Object.entries(ev)) {
    if (isFlyer(val)) out[k] = { _f: val.id };
    else if (k === 'contact') out[k] = val ? { viaRabiola: !!val.viaRabiola } : null;
    else if (val && typeof val === 'object' && !Array.isArray(val) && !val.isVector3) out[k] = val;
    else if (typeof val !== 'object' || val === null) out[k] = val;
  }
  return out;
}

export function deserializeEvent(ev, byId) {
  const out = {};
  for (const [k, val] of Object.entries(ev)) out[k] = val && typeof val === 'object' && '_f' in val ? byId(val._f) : val;
  return out;
}

export function flyerMeta(f) {
  return {
    id: f.id,
    stats: f.stats,
    kites: f.inv.kites,
    lines: f.inv.lines,
    hasKite: f.hasKite,
    alive: f.alive,
    caughtBy: f.caughtBy ? f.caughtBy.id : 0,
    caughtTime: f.caughtTime || 0,
    caughtSeg: f.caughtSeg || 0,
    lostKite: f.lostKite || null,
    kite: f.kiteKey,
    line: f.lineKey,
  };
}

export function contactMeta(c) {
  return {
    a: c.a.id,
    b: c.b.id,
    wearA: c.wearA,
    wearB: c.wearB,
    entryA: c.entryA,
    entryB: c.entryB,
    spotA: c.spotA,
    spotB: c.spotB,
    biteOnA: c.biteOnA || 1,
    biteOnB: c.biteOnB || 1,
    normal: c.normal,
    engaged: c.engaged,
    point: [c.point.x, c.point.y, c.point.z],
  };
}
