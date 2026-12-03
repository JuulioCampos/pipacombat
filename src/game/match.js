/**
 * Partida: transforma os eventos da arena em pontos e estatísticas e diz quem está fora.
 * Fica separado da física e do inventário para crescer depois (modos, ranking, multiplayer).
 */

export const POINTS = {
  corte: 100,
  aparada: { pipao: 150, pipa: 100, arraia: 80 },
  relo: 10, // sobreviveu a um relo sem ser cortado (entrou e saiu vivo)
};

export function newStats() {
  return { cortes: 0, perdidas: 0, aparadas: 0, relos: 0, relosVencidos: 0, pontos: 0 };
}

export function kd(stats) {
  return stats.perdidas === 0 ? stats.cortes : stats.cortes / stats.perdidas;
}

export class Match {
  constructor(flyers) {
    this.flyers = flyers;
    this.over = false;
  }

  /** Aplica os eventos da arena (chamado a cada passo, antes da interface ler os eventos). */
  apply(events) {
    for (const ev of events) {
      switch (ev.type) {
        case 'inicio':
          ev.a.stats.relos++;
          ev.b.stats.relos++;
          break;
        case 'corte':
          ev.winner.stats.cortes++;
          ev.winner.stats.relosVencidos++;
          ev.winner.stats.pontos += POINTS.corte;
          ev.loser.stats.perdidas++;
          break;
        case 'fim':
          // relo desfeito sem corte (desgrudou): os dois sobreviveram
          if (ev.reason === 'desgrudou') {
            ev.a.stats.pontos += POINTS.relo;
            ev.b.stats.pontos += POINTS.relo;
          }
          break;
        case 'arrebentou':
          ev.flyer.stats.perdidas++;
          break;
        case 'pipa_ganha': {
          const w = ev.winner;
          w.stats.aparadas++;
          w.stats.pontos += POINTS.aparada[ev.kite] || 100;
          w.inv.addKite(ev.kite);
          if (ev.meters > 0) w.inv.addLine(ev.line, ev.meters);
          w.syncLine();
          break;
        }
        default:
          break;
      }
    }
  }

  /** Fora de jogo: sem pipa no ar, sem pipa guardada ou sem linha para empinar. */
  isOut(f) {
    if (f.hasKite) return false;
    return f.inv.totalKites() === 0 || !f.inv.pickLine(f.lineKey);
  }

  ranking() {
    return [...this.flyers].sort((a, b) => b.stats.pontos - a.stats.pontos || kd(b.stats) - kd(a.stats));
  }
}
