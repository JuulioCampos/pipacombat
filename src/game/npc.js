import * as THREE from 'three';
import { SPOTS } from './layout.js';
import { KITE_ORDER } from '../physics/kiteTypes.js';

const UP = new THREE.Vector3(0, 1, 0);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * NPC empinador. Só mexe nos mesmos controles do jogador (puxar, descarregar, enrolar, desbicar).
 *
 * Estilos de relo:
 *  - 'descarrega': entra e solta linha (corte descarregando);
 *  - 'puxa': entra recolhendo linha rápido com puxadas (corte puxando);
 *  - 'misto': por cima descarrega, por baixo puxa; troca se estiver perdendo.
 */
export class NpcBrain {
  constructor(flyer, profile, rand = Math.random) {
    this.f = flyer;
    this.p = profile;
    this.rand = rand;
    this.state = 'subindo';
    this.stateTime = 0;
    this.targetLen = profile.lineLen;
    this.nextDesb = 1;
    this.pullUntil = 0;
    this.target = null;
    this.tactic = null;
    this._e1 = new THREE.Vector3();
    this._e2 = new THREE.Vector3();
    this._d = new THREE.Vector3();
    this._v = new THREE.Vector3();
    this._aim = new THREE.Vector3();
    this.goTail = false;
  }

  _set(state) {
    this.state = state;
    this.stateTime = 0;
  }

  /** Vista do NPC: direção da tela (cima = 0, direita = +) de `from` para `to`. */
  _screenAngle(from, to) {
    const d = this._d.subVectors(this.f.sim.kp, this.f.base).normalize();
    const e1 = this._e1.copy(UP).addScaledVector(d, -d.y).normalize();
    const e2 = this._e2.crossVectors(d, e1);
    const v = this._v.subVectors(to, from);
    return Math.atan2(v.dot(e2), v.dot(e1));
  }

  _elevation() {
    const v = this._v.subVectors(this.f.sim.kp, this.f.base);
    return Math.atan2(v.y, Math.hypot(v.x, v.z));
  }

  /** Desbica até o bico apontar para `desired` (rad) e então puxa. */
  _steer(desired, t, pullTime = 0.9) {
    const c = this.f.controls;
    const hd = this.f.sim.heading();
    const err = wrap(desired - hd);
    if (Math.abs(err) > 0.45) {
      c.pullHeld = false;
      if (t > this.nextDesb && !this.f.sim.swing) {
        c.desbicar = true;
        this.nextDesb = t + 0.55 + this.rand() * 0.35;
      }
      return false;
    }
    if (t > this.pullUntil) this.pullUntil = t + pullTime;
    c.pullHeld = true;
    return true;
  }

  update(dt, t, flyers, relo) {
    const f = this.f;
    const c = f.controls;
    const sim = f.sim;
    this.stateTime += dt;
    if (this.state === 'fora') return;
    c.release = false;
    c.reel = false;
    if (t > this.pullUntil) c.pullHeld = false;

    if (!f.hasKite || sim.crashed) {
      if (this.state !== 'perdeu') this._set('perdeu');
      c.pullHeld = false;
      c.release = false;
      c.reel = !f.hasKite; // recolhe o que sobrou da linha
      // Espera a pipa perdida se resolver (alguém segurando) antes de empinar outra.
      if (this.stateTime > (f.hasKite ? 3 : 7) && !f.caughtBy) {
        if (f.hasKite) f.relaunch();
        else {
          const kite = f.inv.pickKite(this.rand() < 0.6 ? this.p.kite : KITE_ORDER[Math.floor(this.rand() * KITE_ORDER.length)]);
          const line = f.inv.pickLine(f.lineKey);
          if (!kite || !line) {
            this._set('fora');
            return;
          }
          if (line === 'cerol') this.p.style = 'descarrega';
          else if (line === 'cerolfino' || line === 'chilena') this.p.style = 'puxa';
          f.launch(kite, line);
        }
        this._set('subindo');
      }
      return;
    }

    const contact = relo.contactOf(f);
    if (contact) {
      if (this.state !== 'relo') {
        this._set('relo');
        this.tactic = this.p.style;
      }
      this._fight(contact, t);
      return;
    }
    if (this.state === 'relo') this._set('passeando');

    const el = this._elevation();
    const hd = sim.heading();
    // Segurança: pipa baixa ou embicada → bico para cima e puxa.
    if (el < 0.32 || Math.abs(hd) > 2.0) {
      this._steer(0, t, 0.6);
      return;
    }

    if (this.state === 'subindo') {
      if (Math.abs(hd) < 0.5 && sim.tensionSmooth > 0.45 * sim.type.tensionRef && el > 0.4) c.release = true;
      else if (Math.abs(hd) > 0.5) this._steer(0, t, 0.3);
      if (sim.lineOut >= this.targetLen) this._set('passeando');
      return;
    }

    if (this.state === 'passeando') {
      if (t > this.nextDesb) {
        c.desbicar = true;
        this.nextDesb = t + 1.2 + this.rand() * 2.5;
      }
      if (Math.abs(hd) < 0.3 && el < 0.7 && this.rand() < 0.02) this.pullUntil = t + 0.6;
      if (sim.lineOut < this.targetLen - 8 && Math.abs(hd) < 0.4) c.release = true;
      if (this.stateTime > 2 && this.rand() < this.p.aggression * dt * 0.9) {
        this.target = this._pickTarget(flyers);
        this.goTail = this.rand() < 0.35;
        if (this.target) this._set('atacando');
      }
      return;
    }

    if (this.state === 'atacando') {
      const T = this.target;
      if (!T || !T.alive || T.mandada || this.stateTime > 20) {
        this._set('passeando');
        return;
      }
      // Entrada: descarregador mira por cima da linha do alvo, quem puxa mira por baixo; às vezes
      // vai na rabiola, que dá vantagem no relo.
      const aim = this._aim.copy(T.sim.lp[Math.floor(T.sim.N * 0.7)]);
      if (this.goTail) aim.copy(T.sim.tp[Math.floor(T.sim.type.tail.nodes * 0.6)]);
      else aim.y += this.p.style === 'puxa' ? -3 : this.p.style === 'descarrega' ? 3 : 0;
      const desired = this._screenAngle(sim.kp, aim);
      this._steer(desired, t, 1.1);
      // Alcance: dá linha se o ponto de entrada está mais longe do que a linha alcança, recolhe se
      // está bem mais perto (a pipa precisa chegar até a linha do outro).
      const reach = this._v.subVectors(aim, this.f.base).length();
      if (reach > sim.lineOut * 0.92 && sim.lineOut < sim.lineMax - 10) c.release = true;
      else if (reach < sim.lineOut * 0.6 && sim.lineOut > 20) c.reel = true;
    }
  }

  _pickTarget(flyers) {
    let best = null;
    let bestD = Infinity;
    for (const o of flyers) {
      if (o === this.f || !o.alive || o.mandada || !o.hasKite) continue;
      const d = o.sim.kp.distanceTo(this.f.sim.kp) * (0.6 + this.rand() * 0.8);
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    return best;
  }

  _fight(contact, t) {
    const c = this.f.controls;
    const isA = contact.a === this.f;
    const mine = isA ? contact.wearA : contact.wearB;
    const theirs = isA ? contact.wearB : contact.wearA;
    const entry = isA ? contact.entryA : contact.entryB;
    let tactic = this.tactic;
    if (tactic === 'misto') {
      // Joga com a linha que tem: grossa descarrega, fina puxa; senão decide pela posição.
      const l = this.f.sim.lineType;
      if (l.descarrega > l.puxa + 0.3) tactic = 'descarrega';
      else if (l.puxa > l.descarrega + 0.3) tactic = 'puxa';
      else tactic = entry && entry.above ? 'descarrega' : 'puxa';
    }
    // Perdendo o relo: troca a entrada.
    if (mine > theirs + 0.25 && this.stateTime > 0.8 && this.rand() < 0.04) {
      this.tactic = this.tactic === 'descarrega' ? 'puxa' : 'descarrega';
    }
    if (tactic === 'puxa' && this.f.sim.lineOut < 12) tactic = 'descarrega';
    if (tactic === 'descarrega' && this.f.sim.lineOut > this.f.sim.lineMax - 5) tactic = 'puxa';
    c.release = tactic === 'descarrega';
    c.reel = tactic === 'puxa';
    c.pullHeld = tactic === 'puxa';
    this.pullUntil = tactic === 'puxa' ? t + 0.2 : 0;
  }
}

export const NPC_PROFILES = [
  { name: 'Juninho', kite: 'pipa', line: 'cerol', style: 'descarrega', aggression: 0.6, lineLen: 55,
    look: { shirt: 0x2563eb, cap: 0x111827, shorts: 0x111827 }, colors: ['#0ea5e9', '#f97316', '#f8fafc'] },
  { name: 'Dudu', kite: 'arraia', line: 'chilena', style: 'puxa', aggression: 0.8, lineLen: 45,
    look: { shirt: 0xfacc15, cap: 0x16a34a, shorts: 0x334155, skin: 0x6b4226 }, colors: ['#111827', '#ef4444', '#fbbf24'] },
  { name: 'Biel', kite: 'pipao', line: 'cerol', style: 'descarrega', aggression: 0.45, lineLen: 70,
    look: { shirt: 0xef4444, cap: 0xf8fafc, shorts: 0x1e293b, skin: 0xc68e62 }, colors: ['#7c3aed', '#fde68a', '#111827'] },
  { name: 'Mago', kite: 'arraia', line: 'cerolfino', style: 'puxa', aggression: 0.85, lineLen: 50,
    look: { shirt: 0x111827, cap: 0x7c3aed, shorts: 0x111827, skin: 0x8d5a3b }, colors: ['#f472b6', '#1e3a8a', '#f8fafc'] },
  { name: 'Tico', kite: 'pipa', line: 'algodao', style: 'misto', aggression: 0.5, lineLen: 40,
    look: { shirt: 0x16a34a, cap: 0xf97316, shorts: 0x1e3a8a, skin: 0xa8714a }, colors: ['#16a34a', '#f8fafc', '#0f172a'] },
  { name: 'Batata', kite: 'pipao', line: 'cerol', style: 'descarrega', aggression: 0.55, lineLen: 65,
    look: { shirt: 0xf97316, cap: 0x0f172a, shorts: 0x0f172a, skin: 0x7a4b2e }, colors: ['#f97316', '#0f172a', '#fde047'] },
  { name: 'Neguinho', kite: 'arraia', line: 'cerolfino', style: 'puxa', aggression: 0.8, lineLen: 48,
    look: { shirt: 0x0ea5e9, cap: 0xf8fafc, shorts: 0x111827, skin: 0x4a2e1e }, colors: ['#0ea5e9', '#f8fafc', '#e11d48'] },
  { name: 'Fumaça', kite: 'pipa', line: 'chilena', style: 'puxa', aggression: 0.7, lineLen: 52,
    look: { shirt: 0x6b7280, cap: 0xef4444, shorts: 0x1f2937, skin: 0xb07a52 }, colors: ['#6b7280', '#ef4444', '#f8fafc'] },
  { name: 'Cabeça', kite: 'arraia', line: 'nylon', style: 'misto', aggression: 0.45, lineLen: 44,
    look: { shirt: 0xa3e635, cap: 0x1d4ed8, shorts: 0x1e3a8a, skin: 0x9c6644 }, colors: ['#a3e635', '#1d4ed8', '#111827'] },
];

/** Lajes dos NPCs no modo sozinho: as lajes 1..5 do layout (a 0 é a do jogador). */
export const NPC_SPOTS = SPOTS.slice(1);
