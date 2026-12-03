import * as THREE from 'three';
import { Wind } from '../physics/wind.js';
import { KITE_TYPES } from '../physics/kiteTypes.js';
import { KITE_COLORS } from '../scene/kiteMesh.js';
import { Flyer } from './flyer.js';
import { Arena } from './arena.js';
import { NpcBrain, NPC_PROFILES } from './npc.js';
import { Match, newStats } from './match.js';
import { Inventory } from './inventory.js';
import { spotBase } from './layout.js';

const PHYS_DT = 1 / 60;

/**
 * Modo sozinho: a física roda no navegador, com NPCs. Mesma interface do NetGame, para a
 * interface (main.js) não saber em qual modo está.
 */
export class LocalGame {
  constructor(scene, groundAt, opts = {}) {
    this.online = false;
    this.isHost = true;
    this.wind = new Wind();
    this.player = new Flyer(scene, this.wind, groundAt, new THREE.Vector3(...spotBase(0)), {
      name: 'Você',
      isPlayer: true,
      kite: KITE_TYPES[opts.kite] ? opts.kite : 'pipa',
      line: 'cerol',
      look: { shirt: 0xf5f5f5, cap: 0xdc2626, shorts: 0x1e3a8a, skin: 0x8d5a3b },
      colors: KITE_COLORS[0],
    });
    this.npcs = NPC_PROFILES.slice(0, opts.npcCount ?? 5).map((profile, k) => {
      const p = { ...profile };
      const f = new Flyer(scene, this.wind, groundAt, new THREE.Vector3(...spotBase(k + 1)), {
        name: p.name, kite: p.kite, line: p.line, look: p.look, colors: p.colors,
      });
      f.isNpc = true;
      return { f, brain: new NpcBrain(f, p) };
    });
    this.flyers = [this.player, ...this.npcs.map((n) => n.f)];
    this.arena = new Arena(this.flyers);
    this.match = new Match(this.flyers);
    this.events = this.arena.events;
    this.time = 0;
    this.acc = 0;
    this.input = { mouseX: 0, mouseY: 0, pull: false, release: false, reel: false };
  }

  get contacts() {
    return this.arena.relo.contacts;
  }

  contactOf(f) {
    return this.arena.relo.contactOf(f);
  }

  isOut(f) {
    return this.match.isOut(f);
  }

  ranking() {
    return this.match.ranking();
  }

  get windSpeed() {
    return this.wind.baseSpeed;
  }

  setWind(delta) {
    this.wind.baseSpeed = Math.max(2, Math.min(12, this.wind.baseSpeed + delta));
  }

  desbicar() {
    this.player.controls.desbicar = true;
  }

  launch(kite, line) {
    return this.player.launch(kite, line);
  }

  /** R: relança a pipa que tem; sem pipa, empina outra do inventário. */
  relaunch() {
    const p = this.player;
    if (p.hasKite) return p.relaunch();
    const kite = p.inv.pickKite(p.kiteKey);
    const line = p.inv.pickLine(p.lineKey);
    return !!(kite && line && p.launch(kite, line));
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
  }

  /** Um passo fixo de física (usado pelo loop e pelos modos de teste). */
  physicsStep() {
    const c = this.player.controls;
    const i = this.input;
    c.mouseX = i.mouseX;
    c.mouseY = i.mouseY;
    c.pullHeld = i.pull;
    c.release = i.release;
    c.reel = i.reel;
    this.wind.update(PHYS_DT);
    for (const n of this.npcs) n.brain.update(PHYS_DT, this.time, this.flyers, this.arena.relo);
    this.arena.step(PHYS_DT);
    this.match.apply(this.arena.events);
    this.time += PHYS_DT;
  }

  /** Avança o tempo real `dt`; `beforeStep` roda antes de cada passo (ex.: modo fuzz). */
  update(dt, beforeStep) {
    this.acc += dt;
    let steps = 0;
    while (this.acc >= PHYS_DT && steps < 4) {
      if (beforeStep) beforeStep();
      this.physicsStep();
      this.acc -= PHYS_DT;
      steps++;
    }
    if (steps === 4) this.acc = 0;
  }

  render(camera, dt) {
    for (const f of this.flyers) f.updateVisual(camera, this.time, dt);
  }
}
