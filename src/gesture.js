// Gestos do braço em função do tempo desde o início (s). Retornam o deslocamento ao longo da
// linha, em fração do curso máximo: negativo = puxando para si, positivo = devolvendo folga.

export const PULL_TIME = 0.26;

/** Puxada: tranco seco (~0,07 s) e volta do braço. Segurando, repete a cada PULL_TIME. */
export function pullCurve(t) {
  if (t < 0) return 0;
  if (t < 0.07) return Math.sin((t / 0.07) * (Math.PI / 2));
  if (t < PULL_TIME) return 0.5 + 0.5 * Math.cos(((t - 0.07) / (PULL_TIME - 0.07)) * Math.PI);
  return 0;
}

export const DESBICAR_TIME = 0.34;

/**
 * Desbicada: tranquinho curto, joga a mão para frente (folga, a vela paneja e balança)
 * e volta devagar para não dar um tranco de puxada no fim.
 */
export function desbicarCurve(t) {
  const TUG = 0.035;
  const GIVE = 0.07;
  const HOLD = 0.06;
  const BACK = DESBICAR_TIME - TUG - GIVE - HOLD;
  if (t < 0) return 0;
  if (t < TUG) return -0.2 * Math.sin((t / TUG) * Math.PI);
  if (t < TUG + GIVE) {
    const x = (t - TUG) / GIVE;
    return x * x * (3 - 2 * x);
  }
  if (t < TUG + GIVE + HOLD) return 1;
  if (t < DESBICAR_TIME) return 0.5 + 0.5 * Math.cos(((t - TUG - GIVE - HOLD) / BACK) * Math.PI);
  return 0;
}
