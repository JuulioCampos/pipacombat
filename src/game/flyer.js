import * as THREE from 'three';
import { KiteSim } from '../physics/sim.js';
import { KITE_TYPES } from '../physics/kiteTypes.js';
import { LINE_TYPES } from '../physics/lineTypes.js';
import { Player } from '../scene/player.js';
import { LineMesh } from '../scene/lineMesh.js';
import { buildKiteModel, Bridle, TailMesh } from '../scene/kiteMesh.js';
import { pullCurve, desbicarCurve, PULL_TIME } from '../gesture.js';
import { Inventory, MIN_LINE_M } from './inventory.js';
import { newStats } from './match.js';

const LAUNCH_LINE_M = 35;

const UP = new THREE.Vector3(0, 1, 0);
const ARM_REACH = 0.575;
const MIN_DESBICAR_GAP = 0.08;

let nextId = 1;

/**
 * Um empinador: corpo, braço, carretel, linha, pipa e rabiola, com a simulação física.
 * Jogador e NPCs usam a mesma classe; a diferença é quem preenche `controls`.
 */
export class Flyer {
  constructor(scene, wind, groundAt, base, opts = {}) {
    this.id = nextId++;
    this.scene = scene;
    this.name = opts.name || 'Você';
    this.isPlayer = !!opts.isPlayer;
    this.colors = opts.colors;
    this.base = base.clone();
    this.sim = new KiteSim(wind, groundAt);
    this.body = new Player(scene, base, opts.look);
    this.lineMesh = new LineMesh(scene, this.sim.lp);
    this.bridle = new Bridle(scene);
    this.model = null;
    this.tail = null;
    this.alive = true;
    this.cutTime = 0;
    this.stats = newStats();
    this.inv = new Inventory(opts.line || 'cerol');
    this.hasKite = false; // tem uma pipa dele no ar (ou no chão, inteira)
    this.lostTrail = 0; // metros de linha que a última pipa perdida levou
    this.controls = { pullHeld: false, release: false, reel: false, desbicar: false, mouseX: 0, mouseY: 0 };
    this.hand = new THREE.Vector3();
    this.handPrev = new THREE.Vector3();
    this.handL = new THREE.Vector3();
    this.pullT = 10;
    this.desbT = 10;
    this.lastDesb = -10;
    this.time = 0;
    this.events = [];
    this._s = new THREE.Vector3();
    this._k = new THREE.Vector3();
    this._basis = new THREE.Matrix4();
    this._side = new THREE.Vector3();
    this._neg = new THREE.Vector3();
    this.equip(opts.kite || 'pipa', opts.line || 'cerol');
    this.launch(opts.kite || 'pipa', opts.line || 'cerol');
    if (!this.isPlayer) this._nameTag(opts.colors ? opts.colors[0] : '#ffffff');
  }

  /** Nome em cima do boneco, com tamanho fixo na tela para achar o NPC de longe. */
  _nameTag(color) {
    if (typeof document === 'undefined' || !document.createElement('canvas').getContext) return;
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 64;
    const g = cv.getContext('2d');
    if (!g || !g.fillText) return;
    g.font = 'bold 34px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = 'rgba(10,15,25,0.65)';
    g.fillRect(28, 6, 200, 50);
    g.fillStyle = color;
    g.fillRect(28, 50, 200, 6);
    g.fillStyle = '#ffffff';
    g.fillText(this.name, 128, 28);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, sizeAttenuation: false, depthTest: false, transparent: true });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(0.16, 0.04, 1);
    sprite.position.set(0, 2.3, 0);
    sprite.renderOrder = 10;
    this.body.body.add(sprite);
    this.tag = sprite;
  }

  /**
   * Empina uma pipa: usa a do ar se for do mesmo tipo e ainda for dele, senão guarda a atual e tira
   * outra do inventário. Retorna false se não tem a pipa ou linha suficiente.
   */
  launch(kiteKey = this.kiteKey, lineKey = this.lineKey) {
    if (!this.inv.canFlyLine(lineKey)) return false;
    // A pipa perdida ainda está no céu (boiando ou presa na linha de alguém): resolve antes.
    if (this.onBeforeLaunch) this.onBeforeLaunch(this);
    const sameKite = this.hasKite && kiteKey === this.kiteKey;
    if (!sameKite) {
      if (!this.inv.kiteCount(kiteKey)) return false;
      if (this.hasKite) this.inv.addKite(this.kiteKey); // recolheu a que estava no ar
      this.inv.take(kiteKey);
    }
    this.hasKite = true;
    if (kiteKey !== this.kiteKey || lineKey !== this.lineKey || !this.model) this.equip(kiteKey, lineKey);
    this.relaunch(Math.min(LAUNCH_LINE_M, this.inv.lineStock(lineKey)));
    return true;
  }

  /** Limite do carretel: o total de linha desse tipo que ele tem. */
  syncLine() {
    this.sim.lineMax = Math.max(this.sim.lineMin, this.inv.lineStock(this.lineKey));
  }

  equip(kiteKey, lineKey) {
    this.kiteKey = kiteKey;
    this.lineKey = lineKey;
    const type = KITE_TYPES[kiteKey];
    if (this.model) this.scene.remove(this.model.root);
    if (this.tail) this.tail.dispose(this.scene);
    this.model = buildKiteModel(type, this.colors);
    this.scene.add(this.model.root);
    this.tail = new TailMesh(this.scene, type);
    this.sim.setType(type);
    this.sim.setLine(LINE_TYPES[lineKey]);
    this.lineMesh.setColor(LINE_TYPES[lineKey].color, LINE_TYPES[lineKey].diameter);
  }

  /** Relança a pipa que ele tem (caiu na laje, enroscou...). Sem pipa, não faz nada. */
  relaunch(lineLength = Math.min(LAUNCH_LINE_M, this.inv.lineStock(this.lineKey)), elevation = 48) {
    if (!this.hasKite) return false;
    lineLength = Math.max(MIN_LINE_M, lineLength);
    this.alive = true;
    this.caughtBy = null;
    this.sustainedT = 0;
    this.body.face(this.body.yaw, 10);
    this.pullT = 10;
    this.desbT = 10;
    this._computeHand(this.hand, 0);
    this.handPrev.copy(this.hand);
    this.sim.reset(this.hand, lineLength, elevation);
    this.syncLine();
    this.model.root.visible = true;
    return true;
  }

  /** Linha cortada: a pipa vai embora com o trecho do lado dela ("mandada"). */
  get mandada() {
    return this.sim.cutSeg >= 0;
  }

  _computeHand(out, dt) {
    const c = this.controls;
    // A puxada começa no instante do clique; segurando, repete assim que o braço volta.
    if (c.pullHeld && (!this.wasPull || this.pullT > PULL_TIME)) this.pullT = 0;
    this.wasPull = c.pullHeld;
    this.pullT += dt;
    this.desbT += dt;
    const pull = pullCurve(this.pullT);
    const k = desbicarCurve(this.desbT);
    this.body.setLean(0.35 * Math.max(0, k));
    const f = this.body.forward;
    const r = this.body.right;
    const s = this.body.shoulder('R', this._s);
    this._k.subVectors(this.sim.kp, s).normalize();
    out
      .copy(s)
      .addScaledVector(f, 0.42)
      .addScaledVector(UP, -0.1 + c.mouseY)
      .addScaledVector(r, 0.04 + c.mouseX)
      .addScaledVector(f, -this.sim.type.pullStroke * pull)
      .addScaledVector(UP, -0.44 * this.sim.type.pullStroke * pull)
      .addScaledVector(this._k, 0.45 * k);
    const d = out.sub(s);
    if (d.length() > ARM_REACH) d.setLength(ARM_REACH);
    return out.add(s);
  }

  /** Lê `controls` e prepara o passo de física (os subpassos são rodados pelo mundo). */
  beginStep(dt) {
    this.time += dt;
    const c = this.controls;
    const target = this._k.subVectors(this.sim.kp, this.base);
    this.body.face(Math.atan2(target.x, target.z), dt);
    if (c.desbicar) {
      c.desbicar = false;
      if (this.alive && !this.mandada && this.time - this.lastDesb > MIN_DESBICAR_GAP) {
        this.lastDesb = this.time;
        this.desbT = 0;
        const res = this.sim.desbicar();
        if (res) this.events.push({ type: 'desbicou', ...res });
      }
    }
    this.handPrev.copy(this.hand);
    this._computeHand(this.hand, dt);
    const lost = this.mandada;
    this.sim.beginStep(dt, this.handPrev, this.hand, {
      release: !lost && c.release,
      reel: !lost && c.reel,
    });
  }

  endStep() {
    this.sim.endStep();
    if (!this.sim.isFinite()) {
      console.warn(`Física instável em ${this.name} (${this.kiteKey}/${this.lineKey}), relançando`);
      if (this.hasKite) this.relaunch();
      else this.sim.reset(this.hand, MIN_LINE_M, 48);
      this.events.push({ type: 'instavel' });
      return;
    }
    if (!this.mandada) {
      // Arrebenta por tração sustentada (~0,25 s), não por picos de um subpasso.
      let seg = 0;
      for (let i = 1; i < this.sim.N; i++) if (this.sim.segTension[i] > this.sim.segTension[seg]) seg = i;
      const k = Math.min(1, this.sim._dt / 0.25);
      this.sustainedT += (this.sim.segTension[seg] - this.sustainedT) * k;
      if (this.sustainedT > this.sim.breakN) {
        this.sim.cutSeg = seg;
        this.sustainedT = 0;
        this.events.push({ type: 'arrebentou' });
      }
    }
    if (this.mandada && this.hasKite) {
      // A pipa foi embora: perdeu a pipa e o trecho de linha do lado dela.
      const sim = this.sim;
      this.hasKite = false;
      this.lostKite = this.kiteKey;
      this.lostLine = this.lineKey;
      this.lostTrail = (sim.lineOut * (sim.N - sim.cutSeg - 1)) / sim.N;
      this.inv.useLine(this.lineKey, this.lostTrail);
      this.events.push({ type: 'pipa_perdida', kite: this.kiteKey, meters: this.lostTrail });
    }
    if (this.mandada) this.cutTime += this.sim._dt;
    else this.cutTime = 0;
  }

  updateVisual(camera, time, dt = this.sim._dt || 0) {
    const sim = this.sim;
    this.body.setAnim({
      tension: this.mandada ? 0 : sim.handTension,
      tensionRef: sim.type.tensionRef,
      kitePos: sim.kp,
      pull: this.remotePull ?? pullCurve(this.pullT),
    });
    this.body.update(this.hand, this._leftHand(this.handL), sim.payoutSpeed, 1 - sim.lineOut / Math.max(1, sim.lineMax), dt);
    this.lineMesh.update(sim.cutSeg, camera, camera.viewportHeight || 720);
    const m = this.model;
    this._side.crossVectors(sim.n, sim.nose);
    this._neg.copy(sim.n).negate();
    this._basis.makeBasis(this._side, sim.nose, this._neg);
    m.root.quaternion.setFromRotationMatrix(this._basis);
    m.root.position.copy(sim.sailCenter);
    const slack = 1 - sim.tf;
    const nervous = this.kiteKey === 'arraia' ? 0.025 : 0.01;
    m.flutter.rotation.set(
      Math.sin(time * 23 + this.id) * 0.1 * slack + Math.sin(time * 13) * nervous,
      Math.sin(time * 31 + this.id) * 0.14 * slack,
      Math.sin(time * 17) * nervous,
    );
    m.root.updateMatrixWorld(true);
    this.bridle.update(sim.kp, m);
    this.tail.update(sim.tp, sim.type.tail.nodes, camera.position);
  }

  _leftHand(out) {
    this.body.shoulder('L', out);
    const f = this.body.forward;
    return out.addScaledVector(f, 0.34).addScaledVector(UP, -0.34).addScaledVector(this.body.right, 0.34);
  }
}
