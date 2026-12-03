// Sala online (roda no servidor). A física inteira (pipas, linhas, relo, rabiola, NPCs, placar e
// inventário) roda aqui; os clientes só mandam comandos e desenham o estado recebido.
import * as THREE from 'three';
import { Wind } from '../physics/wind.js';
import { Flyer } from '../game/flyer.js';
import { Arena } from '../game/arena.js';
import { Match, newStats } from '../game/match.js';
import { Inventory } from '../game/inventory.js';
import { NpcBrain, NPC_PROFILES } from '../game/npc.js';
import { SPOTS, MAX_FLYERS, spotBase, cityLayout, makeGroundAt } from '../game/layout.js';
import { KITE_COLORS } from '../scene/kiteMesh.js';
import { KITE_TYPES } from '../physics/kiteTypes.js';
import { LINE_TYPES } from '../physics/lineTypes.js';
import { encodeSnapshot, serializeEvent, flyerMeta, contactMeta, SNAPSHOT_HZ, META_HZ } from './protocol.js';

const PHYS_DT = 1 / 60;
const groundAt = makeGroundAt(cityLayout(SPOTS).heights);

// Cores/visual dos humanos por laje (NPCs usam o perfil deles).
const HUMAN_LOOKS = [
  { shirt: 0xf5f5f5, cap: 0xdc2626, shorts: 0x1e3a8a, skin: 0x8d5a3b },
  { shirt: 0x22c55e, cap: 0x111827, shorts: 0x111827, skin: 0xc68e62 },
  { shirt: 0xfacc15, cap: 0x1d4ed8, shorts: 0x334155, skin: 0x6b4226 },
  { shirt: 0x3b82f6, cap: 0xf8fafc, shorts: 0x0f172a, skin: 0xa8714a },
  { shirt: 0xec4899, cap: 0x111827, shorts: 0x1f2937, skin: 0x8d5a3b },
  { shirt: 0x111827, cap: 0xfacc15, shorts: 0x111827, skin: 0x4a2e1e },
  { shirt: 0xef4444, cap: 0xf8fafc, shorts: 0x1e293b, skin: 0xb07a52 },
  { shirt: 0x8b5cf6, cap: 0x22c55e, shorts: 0x1e3a8a, skin: 0x9c6644 },
  { shirt: 0xf97316, cap: 0x0f172a, shorts: 0x0f172a, skin: 0x7a4b2e },
  { shirt: 0x14b8a6, cap: 0xef4444, shorts: 0x111827, skin: 0xc68e62 },
];

const clean = (s, n) => String(s || '').replace(/[<>&"']/g, '').trim().slice(0, n);

export class Room {
  constructor(name, opts = {}) {
    this.name = name;
    this.max = Math.max(2, Math.min(MAX_FLYERS, opts.max || MAX_FLYERS));
    this.npcOn = !!opts.npcs;
    this.npcCount = Math.max(0, Math.min(this.max - 1, opts.npcCount ?? this.max - 1));
    this.scene = new THREE.Scene(); // os Flyers precisam de uma cena, mesmo sem desenhar nada
    this.wind = new Wind();
    this.flyers = [];
    this.arena = new Arena(this.flyers);
    this.match = new Match(this.flyers);
    this.clients = new Map(); // ws -> { flyer, name, input, desb }
    this.npcs = []; // { f, brain }
    this.host = null;
    this.time = 0;
    this.seq = 0;
    this.steps = 0;
    this.last = performance.now();
    this.acc = 0;
    this.timer = setInterval(() => this._tick(), 1000 / 60);
    this._fillNpcs();
  }

  get humans() {
    return this.clients.size;
  }

  info() {
    return { name: this.name, humans: this.humans, npcs: this.npcs.length, max: this.max, host: this.host ? this.clients.get(this.host)?.name : '' };
  }

  _freeSpot() {
    const used = new Set(this.flyers.map((f) => f.slot));
    for (let k = 0; k < this.max; k++) if (!used.has(k)) return k;
    return -1;
  }

  _makeFlyer(slot, opts) {
    const base = new THREE.Vector3(...spotBase(slot));
    const f = new Flyer(this.scene, this.wind, groundAt, base, opts);
    f.slot = slot;
    f.look = opts.look;
    this.arena.addFlyer(f);
    return f;
  }

  /** Mantém a sala cheia de NPCs até o número escolhido pelo dono (sem passar do máximo). */
  _fillNpcs() {
    const want = this.npcOn ? Math.min(this.npcCount, this.max - this.humans) : 0;
    while (this.npcs.length > want) this._removeNpc();
    while (this.npcs.length < want) {
      const slot = this._freeSpot();
      if (slot < 0) break;
      const used = new Set(this.npcs.map((n) => n.profile.name));
      const profile = NPC_PROFILES.find((p) => !used.has(p.name)) || NPC_PROFILES[this.npcs.length % NPC_PROFILES.length];
      const p = { ...profile };
      const f = this._makeFlyer(slot, { name: p.name, kite: p.kite, line: p.line, look: p.look, colors: p.colors });
      f.isNpc = true;
      this.npcs.push({ f, brain: new NpcBrain(f, p), profile });
    }
  }

  _removeNpc() {
    const n = this.npcs.pop();
    if (n) this.arena.removeFlyer(n.f);
  }

  /** Entra um humano. Se a sala está cheia por causa de NPC, sai um NPC. */
  join(ws, name) {
    if (this.humans >= this.max) return 'Sala cheia';
    if (this.flyers.length >= this.max) this._removeNpc();
    const slot = this._freeSpot();
    if (slot < 0) return 'Sala cheia';
    const nm = clean(name, 14) || `Jogador ${slot + 1}`;
    const f = this._makeFlyer(slot, {
      name: nm,
      isPlayer: true,
      kite: 'pipa',
      line: 'cerol',
      look: HUMAN_LOOKS[slot % HUMAN_LOOKS.length],
      colors: KITE_COLORS[slot % KITE_COLORS.length],
    });
    this.clients.set(ws, { flyer: f, name: nm, input: {}, desb: 0 });
    if (!this.host) this.host = ws;
    this._fillNpcs();
    this.send(ws, { t: 'joined', you: f.id, room: this.name, host: this.host === ws });
    this.broadcastRoster();
    return null;
  }

  leave(ws) {
    const c = this.clients.get(ws);
    if (!c) return;
    this.clients.delete(ws);
    this.arena.removeFlyer(c.flyer);
    if (this.host === ws) this.host = this.clients.keys().next().value || null;
    this._fillNpcs();
    this.broadcastRoster();
  }

  close() {
    clearInterval(this.timer);
  }

  // ---------- mensagens ----------

  onMessage(ws, msg) {
    const c = this.clients.get(ws);
    if (!c) return;
    const f = c.flyer;
    switch (msg.t) {
      case 'in': {
        const ctl = f.controls;
        ctl.pullHeld = !!msg.p;
        ctl.release = !!msg.r;
        ctl.reel = !!msg.l;
        ctl.mouseX = Math.max(-0.3, Math.min(0.3, +msg.mx || 0));
        ctl.mouseY = Math.max(-0.32, Math.min(0.26, +msg.my || 0));
        // desbicadas chegam como contador: nenhuma se perde se um pacote atrasar
        const d = msg.d | 0;
        if (d > c.desb) ctl.desbicar = true;
        c.desb = d;
        break;
      }
      case 'launch': {
        if (!KITE_TYPES[msg.kite] || !LINE_TYPES[msg.line]) return;
        const ok = f.launch(msg.kite, msg.line);
        this.send(ws, { t: 'launched', ok, kite: msg.kite, line: msg.line });
        break;
      }
      case 'relaunch': {
        let ok = f.hasKite ? f.relaunch() : false;
        if (!f.hasKite) {
          const k = f.inv.pickKite(f.kiteKey);
          const l = f.inv.pickLine(f.lineKey);
          ok = !!(k && l && f.launch(k, l));
        }
        this.send(ws, { t: 'launched', ok, kite: f.kiteKey, line: f.lineKey });
        break;
      }
      case 'npcs':
        if (ws !== this.host) return;
        this.npcOn = !!msg.on;
        if (msg.count !== undefined) this.npcCount = Math.max(0, Math.min(this.max - 1, msg.count | 0));
        this._fillNpcs();
        this.broadcastRoster();
        break;
      case 'restart':
        if (ws !== this.host) return;
        this.restart();
        break;
      default:
        break;
    }
  }

  restart() {
    for (const f of this.flyers) {
      f.caughtBy = null;
      f.inv = new Inventory(f.lineKey);
      f.stats = newStats();
      f.hasKite = false;
      f.launch(f.kiteKey, f.lineKey);
    }
    for (const n of this.npcs) n.brain._set('subindo');
    this.arena.relo.contacts.length = 0;
    this.arena.tailHooks.length = 0;
    this.broadcast({ t: 'ev', list: [{ type: 'reinicio' }] });
  }

  // ---------- envio ----------

  send(ws, obj) {
    if (ws.readyState === 1) ws.send(JSON.stringify(obj));
  }

  broadcast(obj) {
    const s = JSON.stringify(obj);
    for (const ws of this.clients.keys()) if (ws.readyState === 1) ws.send(s);
  }

  broadcastBinary(buf) {
    for (const ws of this.clients.keys()) if (ws.readyState === 1) ws.send(buf);
  }

  broadcastRoster() {
    for (const ws of this.clients.keys()) {
      this.send(ws, {
        t: 'roster',
        host: ws === this.host,
        max: this.max,
        npcs: this.npcOn,
        npcCount: this.npcCount,
        flyers: this.flyers.map((f) => ({
          id: f.id,
          name: f.name,
          isNpc: !!f.isNpc,
          slot: f.slot,
          look: f.look,
          colors: f.colors,
          kite: f.kiteKey,
          line: f.lineKey,
        })),
      });
    }
  }

  // ---------- loop ----------

  _tick() {
    const now = performance.now();
    this.acc += Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    let n = 0;
    while (this.acc >= PHYS_DT && n < 4) {
      this._step();
      this.acc -= PHYS_DT;
      n++;
    }
    if (n === 4) this.acc = 0;
  }

  _step() {
    this.wind.update(PHYS_DT);
    for (const n of this.npcs) n.brain.update(PHYS_DT, this.time, this.flyers, this.arena.relo);
    this.arena.step(PHYS_DT);
    this.match.apply(this.arena.events);
    if (this.arena.events.length) {
      const list = this.arena.events.filter((e) => e.type !== 'desbicou' || e.combo >= 2 || e.spin).map(serializeEvent);
      if (list.length) this.broadcast({ t: 'ev', list });
      this.arena.events.length = 0;
    }
    this.time += PHYS_DT;
    this.steps++;
    if (!this.clients.size) return;
    if (this.steps % (60 / SNAPSHOT_HZ) === 0) this.broadcastBinary(encodeSnapshot(this.flyers, this.time, this.seq++));
    if (this.steps % (60 / META_HZ) === 0) {
      this.broadcast({
        t: 'meta',
        wind: this.wind.baseSpeed,
        flyers: this.flyers.map(flyerMeta),
        contacts: this.arena.relo.contacts.map(contactMeta),
        out: this.flyers.filter((f) => this.match.isOut(f)).map((f) => f.id),
      });
    }
  }
}
