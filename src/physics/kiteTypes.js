// Parâmetros físicos de cada modelo. Unidades SI (kg, m, m², s); torques em rad/s² por unidade
// de pressão dinâmica relativa ((v/6 m/s)²).
//
// PIPA (sextavada, 3 varetas, rabiola longa de sacola)
//  - Mais pesada e com mais área: puxa mais a linha.
//  - A rabiola longa arrasta atrás do pé e realinha o bico contra o vento: estável,
//    gira devagar e "pesado" quando a linha fica bamba.
//
// ARRAIA / PEIXINHO (2 varetas, vareta de cima envergada em arco, rabiola curta)
//  - Leve, pouca área, sobe com pouco vento.
//  - O arco dá efeito catavento enquanto a vela está carregada, mas sem tração a
//    rabiola curta quase não segura: roda rápido e é nervosa. Desbica com pouca folga.
const deg = Math.PI / 180;

export const KITE_ORDER = ['pipa', 'arraia', 'pipao'];

export const KITE_TYPES = {
  pipa: {
    id: 'pipa',
    name: 'Pipa',
    short: 'Pipa',
    description: 'Sextavada, 3 varetas, rabiola longa. Estável, firme, giro lento.',
    mass: 0.075,
    area: 0.3,
    cn: 1.25, // força normal de placa plana: Cn ≈ cn·sen α
    cd0: 0.12, // arrasto parasita (varetas, papel enrugado, vela estufada)
    bridleAngle: 13 * deg, // quanto o cabresto inclina a vela em direção ao bico
    bridleLen: 0.22,
    inertia: 0.0045, // em torno da normal da vela (kg·m²)
    cgBack: 0.06, // quanto o CG fica atrás do nó do cabresto (pêndulo: devolve o bico para cima devagar)
    vane: 3, // catavento: segura o bico na direção em que a pipa anda (retão)
    autoRot: 16, // autorrotação da vela panejando (sustenta o giro quando bamba)
    bias: 1.5, // desbalanço natural (esta pipa tende a cair para a direita)
    pullStroke: 0.5, // curso do braço numa puxada (m); pipas pesadas pedem puxada mais longa
    hold: 1.0, // pressão no relo descarregando: o arrasto da rabiola mantém a linha esticada enquanto corre
    snap: 1.0, // tranco no relo puxando: pipa leve e rápida dá puxada seca
    pullThrust: 16, // quanto a pipa acelera para o bico por m/s de tranco (m/s² por m/s)
    swing: 0.7, // quanto o bico balança para o lado a cada desbicada (rad), com vento de 6 m/s
    swingTau: 0.07, // tempo de resposta do bico ao desbicar (s)
    comboWindow: 0.55, // desbicadas mais próximas que isso (s) somam ao balanço anterior
    comboGain: 0.45, // quanto cada desbicada em sequência abre a mais o bico
    swingMaxW: 11, // velocidade máxima de giro do bico (rad/s)
    spinChance: 0.06, // chance de rodar uma volta inteira ao desbicar
    aeroDamp: 0.5, // amortecimento aerodinâmico do giro (por m/s)
    loadDamp: 3, // amortecimento extra do giro com a vela carregada
    tensionRef: 3.5, // tração (N) a partir da qual a vela está totalmente carregada
    slackEff: 0.5, // fração da força mantida quando bamba (vela panejando)
    tail: {
      nodes: 16,
      length: 4.2,
      nodeMass: 0.002,
      dragArea: 0.0016,
      cd: 1.0,
      armLen: 0.32,
      ribbonWidth: 0.02,
      bows: true,
    },
  },
  pipao: {
    id: 'pipao',
    name: 'Pipão 60 cm',
    short: 'Pipão',
    description: 'Pipa grande. Puxa muito (pressão no relo), lenta pra desbicar, retão forte.',
    mass: 0.15,
    area: 0.6,
    cn: 1.25,
    cd0: 0.12,
    bridleAngle: 13 * deg,
    bridleLen: 0.3,
    inertia: 0.016,
    cgBack: 0.08,
    vane: 3,
    autoRot: 12,
    bias: 1.0,
    pullStroke: 0.62,
    hold: 1.35,
    snap: 0.7,
    pullThrust: 11,
    swing: 0.5,
    swingTau: 0.12,
    comboWindow: 0.65,
    comboGain: 0.7,
    swingMaxW: 7,
    spinChance: 0.03,
    aeroDamp: 0.6,
    loadDamp: 3,
    tensionRef: 7,
    slackEff: 0.5,
    tail: {
      nodes: 18,
      length: 5.5,
      nodeMass: 0.003,
      dragArea: 0.0024,
      cd: 1.0,
      armLen: 0.45,
      ribbonWidth: 0.025,
      bows: true,
    },
  },
  arraia: {
    id: 'arraia',
    name: 'Arraia (Peixinho)',
    short: 'Arraia',
    description: 'Losango com arco envergado, rabiola curta. Leve, nervosa, desbica rápido.',
    mass: 0.032,
    area: 0.16,
    cn: 1.3,
    cd0: 0.17,
    bridleAngle: 13 * deg,
    bridleLen: 0.18,
    inertia: 0.0012,
    cgBack: 0.04,
    vane: 6,
    autoRot: 22,
    bias: -2.5,
    pullStroke: 0.4,
    hold: 0.6,
    snap: 1.5,
    pullThrust: 24,
    swing: 1.05,
    swingTau: 0.045,
    comboWindow: 0.5,
    comboGain: 0.55,
    swingMaxW: 17,
    spinChance: 0.16,
    aeroDamp: 0.8,
    loadDamp: 2,
    tensionRef: 0.7,
    slackEff: 0.45,
    tail: {
      nodes: 9,
      length: 1.6,
      nodeMass: 0.0006,
      dragArea: 0.0005,
      cd: 1.0,
      armLen: 0.3,
      ribbonWidth: 0.035,
      bows: false,
    },
  },
};
