import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

import { CELL, RANGE, PLAYER_ROOF, SPOTS, cityLayout, makeGroundAt } from '../game/layout.js';

export { PLAYER_ROOF };
export const CELL_SIZE = CELL;

export class World {
  /** reserved: lajes fixas { i, j, h } (onde ficam os empinadores). */
  constructor(scene, reserved = SPOTS) {
    this.scene = scene;
    this.layout = cityLayout(reserved);
    this.heights = this.layout.heights;
    this.groundAt = makeGroundAt(this.heights);
    this.sunDir = new THREE.Vector3();
    this._buildSky();
    this._buildLights();
    this._buildGround();
    this._buildCity();
  }

  _buildSky() {
    const sky = new Sky();
    sky.scale.setScalar(4000);
    const u = sky.material.uniforms;
    u.turbidity.value = 3;
    u.rayleigh.value = 1.2;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.85;
    const elevation = 38;
    const azimuth = 200;
    this.sunDir.setFromSphericalCoords(
      1,
      THREE.MathUtils.degToRad(90 - elevation),
      THREE.MathUtils.degToRad(azimuth),
    );
    u.sunPosition.value.copy(this.sunDir);
    this.scene.add(sky);
    this.scene.fog = new THREE.Fog(0xb8cde0, 120, 900);
  }

  _buildLights() {
    const hemi = new THREE.HemisphereLight(0xcfe6ff, 0x8a7560, 1.1);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
    sun.position.copy(this.sunDir).multiplyScalar(80);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const s = sun.shadow.camera;
    s.left = -40;
    s.right = 40;
    s.top = 40;
    s.bottom = -40;
    s.near = 1;
    s.far = 200;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sun = sun;
  }

  /** A sombra acompanha o jogador para manter resolução onde a câmera está. */
  followShadow(pos) {
    this.sun.target.position.copy(pos);
    this.sun.position.copy(pos).addScaledVector(this.sunDir, 80);
  }

  _buildGround() {
    const g = new THREE.PlaneGeometry(4000, 4000);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.MeshLambertMaterial({ color: 0x6f6658 });
    const ground = new THREE.Mesh(g, m);
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  _buildCity() {
    const { lots, rand } = this.layout;


    const wallPalette = [0xb5643c, 0xa9583a, 0xc57b4f, 0xd8cdbb, 0xe6d9a8, 0x9fb6a8, 0xd9a5a0, 0xbfbab0, 0x8fa9c4, 0xc9b38d];
    const box = new THREE.BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);
    const wallMat = new THREE.MeshLambertMaterial({ map: this._brickTexture() });
    const walls = new THREE.InstancedMesh(box, wallMat, lots.length);
    walls.castShadow = true;
    walls.receiveShadow = true;
    const slabMat = new THREE.MeshLambertMaterial({ color: 0x9a968f });
    const slabs = new THREE.InstancedMesh(box, slabMat, lots.length);
    slabs.receiveShadow = true;
    slabs.castShadow = true;

    const tankGeo = new THREE.CylinderGeometry(0.62, 0.55, 0.9, 14);
    tankGeo.translate(0, 0.45, 0);
    const tankMat = new THREE.MeshLambertMaterial({ color: 0x2f6fb0 });
    const tankCount = lots.filter((_, k) => k % 3 === 0).length;
    const tanks = new THREE.InstancedMesh(tankGeo, tankMat, tankCount);
    tanks.castShadow = true;

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const c = new THREE.Color();
    let ti = 0;
    lots.forEach((L, k) => {
      const x = L.i * CELL;
      const z = L.j * CELL;
      m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(L.w, L.h - 0.18, L.d));
      walls.setMatrixAt(k, m);
      c.setHex(wallPalette[Math.floor(rand() * wallPalette.length)]);
      c.offsetHSL(0, 0, (rand() - 0.5) * 0.08);
      walls.setColorAt(k, c);
      m.compose(new THREE.Vector3(x, L.h - 0.18, z), q, new THREE.Vector3(L.w + 0.25, 0.18, L.d + 0.25));
      slabs.setMatrixAt(k, m);
      if (k % 3 === 0) {
        const tx = x + (rand() - 0.5) * (L.w - 1.6);
        const tz = z + (rand() - 0.5) * (L.d - 1.6);
        m.compose(new THREE.Vector3(tx, L.h, tz), q, new THREE.Vector3(1, 1, 1));
        if (L.i === 0 && L.j === 0) m.compose(new THREE.Vector3(x - 2.6, L.h, z - 2.4), q, new THREE.Vector3(1, 1, 1));
        tanks.setMatrixAt(ti++, m);
      }
    });
    this.scene.add(walls, slabs, tanks);
    this._buildPoles(rand);
  }

  _buildPoles(rand) {
    const poleGeo = new THREE.CylinderGeometry(0.09, 0.12, 9, 6);
    poleGeo.translate(0, 4.5, 0);
    const mat = new THREE.MeshLambertMaterial({ color: 0x8c8a85 });
    const count = 60;
    const poles = new THREE.InstancedMesh(poleGeo, mat, count);
    const m = new THREE.Matrix4();
    const pts = [];
    for (let k = 0; k < count; k++) {
      const i = Math.floor((rand() - 0.5) * RANGE * 1.6);
      const j = Math.floor((rand() - 0.5) * RANGE * 1.6);
      const p = new THREE.Vector3(i * CELL + CELL / 2, 0, j * CELL + CELL / 2);
      pts.push(p);
      m.makeTranslation(p.x, 0, p.z);
      poles.setMatrixAt(k, m);
    }
    this.scene.add(poles);
    const wirePts = [];
    for (let k = 0; k < pts.length; k++) {
      let best = null;
      let bd = 1e9;
      for (let l = 0; l < pts.length; l++) {
        if (l === k) continue;
        const d = pts[k].distanceTo(pts[l]);
        if (d < bd) {
          bd = d;
          best = pts[l];
        }
      }
      if (!best || bd > 60) continue;
      const a = pts[k].clone().setY(8.6);
      const b = best.clone().setY(8.6);
      const steps = 10;
      for (let s = 0; s < steps; s++) {
        for (const tt of [s / steps, (s + 1) / steps]) {
          const p = a.clone().lerp(b, tt);
          p.y -= Math.sin(tt * Math.PI) * bd * 0.03;
          wirePts.push(p);
        }
      }
    }
    const wg = new THREE.BufferGeometry().setFromPoints(wirePts);
    this.scene.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x222222 })));
  }

  _brickTexture() {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    for (let y = 0; y < 128; y += 8) {
      g.fillRect(0, y, 128, 1);
      const off = (y / 8) % 2 ? 8 : 0;
      for (let x = off; x < 128; x += 16) g.fillRect(x, y, 1, 8);
    }
    g.fillStyle = 'rgba(40,40,60,0.55)';
    g.fillRect(40, 40, 24, 30);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }
}
