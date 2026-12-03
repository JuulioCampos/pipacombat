/**
 * Resolve restrições de distância unilaterais de uma corrente (linha/rabiola)
 * de forma direta: o sistema J·W·Jᵀ·Δλ = -C - α̃λ de uma corrente é tridiagonal,
 * então resolvemos com o algoritmo de Thomas em O(N). Isso lida exatamente com
 * razões de massa extremas (nó de linha de 0,3 g preso a uma pipa de 75 g) sem
 * "escalar massas", preservando o peso e o arrasto reais da linha.
 *
 * Segmentos frouxos (comprimento < repouso) ficam inativos: a linha bambeia.
 */
export class ChainSolver {
  constructor(maxSegments) {
    const n = maxSegments;
    this.nx = new Float64Array(n);
    this.ny = new Float64Array(n);
    this.nz = new Float64Array(n);
    this.C = new Float64Array(n);
    this.active = new Uint8Array(n);
    this.diag = new Float64Array(n);
    this.off = new Float64Array(n);
    this.rhs = new Float64Array(n);
    this.cp = new Float64Array(n);
    this.dp = new Float64Array(n);
    this.dl = new Float64Array(n);
  }

  /**
   * p: Vector3[] (segs+1 nós), w: Float64Array de massas inversas,
   * rest: comprimento de repouso por segmento, alpha: compliance/h², lam: λ acumulado,
   * skip: índice de um segmento rompido (sem restrição).
   */
  solve(p, w, segs, rest, alpha, lam, iterations, skip = -1) {
    const { nx, ny, nz, C, active, diag, off, rhs, cp, dp, dl } = this;
    for (let it = 0; it < iterations; it++) {
      let any = false;
      for (let i = 0; i < segs; i++) {
        const a = p[i];
        const b = p[i + 1];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dz = b.z - a.z;
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (len > 1e-9) {
          dx /= len;
          dy /= len;
          dz /= len;
        }
        nx[i] = dx;
        ny[i] = dy;
        nz[i] = dz;
        C[i] = len - rest;
        // unilateral: só puxa (λ ≤ 0). Ativo se esticado ou já carregado.
        const on = i !== skip && len > 1e-9 && (C[i] > 0 || lam[i] < 0) && (w[i] + w[i + 1]) > 0;
        active[i] = on ? 1 : 0;
        if (on) any = true;
      }
      if (!any) return;
      for (let i = 0; i < segs; i++) {
        if (!active[i]) {
          diag[i] = 1;
          rhs[i] = 0;
          off[i] = 0;
          continue;
        }
        diag[i] = w[i] + w[i + 1] + alpha;
        rhs[i] = -C[i] - alpha * lam[i];
        if (i + 1 < segs && active[i + 1]) {
          off[i] = -w[i + 1] * (nx[i] * nx[i + 1] + ny[i] * ny[i + 1] + nz[i] * nz[i + 1]);
        } else off[i] = 0;
      }
      // Thomas
      cp[0] = off[0] / diag[0];
      dp[0] = rhs[0] / diag[0];
      for (let i = 1; i < segs; i++) {
        const m = diag[i] - off[i - 1] * cp[i - 1];
        cp[i] = off[i] / m;
        dp[i] = (rhs[i] - off[i - 1] * dp[i - 1]) / m;
      }
      dl[segs - 1] = dp[segs - 1];
      for (let i = segs - 2; i >= 0; i--) dl[i] = dp[i] - cp[i] * dl[i + 1];

      // Unilateral: não deixa λ ficar positivo (empurrar)
      for (let i = 0; i < segs; i++) {
        if (!active[i]) {
          dl[i] = 0;
          continue;
        }
        if (lam[i] + dl[i] > 0) dl[i] = -lam[i];
        lam[i] += dl[i];
      }
      // aplica correções
      for (let k = 0; k <= segs; k++) {
        const wk = w[k];
        if (!wk) continue;
        let cx = 0;
        let cy = 0;
        let cz = 0;
        if (k > 0) {
          const l = dl[k - 1];
          cx += nx[k - 1] * l;
          cy += ny[k - 1] * l;
          cz += nz[k - 1] * l;
        }
        if (k < segs) {
          const l = dl[k];
          cx -= nx[k] * l;
          cy -= ny[k] * l;
          cz -= nz[k] * l;
        }
        p[k].x += wk * cx;
        p[k].y += wk * cy;
        p[k].z += wk * cz;
      }
    }
  }
}
