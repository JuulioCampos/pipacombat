import { Vector3 } from 'three';
import { ChainSolver } from './chain.js';

const RHO = 1.2; // densidade do ar (kg/m³)
const G = 9.81;
const UP = new Vector3(0, 1, 0);

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const FLOAT_BASE = 3; // s que uma pipa mandada boia mesmo com pouca linha
const FLOAT_PER_M = 0.18; // s a mais por metro de linha pendurada
const FLOAT_LIFT = 0.85; // fração do peso sustentada no começo da boiada

/**
 * Simulação acoplada linha + pipa + rabiola.
 *
 * Linha: corrente de N segmentos resolvida com XPBD (restrições de distância
 * unilaterais: a linha pode bambear mas não estica além do comprimento solto,
 * exceto a pequena elasticidade do nylon). Cada nó sofre gravidade e arrasto
 * do vento perpendicular ao fio, o que produz a "barriga" da linha.
 *
 * Pipa: corpo rígido simplificado. Translação com força normal de placa plana
 * (Cn ≈ cn·sen α), arrasto parasita, peso, tração da linha e da rabiola.
 * Orientação: a normal da vela segue a direção da linha no ponto do cabresto
 * (inclinada pelo ângulo do cabresto em direção ao bico). O bico gira em torno
 * da linha com dinâmica própria:
 *   - linha esticada: a vela carregada funciona como catavento e a pipa voa para onde o bico aponta;
 *   - linha bamba: a vela paneja, entra em autorrotação e a pipa roda (desbica).
 *
 * Rabiola: segunda corrente XPBD presa no pé da pipa, com arrasto isotrópico.
 * A força dela entra na pipa como força e torque (realinha o bico contra o vento).
 */
export class KiteSim {
  constructor(wind, groundAt = () => 0) {
    this.wind = wind;
    this.groundAt = groundAt;

    this.N = 48; // segmentos de linha
    this.substeps = 16;
    this.iterations = 2;

    // Linha de nylon ~0,5 mm (≈0,25 g/m)
    this.lineDensity = 0.00025; // kg/m
    this.lineDiameter = 0.0005; // m
    this.lineCd = 1.1;
    this.lineEA = 450; // rigidez axial (N)
    this.lineOut = 35; // linha solta (m)
    this.lineMin = 3;
    this.lineMax = 450; // capacidade do carretel
    this.reelSpeed = 7.0; // m/s recolhendo (mão sobre mão / carretel)
    this.payoutSpeed = 0;

    this.lp = [];
    this.lprev = [];
    this.lv = [];
    for (let i = 0; i <= this.N; i++) {
      this.lp.push(new Vector3());
      this.lprev.push(new Vector3());
      this.lv.push(new Vector3());
    }
    this.llam = new Float64Array(this.N);
    this.segTension = new Float64Array(this.N);
    this.cutSeg = -1; // segmento onde a linha foi cortada (-1 = inteira)
    this.payoutFactor = 1;
    this.breakN = 70;
    this.lw = new Float64Array(this.N + 1);
    this.solver = new ChainSolver(this.N);

    // Estado da pipa: nó final da linha é a posição do nó do cabresto
    this.kp = this.lp[this.N];
    this.kv = this.lv[this.N];
    this.d = new Vector3(0, 0.7, 0.7).normalize(); // eixo da linha no cabresto (para fora)
    this.u = new Vector3(0, 0.7, -0.7).normalize(); // direção do bico (⊥ d)
    this.n = new Vector3(); // normal da vela (aponta para o lado do vento a favor)
    this.nose = new Vector3(); // bico no plano da vela
    this.sailCenter = new Vector3();
    this.omega = 0; // velocidade angular do bico em torno de d (rad/s)
    this.swing = null;
    this.lastSwingDir = 1;
    this.clock = 0;
    this.cutClock = 0;
    this.lastDesbTime = -10;
    this.combo = 0;

    this.tension = 0; // tração no cabresto (N), instantânea
    this.handTension = 0; // tração na mão (N)
    this.tensionSmooth = 0;
    this.tf = 1; // fator de linha esticada 0..1
    this.va = new Vector3(); // vento aparente na pipa
    this.kAcc = new Vector3();
    this._kvOld = new Vector3();
    this.vaLen = 0;
    this.crashed = false;
    this.groundTime = 0;

    // Rabiola
    this.tp = [];
    this.tprev = [];
    this.tv = [];
    this.tlam = new Float64Array(32);
    this.tw = new Float64Array(33);
    this.tailSolver = new ChainSolver(32);
    this.tailForce = new Vector3();

    // Detecção de desbicada
    this.slackSpin = 0;
    this.slackTime = 0;
    this.events = [];

    // temporários
    this._W = new Vector3();
    this._a = new Vector3();
    this._t = new Vector3();
    this._f = new Vector3();
    this._r = new Vector3();
    this._e1 = new Vector3();
    this._e2 = new Vector3();
    this._dx = new Vector3();
    this._tmp = new Vector3();
    this._hv = new Vector3();
  }

  setLine(line) {
    this.lineType = line;
    this.lineDensity = line.density;
    this.lineDiameter = line.diameter;
    this.lineCd = line.cd;
    this.lineEA = line.EA;
    this.breakN = line.breakN;
    // Linha mais grossa e áspera escorrega pior entre os dedos ao descarregar.
    this.payoutFactor = Math.min(1.1, 0.0005 / line.diameter);
  }

  setType(type) {
    this.type = type;
    const M = type.tail.nodes;
    while (this.tp.length <= M) {
      this.tp.push(new Vector3());
      this.tprev.push(new Vector3());
      this.tv.push(new Vector3());
    }
  }

  /** Coloca a pipa no ar, linha reta saindo da mão. */
  reset(handPos, lineLength = 35, elevationDeg = 50) {
    const N = this.N;
    this.lineOut = lineLength;
    this.payoutSpeed = 0;
    this.crashed = false;
    this.groundTime = 0;
    this.omega = 0;
    this.swing = null;
    this.cutSeg = -1;
    this.slackSpin = 0;
    this.slackTime = 0;
    const W = this.wind.sample(handPos, this._W);
    const dirH = this._tmp.set(W.x, 0, W.z).normalize();
    const el = (elevationDeg * Math.PI) / 180;
    const dir = new Vector3(dirH.x * Math.cos(el), Math.sin(el), dirH.z * Math.cos(el));
    const len = lineLength;
    for (let i = 0; i <= N; i++) {
      this.lp[i].copy(handPos).addScaledVector(dir, (len * i) / N);
      this.lprev[i].copy(this.lp[i]);
      this.lv[i].set(0, 0, 0);
    }
    this.d.copy(dir);
    this.u.copy(UP).addScaledVector(dir, -dir.y).normalize();
    this._updateFrame();
    const M = this.type.tail.nodes;
    const rest = this.type.tail.length / M;
    const attach = this._tailAttach(this._r);
    for (let i = 0; i <= M; i++) {
      this.tp[i].copy(attach).addScaledVector(this.nose, -rest * i);
      this.tprev[i].copy(this.tp[i]);
      this.tv[i].set(0, 0, 0);
    }
    this.tailForce.set(0, 0, 0);
    this.kAcc.set(0, 0, 0);
    this.tf = 1;
  }

  /**
   * Avança `dt` segundos. A mão vai de `handFrom` até `handTo` durante o passo.
   * input: { release: bool, reel: bool }
   */
  step(dt, handFrom, handTo, input) {
    this.beginStep(dt, handFrom, handTo, input);
    for (let s = 0; s < this.substeps; s++) this.subStep(s);
    this.endStep();
  }

  /** Passo dividido para que várias simulações avancem juntas e o relo seja resolvido entre elas. */
  beginStep(dt, handFrom, handTo, input) {
    this._dt = dt;
    this._from = handFrom;
    this._to = handTo;
    this._input = input;
    this._hv.subVectors(handTo, handFrom).divideScalar(Math.max(dt, 1e-6));
  }

  subStep(s) {
    const S = this.substeps;
    const h = this._dt / S;
    this.lp[0].lerpVectors(this._from, this._to, (s + 1) / S);
    this.lv[0].copy(this._hv);
    if (this.cutSeg < 0) this._payout(h, this._input);
    this._substep(h, this._input);
  }

  /** Algum valor da simulação virou NaN/infinito (instabilidade numérica). */
  isFinite() {
    for (let i = 0; i <= this.N; i++) {
      const p = this.lp[i];
      if (!Number.isFinite(p.x + p.y + p.z)) return false;
    }
    for (let i = 0; i <= this.type.tail.nodes; i++) {
      const p = this.tp[i];
      if (!Number.isFinite(p.x + p.y + p.z)) return false;
    }
    return Number.isFinite(this.omega + this.u.x + this.d.x + this.lineOut);
  }

  /** Linha correndo pela mão em direção à pipa (m/s): + descarregando, - puxando/recolhendo. */
  lineFlow() {
    const d = this._t.subVectors(this.lp[2], this.lp[0]);
    const l = d.length();
    const arm = l > 1e-6 ? this._hv.dot(d) / l : 0;
    return this.payoutSpeed + arm;
  }

  endStep() {
    this._postFrame(this._dt);
  }

  _payout(h, input) {
    let target = 0;
    if (input.release) {
      // Descarregar: os dedos seguram com um atrito leve e é a pipa que puxa a linha para
      // fora. A linha corre na velocidade em que a tração supera esse atrito, ou seja,
      // continua esticada (com tração) enquanto corre.
      // Descarregar é jogar linha rápido: o braço alimenta e a pipa puxa. Sem tração nenhuma a
      // linha só cai (pouca saída); com a pipa puxando, corre rápido.
      const grip = 0.25 * this.type.tensionRef;
      const pulled = clamp((this.handTension - grip) * 3.2, 0, 18);
      const fed = this.handTension > 0.15 * this.type.tensionRef ? 4.5 : 1.0;
      target = clamp(Math.max(fed, pulled) * this.payoutFactor, 0.6, 18);
    } else if (input.reel) {
      target = -this.reelSpeed / (1 + this.handTension / 40);
    }
    this.payoutSpeed += (target - this.payoutSpeed) * Math.min(1, h * 14);
    this.lineOut = clamp(this.lineOut + this.payoutSpeed * h, this.lineMin, this.lineMax);
    if (this.lineOut >= this.lineMax || this.lineOut <= this.lineMin) this.payoutSpeed = 0;
  }

  _updateFrame() {
    const b = this.type.bridleAngle;
    // normal da vela inclinada em direção ao bico
    this.n.copy(this.d).multiplyScalar(Math.cos(b)).addScaledVector(this.u, Math.sin(b));
    // bico projetado no plano da vela
    this.nose.copy(this.u).addScaledVector(this.n, -this.u.dot(this.n)).normalize();
    this.sailCenter.copy(this.kp).addScaledVector(this.n, this.type.bridleLen);
  }

  _tailAttach(out) {
    return out.copy(this.sailCenter).addScaledVector(this.nose, -this.type.tail.armLen);
  }

  _substep(h, input) {
    const N = this.N;
    const type = this.type;
    const rest = this.lineOut / N;
    const W = this._W;
    const a = this._a;
    const t = this._t;

    // ---- Linha: forças e predição ----
    const kLine = (0.5 * RHO * this.lineDiameter * this.lineCd) / this.lineDensity;
    for (let i = 1; i < N; i++) {
      const p = this.lp[i];
      const v = this.lv[i];
      this.wind.sample(p, W);
      t.subVectors(this.lp[i + 1], this.lp[i - 1]);
      const tl = t.length();
      if (tl > 1e-6) t.divideScalar(tl);
      a.subVectors(W, v); // vento relativo
      a.addScaledVector(t, -a.dot(t)); // só a componente perpendicular ao fio gera arrasto
      a.multiplyScalar(kLine * a.length());
      a.y -= G;
      v.addScaledVector(a, h);
      this.lprev[i].copy(p);
      p.addScaledVector(v, h);
    }

    // ---- Pipa: forças aerodinâmicas e predição ----
    this._updateFrame();
    this.wind.sample(this.kp, W);
    const va = this.va.subVectors(W, this.kv);
    const vaLen = (this.vaLen = va.length());
    const vn = va.dot(this.n);
    const eff = type.slackEff + (1 - type.slackEff) * this.tf;
    const Fn = 0.5 * RHO * type.area * type.cn * vaLen * vn * eff;
    const f = this._f.copy(this.n).multiplyScalar(Fn);
    f.addScaledVector(va, 0.5 * RHO * type.area * type.cd0 * vaLen);
    f.y -= type.mass * G;
    if (this.cutSeg >= 0) {
      // Pipa mandada boiando: a linha que ela arrasta pega vento e segura a pipa como uma âncora
      // de arrasto, então ela desce devagar por um tempo. Quanto mais linha pendurada, mais boia.
      const trail = (N - this.cutSeg - 1) * rest;
      const floatTime = FLOAT_BASE + FLOAT_PER_M * trail;
      const left = Math.max(0, 1 - this.cutClock / floatTime);
      f.y += type.mass * G * FLOAT_LIFT * left;
      this.kv.multiplyScalar(1 - left * h * 1.5);
    }
    f.add(this.tailForce);
    // Puxada: o tranco no cabresto aumenta o vento relativo na vela, que estufa e acelera a pipa
    // para onde o bico aponta. Proporcional à velocidade do braço; mais forte com mais vento.
    if (this.cutSeg < 0) {
      const lineAtHand = this._t.subVectors(this.lp[1], this.lp[0]);
      const ll = lineAtHand.length();
      const tug = ll > 1e-6 ? Math.max(0, -this._hv.dot(lineAtHand) / ll) : 0;
      if (tug > 0) {
        const wind = Math.min(1.6, Math.sqrt(Math.max(vaLen, 0.5) / 6));
        f.addScaledVector(this.nose, type.pullThrust * type.mass * tug * wind * (0.3 + 0.7 * this.tf));
      }
    }
    this._kvOld.copy(this.kv);
    this.kv.addScaledVector(f, h / type.mass);
    this.lprev[N].copy(this.kp);
    this.kp.addScaledVector(this.kv, h);

    // ---- Restrições da linha (XPBD, solver direto da corrente) ----
    const wl = this.lw;
    const wNode = 1 / (this.lineDensity * rest);
    wl[0] = 0; // mão (cinemática)
    for (let i = 1; i < N; i++) wl[i] = wNode;
    wl[N] = 1 / type.mass;
    const alpha = rest / this.lineEA / (h * h);
    const lam = this.llam;
    lam.fill(0);
    this.solver.solve(this.lp, wl, N, rest, alpha, lam, this.iterations, this.cutSeg);
    const invh = 1 / h;
    for (let i = 1; i <= N; i++) {
      this.lv[i].subVectors(this.lp[i], this.lprev[i]).multiplyScalar(invh);
    }
    const acc = this._dx.subVectors(this.kv, this._kvOld).multiplyScalar(invh);
    this.kAcc.lerp(acc.clampLength(0, 80), Math.min(1, h * 30));
    // Chão / lajes
    for (let i = 1; i < N; i++) {
      const p = this.lp[i];
      const gy = this.groundAt(p.x, p.z) + 0.02;
      if (p.y < gy) {
        p.y = gy;
        const v = this.lv[i];
        if (v.y < 0) v.y = 0;
        v.x *= 0.5;
        v.z *= 0.5;
      }
    }
    // Pipa no chão/laje: atrito forte, mas a linha ainda pode arrastá-la e o vento relançá-la.
    const kg = this.groundAt(this.kp.x, this.kp.z) + 0.08;
    if (this.kp.y <= kg) {
      this.kp.y = kg;
      if (this.kv.y < 0) this.kv.y = 0;
      const fr = Math.max(0, 1 - h * 12);
      this.kv.x *= fr;
      this.kv.z *= fr;
      this.groundTime += h;
    } else {
      this.groundTime = 0;
    }
    this.crashed = this.groundTime > 0.4;

    const ih2 = 1 / (h * h);
    for (let i = 0; i < N; i++) this.segTension[i] = Math.max(0, -lam[i] * ih2);
    this.tension = this.segTension[N - 1];
    this.handTension = Math.max(0, -lam[0] / (h * h));

    // fator de linha esticada (suavizado, a vela leva um instante para panejar/encher)
    const Tref = type.tensionRef;
    const x = clamp((this.tension - 0.12 * Tref) / (0.88 * Tref), 0, 1);
    const tfRaw = x * x * (3 - 2 * x);
    this.tf += (tfRaw - this.tf) * Math.min(1, h * 30);

    this._updateFrame();
    this._tailStep(h);
    this._orient(h, input);
  }

  _tailStep(h) {
    const tail = this.type.tail;
    const M = tail.nodes;
    const rest = tail.length / M;
    const W = this._W;
    const a = this._a;
    const k = (0.5 * RHO * tail.cd * tail.dragArea) / tail.nodeMass;
    this._tailAttach(this.tp[0]);
    this.tv[0].copy(this.kv);
    for (let i = 1; i <= M; i++) {
      const p = this.tp[i];
      const v = this.tv[i];
      this.wind.sample(p, W);
      a.subVectors(W, v);
      a.multiplyScalar(k * a.length());
      a.y -= G;
      v.addScaledVector(a, h);
      this.tprev[i].copy(p);
      p.addScaledVector(v, h);
    }
    const lam = this.tlam;
    lam.fill(0);
    const tw = this.tw;
    tw[0] = 0; // preso ao pé da pipa
    for (let i = 1; i <= M; i++) tw[i] = 1 / tail.nodeMass;
    this.tailSolver.solve(this.tp, tw, M, rest, rest / 40 / (h * h), lam, 2);
    for (let i = 1; i <= M; i++) {
      this.tv[i].subVectors(this.tp[i], this.tprev[i]).divideScalar(h);
      const p = this.tp[i];
      const gy = this.groundAt(p.x, p.z) + 0.02;
      if (p.y < gy) {
        p.y = gy;
        this.tv[i].multiplyScalar(0.3);
      }
    }
    const T = Math.max(0, -lam[0] / (h * h));
    // filtro passa-baixa: a fita de plástico amortece os trancos
    const raw = this._a.subVectors(this.tp[1], this.tp[0]).normalize().multiplyScalar(Math.min(T, 6));
    this.tailForce.lerp(raw, Math.min(1, h * 40));
  }

  _orient(h, input) {
    const type = this.type;
    const N = this.N;
    const tf = this.tf;

    // Eixo da linha no cabresto. Bamba, a vela tende a ficar de frente para o vento aparente.
    const seg = this._t.subVectors(this.kp, this.lp[N - 1]);
    if (seg.lengthSq() > 1e-10) seg.normalize();
    else seg.copy(this.d);
    const target = this._a;
    if (this.vaLen > 0.2) target.copy(this.va).divideScalar(this.vaLen).multiplyScalar(1 - tf);
    else target.set(0, 0, 0);
    target.addScaledVector(seg, tf + 1e-3).normalize();
    this.d.lerp(target, Math.min(1, h * (6 + 10 * tf))).normalize();

    // Reprojeta o bico no plano ⊥ d (transporte paralelo, sem singularidade no zênite)
    this.u.addScaledVector(this.d, -this.u.dot(this.d));
    if (this.u.lengthSq() < 1e-8) this.u.copy(UP).addScaledVector(this.d, -this.d.y);
    this.u.normalize();
    this._updateFrame();

    // Giro do bico em torno da normal da vela (eixo do "desbicar"). Convenção:
    // ω > 0 leva o bico para side = n × nose.
    const n = this.n;
    const nose = this.nose;
    const side = this._e2.crossVectors(n, nose);
    const I = type.inertia;
    const w = this.omega;

    // Torques em torno do nó do cabresto (onde a massa está concentrada): a linha não gera
    // torque ali. Rabiola: força no pé da pipa.
    const rTail = this._r.copy(nose).multiplyScalar(-type.tail.armLen);
    let alphaAng = this._tmp.crossVectors(rTail, this.tailForce).dot(n) / I;

    // Peso + inércia no CG, que fica atrás do nó: efeito pêndulo, endireita o bico para cima.
    // Durante a puxada a aceleração da pipa soma à gravidade aparente (o "tranco").
    const gEff = this._W.copy(this.kAcc).multiplyScalar(-1);
    gEff.y -= G;
    alphaAng -= (type.cgBack * type.mass * gEff.dot(side)) / I;

    const qRel = Math.min(2.5, (this.vaLen / 6) ** 2);

    // Catavento: com a vela carregada, o diedro/arco e a vela estufada alinham o bico contra
    // o vento relativo no plano da vela. Mantém o retão e o bico para cima quando parada.
    const load = tf;
    // Usa o vento relativo perpendicular à linha: é ele que define o "alto" da janela de vento
    // e a direção em que a pipa está andando (o vento do cabresto gira junto com o bico).
    const d = this.d;
    const va = this.va;
    const vin = this._a.copy(va).addScaledVector(d, -va.dot(d)).negate();
    const vinLen = vin.length();
    if (vinLen > 0.05) {
      const dSide = this._f.crossVectors(d, this.u);
      const err = Math.atan2(vin.dot(dSide), vin.dot(this.u));
      const share = Math.min(1, vinLen / 1.5);
      alphaAng += type.vane * qRel * load * share * Math.sin(err);
    }

    // Vela panejando: a placa entra em autorrotação (como papel caindo), alimentando o
    // giro que já existe; o desbalanço da pipa decide o lado quando ela está quase parada.
    const slack = 1 - load;
    alphaAng += type.autoRot * qRel * slack * slack * Math.tanh(w / 1.2);
    alphaAng += type.bias * qRel * slack;

    const damp = type.aeroDamp * this.vaLen + type.loadDamp * load;
    alphaAng -= damp * w;
    if (this.crashed) {
      alphaAng = -20 * w;
      this.swing = null;
    }
    this.omega += alphaAng * h;

    if (this.swing) {
      // Desbicada: o tranco tira a vela do eixo e a folga deixa ela virar na hora. O giro segue
      // uma resposta de 1ª ordem (constante `tau`) limitada a `maxW`, sem atraso de arranque.
      const sw = this.swing;
      const wDes = clamp(sw.remaining / sw.tau, -sw.maxW, sw.maxW);
      this.omega += (wDes - this.omega) * Math.min(1, h * 60);
      sw.remaining -= this.omega * h;
      sw.time += h;
      if (sw.time > sw.maxTime || Math.abs(sw.remaining) < 0.02) {
        this.omega *= 0.25;
        this.swing = null;
      }
    }
    const ang = this.omega * h;
    // rotação de u em torno de d
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const du = this._e1.crossVectors(this.d, this.u);
    this.u.multiplyScalar(c).addScaledVector(du, s).normalize();
    this._updateFrame();
  }

  /**
   * Desbicar: o bico vai para o lado oposto ao que está (ou ao da última desbicada, se está
   * em pé). Quanto vira depende do vento e da rabiola; às vezes a pipa roda uma volta inteira.
   * Retorna { dir, spin }.
   */
  desbicar(rand = Math.random) {
    if (this.crashed) return null;
    const type = this.type;
    const hd = this.heading();
    let dir;
    // Desbicar de novo no meio do giro inverte na hora (o "vai e volta" rápido do bico).
    if (this.swing) dir = -this.swing.dir;
    else if (Math.abs(hd) > 0.12 && Math.abs(hd) < Math.PI - 0.3) dir = -Math.sign(hd);
    else dir = -this.lastSwingDir;
    this.lastSwingDir = dir;

    // Desbicadas em sequência rápida bombeiam o balanço (como empurrar um balanço no tempo certo):
    // cada uma abre mais o bico para o lado, até ele apontar para baixo. Espaçadas, o balanço não cresce.
    if (this.clock - this.lastDesbTime < type.comboWindow) this.combo = Math.min(this.combo + 1, 5);
    else this.combo = 0;
    this.lastDesbTime = this.clock;

    const wind = clamp(Math.sqrt(Math.max(this.vaLen, 0.5) / 6), 0.6, 1.5);
    const pump = 1 + type.comboGain * this.combo;
    const amp = clamp(type.swing * wind * pump * (0.9 + 0.2 * rand()), 0.15, 2.9);
    const rawDelta = dir * amp - hd;
    let delta = Math.atan2(Math.sin(rawDelta), Math.cos(rawDelta));
    if (Math.sign(delta) !== dir) delta += dir * 2 * Math.PI;
    const spin = !this.swing && rand() < type.spinChance * wind * wind;
    if (spin) delta += dir * 2 * Math.PI;
    this.swing = {
      dir,
      remaining: delta,
      tau: type.swingTau / (wind * Math.pow(pump, 0.3)),
      maxW: type.swingMaxW * wind * Math.sqrt(pump) * (spin ? 1.3 : 1),
      time: 0,
      maxTime: spin ? 1.6 : 0.6,
    };
    return { dir, spin, combo: this.combo };
  }

  _postFrame(dt) {
    this.clock += dt;
    this.cutClock = this.cutSeg >= 0 ? this.cutClock + dt : 0;
    this.tensionSmooth += (this.tension - this.tensionSmooth) * Math.min(1, dt * 8);

    // desbicada: girou com a linha bamba e depois voltou a esticar
    if (this.tf < 0.6) {
      this.slackSpin += this.omega * dt;
      this.slackTime += dt;
    } else if (this.tf > 0.75) {
      if (this.slackTime > 0.08 && Math.abs(this.slackSpin) > Math.PI / 4 && !this.crashed) {
        this.events.push({ type: 'desbicada', spin: this.slackSpin, heading: this.heading() });
      }
      this.slackSpin = 0;
      this.slackTime = 0;
    }
  }

  /** Ângulo do bico visto pelo empinador: 0 = para cima, +π/2 = direita, ±π = embicada. */
  heading() {
    const e1 = this._e1.copy(UP).addScaledVector(this.d, -this.d.y);
    if (e1.lengthSq() < 1e-6) return 0;
    e1.normalize();
    const e2 = this._e2.crossVectors(this.d, e1);
    return Math.atan2(this.u.dot(e2), this.u.dot(e1));
  }

  /** Comprimento real da linha (soma dos segmentos), para medir esticamento. */
  actualLength() {
    let L = 0;
    for (let i = 0; i < this.N; i++) L += this.lp[i].distanceTo(this.lp[i + 1]);
    return L;
  }
}
