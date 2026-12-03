import { KITE_ORDER } from '../physics/kiteTypes.js';
import { LINE_ORDER } from '../physics/lineTypes.js';

/** Estoque inicial de todo empinador (jogador e NPCs). */
export const START_KITES = { pipao: 3, pipa: 3, arraia: 4 };
export const START_LINE_M = 100;
/** Menos linha que isso no carretel não dá para empinar. */
export const MIN_LINE_M = 10;

/**
 * Inventário: pipas guardadas por tipo e metros de linha por tipo.
 * A pipa que está no ar não conta em `kites` (foi tirada ao empinar). A linha conta inteira em
 * `lines`, inclusive a que está solta: é o total do carretel.
 */
export class Inventory {
  constructor(lineKey, kites = START_KITES, lineM = START_LINE_M) {
    this.kites = {};
    for (const k of KITE_ORDER) this.kites[k] = kites[k] || 0;
    this.lines = {};
    for (const l of LINE_ORDER) this.lines[l] = 0;
    this.lines[lineKey] = lineM;
  }

  kiteCount(key) {
    return this.kites[key] || 0;
  }

  totalKites() {
    return KITE_ORDER.reduce((s, k) => s + this.kites[k], 0);
  }

  take(key) {
    if (!this.kites[key]) return false;
    this.kites[key]--;
    return true;
  }

  addKite(key, n = 1) {
    this.kites[key] = (this.kites[key] || 0) + n;
  }

  lineStock(key) {
    return this.lines[key] || 0;
  }

  addLine(key, m) {
    this.lines[key] = Math.max(0, (this.lines[key] || 0) + m);
  }

  useLine(key, m) {
    this.addLine(key, -m);
  }

  canFlyLine(key) {
    return this.lineStock(key) >= MIN_LINE_M;
  }

  /** Tipo de pipa para empinar: o preferido se houver, senão o que tem mais. */
  pickKite(preferred) {
    if (preferred && this.kites[preferred] > 0) return preferred;
    let best = null;
    for (const k of KITE_ORDER) if (this.kites[k] > 0 && (!best || this.kites[k] > this.kites[best])) best = k;
    return best;
  }

  /** Linha para empinar: a preferida se houver o suficiente, senão a com mais metros. */
  pickLine(preferred) {
    if (preferred && this.canFlyLine(preferred)) return preferred;
    let best = null;
    for (const l of LINE_ORDER) if (this.canFlyLine(l) && (!best || this.lines[l] > this.lines[best])) best = l;
    return best;
  }
}
