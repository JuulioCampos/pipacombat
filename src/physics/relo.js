import { Vector3 } from 'three';

/**
 * Relo: contato entre linhas de duas pipas.
 *
 * Contato físico: linhas não se atravessam. Ao cruzar, o lado (por cima/por baixo) de cada
 * uma fica registrado e mantido por uma restrição de separação; o ponto de contato desliza
 * ao longo das duas linhas e o relo só acaba se uma das linhas escapar pela ponta (pipa ou
 * mão) ou se elas se afastarem.
 *
 * Corte: a força normal no cruzamento vem da tração de cada linha vezes a dobra que a outra
 * provoca nela. O atrito dissipa energia proporcional a N × velocidade de deslizamento, e o
 * desgaste vai para o ponto da linha que está no contato. A linha cujo material corre pelo
 * contato (quem descarrega ou puxa rápido) espalha o desgaste por um trecho longo; a linha
 * parada leva todo o desgaste no mesmo ponto e arrebenta. Isso reproduz as regras do relo:
 *  - descarregar rápido (soltar linha) protege e corta quem está parado;
 *  - puxar rápido também corta (corte puxando), mas aumenta a tração e a dobra;
 *  - quem está por cima apoia o peso/barriga da linha na de baixo; quem está por baixo
 *    puxando sobe contra a de cima. A geometria e as trações decidem quem dobra mais;
 *  - a linha mais dobrada concentra mais pressão (linha esticada no retão dobra a do outro);
 *  - cerol/chilena desgastam mais a linha do adversário e aguentam mais o desgaste.
 */

const CONTACT_R = 0.004; // soma dos raios das linhas (m), separação mínima
const CATCH_R = 0.05; // distância em que a aproximação vira contato
const DETACH_R = 0.12; // afastamento que conta como linhas soltas
const HOOK_STEP = 0.0006;
const FRICTION_MAX = 0.35; // fração máxima da velocidade relativa anulada por subpasso
const ESCAPE_FLOW = 1.2; // m/s de linha correndo no sentido de afastar para contar como tentativa de desgrudar // aproximação máxima por subpasso que o enrosco consegue impor (m)
const DETACH_TIME = 0.12; // tempo afastadas para considerar que desgrudou (s)
const ENGAGE_TIME = 0.06;
const ENGAGE_N = 0.12; // pressão mínima (N) para o encosto virar relo
const RELO_MIN = 0.5;
const TAIL_ADVANTAGE = 0.12;
const STRENGTH_EXP = 0.6; // quanto a força da linha (tração e peso) pesa na chance do relo // multiplicador da chance de perder de quem entrou pela rabiola
const RELO_MAX = 1.5;
const INTENSITY_REF = 1.6;
const FORCED_R = 0.01; // penetrou: uma linha está sendo arrastada contra/através da outra (enroscou)
const SWEEP_R = 1.0; // deslocamento máximo entre verificações considerado na varredura
const RELEASE_R = 1.0; // separação grande: desgrudou na hora
const WEAR_K = 0.36;
const MAX_WEAR_RATE = 1.4; // por segundo: nenhuma linha corta em menos de ~0,7 s de relo
const SPREAD_LEN = 2.5; // comprimento (m) por onde o desgaste se espalha quando a linha corre
const CHUNK = 6;
const FLOW_TAU = 1.0;

const _pa = new Vector3();
const _pb = new Vector3();
const _ta = new Vector3();
const _tb = new Vector3();
const _n = new Vector3();
const _d = new Vector3();
const _u = new Vector3();
const _v = new Vector3();
const _w = new Vector3();
const UP = new Vector3(0, 1, 0);

/** Pontos mais próximos entre os segmentos p1-q1 e p2-q2. Retorna { s, t, dist2 }. */
function closestSegSeg(p1, q1, p2, q2, out) {
  const d1 = _u.subVectors(q1, p1);
  const d2 = _v.subVectors(q2, p2);
  const r = _w.subVectors(p1, p2);
  const a = d1.dot(d1);
  const e = d2.dot(d2);
  const f = d2.dot(r);
  let s;
  let t;
  if (a <= 1e-12 && e <= 1e-12) {
    s = t = 0;
  } else if (a <= 1e-12) {
    s = 0;
    t = Math.min(1, Math.max(0, f / e));
  } else {
    const c = d1.dot(r);
    if (e <= 1e-12) {
      t = 0;
      s = Math.min(1, Math.max(0, -c / a));
    } else {
      const b = d1.dot(d2);
      const den = a * e - b * b;
      s = den !== 0 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.min(1, Math.max(0, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.min(1, Math.max(0, (b - c) / a));
      }
    }
  }
  _pa.copy(p1).addScaledVector(d1, s);
  _pb.copy(p2).addScaledVector(d2, t);
  out.s = s;
  out.t = t;
  out.dist2 = _pa.distanceToSquared(_pb);
  return out;
}

/** Caixas por trecho de linha, cobrindo a posição atual e a da verificação anterior (varredura). */
function chunkBoxes(sim, boxes, prev) {
  const N = sim.N;
  const nc = Math.ceil(N / CHUNK);
  for (let c = 0; c < nc; c++) {
    const b = boxes[c] || (boxes[c] = { min: new Vector3(), max: new Vector3() });
    b.min.set(Infinity, Infinity, Infinity);
    b.max.set(-Infinity, -Infinity, -Infinity);
    const end = Math.min(N, (c + 1) * CHUNK);
    for (let i = c * CHUNK; i <= end; i++) {
      b.min.min(sim.lp[i]);
      b.max.max(sim.lp[i]);
      if (prev) {
        _w.set(prev[i * 3], prev[i * 3 + 1], prev[i * 3 + 2]);
        b.min.min(_w);
        b.max.max(_w);
      }
    }
    b.min.addScalar(-CATCH_R);
    b.max.addScalar(CATCH_R);
  }
  return nc;
}

function lerpSnap(arr, i, s, out) {
  const a = i * 3;
  const b = a + 3;
  return out.set(
    arr[a] + (arr[b] - arr[a]) * s,
    arr[a + 1] + (arr[b + 1] - arr[a + 1]) * s,
    arr[a + 2] + (arr[b + 2] - arr[a + 2]) * s,
  );
}

function boxesOverlap(a, b) {
  return a.min.x <= b.max.x && a.max.x >= b.min.x && a.min.y <= b.max.y && a.max.y >= b.min.y && a.min.z <= b.max.z && a.max.z >= b.min.z;
}

function tangentAround(sim, i, out, before) {
  const N = sim.N;
  const a = before ? Math.max(0, i - 2) : Math.min(N - 1, i + 1);
  const b = before ? i : Math.min(N, i + 3);
  return out.subVectors(sim.lp[b], sim.lp[a]).normalize();
}

/** Usa os segmentos intactos: depois de cortada, a linha não entra mais em relo. */
function lineActive(f) {
  return f.sim.cutSeg < 0 && f.alive;
}

export class ReloSystem {
  constructor(rand = Math.random) {
    this.rand = rand;
    this.contacts = [];
    this.events = [];
    this._boxesA = [];
    this._boxesB = [];
    this._cp = { s: 0, t: 0, dist2: 0 };
    this._snap = new Map();
  }

  /** Força um relo entre duas linhas nos pontos dados (ex.: rabiola arrastou a pipa até a linha). */
  forceContact(A, B, ua, ub, tailHook) {
    if (this.contacts.some((c) => (c.a === A && c.b === B) || (c.a === B && c.b === A))) return null;
    _n.set(0, 1, 0);
    this._start(A, B, ua, ub, _n, 1);
    const c = this.contacts[this.contacts.length - 1];
    c.forced = true;
    c.tailHook = tailHook;
    return c;
  }

  contactOf(flyer) {
    return this.contacts.find((c) => c.a === flyer || c.b === flyer) || null;
  }

  /** Detecta cruzamentos novos e mantém os relos ativos. h: intervalo desde a última chamada. */
  update(flyers, h) {
    for (let x = 0; x < flyers.length; x++) {
      for (let y = x + 1; y < flyers.length; y++) {
        const A = flyers[x];
        const B = flyers[y];
        if (!lineActive(A) || !lineActive(B)) continue;
        const existing = this.contacts.find((c) => (c.a === A && c.b === B) || (c.a === B && c.b === A));
        if (existing) continue;
        this._detect(A, B);
      }
    }
    for (let k = this.contacts.length - 1; k >= 0; k--) {
      const c = this.contacts[k];
      if (!lineActive(c.a) || !lineActive(c.b)) c.endReason = c.endReason || 'linha cortada em outro relo';
      if (!lineActive(c.a) || !lineActive(c.b) || !this._maintain(c, h)) {
        this.contacts.splice(k, 1);
        this.events.push({ type: 'fim', a: c.a, b: c.b, reason: c.endReason });
      }
    }
    this._snapshot(flyers);
  }

  /**
   * Detecção contínua: para cada par de segmentos próximos, compara a separação com sinal agora
   * e na posição da verificação anterior (mesmos pontos da linha). Se o sinal mudou, uma linha
   * passou pela outra nesse intervalo, mesmo que o cruzamento tenha migrado de segmento.
   */
  _detect(A, B) {
    const sa = A.sim;
    const sb = B.sim;
    const prevA = this._snap.get(A);
    const prevB = this._snap.get(B);
    const na = chunkBoxes(sa, this._boxesA, prevA);
    const nb = chunkBoxes(sb, this._boxesB, prevB);
    const cp = this._cp;
    for (let ca = 0; ca < na; ca++) {
      for (let cb = 0; cb < nb; cb++) {
        if (!boxesOverlap(this._boxesA[ca], this._boxesB[cb])) continue;
        const ia0 = Math.max(1, ca * CHUNK);
        const ia1 = Math.min(sa.N - 1, ca * CHUNK + CHUNK);
        const ib0 = Math.max(1, cb * CHUNK);
        const ib1 = Math.min(sb.N - 1, cb * CHUNK + CHUNK);
        for (let i = ia0; i < ia1; i++) {
          for (let j = ib0; j < ib1; j++) {
            closestSegSeg(sa.lp[i], sa.lp[i + 1], sb.lp[j], sb.lp[j + 1], cp);
            if (cp.dist2 > SWEEP_R * SWEEP_R) continue;
            const s = cp.s;
            const t = cp.t;
            _ta.subVectors(sa.lp[i + 1], sa.lp[i]);
            _tb.subVectors(sb.lp[j + 1], sb.lp[j]);
            _n.crossVectors(_ta, _tb);
            if (_n.lengthSq() < 1e-10) continue;
            _n.normalize();
            const sepNow = _d.subVectors(_pa, _pb).dot(_n);
            const ua = i + s;
            const ub = j + t;
            if (ua < 1 || ub < 1 || ua > sa.N - 0.5 || ub > sb.N - 0.5) continue;
            let crossed = false;
            let side = Math.sign(sepNow) || 1;
            if (prevA && prevB) {
              lerpSnap(prevA, i, s, _u);
              lerpSnap(prevB, j, t, _v);
              const sepPrev = _w.subVectors(_u, _v).dot(_n);
              if (Math.sign(sepPrev) !== Math.sign(sepNow) && Math.abs(sepPrev) < SWEEP_R) {
                crossed = true;
                side = Math.sign(sepPrev) || 1;
              }
            }
            const inside = s > 0 && s < 1 && t > 0 && t < 1;
            if (crossed || (inside && Math.abs(sepNow) < CATCH_R)) {
              this._start(A, B, ua, ub, _n, side);
              return;
            }
          }
        }
      }
    }
  }

  _snapshot(flyers) {
    for (const f of flyers) {
      const sim = f.sim;
      let arr = this._snap.get(f);
      // Relançada/teleportada: sem histórico válido para comparar.
      if (arr && arr.length === (sim.N + 1) * 3) {
        const k = sim.N * 3;
        const dk = (arr[k] - sim.lp[sim.N].x) ** 2 + (arr[k + 1] - sim.lp[sim.N].y) ** 2 + (arr[k + 2] - sim.lp[sim.N].z) ** 2;
        const dh = (arr[0] - sim.lp[0].x) ** 2 + (arr[2] - sim.lp[0].z) ** 2;
        if (dk > 4 || dh > 4) arr = null;
      }
      if (!arr) {
        arr = new Float64Array((sim.N + 1) * 3);
        this._snap.set(f, arr);
      }
      for (let i = 0; i <= sim.N; i++) {
        arr[i * 3] = sim.lp[i].x;
        arr[i * 3 + 1] = sim.lp[i].y;
        arr[i * 3 + 2] = sim.lp[i].z;
      }
    }
  }

  _start(A, B, ua, ub, n, side) {
    const c = {
      a: A,
      b: B,
      ua,
      ub,
      n: n.clone().multiplyScalar(side),
      ma: (1 - ua / A.sim.N) * A.sim.lineOut,
      mb: (1 - ub / B.sim.N) * B.sim.lineOut,
      speedA: 0,
      speedB: 0,
      flowA: 0,
      flowB: 0,
      forced: false,
      lastSep: 0,
      slide: 0,
      normal: 0,
      wearA: 0,
      wearB: 0,
      time: 0,
      aAbove: false,
      entryA: null,
      entryB: null,
      point: new Vector3(),
      // Resistência do trecho de cada linha que está no cruzamento (cerol irregular, emendas).
      spotA: spotStrength(A.sim.lineType, this.rand),
      spotB: spotStrength(B.sim.lineType, this.rand),
      cross: 1,
      sep: 0,
      apart: 0,
      engaged: false,
      engagedTime: 0,
      progress: 0,
      dmgA: 0,
      dmgB: 0,
      lossA: 0.5,
      // soma dos raios + o grão do cerol: linha grossa encosta antes
      r: (A.sim.lineType.diameter + B.sim.lineType.diameter) / 2 + 0.003,
      grip: 0.5 * (A.sim.lineType.grip + B.sim.lineType.grip),
      escaping: false,
      tailHook: null,
      hookedEnd: false,
      escapeA: false,
      escapeB: false,
    };
    this.contacts.push(c);
    this.events.push({ type: 'encostou', contact: c, a: A, b: B });
  }

  /**
   * Mantém as linhas encostadas. Chamado a cada subpasso de física: a restrição precisa agir na
   * mesma frequência que a tração das linhas, senão a tração vence e uma atravessa a outra.
   */
  constrain(h = 1 / 960) {
    for (let k = this.contacts.length - 1; k >= 0; k--) {
      const c = this.contacts[k];
      if (!lineActive(c.a) || !lineActive(c.b)) continue;
      if (!this._track(c) || !this._track(c)) {
        this.contacts.splice(k, 1);
        this.events.push({ type: 'fim', a: c.a, b: c.b, reason: c.endReason });
        continue;
      }
      this._friction(c, h);
    }
  }

  /**
   * Atrito no encosto: as linhas encostadas se agarram e uma arrasta a outra no sentido
   * tangente (cerol e chilena agarram mais, nylon escorrega). Reduz a velocidade relativa dos
   * pontos de contato com um impulso limitado por μ·N, como atrito de Coulomb.
   */
  _friction(c, h) {
    if (c.sep > c.r * 3 && !c.forced) return;
    const sa = c.a.sim;
    const sb = c.b.sim;
    const i = c.bi;
    const j = c.bj;
    const s = c.ua - i;
    const t = c.ub - j;
    _u.copy(sa.lv[i]).lerp(sa.lv[i + 1], s);
    _v.copy(sb.lv[j]).lerp(sb.lv[j + 1], t);
    const rel = _w.subVectors(_u, _v);
    rel.addScaledVector(c.n, -rel.dot(c.n));
    const speed = rel.length();
    if (speed < 1e-4) return;
    const ka = this._nodeInvMass(sa);
    const kb = this._nodeInvMass(sb);
    const mu = c.grip;
    const N = Math.max(0.05, c.normal || 0.05);
    // fração da velocidade relativa que o atrito consegue anular neste subpasso
    const k = Math.min(FRICTION_MAX, (mu * N * h * (ka + kb)) / speed);
    const dv = rel.multiplyScalar(k);
    const fa = ka / (ka + kb);
    const fb = kb / (ka + kb);
    if (i > 0) sa.lv[i].addScaledVector(dv, -fa * (1 - s));
    sa.lv[i + 1].addScaledVector(dv, -fa * s);
    if (j > 0) sb.lv[j].addScaledVector(dv, fb * (1 - t));
    sb.lv[j + 1].addScaledVector(dv, fb * t);
  }

  /** Atualiza um relo ativo. Retorna false quando ele acaba. */
  _maintain(c, h) {
    if (!this._track(c)) return false;
    return this._wear(c, h);
  }

  _track(c) {
    const sa = c.a.sim;
    const sb = c.b.sim;
    const cp = this._cp;
    let best = Infinity;
    let bi = -1;
    let bj = -1;
    let bs = 0;
    let bt = 0;
    const W = 4;
    const i0 = Math.max(0, Math.floor(c.ua) - W);
    const i1 = Math.min(sa.N - 1, Math.floor(c.ua) + W);
    const j0 = Math.max(0, Math.floor(c.ub) - W);
    const j1 = Math.min(sb.N - 1, Math.floor(c.ub) + W);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        closestSegSeg(sa.lp[i], sa.lp[i + 1], sb.lp[j], sb.lp[j + 1], cp);
        if (cp.dist2 < best) {
          best = cp.dist2;
          bi = i;
          bj = j;
          bs = cp.s;
          bt = cp.t;
        }
      }
    }
    if (bi < 0) return this._end(c, 'perdido');
    let ua = bi + bs;
    let ub = bj + bt;
    const atEnd = ua > sa.N - 0.05 || ub > sb.N - 0.05 || ua < 0.3 || ub < 0.3;
    if (atEnd) {
      // Só encostadas: a linha escorrega pela ponta e solta. Enroscadas, a ponta não deixa passar:
      // na pipa a linha engancha no cabresto/rabiola, na mão não tem para onde ir.
      if (!c.engaged && !c.forced) return this._end(c, 'escapou pela ponta');
      const clampU = (u, N) => Math.min(N - 0.3, Math.max(0.5, u));
      ua = clampU(ua, sa.N);
      ub = clampU(ub, sb.N);
      bi = Math.min(sa.N - 1, Math.floor(ua));
      bj = Math.min(sb.N - 1, Math.floor(ub));
      bs = ua - bi;
      bt = ub - bj;
      c.hookedEnd = true;
    }

    const pa0 = sa.lp[bi];
    const pa1 = sa.lp[bi + 1];
    const pb0 = sb.lp[bj];
    const pb1 = sb.lp[bj + 1];
    _pa.copy(pa0).lerp(pa1, bs);
    _pb.copy(pb0).lerp(pb1, bt);
    _ta.subVectors(pa1, pa0);
    _tb.subVectors(pb1, pb0);
    _n.crossVectors(_ta, _tb);
    if (_n.lengthSq() < 1e-12) _n.copy(c.n);
    _n.normalize();
    if (_n.dot(c.n) < 0) _n.negate();
    c.n.copy(_n);

    const sep = _d.subVectors(_pa, _pb).dot(_n);
    if (globalThis.RELO_DEBUG) globalThis.RELO_DEBUG(c, { ua, ub, sep, dist: Math.sqrt(best), bi, bj });
    // Forçada através da outra (penetrou ou trocou de lado num instante): sob tração isso é
    // pressão enorme no cruzamento. O relo continua, com pressão máxima, até alguém cortar.
    if (sep < -FORCED_R) c.forced = true;
    c.lastSep = sep;
    c.sep = c.forced ? 0 : sep;
    if (!c.forced && sep > RELEASE_R) return this._end(c, 'desgrudou');
    // Contato unilateral: as linhas só se empurram. Ficam juntas enquanto as trações as apertam
    // uma contra a outra; se uma consegue se afastar, desgruda (ver _wear).
    // Depois que enrosca, as linhas ficam presas (uma dobrada na outra). Só soltam se alguém fizer
    // o movimento de desgrudar (ver _escaping); aí o gancho fica fraco e elas podem se afastar.
    const R = c.r;
    let hook = 0;
    if (c.engaged && sep > R) hook = c.escaping ? -Math.min(HOOK_STEP, (sep - R) * 0.5) : -(sep - R);
    if (sep < R || hook) {
      // Restrição de distância entre dois pontos interpolados (PBD).
      const corr = sep < R ? R - sep : hook;
      const wa = (1 - bs) * (1 - bs) + bs * bs;
      const wb = (1 - bt) * (1 - bt) + bt * bt;
      const ka = this._nodeInvMass(sa, bi);
      const kb = this._nodeInvMass(sb, bj);
      const den = ka * wa + kb * wb;
      if (den > 0) {
        const la = (corr * ka) / den;
        const lb = (corr * kb) / den;
        if (bi > 0) pa0.addScaledVector(_n, la * (1 - bs));
        pa1.addScaledVector(_n, la * bs);
        if (bj > 0) pb0.addScaledVector(_n, -lb * (1 - bt));
        pb1.addScaledVector(_n, -lb * bt);
      }
    }
    c.bi = bi;
    c.bj = bj;
    c.ua = ua;
    c.ub = ub;
    c.point.copy(_pa).add(_pb).multiplyScalar(0.5);
    // Lado de cada linha pela normal do contato (aponta de B para A): estável mesmo encostadas.
    c.aAbove = c.n.dot(UP) > 0;
    return true;
  }

  _wear(c, h) {
    const sa = c.a.sim;
    const sb = c.b.sim;
    const bi = c.bi;
    const bj = c.bj;
    const ua = c.ua;
    const ub = c.ub;

    // Material de cada linha passando pelo contato (m/s): + = correndo para a pipa (descarregando).
    const ma = (1 - ua / sa.N) * sa.lineOut;
    const mb = (1 - ub / sb.N) * sb.lineOut;
    if (h > 0) {
      const k = Math.min(1, h * 12);
      c.speedA += ((ma - c.ma) / h - c.speedA) * k;
      c.speedB += ((mb - c.mb) / h - c.speedB) * k;
    }
    // Fluxo de linha nova pelo contato (média de ~1 s): o que sai/entra pelos dedos e o braço.
    // Enganchadas em V, o ponto de contato acompanha as linhas; o vaivém dele esfrega sempre o
    // mesmo trecho. Só a linha que corre de verdade (descarregando/puxando) espalha o desgaste.
    const kf = Math.min(1, h / FLOW_TAU);
    c.flowA += (sa.lineFlow() - c.flowA) * kf;
    c.flowB += (sb.lineFlow() - c.flowB) * kf;
    c.ma = ma;
    c.mb = mb;
    c.time += h;

    // Dobra de cada linha no cruzamento (|Δt| = 2 sen(θ/2)) e força normal resultante.
    const tension = (s, i) => s.segTension[Math.min(s.N - 1, i)];
    const bendA = tangentAround(sa, bi, _u, true).sub(tangentAround(sa, bi, _v, false)).length();
    const bendB = tangentAround(sb, bj, _u, true).sub(tangentAround(sb, bj, _v, false)).length();
    const Na = tension(sa, bi) * bendA;
    const Nb = tension(sb, bj) * bendB;
    // Cruzadas sob tração, as linhas sempre se apertam um pouco (vento e peso as empurram uma na
    // outra); a dobra que uma provoca na outra soma a isso.
    const Tmin = Math.min(tension(sa, bi), tension(sb, bj));
    // Arrastada contra a outra (penetrou), a pressão vem da tração inteira da linha que arrasta.
    const Nbase = Math.min(8, Math.max(0.5 * (Na + Nb), 0.1 * Tmin) + 0.08);
    const N = c.forced ? Math.min(8, Math.max(Nbase, 0.35 * Tmin)) : Nbase;
    c.normal = N;
    c.bendA = bendA;
    c.bendB = bendB;

    tangentAround(sa, bi, _ta, true);
    tangentAround(sb, bj, _tb, true);
    const slide = _d.copy(_ta).multiplyScalar(c.speedA).addScaledVector(_tb, -c.speedB).length();
    c.slide = slide;

    const lA = sa.lineType;
    const lB = sb.lineType;
    const bendSum = bendA + bendB + 1e-3;
    const s = Math.min(slide, 8);

    // Cruzamento em X corta mais rápido; linhas quase paralelas escorregam uma na outra.
    const crossSin = _w.crossVectors(_ta, _tb).length();
    c.cross = crossSin;
    const X = 0.35 + 0.65 * crossSin;

    // Mordida por baixo: a linha de baixo puxada sobe e crava na de cima. Quanto mais cortante a
    // linha de baixo, mais ela morde, independente do modelo de pipa.
    const aAbove = c.aAbove;
    const biteOnA = aAbove ? 1 + lB.bite * pullStrength(c.flowB) : 1;
    const biteOnB = aAbove ? 1 : 1 + lA.bite * pullStrength(c.flowA);
    c.biteOnA = biteOnA;
    c.biteOnB = biteOnB;

    // Eficiência de quem corta em cada entrada: linha grossa + rabiola grande descarregando
    // (pressão da barriga), linha fina + pipa leve puxando (tranco que serra).
    const styleA = entryPower(lA, sa.type, c.flowA);
    const styleB = entryPower(lB, sb.type, c.flowB);
    c.styleA = styleA;
    c.styleB = styleB;

    // Teto por linha: mesmo sob pressão máxima, linha lisa (nylon, algodão) demora para cortar.
    const capA = MAX_WEAR_RATE * Math.min(1, lB.abrasion) * biteOnA;
    const capB = MAX_WEAR_RATE * Math.min(1, lA.abrasion) * biteOnB;
    // Linha muito esticada se corta mais fácil: as fibras já estão perto do limite. Por isso quem
    // puxa forte arrisca a própria linha, e quem descarrega (linha mais solta) se protege.
    const stressA = 0.5 + 1.5 * Math.min(1, tension(sa, bi) / sa.breakN);
    const stressB = 0.5 + 1.5 * Math.min(1, tension(sb, bj) / sb.breakN);
    c.stressA = stressA;
    c.stressB = stressB;
    const rateA = Math.min(capA * stressA * styleB, (WEAR_K * N * s * X * biteOnA * stressA * styleB * lB.abrasion * (0.5 + bendA / bendSum)) / (lA.resistance * c.spotA));
    const rateB = Math.min(capB * stressB * styleA, (WEAR_K * N * s * X * biteOnB * stressB * styleA * lA.abrasion * (0.5 + bendB / bendSum)) / (lB.resistance * c.spotB));
    // Desgaste no ponto do cruzamento (desconta o que a linha correndo leva embora para longe).
    c.dmgA = Math.max(0, c.dmgA + (rateA - (c.dmgA * Math.abs(c.flowA)) / SPREAD_LEN) * h);
    c.dmgB = Math.max(0, c.dmgB + (rateB - (c.dmgB * Math.abs(c.flowB)) / SPREAD_LEN) * h);

    c.entryA = classify(c, true);
    c.entryB = classify(c, false);

    // Desgrudar: com o movimento certo, se as linhas ficam afastadas um instante, uma saiu da outra.
    c.escapeA = escaping(sa, c.aAbove, c.flowA, c.flowB);
    c.escapeB = escaping(sb, !c.aAbove, c.flowB, c.flowA);
    c.escaping = c.escapeA || c.escapeB;
    c.apart = c.sep > DETACH_R && (c.escaping || !c.engaged) ? c.apart + h : 0;
    if (c.apart > DETACH_TIME) return this._end(c, 'desgrudou');

    // Só vira relo quando as linhas estão de fato apertadas uma na outra; antes disso só encostaram.
    if (!c.engaged) {
      // Linha que agarra (cerol, chilena) engancha com menos pressão; nylon precisa apertar mais.
      if (c.forced || (c.time > ENGAGE_TIME && N > ENGAGE_N / (0.4 + c.grip))) {
        c.engaged = true;
        this.events.push({ type: 'inicio', contact: c, a: c.a, b: c.b });
      } else {
        c.wearA = c.wearB = 0;
        return true;
      }
    }
    c.engagedTime += h;

    // Enroscou: alguém vai cortar entre RELO_MIN e RELO_MAX segundos. Mais pressão e linhas mais
    // cortantes decidem mais rápido; a física decide a chance de cada lado.
    const intensity = Math.min(1, (rateA + rateB) / INTENSITY_REF);
    const T = RELO_MAX - (RELO_MAX - RELO_MIN) * intensity;
    c.progress += h / T;
    // Força de cada linha: peso/espessura da linha e o puxão natural da pipa (pipa maior puxa
    // mais). A física do contato já empurra o cruzamento para o lado mais forte; aqui isso vira
    // chance de vencer. A tração momentânea de quem está puxando já entra no desgaste. Quem pegou a rabiola do outro está
    // enganchado na pipa dele e leva vantagem grande.
    const strength = (s) => Math.sqrt(s.type.tensionRef) * Math.pow(s.lineDensity / 0.00025, 0.8);
    // O peso pesa quando a linha está apoiada (parada/descarregando); no tranco da puxada quem
    // decide é o corte fino, não o peso.
    const pulling = Math.max(pullStrength(c.flowA), pullStrength(c.flowB));
    const ratio = Math.pow(strength(sb) / strength(sa), 1 - pulling);
    let qa = c.dmgA ** 3 * Math.pow(ratio, STRENGTH_EXP);
    let qb = c.dmgB ** 3 / Math.pow(ratio, STRENGTH_EXP);
    if (c.tailHook === c.a) qa *= TAIL_ADVANTAGE;
    if (c.tailHook === c.b) qb *= TAIL_ADVANTAGE;
    if (qa + qb < 1e-12) {
      qa = 1 / Math.pow(ratio, STRENGTH_EXP);
      qb = Math.pow(ratio, STRENGTH_EXP);
    }
    c.lossA = qa / (qa + qb);
    c.wearA = Math.min(1, c.progress * 2 * c.lossA);
    c.wearB = Math.min(1, c.progress * 2 * (1 - c.lossA));

    if (c.progress >= 1) {
      // Quem está bem atrás no desgaste tem chance pequena de virar; quase empatados, chance real.
      const loserIsA = this.rand() < c.lossA;
      const loser = loserIsA ? c.a : c.b;
      const winner = loserIsA ? c.b : c.a;
      const seg = loserIsA ? bi : bj;
      loser.sim.cutSeg = seg;
      c.endReason = 'corte';
      this.events.push({
        type: 'corte',
        winner,
        loser,
        entry: loserIsA ? c.entryB : c.entryA,
        loserEntry: loserIsA ? c.entryA : c.entryB,
        time: c.engagedTime,
      });
      return false;
    }
    return true;
  }
  _end(c, reason) {
    c.endReason = reason;
    return false;
  }

  _nodeInvMass(sim) {
    return sim.N / (sim.lineDensity * sim.lineOut);
  }
}

/**
 * Movimento que desgruda uma linha do relo: a de cima levanta (recolhe/puxa), a de baixo cai
 * (descarrega), ou a pipa é desbicada e tira a linha de lado.
 */
function escaping(sim, above, flow, otherFlow) {
  if (sim.swing) return true;
  // Só afasta se a sua linha corre no sentido de sair mais rápido que a outra acompanha.
  return above ? flow < -ESCAPE_FLOW && flow < otherFlow - ESCAPE_FLOW : flow > ESCAPE_FLOW && flow > otherFlow + ESCAPE_FLOW;
}

/**
 * Multiplicador de corte de uma linha conforme a entrada: descarregando vale a força de
 * descarregar da linha × a pressão que a pipa mantém (rabiola); puxando, a força de puxar × o
 * tranco da pipa. Parado, 1.
 */
function entryPower(line, kite, flow) {
  const desc = Math.min(1, Math.max(0, (flow - 0.8) / 3));
  const pull = pullStrength(flow);
  return (1 + (line.descarrega * kite.hold - 1) * desc) * (1 + (line.puxa * kite.snap - 1) * pull);
}

/** 0..1: quão forte a linha está sendo recolhida/puxada (fluxo negativo, em m/s). */
function pullStrength(flow) {
  return Math.min(1, Math.max(0, (-flow - 0.5) / 4));
}

/**
 * Resistência relativa do trecho da linha no cruzamento: lognormal com a irregularidade da
 * linha e, às vezes, uma emenda (ponto fraco). É o que dá a chance de virada no relo.
 */
export function spotStrength(line, rand = Math.random) {
  const u1 = Math.max(1e-9, rand());
  const u2 = rand();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  let s = Math.exp(line.spotSigma * z);
  if (rand() < line.knotChance) s *= 0.55;
  return Math.min(1.7, Math.max(0.35, s));
}

/** Descreve a entrada de uma linha no relo, do ponto de vista dela. */
export function classify(c, isA) {
  const above = isA ? c.aAbove : !c.aAbove;
  const speed = isA ? c.flowA : c.flowB;
  const flyer = isA ? c.a : c.b;
  const kiteSpeed = flyer.sim.kv.length();
  let action;
  if (speed > 1.2) action = 'descarregando';
  else if (speed < -1.2) action = kiteSpeed > 5 ? 'puxando no retão' : 'puxando (recolhendo)';
  else action = 'parado';
  return { above, action, label: `${above ? 'por cima' : 'por baixo'}, ${action}` };
}
