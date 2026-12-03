// Layout da laje: grade da cidade, alturas dos telhados e as 10 lajes dos empinadores.
// É puro (sem three.js de cena) para o servidor e o cliente gerarem exatamente a mesma cidade:
// a física de quem roda o jogo precisa dos mesmos telhados que o jogador vê.

export const CELL = 9;
export const LOT = 7.6;
export const RANGE = 26;
export const PLAYER_ROOF = 6;

export function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Lajes dos empinadores: a 0 é a do jogador no modo sozinho; as outras ficam à frente (a favor do
 * vento, +z) e dos lados, mais altas que as vizinhas para dar para ver os bonecos.
 * `off` é a posição dentro da laje.
 */
export const SPOTS = [
  { i: 0, j: 0, h: PLAYER_ROOF, off: [0.6, -1.5] },
  { i: 0, j: 3, h: 10.0, off: [0.8, -0.6] },
  { i: 2, j: 5, h: 12.0, off: [-0.7, 0.4] },
  { i: -2, j: 4, h: 11.0, off: [0.5, 0.9] },
  { i: 4, j: 2, h: 9.0, off: [-1.0, -0.4] },
  { i: -4, j: 2, h: 10.5, off: [0.9, 0.3] },
  { i: -2, j: -1, h: 8.0, off: [0.2, 0.8] },
  { i: 2, j: -1, h: 7.5, off: [-0.4, -0.9] },
  { i: -5, j: 6, h: 12.5, off: [0.6, -0.5] },
  { i: 5, j: 7, h: 13.0, off: [-0.8, 0.6] },
];

export const MAX_FLYERS = SPOTS.length;

export function spotBase(k) {
  const s = SPOTS[k];
  return [s.i * CELL + s.off[0], s.h, s.j * CELL + s.off[1]];
}

/**
 * Lotes da cidade. Consome o gerador na mesma ordem que o mundo 3D usa e devolve o gerador para
 * ele continuar (cores, caixas d'água, postes) sem mudar a cidade.
 */
export function cityLayout(reserved = SPOTS) {
  const fixed = new Map(reserved.map((r) => [r.i * 1000 + r.j, r.h]));
  const rand = mulberry32(1337);
  const lots = [];
  const heights = new Map();
  for (let i = -RANGE; i <= RANGE; i++) {
    for (let j = -RANGE; j <= RANGE; j++) {
      const f = fixed.get(i * 1000 + j);
      if (rand() < 0.06 && f === undefined) continue;
      const floors = 1 + Math.floor(rand() * rand() * 4.2);
      let h = floors * 2.9 + 0.3;
      if (f !== undefined) h = f;
      const w = LOT * (0.82 + rand() * 0.18);
      const d = LOT * (0.82 + rand() * 0.18);
      lots.push({ i, j, h, w, d });
      heights.set(i * 1000 + j, h);
    }
  }
  return { lots, heights, rand };
}

export function makeGroundAt(heights) {
  return (x, z) => {
    const i = Math.round(x / CELL);
    const j = Math.round(z / CELL);
    if (Math.abs(x - i * CELL) > LOT / 2 || Math.abs(z - j * CELL) > LOT / 2) return 0;
    return heights.get(i * 1000 + j) || 0;
  };
}
