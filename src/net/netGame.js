import * as THREE from 'three';
import { Wind } from '../physics/wind.js';
import { Flyer } from '../game/flyer.js';
import { kd } from '../game/match.js';
import { spotBase } from '../game/layout.js';
import { decodeSnapshot, deserializeEvent, INPUT_HZ } from './protocol.js';

const INTERP_DELAY = 0.1; // s atrás do servidor: sempre há dois snapshots para interpolar

export function wsUrl() {
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
}

/** Conexão só para listar salas no menu (antes de entrar numa). */
export class Lobby {
  constructor(onRooms, onError) {
    this.ws = new WebSocket(wsUrl());
    this.ws.onopen = () => this.refresh();
    this.ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.t === 'rooms') onRooms(msg.list);
      if (msg.t === 'error') onError(msg.msg);
    };
    this.ws.onerror = () => onError('Servidor online indisponível (rode npm start)');
  }

  refresh() {
    if (this.ws.readyState === 1) this.ws.send(JSON.stringify({ t: 'list' }));
  }

  close() {
    this.ws.close();
  }
}

/**
 * Modo online: o servidor roda a física; aqui os empinadores são "bonecos" que recebem o estado
 * (interpolado entre snapshots) e o jogador só manda comandos. Mesma interface do LocalGame.
 */
export class NetGame {
  constructor(scene, groundAt, opts) {
    this.online = true;
    this.scene = scene;
    this.groundAt = groundAt;
    this.wind = new Wind();
    this.flyers = [];
    this.byId = new Map();
    this.player = null;
    this.youId = 0;
    this.isHost = false;
    this.roomName = opts.room;
    this.roster = { max: 10, npcs: false, npcCount: 0 };
    this.events = [];
    this.contacts = [];
    this.out = new Set();
    this.windValue = 5.5;
    this.time = 0;
    this.snaps = [];
    this.clockOffset = null;
    this.desbCount = 0;
    this.input = { mouseX: 0, mouseY: 0, pull: false, release: false, reel: false };
    this.inputTimer = 0;
    this.status = 'Conectando…';
    this.onChange = null;
    this.ws = new WebSocket(wsUrl());
    this.ws.binaryType = 'arraybuffer';
    this.ws.onopen = () => {
      this.status = 'Entrando na sala…';
      const t = opts.create ? 'create' : 'join';
      this.ws.send(JSON.stringify({ t, room: opts.room, name: opts.name, max: opts.max, npcs: opts.npcs, npcCount: opts.npcCount }));
    };
    this.msgCount = 0;
    this.ws.onmessage = (e) => {
      this.msgCount++;
      if (typeof e.data === 'string') this._onJson(JSON.parse(e.data));
      else this._onSnapshot(e.data);
    };
    this.ws.onclose = () => {
      this.status = 'Desconectado do servidor';
      this._changed();
    };
    this.ws.onerror = () => {
      this.status = 'Não foi possível conectar (o servidor está rodando?)';
      this._changed();
    };
  }

  _send(obj) {
    if (this.ws.readyState === 1) this.ws.send(JSON.stringify(obj));
  }

  _changed() {
    if (this.onChange) this.onChange();
  }

  // ---------- mensagens ----------

  _onJson(msg) {
    switch (msg.t) {
      case 'joined':
        this.youId = msg.you;
        this.isHost = msg.host;
        this.status = '';
        break;
      case 'roster':
        this.isHost = msg.host;
        this.roster = { max: msg.max, npcs: msg.npcs, npcCount: msg.npcCount };
        this._applyRoster(msg.flyers);
        break;
      case 'meta':
        this._applyMeta(msg);
        break;
      case 'ev':
        for (const raw of msg.list) {
          const ev = deserializeEvent(raw, (id) => this.byId.get(id));
          if (ev.type === 'reinicio') {
            this.events.push(ev);
            continue;
          }
          // eventos de alguém que já saiu da sala
          if (Object.values(ev).some((v) => v === undefined)) continue;
          this.events.push(ev);
        }
        break;
      case 'launched':
        if (!msg.ok) this.events.push({ type: 'falhou_empinar' });
        break;
      case 'error':
        this.status = msg.msg;
        break;
      default:
        break;
    }
    this._changed();
  }

  _applyRoster(list) {
    const ids = new Set(list.map((r) => r.id));
    for (const f of [...this.flyers]) {
      if (!ids.has(f.id)) this._removePuppet(f);
    }
    for (const r of list) {
      if (this.byId.has(r.id)) continue;
      const base = new THREE.Vector3(...spotBase(r.slot));
      const f = new Flyer(this.scene, this.wind, this.groundAt, base, {
        name: r.id === this.youId ? 'Você' : r.name,
        isPlayer: r.id === this.youId,
        kite: r.kite,
        line: r.line,
        look: r.look,
        colors: r.colors,
      });
      f.id = r.id; // o id do servidor manda
      f.isNpc = r.isNpc;
      f.netName = r.name;
      f.remotePull = 0;
      this.flyers.push(f);
      this.byId.set(r.id, f);
      if (r.id === this.youId) this.player = f;
    }
    // jogador primeiro, como no modo sozinho
    this.flyers.sort((a, b) => (a === this.player ? -1 : b === this.player ? 1 : 0));
  }

  _removePuppet(f) {
    const s = this.scene;
    s.remove(f.model.root, f.lineMesh.line, f.bridle.line, f.body.body, f.body.reel.group, f.body.reelLine);
    f.tail.dispose(s);
    for (const l of Object.values(f.body.limbs)) for (const o of Object.values(l)) s.remove(o);
    this.flyers.splice(this.flyers.indexOf(f), 1);
    this.byId.delete(f.id);
  }

  _applyMeta(msg) {
    this.windValue = msg.wind;
    this.out = new Set(msg.out);
    for (const m of msg.flyers) {
      const f = this.byId.get(m.id);
      if (!f) continue;
      f.stats = m.stats;
      f.inv.kites = m.kites;
      f.inv.lines = m.lines;
      f.hasKite = m.hasKite;
      f.caughtBy = m.caughtBy ? this.byId.get(m.caughtBy) || null : null;
      f.caughtTime = m.caughtTime;
      f.caughtSeg = m.caughtSeg;
      f.lostKite = m.lostKite;
    }
    this.contacts = msg.contacts
      .map((c) => ({ ...c, a: this.byId.get(c.a), b: this.byId.get(c.b), point: new THREE.Vector3(...c.point) }))
      .filter((c) => c.a && c.b);
  }

  _onSnapshot(buf) {
    const snap = decodeSnapshot(buf);
    const now = performance.now() / 1000;
    const offset = snap.time - now;
    // o menor atraso visto é a melhor estimativa do relógio do servidor
    // atraso de rede só diminui o offset: o maior visto (decaindo devagar) é a melhor estimativa
    this.clockOffset = this.clockOffset === null ? offset : Math.max(offset, this.clockOffset - 0.001);
    this.snaps.push(snap);
    if (this.snaps.length > 12) this.snaps.shift();
  }

  // ---------- interface comum ----------

  contactOf(f) {
    return this.contacts.find((c) => c.a === f || c.b === f) || null;
  }

  isOut(f) {
    return this.out.has(f.id);
  }

  ranking() {
    return [...this.flyers].sort((a, b) => b.stats.pontos - a.stats.pontos || kd(b.stats) - kd(a.stats));
  }

  get windSpeed() {
    return this.windValue;
  }

  setWind() {}

  desbicar() {
    this.desbCount++;
    this._sendInput();
  }

  launch(kite, line) {
    if (!this.player) return false;
    const inv = this.player.inv;
    const flying = this.player.hasKite && this.player.kiteKey === kite;
    if ((!flying && !inv.kiteCount(kite)) || !inv.canFlyLine(line)) return false;
    this._send({ t: 'launch', kite, line });
    return true;
  }

  relaunch() {
    this._send({ t: 'relaunch' });
    return true;
  }

  restart() {
    this._send({ t: 'restart' });
  }

  setNpcs(on, count) {
    this._send({ t: 'npcs', on, count });
  }

  leave() {
    this._send({ t: 'leave' });
    this.ws.close();
  }

  _sendInput() {
    const i = this.input;
    this._send({ t: 'in', p: i.pull ? 1 : 0, r: i.release ? 1 : 0, l: i.reel ? 1 : 0, mx: +i.mouseX.toFixed(3), my: +i.mouseY.toFixed(3), d: this.desbCount });
  }

  update(dt) {
    this.time += dt;
    this.inputTimer -= dt;
    if (this.inputTimer <= 0) {
      this.inputTimer = 1 / INPUT_HZ;
      this._sendInput();
    }
    this._interpolate();
  }

  /** Coloca cada boneco no estado do servidor de INTERP_DELAY atrás, entre dois snapshots. */
  _interpolate() {
    if (this.snaps.length === 0 || this.clockOffset === null) return;
    const t = performance.now() / 1000 + this.clockOffset - INTERP_DELAY;
    let a = this.snaps[0];
    let b = this.snaps[this.snaps.length - 1];
    for (let k = 0; k < this.snaps.length - 1; k++) {
      if (this.snaps[k].time <= t && this.snaps[k + 1].time >= t) {
        a = this.snaps[k];
        b = this.snaps[k + 1];
        break;
      }
    }
    const span = b.time - a.time;
    const alpha = span > 1e-6 ? Math.max(0, Math.min(1, (t - a.time) / span)) : 1;
    const prev = new Map(a.flyers.map((s) => [s.id, s]));
    for (const sb of b.flyers) {
      const f = this.byId.get(sb.id);
      if (!f) continue;
      const sa = prev.get(sb.id) || sb;
      this._applyState(f, sa.kite === sb.kite && sa.cutSeg === sb.cutSeg ? sa : sb, sb, alpha);
    }
  }

  _applyState(f, a, b, k) {
    const s = f.sim;
    if (b.kite !== f.kiteKey || b.line !== f.lineKey) f.equip(b.kite, b.line);
    const lerp = (x, y) => x + (y - x) * k;
    const N = Math.min(s.N, b.N);
    for (let i = 0; i <= N; i++) {
      s.lp[i].set(lerp(a.lp[i * 3], b.lp[i * 3]), lerp(a.lp[i * 3 + 1], b.lp[i * 3 + 1]), lerp(a.lp[i * 3 + 2], b.lp[i * 3 + 2]));
    }
    const M = Math.min(b.M, s.tp.length - 1);
    for (let i = 0; i <= M; i++) {
      s.tp[i].set(lerp(a.tp[i * 3], b.tp[i * 3]), lerp(a.tp[i * 3 + 1], b.tp[i * 3 + 1]), lerp(a.tp[i * 3 + 2], b.tp[i * 3 + 2]));
    }
    s.d.set(lerp(a.d[0], b.d[0]), lerp(a.d[1], b.d[1]), lerp(a.d[2], b.d[2])).normalize();
    s.u.set(lerp(a.u[0], b.u[0]), lerp(a.u[1], b.u[1]), lerp(a.u[2], b.u[2]));
    s.u.addScaledVector(s.d, -s.u.dot(s.d)).normalize();
    s._updateFrame();
    s.cutSeg = b.cutSeg;
    s.crashed = b.crashed;
    s.lineOut = lerp(a.lineOut, b.lineOut);
    s.payoutSpeed = b.payout;
    s.tf = b.tf;
    s.handTension = lerp(a.handTension, b.handTension);
    s.tensionSmooth = lerp(a.tensionSmooth, b.tensionSmooth);
    s.lineMax = b.lineMax;
    f.hand.set(lerp(a.hand[0], b.hand[0]), lerp(a.hand[1], b.hand[1]), lerp(a.hand[2], b.hand[2]));
    f.alive = b.alive;
    f.model.root.visible = b.alive;
    let dy = b.yaw - a.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    f.body.face(a.yaw + dy * k, 10);
    f.body.setLean(lerp(a.lean, b.lean));
    f.remotePull = lerp(a.pull, b.pull);
  }

  render(camera, dt) {
    for (const f of this.flyers) f.updateVisual(camera, this.time, dt);
  }
}
