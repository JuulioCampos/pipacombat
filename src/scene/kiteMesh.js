import * as THREE from 'three';

// Frame local da pipa: X = lateral, Y = bico, Z = lado voltado para o empinador (-normal da vela).
const STICK = new THREE.MeshLambertMaterial({ color: 0xc9a26b });

function paperTexture(colors, style) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = colors[0];
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = colors[1];
  if (style === 'pipa') {
    g.beginPath();
    g.moveTo(128, 0);
    g.lineTo(256, 128);
    g.lineTo(128, 256);
    g.lineTo(0, 128);
    g.closePath();
    g.fill();
    g.fillStyle = colors[2];
    g.beginPath();
    g.arc(128, 128, 38, 0, Math.PI * 2);
    g.fill();
  } else {
    g.fillRect(0, 0, 128, 256);
    g.fillStyle = colors[2];
    g.fillRect(0, 150, 256, 26);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function stick(a, b, r = 0.006) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r, r, dir.length(), 5);
  const m = new THREE.Mesh(g, STICK);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  m.castShadow = true;
  return m;
}

/** Superfície por triangulação em leque a partir do centro, com UV planar. */
function sailGeometry(outline, center, bulge) {
  const pos = [];
  const uv = [];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of outline) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  const push = (p) => {
    pos.push(p.x, p.y, p.z);
    uv.push((p.x - minX) / (maxX - minX), (p.y - minY) / (maxY - minY));
  };
  const c = center.clone();
  c.z -= bulge;
  for (let k = 0; k < outline.length; k++) {
    push(c);
    push(outline[k]);
    push(outline[(k + 1) % outline.length]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

export const KITE_COLORS = [
  ['#e11d48', '#facc15', '#1d4ed8'],
  ['#16a34a', '#f8fafc', '#0f172a'],
  ['#7c3aed', '#fde68a', '#111827'],
  ['#0ea5e9', '#f97316', '#f8fafc'],
  ['#111827', '#ef4444', '#fbbf24'],
  ['#f472b6', '#1e3a8a', '#f8fafc'],
];

export function buildKiteModel(type, colors) {
  const root = new THREE.Group();
  const flutter = new THREE.Group();
  root.add(flutter);
  const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);
  let bridlePoints;
  let paper;

  if (type.id === 'pipa' || type.id === 'pipao') {
    // Sextavada: vareta vertical + duas em X; pé da pipa em y = -armLen.
    const s = 0.78 * Math.sqrt(type.area / 0.3);
    const yOff = -type.tail.armLen + 0.5 * s;
    const P = [V(0, 0.5), V(0.35, 0.22), V(0.35, -0.22), V(0, -0.5), V(-0.35, -0.22), V(-0.35, 0.22)].map((p) =>
      V(p.x * s, p.y * s + yOff),
    );
    paper = new THREE.MeshLambertMaterial({
      map: paperTexture(colors || KITE_COLORS[0], 'pipa'),
      side: THREE.DoubleSide,
      emissive: 0xffffff,
      emissiveIntensity: 0.25,
    });
    const sail = new THREE.Mesh(sailGeometry(P, V(0, yOff), 0.03), paper);
    sail.castShadow = true;
    flutter.add(sail);
    flutter.add(stick(P[0], P[3]), stick(P[1], P[4]), stick(P[5], P[2]));
    const edge = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(P),
      new THREE.LineBasicMaterial({ color: 0x3b2a1a }),
    );
    flutter.add(edge);
    bridlePoints = [P[0].clone(), V(0, yOff), P[3].clone().lerp(V(0, yOff), 0.3)];
  } else {
    // Arraia: losango, vareta de cima envergada em arco (diedro para trás).
    const s = 0.93;
    const top = V(0, 0.3 * s);
    const bottom = V(0, -type.tail.armLen);
    const span = 0.32 * s;
    const arcY = 0.08 * s;
    const arc = [];
    const n = 10;
    for (let k = 0; k <= n; k++) {
      const t = (k / n) * 2 - 1;
      arc.push(V(t * span, arcY + (1 - t * t) * 0.05, -0.075 * t * t));
    }
    const right = arc[n];
    const left = arc[0];
    const outline = [];
    for (const [a, b] of [[top, right], [right, bottom], [bottom, left], [left, top]]) {
      for (let k = 0; k < 4; k++) outline.push(a.clone().lerp(b, k / 4));
    }
    paper = new THREE.MeshLambertMaterial({
      map: paperTexture(colors || KITE_COLORS[1], 'arraia'),
      side: THREE.DoubleSide,
      emissive: 0xffffff,
      emissiveIntensity: 0.25,
    });
    const sail = new THREE.Mesh(sailGeometry(outline, V(0, 0.02), 0.025), paper);
    sail.castShadow = true;
    flutter.add(sail);
    flutter.add(stick(top, bottom));
    for (let k = 0; k < n; k++) flutter.add(stick(arc[k], arc[k + 1], 0.005));
    flutter.add(
      new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(outline),
        new THREE.LineBasicMaterial({ color: 0x1f2937 }),
      ),
    );
    // "Bigodes" de papel nas pontas do arco.
    const tasselMat = new THREE.MeshLambertMaterial({ color: 0xf8fafc, side: THREE.DoubleSide });
    for (const tip of [arc[0], arc[n]]) {
      const g = new THREE.PlaneGeometry(0.03, 0.16);
      g.translate(0, -0.08, 0);
      const m = new THREE.Mesh(g, tasselMat);
      m.position.copy(tip);
      flutter.add(m);
    }
    bridlePoints = [V(0, arcY + 0.05), V(0, -0.12)];
  }

  // Papel de seda é translúcido: contra o sol ele 'acende'. Emissivo com a própria textura imita isso.
  paper.emissiveMap = paper.map;
  return { root, flutter, bridlePoints, paper };
}

/** Cabresto: linhas do nó (fim da linha) até os pontos de amarração na vela. */
export class Bridle {
  constructor(scene) {
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(3 * 2 * 4), 3));
    this.line = new THREE.LineSegments(this.geo, new THREE.LineBasicMaterial({ color: 0xf5f5f4 }));
    this.line.frustumCulled = false;
    scene.add(this.line);
    this._v = new THREE.Vector3();
  }

  update(knot, model) {
    const arr = this.geo.attributes.position.array;
    let o = 0;
    for (const p of model.bridlePoints) {
      this._v.copy(p);
      model.flutter.localToWorld(this._v);
      arr[o++] = knot.x; arr[o++] = knot.y; arr[o++] = knot.z;
      arr[o++] = this._v.x; arr[o++] = this._v.y; arr[o++] = this._v.z;
    }
    this.geo.setDrawRange(0, model.bridlePoints.length * 2);
    this.geo.attributes.position.needsUpdate = true;
  }
}

/**
 * Rabiola desenhada como fita voltada para a câmera, suavizada por Catmull-Rom.
 * Na pipa tradicional, laços de sacola a cada nó.
 */
export class TailMesh {
  constructor(scene, type) {
    const tail = type.tail;
    this.type = type;
    this.samples = tail.nodes * 4 + 1;
    const n = this.samples;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 2 * 3), 3));
    const idx = [];
    for (let i = 0; i < n - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    g.setIndex(idx);
    this.geo = g;
    const color = type.id === 'arraia' ? 0xf8fafc : 0xf97316;
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, fog: true }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    this.bows = null;
    if (tail.bows) {
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(tail.nodes * 6 * 3), 3));
      this.bows = new THREE.Mesh(
        bg,
        new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide, fog: true }),
      );
      this.bows.frustumCulled = false;
      scene.add(this.bows);
    }
    this.curve = new THREE.CatmullRomCurve3([], false, 'centripetal');
    this._p = new THREE.Vector3();
    this._t = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._c = new THREE.Vector3();
  }

  dispose(scene) {
    scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    if (this.bows) {
      scene.remove(this.bows);
      this.bows.geometry.dispose();
    }
  }

  update(points, count, camPos) {
    for (let i = 0; i <= count; i++) {
      const p = points[i];
      if (!p || !Number.isFinite(p.x + p.y + p.z)) return;
    }
    this.curve.points = points.slice(0, count + 1);
    const n = this.samples;
    const arr = this.geo.attributes.position.array;
    const w = this.type.tail.ribbonWidth;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      this.curve.getPoint(u, this._p);
      this.curve.getTangent(u, this._t);
      this._c.subVectors(camPos, this._p);
      this._s.crossVectors(this._t, this._c).normalize().multiplyScalar(w * 0.5);
      const o = i * 6;
      arr[o] = this._p.x + this._s.x; arr[o + 1] = this._p.y + this._s.y; arr[o + 2] = this._p.z + this._s.z;
      arr[o + 3] = this._p.x - this._s.x; arr[o + 4] = this._p.y - this._s.y; arr[o + 5] = this._p.z - this._s.z;
    }
    this.geo.attributes.position.needsUpdate = true;

    if (this.bows) {
      const b = this.bows.geometry.attributes.position.array;
      const bw = 0.09;
      let o = 0;
      for (let k = 1; k <= count; k++) {
        const p = points[k];
        this._t.subVectors(points[k], points[k - 1]).normalize();
        this._c.subVectors(camPos, p);
        this._s.crossVectors(this._t, this._c).normalize();
        for (const sgn of [1, -1]) {
          const ex = p.x + this._s.x * bw * sgn;
          const ey = p.y + this._s.y * bw * sgn;
          const ez = p.z + this._s.z * bw * sgn;
          b[o++] = p.x; b[o++] = p.y; b[o++] = p.z;
          b[o++] = ex + this._t.x * 0.035; b[o++] = ey + this._t.y * 0.035; b[o++] = ez + this._t.z * 0.035;
          b[o++] = ex - this._t.x * 0.035; b[o++] = ey - this._t.y * 0.035; b[o++] = ez - this._t.z * 0.035;
        }
      }
      this.bows.geometry.attributes.position.needsUpdate = true;
    }
  }
}
