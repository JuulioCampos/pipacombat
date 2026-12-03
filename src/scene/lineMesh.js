import * as THREE from 'three';

/**
 * Linha renderizada a partir dos nós da simulação, suavizada por Catmull-Rom.
 *
 * Uma linha de 0,5 mm a poucos metros ocupa bem menos de 1 pixel. GL_LINES sempre desenha 1 px
 * cheio, o que deixa a linha grossa demais; então a opacidade de cada trecho segue a cobertura
 * real em pixels (diâmetro projetado), com um mínimo para ela não sumir de vez.
 * Linha cortada vira dois trechos (mão e pipa).
 */
const MIN_ALPHA = 0.1;
const MAX_ALPHA = 0.75;
const COVERAGE_GAIN = 3.5;

export class LineMesh {
  constructor(scene, nodes, color = 0x1f1f1f) {
    this.nodes = nodes;
    this.samples = 240;
    this.diameter = 0.0005;
    const n = (this.samples + 4) * 2;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 4), 4));
    this.geo = g;
    this.material = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
    this.color = new THREE.Color(color);
    this.line = new THREE.LineSegments(g, this.material);
    this.line.frustumCulled = false;
    scene.add(this.line);
    this.curve = new THREE.CatmullRomCurve3([], false, 'centripetal');
    this._p = new THREE.Vector3();
    this._q = new THREE.Vector3();
  }

  setColor(color, diameter) {
    this.color.setHex(color);
    if (diameter) this.diameter = diameter;
  }

  dispose(scene) {
    scene.remove(this.line);
    this.geo.dispose();
    this.material.dispose();
  }

  /** pxPerMeterAt1m: pixels que 1 m ocupa a 1 m da câmera (altura da tela / (2·tan(fov/2))). */
  _alpha(p, camPos, pxPerMeterAt1m) {
    const d = Math.max(0.3, p.distanceTo(camPos));
    const coverage = (this.diameter * pxPerMeterAt1m) / d;
    return Math.min(MAX_ALPHA, MIN_ALPHA + coverage * COVERAGE_GAIN);
  }

  update(cutSeg = -1, camera = null, viewportHeight = 720) {
    const N = this.nodes.length - 1;
    for (const p of this.nodes) if (!Number.isFinite(p.x + p.y + p.z)) return;
    const parts = cutSeg < 0 ? [[0, N]] : [[0, cutSeg], [cutSeg + 1, N]];
    const pos = this.geo.attributes.position.array;
    const col = this.geo.attributes.color.array;
    const camPos = camera ? camera.position : null;
    const ppm = camera ? viewportHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) : 0;
    const { r, g, b } = this.color;
    let o = 0;
    let oc = 0;
    const emit = (p) => {
      pos[o++] = p.x;
      pos[o++] = p.y;
      pos[o++] = p.z;
      col[oc++] = r;
      col[oc++] = g;
      col[oc++] = b;
      col[oc++] = camPos ? this._alpha(p, camPos, ppm) : MAX_ALPHA;
    };
    for (const [a, bnd] of parts) {
      if (bnd - a < 1) continue;
      this.curve.points = this.nodes.slice(a, bnd + 1);
      const n = Math.max(2, Math.round((this.samples * (bnd - a)) / N));
      this.curve.getPoint(0, this._p);
      for (let i = 1; i < n; i++) {
        this.curve.getPoint(i / (n - 1), this._q);
        emit(this._p);
        emit(this._q);
        this._p.copy(this._q);
      }
    }
    this.geo.setDrawRange(0, o / 3);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}
