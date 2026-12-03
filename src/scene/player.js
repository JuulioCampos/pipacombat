import * as THREE from 'three';

/**
 * Empinador: esqueleto simples (quadril → coluna → peito → pescoço → cabeça) com braços e pernas
 * resolvidos por IK de dois ossos, malhas arredondadas (torno) e materiais PBR com texturas
 * geradas em canvas (pele, malha da camiseta, bermuda, boné, chinelo, madeira da carretilha).
 *
 * Frame local: +Z para frente, +Y para cima, -X é o lado direito do boneco.
 * Movimento: respiração, balanço do peso, cabeça seguindo a pipa, tronco girando para o braço da
 * linha e inclinando contra a tração, corpo inteiro na puxada, pés plantados que dão passos quando
 * o corpo gira, e a mão esquerda girando a manivela ao recolher.
 */

const UP = new THREE.Vector3(0, 1, 0);
const UPPER = 0.29;
const FORE = 0.27;
const GRIP = 0.075; // do punho até o ponto onde a linha passa entre os dedos
const THIGH = 0.43;
const SHIN = 0.42;
const HIP_Y = 0.9;
const ANKLE_Y = 0.075;
const STEP_TIME = 0.32;
const SHAKE_TIME = 1.6;

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

// ---------- texturas ----------

function canvasTex(w, h, draw, repeat) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 4;
  return t;
}

/** Componentes sRGB 0..255 (a textura é marcada como sRGB; Color guarda em linear). */
function rgb(hex) {
  const s = { r: 0, g: 0, b: 0 };
  new THREE.Color(hex).getRGB(s, THREE.SRGBColorSpace);
  return [Math.round(s.r * 255), Math.round(s.g * 255), Math.round(s.b * 255)];
}

function noise(g, w, h, n, alpha, light) {
  for (let k = 0; k < n; k++) {
    const v = light ? 255 : 0;
    g.fillStyle = `rgba(${v},${v},${v},${Math.random() * alpha})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}

function skinTexture(hex) {
  const [r, gg, b] = rgb(hex);
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = `rgb(${r},${gg},${b})`;
    g.fillRect(0, 0, w, h);
    // manchas suaves de tom (sangue sob a pele) e poros
    for (let k = 0; k < 40; k++) {
      const x = Math.random() * w;
      const y = Math.random() * h;
      const rad = 6 + Math.random() * 18;
      const grd = g.createRadialGradient(x, y, 0, x, y, rad);
      const warm = Math.random() < 0.5;
      grd.addColorStop(0, warm ? 'rgba(170,60,40,0.10)' : 'rgba(40,20,10,0.08)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    noise(g, w, h, 900, 0.08, false);
  });
}

function knitTexture(hex, print) {
  const [r, gg, b] = rgb(hex);
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = `rgb(${r},${gg},${b})`;
    g.fillRect(0, 0, w, h);
    // malha: carreiras finas e leve variação
    for (let y = 0; y < h; y += 2) {
      g.fillStyle = `rgba(0,0,0,${0.03 + Math.random() * 0.03})`;
      g.fillRect(0, y, w, 1);
    }
    noise(g, w, h, 1500, 0.06, true);
    if (print) {
      // número nas costas (a costura do torno fica na frente; costas em u = 0,5)
      g.font = 'bold 86px Arial Black, Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 6;
      g.strokeStyle = print.outline;
      g.fillStyle = print.color;
      g.strokeText(print.number, w * 0.5, h * 0.42);
      g.fillText(print.number, w * 0.5, h * 0.42);
      // gola e barra
      g.fillStyle = print.color;
      g.fillRect(0, h - 10, w, 5);
      g.fillRect(0, 4, w, 4);
    }
  });
}

function shortsTexture(hex, stripe) {
  const [r, gg, b] = rgb(hex);
  return canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = `rgb(${r},${gg},${b})`;
    g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 3) {
      g.fillStyle = `rgba(255,255,255,${0.02 + Math.random() * 0.02})`;
      g.fillRect(x, 0, 1, h);
    }
    noise(g, w, h, 800, 0.08, false);
    // faixas laterais (lados ±X = u 0,25 e 0,75)
    g.fillStyle = stripe;
    for (const u of [0.25, 0.75]) {
      g.fillRect(u * w - 5, 0, 3, h);
      g.fillRect(u * w + 2, 0, 3, h);
    }
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(0, 0, w, 6);
  });
}

function capTexture(hex, logo) {
  const [r, gg, b] = rgb(hex);
  return canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = `rgb(${r},${gg},${b})`;
    g.fillRect(0, 0, w, h);
    noise(g, w, h, 700, 0.07, false);
    // costuras dos gomos
    g.strokeStyle = 'rgba(0,0,0,0.18)';
    for (let k = 0; k < 6; k++) {
      g.beginPath();
      g.moveTo((k / 6) * w, 0);
      g.lineTo((k / 6) * w, h);
      g.stroke();
    }
    // logo na frente (frente da esfera em u = 0,25)
    g.fillStyle = logo;
    g.beginPath();
    g.arc(w * 0.25, h * 0.62, 13, 0, Math.PI * 2);
    g.fill();
  });
}

function woodTexture() {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#b07a43';
    g.fillRect(0, 0, w, h);
    for (let k = 0; k < 40; k++) {
      g.strokeStyle = `rgba(80,45,15,${0.1 + Math.random() * 0.2})`;
      g.lineWidth = 1 + Math.random() * 2;
      g.beginPath();
      const y = Math.random() * h;
      g.moveTo(0, y);
      g.bezierCurveTo(w * 0.3, y + 6, w * 0.6, y - 6, w, y + 2);
      g.stroke();
    }
  });
}

function spoolTexture() {
  return canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = '#e7e5e4';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(60,50,40,0.35)';
    for (let y = 0; y < h; y += 4) {
      g.beginPath();
      g.moveTo(0, y + 2);
      g.lineTo(w, y);
      g.stroke();
    }
    g.fillStyle = 'rgba(180,30,30,0.8)';
    g.fillRect(0, 0, w, 6);
  }, [1, 3]);
}

// ---------- geometria ----------

/** Membro arredondado de comprimento fixo, de y=0 a y=len, afinando de r0 para r1 (torno). */
function limbGeo(len, r0, r1, seg = 14) {
  const pts = [];
  const cap0 = Math.min(r0, len * 0.3);
  const cap1 = Math.min(r1, len * 0.3);
  for (let k = 0; k <= 4; k++) {
    const a = (k / 4) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.sin(a) * r0, cap0 - Math.cos(a) * cap0));
  }
  const n = 6;
  for (let k = 1; k < n; k++) {
    const t = k / n;
    const y = cap0 + (len - cap0 - cap1) * t;
    // leve barriga de músculo no primeiro terço
    const bulge = 1 + 0.08 * Math.sin(Math.PI * Math.min(1, t * 1.5));
    pts.push(new THREE.Vector2((r0 + (r1 - r0) * t) * bulge, y));
  }
  for (let k = 0; k <= 4; k++) {
    const a = (k / 4) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.cos(a) * r1, len - cap1 + Math.sin(a) * cap1));
  }
  return new THREE.LatheGeometry(pts, seg);
}

/** Torno a partir de um perfil [raio, y], achatado em profundidade (z). */
function latheProfile(profile, depth, seg = 28) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  g.scale(1, 1, depth);
  g.computeVertexNormals();
  return g;
}

function mesh(geo, mat, parent, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _m = new THREE.Matrix4();

/** Orienta um osso (malha de y=0 a y=len) de a para b, com o eixo X apontando para `side`. */
function placeBone(obj, a, b, side) {
  const y = _a.subVectors(b, a).normalize();
  const x = _b.copy(side).addScaledVector(y, -side.dot(y));
  if (x.lengthSq() < 1e-6) x.set(1, 0, 0).addScaledVector(y, -y.x);
  x.normalize();
  const z = _c.crossVectors(x, y);
  _m.makeBasis(x, y, z);
  obj.quaternion.setFromRotationMatrix(_m);
  obj.position.copy(a);
}

/** IK de dois ossos: devolve a junta do meio (cotovelo/joelho) dobrando para o lado `pole`. */
function twoBone(S, T, l1, l2, pole, outMid, outEnd) {
  const d = _d.subVectors(T, S);
  let len = d.length();
  const maxLen = l1 + l2 - 0.002;
  if (len > maxLen) {
    d.multiplyScalar(maxLen / len);
    len = maxLen;
  }
  len = Math.max(len, Math.abs(l1 - l2) + 0.02);
  outEnd.copy(S).add(d.setLength(len));
  const dir = d.normalize();
  const p = pole.clone().addScaledVector(dir, -pole.dot(dir));
  if (p.lengthSq() < 1e-8) p.set(0, -1, 0).addScaledVector(dir, -dir.y);
  p.normalize();
  const cosA = clamp((l1 * l1 + len * len - l2 * l2) / (2 * l1 * len), -1, 1);
  const A = Math.acos(cosA);
  outMid.copy(S).addScaledVector(dir, Math.cos(A) * l1).addScaledVector(p, Math.sin(A) * l1);
  return outEnd;
}

// ---------- personagem ----------

export class Player {
  constructor(scene, base, look = {}) {
    this.scene = scene;
    this.base = base.clone();
    this.yaw = 0;
    this.lean = 0;
    this.time = Math.random() * 10;
    this.forward = new THREE.Vector3(0, 0, 1);
    this.right = new THREE.Vector3(-1, 0, 0);
    this.lineExit = new THREE.Vector3();
    this.anim = { tension: 0, tensionRef: 3, kitePos: null, pull: 0, reeling: false, payout: 0 };
    this.pose = { back: 0, fwd: 0, crouch: 0.03, twist: 0, headYaw: 0, headPitch: 0.4, sway: 0, crank: 0 };
    this.shakeT = SHAKE_TIME;

    const skinHex = look.skin ?? 0x8d5a3b;
    const shirtHex = look.shirt ?? 0xf5f5f5;
    const capHex = look.cap ?? 0xdc2626;
    const shortsHex = look.shorts ?? 0x1e3a8a;
    const accent = '#' + new THREE.Color(capHex).getHexString();
    this.mat = {
      skin: new THREE.MeshStandardMaterial({ map: skinTexture(skinHex), roughness: 0.55, metalness: 0 }),
      shirt: new THREE.MeshPhysicalMaterial({
        map: knitTexture(shirtHex, { number: look.number ?? '10', color: accent, outline: 'rgba(0,0,0,0.35)' }),
        roughness: 0.92,
        sheen: 0.6,
        sheenRoughness: 0.8,
        sheenColor: new THREE.Color(0xffffff),
      }),
      sleeve: new THREE.MeshPhysicalMaterial({ map: knitTexture(shirtHex, null), roughness: 0.92, sheen: 0.6, sheenRoughness: 0.8 }),
      shorts: new THREE.MeshStandardMaterial({ map: shortsTexture(shortsHex, '#f8fafc'), roughness: 0.85 }),
      cap: new THREE.MeshStandardMaterial({ map: capTexture(capHex, '#f8fafc'), roughness: 0.75 }),
      brim: new THREE.MeshStandardMaterial({ color: capHex, roughness: 0.7 }),
      hair: new THREE.MeshStandardMaterial({ color: 0x15100c, roughness: 0.9 }),
      eyeW: new THREE.MeshStandardMaterial({ color: 0xf1ede6, roughness: 0.3 }),
      eye: new THREE.MeshStandardMaterial({ color: 0x1b120c, roughness: 0.2 }),
      lip: new THREE.MeshStandardMaterial({ color: new THREE.Color(skinHex).multiplyScalar(0.75), roughness: 0.5 }),
      sole: new THREE.MeshStandardMaterial({ color: look.sole ?? 0xf5f5f5, roughness: 0.8 }),
      strap: new THREE.MeshStandardMaterial({ color: look.strap ?? 0x1d4ed8, roughness: 0.6 }),
      wood: new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.6 }),
      woodDark: new THREE.MeshStandardMaterial({ color: 0x3b2412, roughness: 0.8 }),
      spool: new THREE.MeshStandardMaterial({ map: spoolTexture(), roughness: 0.8 }),
    };

    this.body = new THREE.Group();
    this.body.position.copy(base);
    this.body.rotation.order = 'YXZ';
    scene.add(this.body);
    this._buildTorso();
    this._buildHead();
    this.limbs = this._buildLimbs();
    this.reel = this._buildReel();
    scene.add(this.reel.group);
    this.reelAngle = 0;

    this.reelLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: 0x2b2b2b, transparent: true, opacity: 0.6, depthWrite: false }),
    );
    this.reelLine.frustumCulled = false;
    scene.add(this.reelLine);

    this.feet = {};
    for (const side of ['R', 'L']) {
      const pos = this._footHome(side, new THREE.Vector3());
      this.feet[side] = { pos, yaw: 0, from: pos.clone(), to: pos.clone(), fromYaw: 0, toYaw: 0, t: 1 };
    }
    this.body.updateMatrixWorld(true);
  }

  // ---------- construção ----------

  _buildTorso() {
    const m = this.mat;
    this.hips = new THREE.Group();
    this.hips.position.set(0, HIP_Y, 0);
    this.hips.rotation.order = 'YXZ';
    this.body.add(this.hips);
    // bermuda (cintura/quadril)
    mesh(latheProfile([[0.0, -0.13], [0.13, -0.12], [0.155, -0.06], [0.158, 0.02], [0.148, 0.1], [0.0, 0.1]], 0.7), m.shorts, this.hips);
    this.hipAnchor = {
      R: new THREE.Object3D(),
      L: new THREE.Object3D(),
    };
    this.hipAnchor.R.position.set(-0.092, -0.05, 0);
    this.hipAnchor.L.position.set(0.092, -0.05, 0);
    this.hips.add(this.hipAnchor.R, this.hipAnchor.L);

    this.spine = new THREE.Group();
    this.spine.position.set(0, 0.08, 0);
    this.spine.rotation.order = 'YXZ';
    this.hips.add(this.spine);
    // camiseta: cintura → peito → ombros
    this.torso = mesh(
      latheProfile(
        [[0.0, 0.0], [0.15, 0.0], [0.152, 0.08], [0.158, 0.2], [0.172, 0.32], [0.178, 0.4], [0.16, 0.46], [0.11, 0.5], [0.055, 0.52], [0.0, 0.52]],
        0.62,
      ),
      m.shirt,
      this.spine,
    );

    this.chest = new THREE.Group();
    this.chest.position.set(0, 0.44, 0);
    this.spine.add(this.chest);
    this.shoulderAnchor = { R: new THREE.Object3D(), L: new THREE.Object3D() };
    this.shoulderAnchor.R.position.set(-0.175, -0.015, 0);
    this.shoulderAnchor.L.position.set(0.175, -0.015, 0);
    this.chest.add(this.shoulderAnchor.R, this.shoulderAnchor.L);
    // ombros arredondados por cima das mangas
    for (const s of [-1, 1]) mesh(new THREE.SphereGeometry(0.062, 14, 10), m.sleeve, this.chest, s * 0.165, -0.02, 0);
  }

  _buildHead() {
    const m = this.mat;
    this.neck = new THREE.Group();
    this.neck.position.set(0, 0.07, 0);
    this.neck.rotation.order = 'YXZ';
    this.chest.add(this.neck);
    mesh(limbGeo(0.1, 0.048, 0.044), m.skin, this.neck, 0, -0.03, 0);

    this.head = new THREE.Group();
    this.head.position.set(0, 0.07, 0);
    this.head.rotation.order = 'YXZ';
    this.neck.add(this.head);
    const H = this.head;
    const skull = mesh(new THREE.SphereGeometry(0.1, 28, 20), m.skin, H, 0, 0.08, 0);
    skull.scale.set(0.9, 1.08, 1.0);
    const jaw = mesh(new THREE.SphereGeometry(0.075, 20, 14), m.skin, H, 0, 0.025, 0.03);
    jaw.scale.set(1.0, 0.85, 1.0);
    const nose = mesh(new THREE.SphereGeometry(0.016, 10, 8), m.skin, H, 0, 0.068, 0.1);
    nose.scale.set(1, 1.3, 1.1);
    for (const s of [-1, 1]) {
      const ear = mesh(new THREE.SphereGeometry(0.022, 10, 8), m.skin, H, s * 0.09, 0.075, -0.005);
      ear.scale.set(0.45, 1.1, 0.8);
      const eyeW = mesh(new THREE.SphereGeometry(0.014, 10, 8), m.eyeW, H, s * 0.034, 0.09, 0.085);
      eyeW.scale.set(1.2, 0.8, 0.5);
      mesh(new THREE.SphereGeometry(0.007, 8, 6), m.eye, H, s * 0.034, 0.09, 0.091);
      const brow = mesh(new THREE.BoxGeometry(0.03, 0.006, 0.008), m.hair, H, s * 0.036, 0.108, 0.088);
      brow.rotation.z = s * -0.12;
    }
    const lip = mesh(new THREE.BoxGeometry(0.035, 0.006, 0.01), m.lip, H, 0, 0.035, 0.098);
    lip.scale.set(1, 1, 1);
    // cabelo curto aparecendo embaixo do boné
    const hair = mesh(new THREE.SphereGeometry(0.104, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), m.hair, H, 0, 0.085, -0.008);
    hair.scale.set(0.93, 1.06, 1.02);
    // boné: copa + aba na frente + botão
    const crown = mesh(new THREE.SphereGeometry(0.108, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), m.cap, H, 0, 0.115, -0.005);
    crown.scale.set(0.97, 0.78, 1.04);
    const brimGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.008, 28, 1, false, -Math.PI / 2, Math.PI);
    brimGeo.scale(0.95, 1, 0.85);
    const brim = mesh(brimGeo, m.brim, H, 0, 0.118, 0.06);
    brim.rotation.x = 0.12;
    mesh(new THREE.SphereGeometry(0.011, 8, 6), m.brim, H, 0, 0.198, -0.005);
  }

  _buildLimbs() {
    const m = this.mat;
    const make = (len, r0, r1, mat) => {
      const g = new THREE.Group();
      mesh(limbGeo(len, r0, r1), mat, g);
      this.scene.add(g);
      return g;
    };
    const arm = () => {
      const upper = make(UPPER, 0.043, 0.036, m.skin);
      mesh(limbGeo(0.16, 0.06, 0.054), m.sleeve, upper, 0, -0.02, 0);
      const fore = make(FORE, 0.036, 0.027, m.skin);
      const hand = new THREE.Group();
      // palma, dedos fechados em volta da linha e polegar
      const palm = mesh(new THREE.SphereGeometry(0.04, 14, 10), m.skin, hand, 0, 0.045, 0.004);
      palm.scale.set(0.95, 1.05, 0.55);
      const fingers = mesh(new THREE.CapsuleGeometry(0.017, 0.045, 4, 10), m.skin, hand, 0, 0.082, 0.02);
      fingers.rotation.z = Math.PI / 2;
      fingers.scale.set(1, 1, 1.15);
      for (let k = 0; k < 4; k++) {
        const knuckle = mesh(new THREE.SphereGeometry(0.0115, 8, 6), m.skin, hand, -0.027 + k * 0.018, 0.09, 0.032);
        knuckle.scale.set(1, 0.9, 1);
      }
      const thumb = mesh(new THREE.CapsuleGeometry(0.012, 0.03, 4, 8), m.skin, hand, 0.035, 0.055, 0.03);
      thumb.rotation.set(0.6, 0, -0.7);
      this.scene.add(hand);
      return { upper, fore, hand };
    };
    const leg = () => {
      const thigh = make(THIGH, 0.068, 0.05, m.skin);
      mesh(limbGeo(0.3, 0.088, 0.079), m.shorts, thigh, 0, -0.04, 0);
      const shin = make(SHIN, 0.05, 0.034, m.skin);
      const foot = new THREE.Group();
      const top = mesh(new THREE.CapsuleGeometry(0.036, 0.15, 4, 12), m.skin, foot, 0, 0.0, 0.05);
      top.rotation.x = Math.PI / 2;
      top.scale.set(1.1, 1, 0.6);
      const sole = mesh(new THREE.BoxGeometry(0.095, 0.016, 0.265), m.sole, foot, 0, -0.03, 0.05);
      for (const s of [-1, 1]) {
        const strap = mesh(new THREE.BoxGeometry(0.008, 0.008, 0.085), m.strap, foot, s * 0.026, -0.006, 0.09);
        strap.rotation.y = s * 0.45;
      }
      this.scene.add(foot);
      return { thigh, shin, foot };
    };
    return { armR: arm(), armL: arm(), legR: leg(), legL: leg() };
  }

  _buildReel() {
    // Carretilha de madeira: eixo local X, discos com furos para o giro aparecer, manivela num disco.
    const m = this.mat;
    const group = new THREE.Group();
    const spin = new THREE.Group();
    group.add(spin);
    const width = 0.075;
    const coreGeo = new THREE.CylinderGeometry(1, 1, width, 28, 1, true);
    coreGeo.rotateZ(Math.PI / 2);
    const core = mesh(coreGeo, m.spool, spin);
    const discGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.009, 32);
    discGeo.rotateZ(Math.PI / 2);
    for (const sx of [-1, 1]) {
      mesh(discGeo, m.wood, spin, (sx * (width + 0.009)) / 2, 0, 0);
      for (let k = 0; k < 4; k++) {
        const hole = new THREE.Mesh(new THREE.CircleGeometry(0.014, 12), m.woodDark);
        const a = (k / 4) * Math.PI * 2;
        hole.position.set(sx * (width / 2 + 0.0095), Math.cos(a) * 0.06, Math.sin(a) * 0.06);
        hole.rotation.y = (sx * Math.PI) / 2;
        spin.add(hole);
      }
    }
    const knob = mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.04, 10), m.woodDark, spin, width / 2 + 0.028, 0.07, 0);
    knob.rotation.z = Math.PI / 2;
    const axle = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.2, 10), m.wood, group);
    axle.rotation.z = Math.PI / 2;
    const grip = mesh(new THREE.CylinderGeometry(0.018, 0.021, 0.11, 12), m.wood, group, 0.1, -0.05, 0);
    grip.rotation.z = 0.5;
    return { group, spin, core, width, knob };
  }

  // ---------- interface usada pelo Flyer ----------

  /** Vira o corpo devagar para o lado da pipa. */
  face(targetYaw, dt) {
    let d = targetYaw - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * Math.min(1, dt * 1.8);
    this.body.rotation.y = this.yaw;
    this.forward.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    this.right.crossVectors(this.forward, UP).normalize();
    this.body.updateMatrixWorld(true);
  }

  /** Inclinação para frente (m no ombro) da desbicada: dá folga na linha. */
  setLean(amount) {
    this.lean = amount;
  }

  /** Estado do empinador para a animação (tração, pipa, puxada, carretel). */
  setAnim(a) {
    Object.assign(this.anim, a);
  }

  /** Reação de quem perdeu o relo: balança a cabeça em "não" olhando para baixo. */
  shakeHead() {
    this.shakeT = 0;
  }

  shoulder(side, out) {
    return this.shoulderAnchor[side].getWorldPosition(out);
  }

  // ---------- pose ----------

  _footHome(side, out) {
    const s = side === 'R' ? 1 : -1;
    // pé esquerdo um pouco à frente: postura de quem segura linha com a direita
    const fwd = side === 'L' ? 0.09 : -0.05;
    return out
      .copy(this.base)
      .addScaledVector(this.right, 0.115 * s)
      .addScaledVector(this.forward, fwd)
      .setY(this.base.y + ANKLE_Y);
  }

  _updateFeet(dt) {
    const sides = ['R', 'L'];
    const stepping = sides.some((s) => this.feet[s].t < 1);
    for (const side of sides) {
      const f = this.feet[side];
      if (f.t < 1) {
        f.t = Math.min(1, f.t + dt / STEP_TIME);
        const e = f.t * f.t * (3 - 2 * f.t);
        f.pos.lerpVectors(f.from, f.to, e);
        f.pos.y += Math.sin(Math.PI * f.t) * 0.07;
        f.yaw = f.fromYaw + Math.atan2(Math.sin(f.toYaw - f.fromYaw), Math.cos(f.toYaw - f.fromYaw)) * e;
        continue;
      }
      if (stepping) continue;
      const home = this._footHome(side, _a);
      const dyaw = Math.atan2(Math.sin(this.yaw - f.yaw), Math.cos(this.yaw - f.yaw));
      if (home.distanceTo(f.pos) > 0.14 || Math.abs(dyaw) > 0.5) {
        f.from.copy(f.pos);
        f.to.copy(home);
        f.fromYaw = f.yaw;
        f.toYaw = this.yaw;
        f.t = 0;
        break;
      }
    }
  }

  _animate(handR, dt) {
    const a = this.anim;
    const p = this.pose;
    this.time += dt;
    const t = this.time;

    // corpo inteiro contra a tração da linha, mais forte no tranco da puxada
    const load = clamp(a.tension / (a.tensionRef * 4), 0, 1);
    p.back = damp(p.back, 0.08 * load + 0.2 * a.pull, a.pull > 0.05 ? 30 : 8, dt);
    p.fwd = damp(p.fwd, Math.atan2(this.lean, 1.3), 20, dt);
    p.crouch = damp(p.crouch, 0.025 + 0.06 * a.pull + 0.03 * load + 0.03 * p.fwd, 18, dt);
    p.sway = Math.sin(t * 0.7) * 0.012 + Math.sin(t * 1.9) * 0.004;

    // tronco gira em direção à mão da linha
    const local = this.body.worldToLocal(_b.copy(handR));
    p.twist = damp(p.twist, clamp(-local.x * 0.9, -0.35, 0.35), 6, dt);

    // cabeça acompanha a pipa
    if (a.kitePos) {
      const k = this.body.worldToLocal(_c.copy(a.kitePos));
      const yawT = clamp(Math.atan2(k.x, k.z), -1.2, 1.2);
      const pitchT = clamp(Math.atan2(k.y - 1.6, Math.hypot(k.x, k.z)), -0.5, 1.0);
      p.headYaw = damp(p.headYaw, yawT, 5, dt);
      p.headPitch = damp(p.headPitch, pitchT, 5, dt);
    }

    this.hips.position.set(p.sway, HIP_Y - p.crouch, -0.05 * p.back + 0.04 * p.fwd);
    this.hips.rotation.set(-0.35 * p.back + 0.3 * p.fwd, p.twist * 0.35, p.sway * 1.5);
    this.spine.rotation.set(-0.65 * p.back + 0.7 * p.fwd, p.twist * 0.65, -p.sway);
    const breath = 1 + 0.012 * Math.sin(t * 1.7);
    this.torso.scale.set(1 + (breath - 1) * 0.6, 1, breath);
    let shakeYaw = 0;
    let shakeDrop = 0;
    if (this.shakeT < SHAKE_TIME) {
      this.shakeT += dt;
      const u = Math.min(1, this.shakeT / SHAKE_TIME);
      // envelope sobe rápido e some no fim, para entrar e sair da pose de olhar a pipa sem tranco
      const env = Math.max(0, Math.sin(Math.PI * Math.min(1, u * 1.15))) ** 0.6 * (1 - u * 0.4);
      shakeYaw = Math.sin(this.shakeT * Math.PI * 2 * 2.6) * 0.42 * env;
      shakeDrop = 0.55 * Math.max(0, Math.sin(Math.PI * u)) ** 0.5;
    }
    const headLocalPitch = p.headPitch - shakeDrop - (-0.65 * p.back + 0.7 * p.fwd) - (-0.35 * p.back + 0.3 * p.fwd);
    const headLocalYaw = p.headYaw - p.twist;
    this.neck.rotation.set(-headLocalPitch * 0.3, headLocalYaw * 0.3 + shakeYaw * 0.25, 0);
    this.head.rotation.set(-headLocalPitch * 0.7, headLocalYaw * 0.7 + shakeYaw * 0.75, 0);
    this.body.updateMatrixWorld(true);
  }

  _solveArm(side, target, pole) {
    const arm = side === 'R' ? this.limbs.armR : this.limbs.armL;
    const S = this.shoulder(side, new THREE.Vector3());
    // o punho fica antes do ponto de pegada, na direção do antebraço
    const toT = _a.subVectors(target, S);
    const wristTarget = new THREE.Vector3().copy(target).addScaledVector(toT.normalize(), -GRIP);
    const E = new THREE.Vector3();
    const W = new THREE.Vector3();
    twoBone(S, wristTarget, UPPER, FORE, pole, E, W);
    const sideVec = this.right.clone().multiplyScalar(side === 'R' ? 1 : -1);
    placeBone(arm.upper, S, E, sideVec);
    placeBone(arm.fore, E, W, sideVec);
    const tip = new THREE.Vector3().subVectors(W, E).setLength(GRIP).add(W);
    placeBone(arm.hand, W, tip, sideVec);
    return W;
  }

  _solveLeg(side) {
    const leg = side === 'R' ? this.limbs.legR : this.limbs.legL;
    const H = this.hipAnchor[side].getWorldPosition(new THREE.Vector3());
    const f = this.feet[side];
    const pole = new THREE.Vector3(Math.sin(f.yaw), 0, Math.cos(f.yaw)).addScaledVector(UP, 0.1);
    const K = new THREE.Vector3();
    const A = new THREE.Vector3();
    twoBone(H, f.pos, THIGH, SHIN, pole, K, A);
    const sideVec = this.right.clone().multiplyScalar(side === 'R' ? 1 : -1);
    placeBone(leg.thigh, H, K, sideVec);
    placeBone(leg.shin, K, A, sideVec);
    leg.foot.position.copy(A);
    leg.foot.rotation.set(0, f.yaw, 0);
  }

  /**
   * handR: mão que segura a linha (posição resolvida pela física).
   * handL: mão do carretel. spoolFrac: fração da linha ainda enrolada (0..1).
   */
  update(handR, handL, payoutSpeed, spoolFrac, dt) {
    this._animate(handR, dt);
    this._updateFeet(dt);
    this._solveLeg('R');
    this._solveLeg('L');

    const poleR = new THREE.Vector3().copy(UP).multiplyScalar(-1).addScaledVector(this.right, 0.7).addScaledVector(this.forward, -0.35);
    this._solveArm('R', handR, poleR);

    const r = 0.03 + 0.055 * Math.sqrt(spoolFrac);
    const reel = this.reel;
    reel.core.scale.set(1, r, r);
    reel.core.material.map.repeat.set(1, 3 + 60 * r);
    reel.group.position.copy(handL).addScaledVector(this.forward, 0.05);
    reel.group.rotation.set(0, this.yaw, 0);
    this.reelAngle += (payoutSpeed / r) * dt;
    reel.spin.rotation.x = this.reelAngle;

    // recolhendo, a mão esquerda vai para a manivela e gira junto com o carretel
    this.pose.crank = damp(this.pose.crank, payoutSpeed < -0.3 ? 1 : 0, 10, dt);
    const knobW = reel.knob.getWorldPosition(new THREE.Vector3());
    const leftTarget = new THREE.Vector3().copy(handL).lerp(knobW, this.pose.crank);
    const poleL = new THREE.Vector3().copy(UP).multiplyScalar(-1).addScaledVector(this.right, -0.7).addScaledVector(this.forward, -0.2);
    this._solveArm('L', leftTarget, poleL);

    this.lineExit.copy(reel.group.position).addScaledVector(UP, r);
    const pos = this.reelLine.geometry.attributes.position;
    pos.setXYZ(0, this.lineExit.x, this.lineExit.y, this.lineExit.z);
    pos.setXYZ(1, handR.x, handR.y, handR.z);
    pos.needsUpdate = true;
  }
}
