// Campo de vento: perfil de camada-limite (lei de potência), rajadas lentas,
// turbulência espacial e pequena variação de direção.
export class Wind {
  constructor() {
    this.baseSpeed = 5.5; // m/s a 10 m de altura
    this.time = 0;
    this.dirAngle = 0;
    this.gust = 0;
    this.turbulence = 0.1;
  }

  update(dt) {
    this.time += dt;
    const t = this.time;
    this.dirAngle = 0.1 * Math.sin(t * 0.05) + 0.04 * Math.sin(t * 0.17 + 1.3);
    this.gust =
      0.16 * Math.sin(t * 0.29) + 0.09 * Math.sin(t * 0.83 + 2.1) + 0.05 * Math.sin(t * 1.9 + 0.5);
  }

  // Escreve em `out` o vetor vento na posição `pos`.
  sample(pos, out) {
    const t = this.time;
    const h = Math.max(pos.y, 0.5);
    // Perto dos telhados (< ~8 m) o vento é mais fraco e mais turbulento.
    const profile = Math.pow(h / 10, 0.22);
    const low = Math.max(0, 1 - h / 12);
    const turbAmp = this.turbulence * (1 + 1.5 * low);
    const turb =
      turbAmp *
      (Math.sin(pos.x * 0.07 + t * 1.3) * Math.sin(pos.z * 0.05 - t * 0.9) +
        0.5 * Math.sin(pos.y * 0.11 + t * 2.3));
    const s = this.baseSpeed * profile * (1 + this.gust + turb);
    const a = this.dirAngle + 0.06 * Math.sin(pos.y * 0.03 + t * 0.4);
    const vy = 0.12 * this.baseSpeed * turb * Math.sin(t * 0.7 + pos.x * 0.1);
    return out.set(Math.sin(a) * s, vy, Math.cos(a) * s);
  }
}
