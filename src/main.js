import * as THREE from 'three';
import { KITE_TYPES, KITE_ORDER } from './physics/kiteTypes.js';
import { LINE_TYPES, LINE_ORDER } from './physics/lineTypes.js';
import { World, PLAYER_ROOF } from './scene/world.js';
import { KITE_COLORS } from './scene/kiteMesh.js';
import { kd, POINTS } from './game/match.js';
import { HOLD_TIME, caughtReach } from './game/arena.js';
import { LocalGame } from './game/localGame.js';
import { NetGame, Lobby } from './net/netGame.js';
import { MAX_FLYERS } from './game/layout.js';

const UP = new THREE.Vector3(0, 1, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.85;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 5000);
const world = new World(scene);

const params = new URLSearchParams(location.search);
// Online entra recarregando a página com os dados da sala (?online=1&room=...&name=...).
const game = params.has('online')
  ? new NetGame(scene, world.groundAt, {
      room: params.get('room'),
      name: params.get('name'),
      create: params.has('create'),
      max: Number(params.get('max')) || MAX_FLYERS,
      npcs: params.get('npcs') === '1',
      npcCount: Number(params.get('npcCount')) || 0,
    })
  : new LocalGame(scene, world.groundAt, {
      kite: params.get('kite'),
      npcCount: params.has('npcs') ? Number(params.get('npcs')) : 5,
    });
let player = game.player;
let base = player ? player.base : new THREE.Vector3(0.6, PLAYER_ROOF, -1.5);
const swatch = (f) => (f.colors ? f.colors[0] : '#fff');
const input = game.input;
let camMode = params.has('cam') ? Number(params.get('cam')) : 0;
let showZoom = true;
let fov = 70;
let statusTimer = 0;
const camDir = new THREE.Vector3(0, 0.5, 1).normalize();

// ---------- UI ----------
const el = (id) => document.getElementById(id);
const ui = {
  line: el('lline'), alt: el('lalt'), elev: el('lel'), wind: el('lwind'), ten: el('lten'), bar: el('tbar'),
  cuts: el('lcuts'), caught: el('lcaught'), lost: el('llost'), nose: el('nose'), head: el('lhead'),
  status: el('status'), slack: el('slack'), help: el('help'), menu: el('menu'), play: el('play'), equip: el('equip'),
  menuLobby: el('menuLobby'), zoomFrame: el('zoomframe'),
  kiteOpts: el('kiteOpts'), lineOpts: el('lineOpts'), lobby: el('lobbyTable'), feed: el('feed'),
  relo: el('relo'), reloTitle: el('reloTitle'), reloOther: el('reloOther'), wearMe: el('wearMe'), wearOther: el('wearOther'),
  wearMeTxt: el('wearMeTxt'), wearOtherTxt: el('wearOtherTxt'), reloTip: el('reloTip'),
  points: el('lpts'), kd: el('lkd'), hold: el('hold'), holdTitle: el('holdTitle'), holdBar: el('holdBar'),
  over: el('gameover'), overStats: el('overStats'), restart: el('restart'), restartWait: el('restartWait'), playStatus: el('playStatus'),
};

const KITE_STATS = {
  pipa: { Estável: 4, Ágil: 3, 'Pressão (desc.)': 3, 'Tranco (puxa)': 3 },
  arraia: { Estável: 2, Ágil: 5, 'Pressão (desc.)': 2, 'Tranco (puxa)': 5 },
  pipao: { Estável: 5, Ágil: 1, 'Pressão (desc.)': 5, 'Tranco (puxa)': 2 },
};
function lineStats(l) {
  const scale = (v, max) => Math.max(1, Math.min(5, Math.round((v / max) * 5)));
  return { Descarregando: scale(l.abrasion * l.descarrega, 1.8), Puxando: scale(l.abrasion * l.puxa, 2.6), Resiste: scale(l.resistance, 2) };
}
const pips = (n) => `<span class="pips">${[1, 2, 3, 4, 5].map((k) => `<i class="${k <= n ? 'on' : ''}"></i>`).join('')}</span>`;
function optCard(name, desc, stats, icon = '') {
  const body = `<div><div class="nm">${name}</div><div class="ds">${desc}</div><div class="stats">${Object.entries(stats)
    .map(([k, v]) => `<span>${k}${pips(v)}</span>`)
    .join('')}</div></div>`;
  return icon ? icon + body : body;
}
function kiteIcon(key) {
  const [c0, c1] = KITE_COLORS[0];
  const shapes = {
    pipa: '27,4 44,16 44,36 27,48 10,36 10,16',
    pipao: '27,1 49,15 49,39 27,53 5,39 5,15',
    arraia: '27,6 47,20 27,50 7,20',
  };
  const tail = key === 'arraia' ? 'M27 50 q4 6 0 10' : 'M27 48 q6 4 0 8 q-6 4 0 8';
  return `<svg class="ico" viewBox="0 0 54 64"><polygon points="${shapes[key]}" fill="${c0}" stroke="#3b2a1a" stroke-width="1.5"/>` +
    `<polygon points="27,14 37,26 27,38 17,26" fill="${c1}"/><path d="${tail}" stroke="#f97316" stroke-width="2" fill="none"/></svg>`;
}
function lineIcon(l) {
  const w = (l.diameter / 0.0005) * 1.6;
  const color = '#' + l.color.toString(16).padStart(6, '0');
  return `<svg class="ico" viewBox="0 0 54 54"><path d="M4 40 C 16 10, 30 50, 50 14" stroke="${color}" stroke-width="${w}" fill="none" stroke-linecap="round"/>` +
    (l.abrasion >= 1 ? `<path d="M4 40 C 16 10, 30 50, 50 14" stroke="#e5e7eb" stroke-width="${w * 0.45}" stroke-dasharray="1 3" fill="none"/>` : '') +
    '</svg>';
}
function buildLoadoutUi() {
  ui.kiteOpts.innerHTML = '';
  for (const key of KITE_ORDER) {
    const t = KITE_TYPES[key];
    const d = document.createElement('div');
    const n = player.inv.kiteCount(key);
    const flying = player.hasKite && player.kiteKey === key;
    d.className = 'opt' + (player.kiteKey === key ? ' sel' : '') + (!n && !flying ? ' off' : '');
    d.innerHTML = optCard(`${t.name} <span class="cnt">x${n}${flying ? ' + 1 no ar' : ''}</span>`, t.description, KITE_STATS[key], kiteIcon(key));
    d.onclick = () => chooseKite(key);
    ui.kiteOpts.appendChild(d);
  }
  ui.lineOpts.innerHTML = '';
  for (const key of LINE_ORDER) {
    const l = LINE_TYPES[key];
    const d = document.createElement('div');
    const m = player.inv.lineStock(key);
    d.className = 'opt' + (player.lineKey === key ? ' sel' : '') + (m < 10 ? ' off' : '');
    d.innerHTML = optCard(`${l.name} <span class="cnt">${m > 0 ? m.toFixed(0) + ' m' : 'não tem'}</span>`, l.description, lineStats(l), lineIcon(l));
    d.onclick = () => chooseLine(key);
    ui.lineOpts.appendChild(d);
  }
  updateEquip();
  ui.menuLobby.innerHTML = game.flyers
    .filter((f) => f !== player)
    .map((f) => `<div><span class="sw" style="background:${swatch(f)};display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:5px"></span><b style="color:#fff">${f.name}</b> · ${KITE_TYPES[f.kiteKey].short} · ${LINE_TYPES[f.lineKey].short} · ${f.inv.totalKites() + (f.hasKite ? 1 : 0)} pipas</div>`)
    .join('');
}
function chooseKite(key) {
  if (!game.launch(key, player.inv.pickLine(player.lineKey) || player.lineKey)) {
    showStatus(`Você não tem ${KITE_TYPES[key].short.toLowerCase()} guardada`, '#f87171');
    return;
  }
  buildLoadoutUi();
  showStatus(KITE_TYPES[key].name, '#fff');
}
function chooseLine(key) {
  const kite = player.hasKite ? player.kiteKey : player.inv.pickKite(player.kiteKey);
  if (!kite || !game.launch(kite, key)) {
    showStatus(`Sem linha ${LINE_TYPES[key].short.toLowerCase()} suficiente`, '#f87171');
    return;
  }
  buildLoadoutUi();
  showStatus(LINE_TYPES[key].name, '#fff');
}
/** R: relança a pipa que tem; sem pipa, empina outra do inventário. */
function launchOrRelaunch() {
  return game.relaunch();
}

function invText(f) {
  return KITE_ORDER.map((k) => `${KITE_TYPES[k].short} <b>${f.inv.kiteCount(k)}</b>`).join(' · ');
}
function updateEquip() {
  const stock = player.inv.lineStock(player.lineKey);
  ui.equip.innerHTML =
    `No ar: <b>${player.hasKite ? KITE_TYPES[player.kiteKey].name : '—'}</b><br>` +
    `Guardadas: ${invText(player)}<br>` +
    `Linha: <b>${LINE_TYPES[player.lineKey].short}</b> ${player.sim.lineOut.toFixed(0)}/${stock.toFixed(0)} m<br>` +
    `<span class="k">Tab: trocar pipa e linha</span>`;
}

function showStatus(text, color) {
  ui.status.textContent = text;
  ui.status.style.color = color;
  ui.status.style.opacity = 1;
  statusTimer = 1.8;
}

const feedItems = [];
function feed(html) {
  feedItems.unshift({ html, t: game.time });
  if (feedItems.length > 7) feedItems.pop();
  ui.feed.innerHTML = feedItems.map((i) => `<div>${i.html}</div>`).join('');
}
const nm = (f) => `<b style="color:${swatch(f)}">${f.name}</b>`;

function handleEvents() {
  for (const ev of game.events) {
    if (ev.type === 'reinicio') {
      onRestarted();
      continue;
    }
    if (ev.type === 'falhou_empinar') {
      showStatus('Sem pipa ou sem linha para isso', '#f87171');
      continue;
    }
    if (ev.type === 'inicio') {
      const other = ev.a === player ? ev.b : ev.b === player ? ev.a : null;
      const tail = ev.contact && ev.contact.viaRabiola ? ' pela rabiola' : '';
      if (other) showStatus(`RELO com ${other.name}${tail}!`, '#fde047');
      else feed(`${nm(ev.a)} e ${nm(ev.b)} estão no relo${tail}`);
    } else if (ev.type === 'corte') {
      const how = ev.entry ? ` (${ev.entry.label})` : '';
      feed(`${nm(ev.winner)} cortou ${nm(ev.loser)}${how}`);
      if (ev.winner === player) showStatus(`VOCÊ CORTOU ${ev.loser.name.toUpperCase()}!`, '#4ade80');
      if (ev.loser === player) {
        showStatus(`${ev.winner.name.toUpperCase()} TE CORTOU`, '#f87171');
        player.body.shakeHead();
      }
    } else if (ev.type === 'rabiola') {
      feed(`${nm(ev.hooker)} pegou a rabiola de ${nm(ev.victim)}`);
      if (ev.hooker === player) showStatus(`PEGOU A RABIOLA DO ${ev.victim.name.toUpperCase()}`, '#4ade80');
      if (ev.victim === player) showStatus(`${ev.hooker.name.toUpperCase()} PEGOU SUA RABIOLA`, '#f87171');
    } else if (ev.type === 'rabiola_soltou') {
      if (ev.hooker === player || ev.victim === player) feed('A rabiola soltou da linha');
    } else if (ev.type === 'aparou') {
      const via = ev.how === 'rabiola' ? ' pela rabiola' : '';
      feed(`${nm(ev.winner)} aparou a pipa de ${nm(ev.loser)}${via}`);
      if (ev.winner === player) showStatus(`APAROU! Segure ${HOLD_TIME} s` , '#4ade80');
    } else if (ev.type === 'pipa_ganha') {
      const m = ev.meters > 1 ? `, +${ev.meters.toFixed(0)} m de ${LINE_TYPES[ev.line].short.toLowerCase()}` : '';
      feed(`${nm(ev.winner)} ficou com a ${KITE_TYPES[ev.kite].short.toLowerCase()} de ${nm(ev.loser)}${m}`);
      if (ev.winner === player) showStatus(`+1 ${KITE_TYPES[ev.kite].short.toUpperCase()} (+${POINTS.aparada[ev.kite]} pts)`, '#4ade80');
      if (ev.loser === player) showStatus(`${ev.winner.name.toUpperCase()} FICOU COM SUA PIPA`, '#f87171');
      buildLoadoutUi();
    } else if (ev.type === 'aparada_perdida') {
      feed(`${nm(ev.winner)} foi cortado e soltou a pipa de ${nm(ev.loser)}`);
      if (ev.winner === player) showStatus('PERDEU A PIPA APARADA', '#f87171');
    } else if (ev.type === 'pipa_perdida' && ev.flyer === player) {
      feed(`Você perdeu uma ${KITE_TYPES[ev.kite].short.toLowerCase()} e ${ev.meters.toFixed(0)} m de linha`);
    } else if (ev.type === 'arrebentou') {
      feed(`A linha de ${nm(ev.flyer)} arrebentou na tração`);
      if (ev.flyer === player) showStatus('ARREBENTOU A LINHA', '#f87171');
    } else if (ev.type === 'desbicou' && ev.flyer === player) {
      if (ev.spin) showStatus('RODOU!', '#93c5fd');
      else if (ev.combo >= 2) showStatus(`DESBICANDO x${ev.combo + 1}`, '#fde047');
    }
  }
  game.events.length = 0;
}

function flyerStatus(f) {
  if (game.isOut(f)) return 'fora';
  if (!f.alive) return 'aparada';
  if (f.caughtBy) return 'aparada';
  if (f.mandada) return 'boiando';
  if (f.sim.crashed) return 'no chão';
  const c = game.contactOf(f);
  if (c) return `relo c/ ${(c.a === f ? c.b : c.a).name}`;
  return `${f.sim.lineOut.toFixed(0)} m`;
}

let lobbyTimer = 0;
function updateLobby(dt) {
  lobbyTimer -= dt;
  if (lobbyTimer > 0) return;
  lobbyTimer = 0.3;
  ui.lobby.innerHTML = `<tr class="hd"><td></td><td>estoque</td><td></td><td>pts</td><td>K/D</td></tr>` + game.ranking()
    .map(
      (f) =>
        `<tr class="${f === player ? 'me' : ''}"><td><span class="sw" style="background:${swatch(f)}"></span>${f.name}</td>` +
        `<td class="st">${f.inv.totalKites() + (f.hasKite ? 1 : 0)}🪁 ${f.inv.lineStock(f.lineKey).toFixed(0)}m</td>` +
        `<td class="st">${flyerStatus(f)}</td><td><b>${f.stats.pontos}</b></td><td class="st">${f.stats.cortes}/${f.stats.perdidas}</td></tr>`,
    )
    .join('');
}

function updateReloPanel() {
  const c = game.contactOf(player);
  if (!c) {
    ui.relo.style.display = 'none';
    return;
  }
  const isA = c.a === player;
  const other = isA ? c.b : c.a;
  const me = isA ? c.wearA : c.wearB;
  const them = isA ? c.wearB : c.wearA;
  const entry = isA ? c.entryA : c.entryB;
  const theirEntry = isA ? c.entryB : c.entryA;
  ui.relo.style.display = 'block';
  ui.reloTitle.innerHTML = `RELO com ${nm(other)} — você <b>${entry ? entry.label : ''}</b>`;
  ui.reloOther.textContent = `${other.name}: ${theirEntry ? theirEntry.action : ''}`;
  ui.wearMe.style.width = `${Math.min(100, me * 100)}%`;
  ui.wearOther.style.width = `${Math.min(100, them * 100)}%`;
  ui.wearMeTxt.textContent = `${Math.round(me * 100)}%`;
  ui.wearOtherTxt.textContent = `${Math.round(them * 100)}%`;
  let tip;
  if (entry && entry.action === 'parado') tip = 'Parado no relo sua linha gasta num ponto só: descarregue (Shift) ou recolha puxando (S)!';
  else if (entry && entry.above) tip = 'Por cima: descarregar apoia sua linha na dele e espalha o desgaste na sua.';
  else tip = 'Por baixo: recolhendo (S) com puxadas, sua linha sobe e dobra a dele.';
  const mySpot = isA ? c.spotA : c.spotB;
  const myBite = isA ? c.biteOnB : c.biteOnA;
  if (mySpot < 0.7) tip = 'Cruzou num trecho fraco da sua linha (emenda/cerol falho): saia do relo ou descarregue!';
  else if (myBite > 1.3) tip = 'Mordendo por baixo: sua linha está cravando na dele.';
  ui.reloTip.textContent = tip;
}

/** Painel de quem está segurando pipa aparada (a do jogador ou a de alguém na linha dele). */
function updateHold() {
  const holding = game.flyers.find((f) => f.caughtBy === player);
  const mine = player.caughtBy ? player : null;
  const lost = holding || mine;
  if (!lost) {
    ui.hold.style.display = 'none';
    return;
  }
  const left = Math.max(0, HOLD_TIME - lost.caughtTime);
  ui.hold.style.display = 'block';
  ui.hold.className = 'panel ' + (holding ? 'good' : 'bad');
  ui.holdTitle.innerHTML = holding
    ? `<b>Pipa aparada!</b> Mantenha ela na linha ou traga pra mão: <b>${left.toFixed(1)} s</b><br>` +
      `<span class="k">${KITE_TYPES[lost.lostKite].short} de ${nm(lost)} · ${caughtReach(lost).toFixed(0)} m da mão (S recolhe)</span>`
    : `${nm(lost.caughtBy)} está segurando sua pipa: <b>${left.toFixed(1)} s</b>. Corte ele para ela voltar a boiar!`;
  ui.holdBar.style.width = `${(lost.caughtTime / HOLD_TIME) * 100}%`;
}

let gameOverShown = false;
function showGameOver() {
  gameOverShown = true;
  if (locked()) document.exitPointerLock();
  const rank = game.ranking();
  ui.overStats.innerHTML =
    `<p>Acabaram suas pipas (ou sua linha). Você ficou em <b>${rank.indexOf(player) + 1}º</b>.</p>` +
    `<table><tr class="hd"><td></td><td>pts</td><td>cortes</td><td>perdidas</td><td>aparadas</td><td>relos</td><td>K/D</td></tr>` +
    rank
      .map((f) => `<tr class="${f === player ? 'me' : ''}"><td>${f.name}</td><td><b>${f.stats.pontos}</b></td><td>${f.stats.cortes}</td><td>${f.stats.perdidas}</td><td>${f.stats.aparadas}</td><td>${f.stats.relos}</td><td>${kd(f.stats).toFixed(2)}</td></tr>`)
      .join('') +
    '</table>';
  ui.over.style.display = 'flex';
}

/** Nova partida: todo mundo volta com o estoque inicial (online, só o dono pode). */
function restartMatch() {
  if (!game.isHost) return;
  game.restart();
  if (!game.online) onRestarted();
}
function onRestarted() {
  gameOverShown = false;
  ui.over.style.display = 'none';
  buildLoadoutUi();
  showStatus('Nova partida: 3 pipões, 3 pipas, 4 arraias e 100 m de linha', '#fff');
}

function updateHud(dt) {
  const sim = player.sim;
  const rel = new THREE.Vector3().subVectors(sim.kp, player.hand);
  const elev = THREE.MathUtils.radToDeg(Math.atan2(rel.y, Math.hypot(rel.x, rel.z)));
  ui.line.textContent = `${sim.lineOut.toFixed(1)} m`;
  ui.alt.textContent = `${(sim.kp.y - PLAYER_ROOF).toFixed(1)} m`;
  ui.elev.textContent = `${elev.toFixed(0)}°`;
  ui.wind.textContent = `${(game.windSpeed * 3.6).toFixed(0)} km/h`;
  ui.ten.textContent = `${sim.tensionSmooth.toFixed(1)} N`;
  ui.bar.style.width = `${Math.min(100, (sim.tensionSmooth / (sim.type.tensionRef * 6)) * 100)}%`;
  ui.cuts.textContent = player.stats.cortes;
  ui.caught.textContent = player.stats.aparadas;
  ui.lost.textContent = player.stats.perdidas;
  ui.points.textContent = player.stats.pontos;
  ui.kd.textContent = kd(player.stats).toFixed(2);
  updateEquip();
  updateHold();
  if (game.isOut(player) && !gameOverShown) showGameOver();
  const hd = sim.heading();
  ui.nose.style.transform = `rotate(${hd}rad)`;
  ui.head.textContent = `${THREE.MathUtils.radToDeg(hd).toFixed(0)}°`;
  let slackText = '';
  if (!player.hasKite) slackText = player.inv.totalKites() ? 'Sem pipa no ar. R para empinar outra (ou Tab para escolher)' : 'Acabaram suas pipas';
  else if (sim.crashed) slackText = 'Pipa no chão: puxe/enrole para arrastar ou R para relançar';
  else if (Math.abs(hd) > 2.2) slackText = 'Embicada! Desbique (Espaço) até o bico subir e puxe';
  ui.slack.textContent = slackText;
  ui.slack.style.opacity = slackText ? 1 : 0;
  if (statusTimer > 0) {
    statusTimer -= dt;
    if (statusTimer <= 0) ui.status.style.opacity = 0;
  }
  updateLobby(dt);
  updateReloPanel();
}

// ---------- faísca no ponto do relo ----------
const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
const sparkGeo = new THREE.SphereGeometry(1, 10, 8);
const sparks = [];
function updateSparks() {
  const contacts = game.contacts;
  while (sparks.length < contacts.length) {
    const m = new THREE.Mesh(sparkGeo, sparkMat);
    m.frustumCulled = false;
    scene.add(m);
    sparks.push(m);
  }
  sparks.forEach((m, k) => {
    const c = contacts[k];
    m.visible = !!c;
    if (!c) return;
    m.position.copy(c.point);
    // tamanho constante na tela, pulsando com a pressão no cruzamento
    const dist = camera.position.distanceTo(c.point);
    const pulse = 0.7 + 0.3 * Math.sin(game.time * 40) + Math.min(1, c.normal / 3);
    m.scale.setScalar(dist * 0.004 * pulse);
  });
}

// ---------- câmera ----------
const _camPos = new THREE.Vector3();
const _look = new THREE.Vector3();
const _toKite = new THREE.Vector3();
const _toHand = new THREE.Vector3();
const pitchYaw = (v) => ({ yaw: Math.atan2(v.x, v.z), pitch: Math.atan2(v.y, Math.hypot(v.x, v.z)) });

function updateCamera(dt) {
  const body = player.body;
  const f = body.forward;
  const r = body.right;
  const sim = player.sim;
  if (camMode === 0) _camPos.copy(base).addScaledVector(UP, 1.3).addScaledVector(f, -1.5).addScaledVector(r, 0.95);
  else if (camMode === 1) _camPos.copy(base).addScaledVector(UP, 1.62).addScaledVector(f, 0.14);
  else if (camMode === 2) {
    _toKite.subVectors(sim.kp, base).normalize();
    _camPos.copy(sim.kp).addScaledVector(_toKite, -9).addScaledVector(UP, 1.5);
  } else {
    // câmera do boneco: de frente e de lado, para ver o empinador inteiro
    _camPos.copy(base).addScaledVector(UP, 1.35).addScaledVector(f, 2.1).addScaledVector(r, 1.3);
  }
  camera.position.copy(_camPos);
  _toKite.subVectors(sim.sailCenter, _camPos);
  const k = pitchYaw(_toKite);
  let pitch = k.pitch;
  let yaw = k.yaw;
  if (camMode === 3) {
    const look = new THREE.Vector3().copy(base).addScaledVector(UP, 1.0);
    const v = look.sub(_camPos);
    const pv = pitchYaw(v);
    pitch = pv.pitch;
    yaw = pv.yaw;
  }
  if (camMode === 0) {
    // Enquadra mão + carretel embaixo e a pipa em cima, sem deixar a pipa sair da tela.
    _toHand.subVectors(player.hand, _camPos);
    const h = pitchYaw(_toHand);
    const halfV = THREE.MathUtils.degToRad(fov / 2);
    pitch = Math.max(k.pitch * 0.35 + h.pitch * 0.65, k.pitch - halfV + 0.14);
    const dy = Math.atan2(Math.sin(h.yaw - k.yaw), Math.cos(h.yaw - k.yaw));
    yaw = k.yaw + dy * 0.25;
  }
  _look.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  camDir.lerp(_look, Math.min(1, dt * (camMode >= 2 ? 6 : 4))).normalize();
  camera.lookAt(_camPos.clone().add(camDir));
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 8);
  camera.updateProjectionMatrix();
  body.body.visible = camMode !== 1;
}

const zoomCam = new THREE.PerspectiveCamera(4, 1, 0.5, 5000);
const ZOOM_SIZE = 200;
// Janela de zoom: o olho do empinador focado na pipa, com o campo de visão ajustado à distância.
function renderZoomView() {
  if (!showZoom) return;
  const eye = new THREE.Vector3().copy(base).addScaledVector(UP, 1.62);
  zoomCam.position.copy(eye);
  zoomCam.lookAt(player.sim.sailCenter);
  const dist = eye.distanceTo(player.sim.sailCenter);
  zoomCam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(3.2 / dist));
  zoomCam.updateProjectionMatrix();
  const x = Math.round(innerWidth / 2 - ZOOM_SIZE / 2);
  const y = innerHeight - ZOOM_SIZE - 14;
  renderer.setScissorTest(true);
  renderer.setScissor(x, y, ZOOM_SIZE, ZOOM_SIZE);
  renderer.setViewport(x, y, ZOOM_SIZE, ZOOM_SIZE);
  renderer.render(scene, zoomCam);
  renderer.setScissorTest(false);
}

// ---------- entrada ----------
const canvas = renderer.domElement;
const locked = () => document.pointerLockElement === canvas;
ui.play.addEventListener('click', () => canvas.requestPointerLock());
ui.restart.addEventListener('click', () => {
  restartMatch();
  canvas.requestPointerLock();
});
canvas.addEventListener('click', () => {
  if (!locked()) canvas.requestPointerLock();
});
document.addEventListener('pointerlockchange', () => {
  ui.menu.style.display = locked() ? 'none' : 'flex';
  if (!locked()) buildLoadoutUi();
  if (!locked()) input.pull = input.release = input.reel = false;
});
document.addEventListener('mousemove', (e) => {
  if (!locked()) return;
  input.mouseX = THREE.MathUtils.clamp(input.mouseX + e.movementX * 0.0012, -0.3, 0.3);
  input.mouseY = THREE.MathUtils.clamp(input.mouseY - e.movementY * 0.0012, -0.32, 0.26);
});
canvas.addEventListener('mousedown', (e) => {
  if (!locked()) return;
  if (e.button === 0) input.pull = true;
  if (e.button === 2) game.desbicar();
});
addEventListener('mouseup', (e) => {
  if (e.button === 0) input.pull = false;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('wheel', (e) => {
  if (!locked()) return;
  fov = THREE.MathUtils.clamp(fov + Math.sign(e.deltaY) * 4, 14, 75);
});

const holdKeys = { KeyW: 'pull', ShiftLeft: 'release', ShiftRight: 'release', KeyQ: 'release', KeyS: 'reel' };
addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
  if (holdKeys[e.code]) {
    input[holdKeys[e.code]] = true;
    e.preventDefault();
    return;
  }
  if (e.code === 'Tab') {
    e.preventDefault();
    if (locked()) document.exitPointerLock();
    return;
  }
  if (e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) game.desbicar();
    return;
  }
  if (e.repeat) return;
  const k = { Digit1: 0, Digit2: 1, Digit3: 2 }[e.code];
  if (k !== undefined) chooseKite(KITE_ORDER[k]);
  if (e.code === 'KeyL') chooseLine(LINE_ORDER[(LINE_ORDER.indexOf(player.lineKey) + 1) % LINE_ORDER.length]);
  if (e.code === 'KeyR') {
    if (!launchOrRelaunch()) showStatus('Sem pipa ou sem linha', '#f87171');
  }
  if (e.code === 'KeyV') camMode = (camMode + 1) % 4;
  if (e.code === 'KeyZ') {
    showZoom = !showZoom;
    ui.zoomFrame.style.display = showZoom ? '' : 'none';
  }
  if (e.code === 'KeyH') ui.help.style.display = ui.help.style.display === 'none' ? '' : 'none';
  if (e.code === 'BracketLeft') game.setWind(-0.5);
  if (e.code === 'BracketRight') game.setWind(0.5);
});
addEventListener('keyup', (e) => {
  if (holdKeys[e.code]) input[holdKeys[e.code]] = false;
});
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

if (params.has('shot') && !params.has('menu')) ui.menu.style.display = 'none';
setTimeout(() => (ui.help.style.display = 'none'), 25000);

// ---------- online ----------
const on = {
  name: el('onName'), room: el('onRoom'), max: el('onMax'), npcs: el('onNpcs'), npcCount: el('onNpcCount'),
  create: el('onCreate'), rooms: el('onRooms'), refresh: el('onRefresh'), status: el('onStatus'),
  lobbyBox: el('onLobby'), roomBox: el('onRoomBox'), roomTitle: el('onRoomTitle'), roomPlayers: el('onRoomPlayers'),
  hostBox: el('onHost'), hostNpcs: el('onHostNpcs'), hostCount: el('onHostCount'), hostApply: el('onHostApply'),
  hostRestart: el('onHostRestart'), leave: el('onLeave'),
};
for (let k = 2; k <= MAX_FLYERS; k++) on.max.insertAdjacentHTML('beforeend', `<option ${k === MAX_FLYERS ? 'selected' : ''}>${k}</option>`);
on.name.value = localStorage.getItem('pipa.name') || '';
const esc = (s) => String(s).replace(/[<>&"']/g, '');
function goOnline(roomName, create) {
  const name = on.name.value.trim() || 'Pipeiro';
  localStorage.setItem('pipa.name', name);
  const q = new URLSearchParams({ online: '1', room: roomName, name });
  if (create) {
    q.set('create', '1');
    q.set('max', on.max.value);
    q.set('npcs', on.npcs.checked ? '1' : '0');
    q.set('npcCount', on.npcCount.value);
  }
  location.href = `?${q}`;
}
let lobby = null;
if (!game.online) {
  on.roomBox.style.display = 'none';
  lobby = new Lobby(
    (list) => {
      on.rooms.innerHTML = list.length
        ? list
            .map((r) => `<div class="room"><b>${esc(r.name)}</b> <span>${r.humans} pessoa(s) · ${r.npcs} NPC · máx ${r.max} · dono: ${esc(r.host)}</span><button data-room="${esc(r.name)}">Entrar</button></div>`)
            .join('')
        : '<div class="k">Nenhuma sala aberta. Crie uma!</div>';
      for (const b of on.rooms.querySelectorAll('button')) b.onclick = () => goOnline(b.dataset.room, false);
    },
    (msg) => (on.status.textContent = msg),
  );
  setInterval(() => {
    if (ui.menu.style.display !== 'none') lobby.refresh();
  }, 3000);
  on.refresh.onclick = () => lobby.refresh();
  on.create.onclick = () => {
    const r = on.room.value.trim() || `Laje de ${on.name.value.trim() || 'Pipeiro'}`;
    goOnline(r, true);
  };
} else {
  on.lobbyBox.style.display = 'none';
  on.leave.onclick = () => {
    game.leave();
    location.href = location.pathname;
  };
  on.hostApply.onclick = () => game.setNpcs(on.hostNpcs.checked, Number(on.hostCount.value));
  on.hostRestart.onclick = () => restartMatch();
  game.onChange = () => (onlineDirty = true);
}
let onlineDirty = true;
let onlineTimer = 0;
function updateOnlineUi() {
  if (!game.online) return;
  onlineTimer -= 1 / 60;
  if (!onlineDirty && onlineTimer > 0) return;
  onlineDirty = false;
  onlineTimer = 0.5;
  const r = game.roster;
  const humans = game.flyers.filter((f) => !f.isNpc).length;
  on.roomTitle.innerHTML = `Sala <b>${esc(game.roomName)}</b> · ${humans} pessoa(s), ${game.flyers.length - humans} NPC, máx ${r.max}${game.isHost ? ' · <b>você é o dono</b>' : ''}`;
  on.roomPlayers.innerHTML = game.flyers.map((f) => `<span class="chip" style="border-color:${swatch(f)}">${esc(f.isNpc ? f.netName + ' (NPC)' : f === player ? 'Você' : f.netName)}</span>`).join(' ');
  on.hostBox.style.display = game.isHost ? '' : 'none';
  if (document.activeElement !== on.hostCount) on.hostCount.value = r.npcCount;
  if (document.activeElement !== on.hostNpcs) on.hostNpcs.checked = r.npcs;
  on.hostCount.max = r.max - 1;
  on.status.textContent = game.status;
  ui.restart.style.display = game.isHost ? '' : 'none';
  ui.restartWait.style.display = game.isHost ? 'none' : '';
  ui.playStatus.textContent = game.status || (player ? '' : 'Conectando…');
  if (params.has('netdebug')) ui.playStatus.textContent += `  [ws ${game.ws.readyState} · msgs ${game.msgCount || 0} · snaps ${game.snaps.length} · bonecos ${game.flyers.length} · you ${game.youId}]`;
}

// ---------- loop ----------
let fuzzStep = null;
if (params.has('fuzz')) {
  let n = 0;
  fuzzStep = () => {
    n++;
    if (n % 20 === 0) {
      input.pull = Math.random() < 0.35;
      input.release = Math.random() < 0.25;
      input.reel = Math.random() < 0.1;
      input.mouseX = (Math.random() - 0.5) * 0.6;
      input.mouseY = (Math.random() - 0.5) * 0.5;
    }
    if (Math.random() < 0.03) game.desbicar();
    if (!player) return;
    if (n % 300 === 0) chooseKite(KITE_ORDER[(n / 300) % 3]);
    if (n % 420 === 0) chooseLine(LINE_ORDER[(n / 420) % 5]);
    if (!player.hasKite && player.cutTime > 2 && !player.caughtBy) launchOrRelaunch();
  };
}

if (params.has('warp') && !game.online) {
  const steps = Number(params.get('warp')) * 60;
  for (let i = 0; i < steps; i++) {
    if (fuzzStep) fuzzStep();
    game.physicsStep();
    game.events.length = 0;
  }
}

let uiReady = false;
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  game.update(dt, fuzzStep);
  // online: o jogador só existe depois que o servidor manda a lista da sala
  if (!player && game.player) {
    player = game.player;
    base = player.base;
  }
  camera.viewportHeight = innerHeight;
  if (player) {
    if (!uiReady) {
      uiReady = true;
      buildLoadoutUi();
    }
    handleEvents();
    updateCamera(dt);
    game.render(camera, dt);
    updateSparks();
    world.followShadow(base);
    updateHud(dt);
  }
  updateOnlineUi();
  if (player) {
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, innerWidth, innerHeight);
    renderer.render(scene, camera);
    renderZoomView();
    requestAnimationFrame(frame);
  } else {
    // entrando na sala: sem desenhar a cena pesada, só esperando o servidor
    setTimeout(frame, 100);
  }
}
requestAnimationFrame(frame);