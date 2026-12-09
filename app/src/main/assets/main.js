'use strict';
// Drawing, touch, sound, menus and wifi glue. Game rules live in sim.js.

const $ = id => document.getElementById(id);
const cv = $('c'), g = cv.getContext('2d', { alpha: false });
const COL = ['#2f8bff', '#f23d3d'], GLOW = ['#9fd0ff', '#ffb0a0'];
const VH = 600, GY = 470; // view height in game units, and where the ground is drawn
let VW = 1067, SC = 1;
function resize() {
  const h = Math.min(innerHeight * (devicePixelRatio || 1), 810); // cap resolution so slow phones keep up
  cv.height = Math.round(h); cv.width = Math.round(h * innerWidth / innerHeight);
  SC = cv.height / VH; VW = cv.width / SC;
  g.lineCap = g.lineJoin = 'round';
  layout();
}
addEventListener('resize', resize);

// ---------- saved settings ----------
const load = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked: setting just is not kept */ } };
let immortal = load('imm', '0') === '1', sound = load('snd', '1') === '1', hero = idx(+load('hero', '0'), HEROES.length);

// ---------- sound (made in code, no files) ----------
let ac = null, noise = null;
function audioOn() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
  const C = window.AudioContext || window.webkitAudioContext;
  if (!C) return;
  ac = new C(); noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
const lastSnd = {};
function tone(type, f0, f1, dur, vol, delay) {
  const t = ac.currentTime + (delay || 0), o = ac.createOscillator(), v = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(.001, t + dur);
  o.connect(v); v.connect(ac.destination); o.start(t); o.stop(t + dur);
}
function hiss(f, dur, vol, type, f1) {
  const t = ac.currentTime, s = ac.createBufferSource(), b = ac.createBiquadFilter(), v = ac.createGain();
  s.buffer = noise; s.loop = true; b.type = type || 'bandpass'; b.frequency.setValueAtTime(f, t);
  if (f1) b.frequency.exponentialRampToValueAtTime(f1, t + dur);
  v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(.001, t + dur);
  s.connect(b); b.connect(v); v.connect(ac.destination); s.start(t); s.stop(t + dur);
}
const SND = {
  swing: () => hiss(1800, .12, .15, 'bandpass', 600), swing2: () => { hiss(1400, .16, .22, 'bandpass', 400); tone('triangle', 300, 120, .12, .1); },
  hit: () => { hiss(900, .08, .3); tone('square', 180, 60, .09, .12); },
  die: () => { hiss(400, .2, .25, 'lowpass'); tone('sawtooth', 220, 40, .2, .1); }, jump: () => tone('sine', 260, 520, .12, .12),
  dash: () => hiss(800, .2, .25, 'bandpass', 3000), spin: () => hiss(1200, .14, .22, 'bandpass', 2500),
  charge: () => tone('sawtooth', 110, 700, .35, .1), beam: () => { tone('sawtooth', 320, 90, .85, .16); hiss(2500, .85, .25, 'lowpass', 500); },
  slam: () => { tone('sine', 140, 28, .6, .5); hiss(700, .5, .5, 'lowpass', 80); }, cut: () => { hiss(5000, .1, .2, 'highpass'); tone('triangle', 1900, 700, .1, .08); },
  boom: () => { tone('sine', 180, 25, .9, .5); hiss(1500, .8, .5, 'lowpass', 60); }, hurt: () => tone('square', 140, 70, .16, .16),
  ready: () => { tone('sine', 880, 880, .12, .08); tone('sine', 1320, 1320, .18, .08, .09); }, no: () => tone('square', 110, 100, .08, .06),
  lv: () => [523, 659, 784, 1046].forEach((f, i) => tone('triangle', f, f, .22, .12, i * .09)), over: () => [400, 320, 240, 160].forEach((f, i) => tone('sawtooth', f, f * .9, .35, .1, i * .22)),
  roar: () => { tone('sawtooth', 110, 55, 1, .22); hiss(350, 1, .35, 'lowpass', 120); }, quake: () => { tone('sine', 90, 25, .7, .55); hiss(500, .6, .5, 'lowpass', 60); },
  fire: () => { hiss(700, .35, .3, 'lowpass', 250); tone('sawtooth', 180, 70, .3, .07); }, zap: () => { hiss(4500, .22, .25, 'highpass'); tone('square', 1500, 180, .18, .06); },
  ice: () => { tone('triangle', 1700, 2600, .35, .09); hiss(6500, .45, .22, 'highpass'); }, pick: () => [660, 990, 1320].forEach((f, i) => tone('sine', f, f, .12, .1, i * .06)),
  tp: () => { tone('sine', 1500, 150, .3, .1); hiss(3000, .25, .12, 'bandpass', 600); }, pad: () => tone('sine', 220, 1000, .25, .15),
  boss: () => [196, 185, 175, 98].forEach((f, i) => tone('sawtooth', f, f * .95, .5, .13, i * .3)), throw: () => hiss(2600, .12, .2, 'bandpass', 1100),
};
function sfx(n) {
  if (!sound || !ac || ac.state !== 'running' || mode === 'menu') return;
  const now = performance.now();
  if (now - (lastSnd[n] || 0) < 45) return;
  lastSnd[n] = now; SND[n]();
}
const buzz = ms => { try { if (navigator.vibrate && mode !== 'menu') navigator.vibrate(ms); } catch (e) { /* no vibration motor */ } };

// ---------- heroes as shown: button icon, short name, full name ----------
const MV = {
  spin: ['🌀', 'CYCLONE', 'CYCLONE KICK'], beam: ['⚡', 'KI BEAM', 'KI BEAM'], slam: ['💥', 'SLAM', 'METEOR SLAM'], nova: ['☀️', 'NOVA', 'SUPERNOVA'],
  whirl: ['🌪️', 'WHIRL', 'WHIRLWIND'], wave: ['🌙', 'CRESCENT', 'CRESCENT WAVES'], rise: ['🐉', 'RISE', 'RISING DRAGON'], moon: ['⚔️', 'MOON CUT', 'MOON CUT'],
  frost: ['❄️', 'FROST', 'FROST NOVA'], fire: ['🔥', 'FIREBALL', 'FIREBALL'], chain: ['🌩️', 'THUNDER', 'CHAIN LIGHTNING'], meteor: ['☄️', 'METEORS', 'METEOR STORM'],
  star: ['✴️', 'SHURIKEN', 'SHURIKEN'], clone: ['👥', 'CLONES', 'SHADOW CLONES'], smoke: ['💨', 'SMOKE', 'SMOKE BOMB'], storm: ['🌑', 'STORM', 'SHADOW STORM'],
  quake: ['🌋', 'QUAKE', 'QUAKE'], hammer: ['🔨', 'HAMMER', 'HAMMER THROW'], charge: ['🐂', 'CHARGE', 'BULL CHARGE'], shatter: ['⛰️', 'SHATTER', 'EARTHSHATTER'],
};
const HERO_INFO = [['👊', 'Fists, kicks and energy blasts'], ['🗡️', 'Sword master, long reach'], ['🧙', 'Big magic from far away, less HP'], ['🥷', 'Fastest, triple jump, 5-hit combo'], ['🔨', 'Most HP, slow, huge hammer hits']];
const ATK_ICON = ['👊', '🗡️', '✨', '🔪', '🔨'];
const ITEM = [['❤️', '#ff4d6d', '+50 HP'], ['⚡', '#46c8ff', 'SKILLS READY!'], ['💪', '#ff9a1a', 'FURY x2 DAMAGE']];

// ---------- state ----------
let S, me = 0, mode = 'menu', paused = false, inp = newInput(); // mode: menu | solo | host | client
let camX = W / 2, shake = 0, flash = 0, fxs = [], corpses = [], banner = null, streak = 0, streakT = 0, chain = 0, chainT = 0, clock = 0, dark = 0, tip = '', hitstop = 0;
let shownMap = null, oldMap = null, mapT = 0, stickUp = false;
let linked = false, sendT = 0, heardAt = 0;

function startGame(m, i) {
  mode = m; me = i; paused = false; inp = newInput(); fxs = []; corpses = []; streak = chain = 0; shake = flash = dark = hitstop = 0; touches.clear();
  S = newSim(m !== 'client', m === 'menu' || immortal, onEv, m === 'client' ? 0 : hero);
  if (m === 'client' || (m === 'host' && linked)) S.players.push(newPlayer(1, m === 'client' ? hero : 0));
  if (m === 'menu') { setLv(S, 3); S.players.push(newPlayer(1, (hero + 1 + Math.floor(Math.random() * 4)) % HEROES.length)); }
  else banner = { s: 'FIGHT!', t: 1.4 };
  camX = S.players[me].x; shownMap = S.map; mapT = 0;
  heardAt = performance.now();
}
function show(id) { for (const e of document.querySelectorAll('.screen')) e.classList.toggle('show', e.id === id); }

// ---------- things that happen in the game -> effects ----------
function add(o) { if (fxs.length < 500) { o.t = 0; fxs.push(o); } }
function sparks(x, y, n, col, sp, size) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.28, v = sp * (.3 + Math.random() * .7);
    add({ k: 'p', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - sp * .2, d: .3 + Math.random() * .35, col, r: size || 3 });
  }
}
const isMine = ev => ev.pid === me;
// combo looks per hero: a pose style per hit, and the swoosh arc [from angle, to angle, radius]
const STYLES = [['jab', 'cross', 'kick', 'upper'], ['slash', 'back', 'thrust', 'cleave'], ['slash', 'back', 'cast'], ['jab', 'cross', 'jab', 'cross', 'kick'], ['swing', 'upper', 'cleave']];
const ARC = { jab: [-.35, .3, 70], cross: [-.3, .45, 72], kick: [.9, -.25, 82], upper: [1.3, -1.4, 82], slash: [-1.6, .8, 100], back: [.8, -1.5, 100], thrust: [-.1, .1, 130], cleave: [-2.3, 1.1, 118], cast: [-.2, .2, 60], swing: [-1.3, .9, 112] };
const styleOf = (h, c) => (STYLES[h] && STYLES[h][c]) || 'upper';

function onEv(ev) {
  const col = COL[ev.pid] || '#fff', glow = GLOW[ev.pid] || '#fff', vol = Math.abs((ev.x || camX) - camX) < VW * .7;
  const Sh = v => { if (vol) shake = Math.max(shake, v); };
  const snd = n => { if (vol) sfx(n); };
  switch (ev.e) {
    case 'act': {
      const a = ev.a;
      if (a === 'dash' || a === 'charge') { snd('dash'); add({ k: 'ring', x: ev.x, y: ev.y - 45, r0: 10, r1: 60, d: .25, col: glow }); }
      if (a === 'beam' || a === 'nova' || a === 'meteor' || a === 'chain') snd('charge');
      if (LIFT[a]) { snd('jump'); add({ k: 'ring', x: ev.x, y: ev.y, r0: 10, r1: 110, d: .3, col: glow, flat: 1 }); }
      if (a === 'storm' || a === 'moon') { snd('charge'); add({ k: 'ring', x: ev.x, y: ev.y - 50, r0: 300, r1: 10, d: .4, col: glow }); }
      if (MV[a]) add({ k: 'num', x: ev.x, y: ev.y - 130, d: 1.1, s: MV[a][2], col: glow, size: 24 });
      break;
    }
    case 'jump': snd('jump'); add({ k: 'ring', x: ev.x, y: ev.y, r0: 5, r1: 40, d: .22, col: '#fff', flat: 1 }); break;
    case 'pad': snd('pad'); add({ k: 'ring', x: ev.x, y: ev.y, r0: 10, r1: 90, d: .35, col: '#3dff8a', flat: 1, w: 10 }); sparks(ev.x, ev.y - 10, 8, '#3dff8a', 300); break;
    case 'swing': {
      const A = ARC[styleOf(ev.h, ev.c)];
      snd(ev.fin ? 'swing2' : 'swing');
      add({ k: 'arc', x: ev.x + ev.f * 12, y: ev.y - 60, f: ev.f, a0: A[0], a1: A[1], r: A[2] * (ev.fin ? 1.25 : 1), d: .2, col: glow, w: ev.fin ? 26 : 17 });
      if (ev.fin) { Sh(5); add({ k: 'ring', x: ev.x + ev.f * 80, y: ev.y - 60, r0: 10, r1: 90, d: .25, col: '#fff', w: 6 }); }
      break;
    }
    case 'spin': snd('spin'); add({ k: 'ring', x: ev.x, y: ev.y - 50, r0: 60, r1: 165, d: .22, col: glow }); break;
    case 'whirl': snd('spin'); add({ k: 'ring', x: ev.x, y: ev.y - 50, r0: 40, r1: 130, d: .18, col: glow }); break;
    case 'beam': snd('beam'); Sh(9); if (isMine(ev)) buzz(60); break;
    case 'slam': {
      const s = ev.s || 1;
      snd('slam'); Sh(22 * s); flash = Math.max(flash, .25 * s); if (isMine(ev)) buzz(90);
      add({ k: 'ring', x: ev.x, y: ev.y, r0: 20, r1: 440 * s, d: .5, col: glow, flat: 1, w: 16 }); add({ k: 'ring', x: ev.x, y: ev.y, r0: 10, r1: 300 * s, d: .4, col: '#fff', flat: 1, w: 8 });
      add({ k: 'crack', x: ev.x, y: ev.y, d: 1.6, seed: Math.random() * 99, col });
      for (let i = 0; i < 36 * s; i++) add({ k: 'p', x: ev.x + (Math.random() - .5) * 600 * s, y: ev.y - 4, vx: (Math.random() - .5) * 200, vy: -200 - Math.random() * 500, d: .7, col: i % 3 ? '#5a4636' : glow, r: 5 });
      break;
    }
    case 'cut': snd('cut'); Sh(5); add({ k: 'cut', x: ev.x, y: ev.y - 45, a: ev.i * 2.4, d: .45, col: glow }); sparks(ev.x, ev.y - 45, 4, '#fff', 400); break;
    case 'boom': snd('boom'); Sh(26); flash = .6; if (isMine(ev)) buzz(140); add({ k: 'ring', x: ev.x, y: ev.y - 45, r0: 30, r1: 700, d: .6, col: glow, w: 22 }); break;
    case 'charge': snd('charge'); break;
    case 'throw': snd('throw'); break;
    case 'cast': snd('swing2'); add({ k: 'ring', x: ev.x + ev.f * 45, y: ev.y - 62, r0: 5, r1: 50, d: .2, col: glow }); break;
    case 'sheath': snd('charge'); add({ k: 'ring', x: ev.x, y: ev.y - 50, r0: 500, r1: 20, d: .8, col: '#fff', w: 4 }); break;
    case 'moon': snd('boom'); snd('cut'); Sh(24); flash = .7; if (isMine(ev)) buzz(150); add({ k: 'moon', x: ev.x, y: ev.y - 60, d: .8, col: glow }); break;
    case 'frost':
      snd('ice'); Sh(8); add({ k: 'ring', x: ev.x, y: ev.y - 40, r0: 20, r1: 340, d: .45, col: '#bff0ff', w: 14 });
      for (let i = 0; i < 24; i++) add({ k: 'p', x: ev.x + (Math.random() - .5) * 600, y: ev.y - Math.random() * 160, vx: 0, vy: -100, d: .6, col: i % 2 ? '#fff' : '#9fe3ff', r: 4 });
      break;
    case 'bolt': snd('zap'); Sh(6); add({ k: 'bolt', x: ev.x, y: ev.y, d: .3, seed: Math.random() * 99, col: glow }); sparks(ev.x, ev.y - 40, 6, '#fff', 400); break;
    case 'clone': snd('dash'); break;
    case 'poof': snd('dash'); for (let i = 0; i < 20; i++) add({ k: 'p', x: ev.x + (Math.random() - .5) * 120, y: ev.y - Math.random() * 100, vx: (Math.random() - .5) * 300, vy: -Math.random() * 200, d: .6, col: '#8a8a96', r: 8 }); break;
    case 'spike': snd('hit'); Sh(8); add({ k: 'spike', x: ev.x, y: ev.y, d: .7, col: glow }); break;
    case 'zboom': {
      const big = ev.r > 300;
      snd(big ? 'boom' : 'fire'); Sh(big ? 24 : 10); if (big) { flash = Math.max(flash, .5); if (isMine(ev)) buzz(120); }
      const c = ev.k === 'nova' ? glow : '#ff8a2a';
      add({ k: 'ring', x: ev.x, y: ev.y, r0: 10, r1: ev.r, d: .45, col: c, w: big ? 24 : 14 }); add({ k: 'blast', x: ev.x, y: ev.y, r: ev.r * .75, d: .35, col: c });
      sparks(ev.x, ev.y, big ? 30 : 12, c, big ? 700 : 400, 5);
      break;
    }
    case 'zhit': sparks(ev.x, ev.y, 5, glow, 300); break;
    case 'hit': {
      snd('hit'); if (isMine(ev)) Sh(3); sparks(ev.x, ev.y, 4, glow, 320);
      add({ k: 'flash', x: ev.x, y: ev.y, d: .12, r: 22 + Math.min(40, ev.d / 4) });
      add({ k: 'num', x: ev.x + (Math.random() - .5) * 30, y: ev.y - 25, d: .6, s: '' + ev.d, col: '#fff', big: ev.d > 100 });
      const en = S.enemies.find(q => q.id === ev.id); if (en) en.fl = .1;
      if (isMine(ev)) { chain++; chainT = 1.2; if (ev.d >= 30) hitstop = Math.max(hitstop, .045 + Math.min(.06, ev.d / 5000)); }
      break;
    }
    case 'die': {
      const T = TYPES[ev.ty] || TYPES[0];
      snd('die'); sparks(ev.x, ev.y - 50, 8, '#111', 380, 4);
      if (T.fly || ev.ty === 6) for (let i = 0; i < (T.boss ? 50 : 10); i++) add({ k: 'p', x: ev.x + (Math.random() - .5) * 60 * T.s, y: ev.y - Math.random() * 80 * T.s, vx: (Math.random() - .5) * 700, vy: -Math.random() * 600, d: .9, col: i % 3 ? '#111' : '#7a3cff', r: 6 });
      else ragdoll(ev);
      if (T.boss) { sfx('boom'); Sh(26); flash = .7; banner = { s: 'BOSS DEFEATED!', t: 2.5 }; add({ k: 'ring', x: ev.x, y: ev.y - 80, r0: 30, r1: 600, d: .7, col: '#ffd23c', w: 20 }); }
      if (isMine(ev)) { streak++; streakT = 2.5; add({ k: 'num', x: S.players[me].x, y: S.players[me].y - 120, d: .7, s: '+' + T.heal, col: '#5dff7a' }); }
      break;
    }
    case 'ph': {
      const p = S.players[ev.pid];
      if (!p) break;
      p.flash = .25; snd('hurt'); sparks(ev.x, ev.y - 60, 6, col, 300);
      if (isMine(ev)) { Sh(10); buzz(35); p.vx = ev.dir * 320; p.inv = .5; if (!S.immortal) flash = Math.max(flash, .12); }
      break;
    }
    case 'lv': sfx('lv'); banner = { s: 'ROUND ' + ev.lv, sub: ev.lv % 5 ? MAPS[mapOf(ev.lv)].n : 'BOSS ROUND!', t: 2.4 }; break;
    case 'boss': sfx('boss'); Sh(14); flash = .4; banner = { s: TYPES[ev.ty].n, sub: 'BOSS FIGHT', t: 2.6, col: '#ff5a4a' }; break;
    case 'batk': {
      const T = TYPES[ev.ty];
      add({ k: 'warn', x: ev.x, y: ev.y - (T.h || 100) - 40, d: .55 });
      if ((ev.ty === 4 && ev.m === 2) || (ev.ty === 8 && ev.m === 0)) { snd('roar'); Sh(8); add({ k: 'ring', x: ev.x, y: ev.y - 100, r0: 40, r1: 260, d: .5, col: '#fff', w: 5 }); }
      if (ev.ty === 5 && ev.m === 0) snd('fire');
      break;
    }
    case 'quake':
      snd('quake'); Sh(18); if (vol) buzz(60);
      add({ k: 'ring', x: ev.x, y: ev.y, r0: 20, r1: 260, d: .45, col: '#d9b48a', flat: 1, w: 14 }); add({ k: 'crack', x: ev.x, y: ev.y, d: 1.2, seed: Math.random() * 99, col: '#2a1a12' });
      for (let i = 0; i < 20; i++) add({ k: 'p', x: ev.x + (Math.random() - .5) * 300, y: ev.y - 4, vx: (Math.random() - .5) * 200, vy: -200 - Math.random() * 400, d: .7, col: '#6a523e', r: 6 });
      break;
    case 'summon': snd('tp'); add({ k: 'ring', x: ev.x, y: ev.y + 20, r0: 20, r1: 160, d: .6, col: '#b05cff', flat: 1, w: 10 }); break;
    case 'tp': snd('tp'); add({ k: 'ring', x: ev.x, y: ev.y - 80, r0: 90, r1: 5, d: .35, col: '#b05cff', w: 8 }); sparks(ev.x, ev.y - 80, 12, '#7a3cff', 350, 5); break;
    case 'pick': {
      const I = ITEM[ev.k] || ITEM[0];
      sfx('pick'); add({ k: 'ring', x: ev.x, y: ev.y - 30, r0: 10, r1: 90, d: .35, col: I[1], w: 8 }); sparks(ev.x, ev.y - 30, 12, I[1], 350, 4);
      add({ k: 'num', x: ev.x, y: ev.y - 110, d: 1.2, s: I[2], col: I[1], size: 26 });
      break;
    }
    case 'down': banner = { s: isMine(ev) ? 'YOU ARE DOWN' : 'FRIEND IS DOWN! GO CLOSE', t: 2 }; break;
    case 'up': sfx('lv'); banner = { s: isMine(ev) ? 'BACK UP!' : 'FRIEND IS BACK!', t: 1.4 }; break;
    case 'over': if (mode !== 'menu') gameOver(); break;
  }
}
function gameOver() {
  sfx('over'); paused = false; banner = null;
  const best = Math.max(+load('best', '0') || 0, S.kills);
  if (!S.immortal) save('best', best);
  $('overT').textContent = `Round ${S.lv} · ${S.kills} kills` + (S.players.length > 1 ? ` (blue ${S.players[0].kills}, red ${S.players[1].kills})` : '') + ` · best ${best}`;
  $('bAgain').style.display = mode === 'client' ? 'none' : '';
  show('over');
  if (mode === 'client') $('overT').textContent += ' · host can restart';
}

// ---------- stickman skeleton ----------
// Pose = 9 angles: lean, arm A upper/lower, arm B upper/lower, leg A upper/lower, leg B upper/lower.
// 0 = straight down, positive = forward.
const LEN = { leg: 24, arm: 19, torso: 33, head: 12 };
const mix = (a, b, k) => a + (b - a) * k;
const lerpP = (A, B, k) => A.map((v, i) => mix(v, B[i], k));
// combo poses: [wind-up, strike]
const STY = {
  jab: [[0, -.4, 2.2, .3, 2, .5, -.1, -.3, -.5], [.25, 1.6, 1.6, .2, 2.1, .7, .1, -.5, -.7]],
  cross: [[0, .3, 2, -.5, 2.2, .4, 0, -.3, -.6], [.35, -.2, 2, 1.65, 1.6, .8, .1, -.6, -.8]],
  kick: [[-.2, .8, 2.2, -.5, .6, .3, -.2, .8, -1.6], [-.45, 1.2, 2.2, -.8, .3, -.1, -.2, 1.7, 1.65]],
  upper: [[.35, -.6, .3, .4, 2, .9, -.2, -.6, -1.2], [-.15, 2.8, 3, .2, 1.8, .1, -.1, -.4, -.5]],
  slash: [[-.1, 2.8, 3.1, .2, 1.8, .4, 0, -.3, -.5], [.35, 1.2, .9, -.3, 1.5, .8, .1, -.6, -.9]],
  back: [[.35, 1.2, .9, -.3, 1.5, .8, .1, -.6, -.9], [-.1, 2.6, 2.9, .3, 1.8, .5, 0, -.4, -.6]],
  thrust: [[-.1, -.8, 1, .4, 1.8, .4, 0, -.3, -.6], [.45, 1.57, 1.57, -.6, .2, 1, .2, -.8, -1]],
  cleave: [[-.3, 3, 3.1, 2.9, 3, .9, -.6, .2, -1.4], [.6, 1, .7, 1, .7, 1.1, -.3, -.7, -1.3]],
  cast: [[-.1, -.6, .4, -.4, .6, .4, 0, -.3, -.5], [.2, 1.6, 1.6, 1.5, 1.6, .6, 0, -.4, -.6]],
  swing: [[-.25, -1.7, -1.3, -1.5, -1.2, .4, 0, -.4, -.6], [.35, 1.5, 1.7, 1.4, 1.6, .8, .1, -.6, -.8]],
};
const runLegs = (w, e) => { const q = Math.sin(w); return [q * e, q * e - (.5 + .5 * Math.cos(w)) * 1.1, -q * e, -q * e - (.5 - .5 * Math.cos(w)) * 1.1]; };
function poseFor(o, kind) { // kind: 'p' player, 'e' enemy
  const w = o.walk || 0;
  if (o.down) return [1.5, 1.3, 1.6, 1.7, 1.4, -1.5, -1.5, -1.35, -1.7];
  const a = kind === 'p' ? o.act : o.st === 1 ? 'atk' : o.st >= 2 ? 'stun' : null, t = o.t;
  if (kind === 'p' && isBasic(a)) {
    const C = HEROES[o.hero].combo[+a[1]], s = STY[styleOf(o.hero, +a[1])];
    if (C) return lerpP(s[0], s[1], t < C[1] ? Math.pow(t / C[1], 2) : 1);
  }
  const L = LIFT[a];
  switch (a) {
    case 'dash': return [.9, -1.2, -1.0, -1.5, -1.2, .6, -.6, -.9, -1.5];
    case 'spin': case 'whirl': return [0, 1.6, 1.6, -1.6, -1.6, .5, -.1, -.4, -.9];
    case 'beam': return t < .35 ? [.1, -.7, .5, -.5, .6, .7, -.1, -.6, -1] : [.2, 1.5, 1.55, 1.6, 1.55, .8, 0, -.8, -.9];
    case 'slam': case 'shatter': return t < L[2] ? [-.2, 2.8, 3, 2.6, 2.9, 1.2, -.5, .6, -1.2] : t < L[3] + .02 ? [.7, .3, .1, .6, .2, -.3, -.8, -.6, -1.2] : [.6, .3, .2, -1.2, -1, 1.4, -.2, -.2, -1.6];
    case 'nova': return t < 1.05 ? [-.1, 2.9, 3.1, 2.9, 3.1, .6, -.4, -.2, -.9] : t < 1.45 ? [.5, 1.3, 1.1, 1.2, 1, .4, -.2, -.6, -1] : [.6, .3, .2, -1.2, -1, 1.4, -.2, -.2, -1.6];
    case 'storm': return t < ULT_T0 ? [-.1, 2.5, 2.8, -.5, -.6, .4, -.1, -.4, -.7] : [.6, 1.6, 1.4, -1.3, -1.1, 1, 0, -.9, -1.3];
    case 'wave': return t < .12 ? STY.slash[0] : t < .25 ? STY.slash[1] : t < .38 ? STY.back[0] : STY.back[1];
    case 'rise': return t < .35 ? STY.upper[1] : t < .5 ? STY.cleave[0] : STY.cleave[1];
    case 'moon': return t < 1 ? [.5, .6, -.6, .5, -.4, 1, -.4, -.8, -1.5] : [.6, 1.4, 1.4, -1.2, -1, 1.3, 0, -1, -1.4];
    case 'frost': return t < .25 ? [-.1, 2.7, 3, 2.7, 3, .4, 0, -.3, -.5] : [.2, 1.6, 1.6, -1.6, -1.6, .8, 0, -.8, -1];
    case 'fire': return t < .25 ? STY.cast[0] : STY.cast[1];
    case 'chain': case 'meteor': { const b = Math.sin(clock * 9) * .1; return [b, 2.9, 3.1, 2.6 + b, 2.9, .4, 0, -.3, -.5]; }
    case 'star': return Math.floor(t / .14) % 2 ? STY.cross[1] : STY.jab[1];
    case 'clone': case 'smoke': return [.4, 1.2, 2.6, 1.2, 2.6, .9, -.6, -.6, -1.4];
    case 'quake': return t < .45 ? STY.cleave[0] : STY.cleave[1];
    case 'hammer': return t < .2 ? STY.swing[0] : STY.cast[1];
    case 'charge': return [.8, -.5, 1.4, -.6, 1.3].concat(runLegs(w, 1));
    case 'atk': return t < .34 ? [-.2, .6, 1.8, -1.3, .2, .4, 0, -.4, -.6] : [.35, .5, 1.6, 1.6, 1.6, .8, .1, -.6, -.9];
    case 'stun': return [-.5, 1, 1.4, .8, 1.3, .3, -.2, -.1, -.6];
  }
  if (!o.ground && Math.abs(o.vy || 0) > 60)
    return o.vy < 0 ? [.1, 2.2, 2.6, -.8, -.2, .9, -.4, -.1, -.9] : [0, 2.3, 2.6, -2.2, -2.6, .5, .1, -.4, -.8];
  if (Math.abs(o.vx || 0) > 40) { const q = Math.sin(w) * .9; return [.28, -q, -q + 1.2, q, q + 1.2].concat(runLegs(w, .9)); }
  const b = Math.sin(clock * 3.2 + (o.id || 0)) * .07;
  return [.08 + b * .5, .45 + b, 2 + b, .2 - b, 1.9 - b, .4, 0, -.25, -.45];
}
// Returns 11 points around the feet, facing right.
function skeleton(P, L) {
  L = L || LEN;
  const ext = (x, y, l, a) => [x + l * Math.sin(a), y + l * Math.cos(a)];
  const hip = [0, 0], kA = ext(0, 0, L.leg, P[5]), fA = ext(kA[0], kA[1], L.leg, P[6]), kB = ext(0, 0, L.leg, P[7]), fB = ext(kB[0], kB[1], L.leg, P[8]);
  const neck = [L.torso * Math.sin(P[0]), -L.torso * Math.cos(P[0])], head = [neck[0] + L.head * Math.sin(P[0]), neck[1] - L.head * Math.cos(P[0])];
  const sh = [neck[0] * .88, neck[1] * .88];
  const eA = ext(sh[0], sh[1], L.arm, P[1]), hA = ext(eA[0], eA[1], L.arm, P[2]), eB = ext(sh[0], sh[1], L.arm, P[3]), hB = ext(eB[0], eB[1], L.arm, P[4]);
  const low = Math.max(4, fA[1], fB[1]);
  const pts = [hip, neck, head, eA, hA, eB, hB, kA, fA, kB, fB];
  for (const p of pts) p[1] -= low;
  return pts;
}
const BONES = [[0, 1], [1, 3], [3, 4], [1, 5], [5, 6], [0, 7], [7, 8], [0, 9], [9, 10]];
function drawBones(pts, col, w, headR) {
  g.strokeStyle = g.fillStyle = col; g.lineWidth = w;
  g.beginPath();
  for (const [a, b] of BONES) { g.moveTo(pts[a][0], pts[a][1]); g.lineTo(pts[b][0], pts[b][1]); }
  g.stroke();
  g.beginPath(); g.arc(pts[2][0], pts[2][1], headR, 0, 6.3); g.fill();
}
function ease(o, want, dt, sp) {
  if (!o.pose || o.pose.length !== want.length) o.pose = want.slice();
  else for (let i = 0; i < want.length; i++) o.pose[i] += (want[i] - o.pose[i]) * Math.min(1, dt * sp);
}
function animate(o, kind, dt) {
  o.walk = (o.walk || 0) + Math.abs(o.vx || 0) * dt * .042;
  ease(o, poseFor(o, kind), dt, kind === 'p' && o.act ? 30 : 22);
}

// Dead enemies fall apart like a doll.
function ragdoll(ev) {
  if (corpses.length > 22) corpses.shift();
  const T = TYPES[ev.ty] || TYPES[0], e = { ground: true, vx: 0, st: 2, t: 0 };
  const pts = skeleton(poseFor(e, 'e')).map(p => {
    const x = ev.x + p[0] * T.s * ev.f, y = ev.y + p[1] * T.s, k = .5 + Math.random() * .9;
    return { x, y, px: x - (ev.vx * k + (Math.random() - .5) * 120) / 60, py: y - ((ev.vy || -200) * k) / 60 };
  });
  const len = BONES.concat([[1, 2], [0, 2]]).map(([a, b]) => [a, b, Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y)]);
  corpses.push({ pts, len, t: 0, s: T.s });
}
let rdAcc = 0;
function stepCorpses(dt) {
  rdAcc = Math.min(rdAcc + dt, .05);
  while (rdAcc >= 1 / 60) {
    rdAcc -= 1 / 60;
    for (const c of corpses) {
      c.t += 1 / 60;
      for (const p of c.pts) {
        const vx = (p.x - p.px) * .985, vy = (p.y - p.py) * .985 + .55, oy = p.y;
        p.px = p.x; p.py = p.y; p.x += vx; p.y += vy;
        let fl = 0;
        for (const q of S.map.plats) if (p.x > q.x && p.x < q.x + q.w && oy <= q.y + 2 && p.y >= q.y) fl = q.y;
        if (p.y > fl) { p.y = fl; p.py = p.y + vy * .3; p.px = p.x - vx * .6; }
      }
      for (let n = 0; n < 3; n++) for (const [a, b, l] of c.len) {
        const A = c.pts[a], B = c.pts[b], dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy) || 1, k = (d - l) / d / 2;
        A.x += dx * k; A.y += dy * k; B.x -= dx * k; B.y -= dy * k;
      }
    }
  }
  corpses = corpses.filter(c => c.t < 2.2);
}

// ---------- world: one look per map ----------
const THEMES = [
  { sky: ['#ffe9b8', '#ff9d6c'], far: '#c9605a', top: '#54413a', dirt: '#3a2c28', sun: 'rgba(255,255,255,.75)', style: 0 },
  { sky: ['#eaf8ff', '#9fd3ef'], far: '#5f8fb5', top: '#f4fbff', dirt: '#7f9db3', sun: 'rgba(255,255,255,.9)', style: 1, snow: 1 },
  { sky: ['#fff1c4', '#ffbf6b'], far: '#c98a46', top: '#e4bb72', dirt: '#a97a42', sun: 'rgba(255,248,215,.95)', style: 2 },
  { sky: ['#2a0b10', '#a3301c'], far: '#1c0809', top: '#4a2a22', dirt: '#1f1210', sun: 'rgba(255,110,40,.7)', style: 1, ember: 1, lava: 1 },
  { sky: ['#0b0826', '#4a2a7a'], far: '#170f3a', top: '#38305a', dirt: '#1b1830', sun: 'rgba(235,235,255,.9)', style: 3, neon: 1 },
  { sky: ['#180404', '#6a1111'], far: '#2a0707', top: '#5a2a2a', dirt: '#261010', sun: 'rgba(255,70,50,.55)', style: 4, ember: 1 },
];
const themeOf = m => THEMES[MAPS.indexOf(m)] || THEMES[0];
const tri = u => Math.abs(((u % 2) + 2) % 2 - 1);
const hash = i => { const s = Math.sin(i * 127.1) * 43758.5; return s - Math.floor(s); };
function drawWorld(th, x0) {
  const gr = g.createLinearGradient(0, 0, 0, GY);
  gr.addColorStop(0, th.sky[0]); gr.addColorStop(1, th.sky[1]);
  g.fillStyle = gr; g.fillRect(0, 0, VW, VH);
  g.fillStyle = th.sun; g.beginPath(); g.arc(VW * .68 - x0 * .02, 150, 62, 0, 6.3); g.fill();
  for (let l = 0; l < 3; l++) {
    const par = .1 + l * .16, off = x0 * par, base = GY - 130 + l * 55;
    g.fillStyle = th.far; g.globalAlpha = .22 + l * .13;
    if (th.style >= 3) { // city blocks or arena pillars
      const step = th.style === 3 ? 95 - l * 10 : 230, s0 = Math.floor(off / step) - 1;
      for (let i = s0; i < s0 + VW / step + 3; i++) {
        const x = i * step - off, hgt = th.style === 3 ? 90 + hash(i + l * 50) * 230 : 300 - l * 40, bw = th.style === 3 ? step - 10 : 46 - l * 8;
        g.fillRect(x, base + 40 - hgt, bw, hgt + 200);
        if (th.style === 4) { g.fillRect(x - 9, base + 40 - hgt, bw + 18, 14); g.fillRect(x - 9, base + 26, bw + 18, 14); }
        if (th.style === 3 && l === 2) {
          g.fillStyle = hash(i) > .5 ? '#ff5fd2' : '#ffd86b';
          for (let wy = base + 60 - hgt; wy < base + 20; wy += 22) for (let wx = 8; wx < bw - 10; wx += 18) if (hash(i * 31 + wx + wy) > .55) g.fillRect(x + wx, wy, 8, 10);
          g.fillStyle = th.far;
        }
      }
    } else {
      g.beginPath(); g.moveTo(0, VH);
      for (let x = 0; x <= VW + 30; x += 30) {
        const u = (x + off) * .006 + l * 7;
        g.lineTo(x, th.style === 1 ? base + 30 - 150 * tri(u * .55) - 25 * tri(u * 2.3)
          : th.style === 2 ? base + 20 - 35 * Math.sin(u * .7) - 12 * Math.sin(u * 1.9 + l)
            : base - 55 * Math.sin(u) - 26 * Math.sin(u * 2.7 + l) - 8 * Math.sin(u * 7));
      }
      g.lineTo(VW + 30, VH); g.fill();
      if (th.style === 2 && l === 1) for (let i = Math.floor(off / 760) - 1; i < off / 760 + 3; i++) {
        const x = i * 760 - off + 300;
        g.beginPath(); g.moveTo(x - 150, base + 10); g.lineTo(x, base - 130); g.lineTo(x + 150, base + 10); g.fill();
      }
    }
  }
  g.globalAlpha = 1;
}
function weather(th) {
  if (!th.snow && !th.ember) return;
  g.fillStyle = th.snow ? 'rgba(255,255,255,.85)' : 'rgba(255,140,50,.8)';
  for (let i = 0; i < 40; i++) {
    const sp = 30 + hash(i) * 50, x = ((hash(i + 9) * VW + clock * (th.snow ? 25 : -15) * (1 + hash(i + 3)) + Math.sin(clock + i) * 20) % VW + VW) % VW;
    const y = th.snow ? (hash(i + 5) * VH + clock * sp) % VH : VH - (hash(i + 5) * VH + clock * sp) % VH;
    const r = 1.5 + hash(i + 7) * 2.5; g.fillRect(x, y, r, r);
  }
}
function drawGround(th, x0) {
  g.fillStyle = th.dirt; g.fillRect(x0 - 60, 0, VW + 120, VH - GY + 60);
  g.fillStyle = th.top; g.fillRect(x0 - 60, 0, VW + 120, 8);
  if (th.lava) {
    g.strokeStyle = `rgba(255,${120 + Math.sin(clock * 3) * 40 | 0},30,.8)`; g.lineWidth = 3; g.beginPath();
    for (let x = Math.floor(x0 / 160) * 160; x < x0 + VW + 160; x += 160) { g.moveTo(x, 14); g.lineTo(x + 30, 40); g.lineTo(x + 70, 34); g.lineTo(x + 95, 70); }
    g.stroke();
  }
  g.fillStyle = 'rgba(0,0,0,.18)';
  for (let x = Math.floor(x0 / 90) * 90; x < x0 + VW + 90; x += 90) g.fillRect(x, 22 + Math.abs(x * 7 % 40), 34, 7);
  g.fillStyle = 'rgba(30,18,18,.85)'; g.fillRect(-500, -900, 500, 1400); g.fillRect(W, -900, 500, 1400);
}
function drawPlats(th, map, x0, dy) {
  for (const q of map.plats) {
    if (q.x > x0 + VW + 60 || q.x + q.w < x0 - 60) continue;
    const y = q.y + dy;
    g.fillStyle = th.top; g.fillRect(q.x, y, q.w, 8); g.fillStyle = th.dirt; g.fillRect(q.x + 5, y + 8, q.w - 10, 14);
    if (th.neon) { g.fillStyle = q.x % 2 ? '#3ff0ff' : '#ff4fd8'; g.fillRect(q.x, y - 2, q.w, 3); }
    if (th.lava) { g.fillStyle = 'rgba(255,110,30,.7)'; g.fillRect(q.x + 5, y + 20, q.w - 10, 3); }
  }
  for (const x of map.pads) { // jump pads
    const b = Math.abs(Math.sin(clock * 4 + x)) * 3;
    g.fillStyle = '#2b2633'; g.fillRect(x - 32, dy - 8, 64, 9);
    g.fillStyle = '#3dff8a'; g.fillRect(x - 27, dy - 15 - b, 54, 6);
    g.strokeStyle = '#3dff8a'; g.lineWidth = 4; g.globalAlpha = .4 + .4 * Math.sin(clock * 6 + x);
    g.beginPath(); for (const o of [30, 50]) { g.moveTo(x - 14, dy - o); g.lineTo(x, dy - o - 12); g.lineTo(x + 14, dy - o); } g.stroke(); g.globalAlpha = 1;
  }
}

// ---------- enemies ----------
const LB = { 4: { leg: 17, arm: 30, torso: 30, head: 10 }, 7: { leg: 26, arm: 25, torso: 36, head: 9 } };
function bossPose(e) {
  const t = e.t, m = e.st === 1 ? e.m : -1, q = Math.sin(e.walk || 0), moving = Math.abs(e.vx || 0) > 30;
  if (e.ty === 4) { // gorilla: walks on its knuckles
    if (m === 0) return t < .45 ? [.3, 2.8, 3, .2, -.1, .6, -.5, .1, -.6] : [.95, 1.3, .9, .2, -.1, .9, -.3, -.1, -.8];
    if (m === 1) return t < .45 ? [.9, .1, -.2, .1, -.2, 1.4, -1, 1.2, -1.3] : !e.ground ? [.2, 2.7, 2.9, 2.5, 2.8, .7, -.8, -.2, -1] : [1, 1.1, .5, 1.2, .6, 1.2, -.6, .4, -1.2];
    if (m === 2) { if (t < .9) { const k = Math.sin(clock * 25) > 0; return [-.1, k ? 1.9 : 1.2, 2.9, k ? 1.2 : 1.9, 2.9, .3, -.2, -.3, -.4]; } return [1.1, -.9, -.5, -.7, -.4].concat(runLegs(e.walk || 0, 1)); }
    const s = moving ? q : Math.sin(clock * 2) * .08;
    return [.75, .25 + s * .45, -.1 + s * .2, .25 - s * .45, -.1 - s * .2, .3 + s * .5, -.4, .3 - s * .5, -.4];
  }
  // hulk
  if (m === 0) return t < .4 ? [-.15, -.8, 2, .4, 1.8, .5, -.2, -.4, -.6] : [.45, 1.6, 1.55, -.4, 1.2, .9, .1, -.6, -.9];
  if (m === 1) return t < .6 ? [-.2, 2.9, 3, 2.9, 3, .4, -.2, -.4, -.5] : [.5, 1.5, 1.3, 1.4, 1.2, .8, 0, -.6, -.9];
  if (m === 2) return t < .65 ? [-.25, 3, 3.1, 2.8, 3, .5, -.3, -.4, -.6] : [.9, 1.3, .7, 1.2, .6, 1.1, -.5, -.2, -1.2];
  const s = moving ? q : Math.sin(clock * 2) * .05;
  return [.2, .5 + s * .4, 1, .5 - s * .4, 1].concat(moving ? runLegs(e.walk, .6) : [.4, -.2, -.4, -.2]);
}
const DRAWB = {
  4(e, body, dt) { // gorilla king
    ease(e, bossPose(e), dt, 14);
    const pts = skeleton(e.pose, LB[4]), [hip, neck, head] = pts;
    drawBones(pts, body, 12, 13);
    g.save(); g.translate((hip[0] + neck[0]) / 2, (hip[1] + neck[1]) / 2); g.rotate(e.pose[0]); g.beginPath(); g.ellipse(0, 0, 17, 22, 0, 0, 6.3); g.fill(); g.restore();
    g.fillStyle = '#ff2a2a'; g.fillRect(head[0] + 3, head[1] - 3, 7, 4);
    g.fillStyle = '#ffc928'; g.beginPath(); g.moveTo(head[0] - 10, head[1] - 9); g.lineTo(head[0] - 10, head[1] - 22); g.lineTo(head[0] - 5, head[1] - 14); g.lineTo(head[0], head[1] - 24); g.lineTo(head[0] + 5, head[1] - 14); g.lineTo(head[0] + 10, head[1] - 22); g.lineTo(head[0] + 10, head[1] - 9); g.fill();
  },
  7(e, body, dt) { // hulk
    ease(e, bossPose(e), dt, 14);
    const pts = skeleton(e.pose, LB[7]), [hip, neck, head] = pts, col = body === '#111' ? '#17260f' : body;
    drawBones(pts, col, 15, 12);
    g.save(); g.translate((hip[0] + neck[0]) / 2, (hip[1] + neck[1]) / 2 - 6); g.rotate(e.pose[0]); g.beginPath(); g.ellipse(0, 0, 18, 24, 0, 0, 6.3); g.fill(); g.restore();
    g.beginPath(); g.arc(neck[0], neck[1] + 4, 15, 0, 6.3); g.fill();
    g.fillStyle = '#7dff4a'; g.fillRect(head[0] + 2, head[1] - 3, 7, 4);
    if (e.st === 1 && e.m === 1 && e.t < .6) { g.fillStyle = '#6b5240'; g.beginPath(); g.arc((pts[4][0] + pts[6][0]) / 2, (pts[4][1] + pts[6][1]) / 2 - 18, 22, 0, 6.3); g.fill(); }
  },
  5(e, body) { // warlock
    const m = e.st === 1 ? e.m : -1, t = e.t, hem = Math.sin(clock * 5) * 3;
    if (m === 2) g.globalAlpha = t < .45 ? 1 - t / .45 * .9 : Math.min(1, .1 + (t - .45) * 2);
    g.fillStyle = body; g.beginPath(); g.moveTo(-10, -88);
    for (let i = 0; i <= 6; i++) g.lineTo(-34 + i * 11, (i % 2 ? -8 : 0) + hem * (i % 2 ? 1 : -1));
    g.lineTo(12, -88); g.fill();
    g.beginPath(); g.moveTo(-13, -90); g.quadraticCurveTo(-16, -118, 2, -128); g.quadraticCurveTo(17, -116, 15, -90); g.fill();
    g.fillStyle = '#c070ff'; g.fillRect(4, -110, 4, 4); g.fillRect(10, -110, 4, 4);
    const up = m === 1, armA = m === 0 ? [1.5, 1.6] : up ? [2.8, 3] : [.6, 1.4], armB = up ? [2.7, 2.9] : [.3, 1.2];
    const arm = ([a, b]) => { const e1 = [2 + 20 * Math.sin(a), -84 + 20 * Math.cos(a)], h = [e1[0] + 18 * Math.sin(b), e1[1] + 18 * Math.cos(b)]; g.beginPath(); g.moveTo(2, -84); g.lineTo(e1[0], e1[1]); g.lineTo(h[0], h[1]); g.stroke(); return h; };
    g.strokeStyle = body; g.lineWidth = 7; arm(armA); const h = arm(armB);
    g.strokeStyle = '#3a2418'; g.lineWidth = 4; g.beginPath(); g.moveTo(h[0], h[1] + 40); g.lineTo(h[0], h[1] - 50); g.stroke();
    g.fillStyle = '#b05cff'; g.globalAlpha *= .5; g.beginPath(); g.arc(h[0], h[1] - 56, 12 + Math.sin(clock * 8) * 2, 0, 6.3); g.fill();
    g.globalAlpha = Math.min(1, g.globalAlpha * 2); g.fillStyle = '#f0d0ff'; g.beginPath(); g.arc(h[0], h[1] - 56, 6, 0, 6.3); g.fill();
    if (up) { g.strokeStyle = '#b05cff'; g.lineWidth = 3; g.beginPath(); g.ellipse(0, 30, 70 * Math.min(1, t * 2), 12, 0, 0, 6.3); g.stroke(); }
  },
  6(e, body) { // spider
    const w = (e.walk || 0) * 1.6, air = !e.ground;
    g.strokeStyle = g.fillStyle = body; g.lineWidth = 3.5;
    for (const side of [0, 1]) {
      g.globalAlpha = side ? 1 : .6; g.beginPath();
      for (let i = 0; i < 4; i++) {
        const ph = w + i * 1.6 + side * 3.14, rx = -8 + i * 6, lift = air ? 8 : Math.max(0, Math.sin(ph)) * 8, spread = (i - 1.5) * 15;
        g.moveTo(rx, -20); g.lineTo(rx + spread, -36 - lift * .5); g.lineTo(rx + spread * 1.9 + Math.cos(ph) * 5, air ? -14 : -lift);
      }
      g.stroke();
    }
    g.globalAlpha = 1; g.beginPath(); g.ellipse(-12, -22, 16, 12, 0, 0, 6.3); g.fill(); g.beginPath(); g.arc(8, -20, 9, 0, 6.3); g.fill();
    g.fillStyle = '#ff2a2a'; g.fillRect(11, -24, 3, 3); g.fillRect(15, -22, 3, 3);
  },
  8(e, body) { // sky dragon
    const flap = Math.sin(clock * 7 + e.id), br = e.st === 1 && e.m === 0 && e.t > .45 && e.t < 1.75, dive = e.st === 1 && e.m === 1 && e.t > .4 && e.t < 1.1;
    g.rotate(dive ? .35 : Math.sin(clock * 1.7) * .05);
    const wing = (dx, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(-22 + dx, -74); g.lineTo(-62 + dx, -74 - 70 * flap); g.lineTo(dx, -74 - 98 * flap); g.lineTo(24 + dx, -74); g.fill(); };
    wing(10, '#2a2a33');
    g.strokeStyle = g.fillStyle = body; g.lineWidth = 10;
    const tw = Math.sin(clock * 3) * 12;
    g.beginPath(); g.moveTo(-40, -62); g.quadraticCurveTo(-88, -40 + tw, -128, -66 - tw); g.stroke();
    g.beginPath(); g.moveTo(-128, -66 - tw); g.lineTo(-150, -58 - tw); g.lineTo(-132, -80 - tw); g.fill();
    g.beginPath(); g.ellipse(0, -60, 50, 21, 0, 0, 6.3); g.fill();
    g.lineWidth = 5; g.beginPath(); g.moveTo(-18, -46); g.lineTo(-24, -24); g.moveTo(14, -46); g.lineTo(18, -24); g.stroke();
    const hy = br ? -78 : -92;
    g.lineWidth = 13; g.beginPath(); g.moveTo(30, -70); g.quadraticCurveTo(58, -76, 70, hy); g.stroke();
    g.beginPath(); g.moveTo(60, hy - 10); g.lineTo(100, hy - 2); g.lineTo(98, hy + 4); g.lineTo(64, hy + 10); g.fill();
    g.beginPath(); g.moveTo(66, hy + 6); g.lineTo(96, hy + (br ? 18 : 8)); g.lineTo(66, hy + 12); g.fill();
    g.lineWidth = 4; g.beginPath(); g.moveTo(64, hy - 8); g.lineTo(48, hy - 22); g.moveTo(70, hy - 9); g.lineTo(58, hy - 26); g.stroke();
    g.fillStyle = '#ffae00'; g.fillRect(78, hy - 6, 6, 4);
    if (br) { g.fillStyle = 'rgba(255,140,30,.7)'; g.beginPath(); g.arc(102, hy + 6, 12 + Math.random() * 5, 0, 6.3); g.fill(); }
    wing(-8, body);
  },
  9(e, body) { // reaper
    const m = e.st === 1 ? e.m : -1, t = e.t;
    if (m === 1) g.globalAlpha = t < .4 ? 1 - t / .4 * .9 : Math.min(1, .1 + (t - .4) * 4);
    g.fillStyle = body === '#111' ? '#0b0b12' : body; g.beginPath(); g.moveTo(0, -100); g.quadraticCurveTo(-22, -96, -20, -74);
    for (let i = 0; i <= 7; i++) g.lineTo(-32 + i * 9, -4 + (i % 2 ? -10 : 0) + Math.sin(clock * 6 + i) * 3);
    g.lineTo(18, -74); g.quadraticCurveTo(18, -96, 0, -100); g.fill();
    g.fillStyle = '#d9d9d9'; g.beginPath(); g.ellipse(7, -83, 7, 9, 0, 0, 6.3); g.fill();
    g.fillStyle = '#111'; g.fillRect(3, -88, 4, 4); g.fillRect(9, -88, 4, 4); g.fillStyle = '#5ff'; g.fillRect(4, -87, 2, 2); g.fillRect(10, -87, 2, 2);
    const a = m === 0 ? (t < .5 ? -2 + t * .4 : 1.4) : m === 1 && t > .65 ? 1.2 : .35, hx = 14, hy = -56;
    const dx = Math.sin(a), dy = -Math.cos(a);
    g.strokeStyle = '#5a4a3a'; g.lineWidth = 4; g.beginPath(); g.moveTo(hx - dx * 35, hy - dy * 35); g.lineTo(hx + dx * 75, hy + dy * 75); g.stroke();
    const tx = hx + dx * 75, ty = hy + dy * 75;
    g.fillStyle = '#cfd6e0'; g.beginPath(); g.moveTo(tx, ty); g.quadraticCurveTo(tx + dy * 30 - dx * 10, ty - dx * 30 - dy * 10, tx - dx * 6 + dy * 62, ty - dy * 6 - dx * 62); g.quadraticCurveTo(tx + dy * 22, ty - dx * 22, tx - dx * 8, ty - dy * 8); g.fill();
    if (m === 0 && t > .45 && t < .7) { g.strokeStyle = 'rgba(160,255,255,.6)'; g.lineWidth = 10; g.beginPath(); g.arc(hx, hy, 110, -1.6, 1.4); g.stroke(); }
  },
};
function drawEnemy(e, dt, frozen) {
  const T = TYPES[e.ty];
  e.fl = Math.max(0, (e.fl || 0) - dt);
  const body = e.st === 3 ? '#9fe3ff' : e.fl > 0 || (e.st === 2 && e.t > .2) ? '#fff' : '#111';
  g.save(); g.translate(e.x, e.y); g.scale(e.f * T.s, T.s);
  if (DRAWB[e.ty]) { if (!frozen) e.walk = (e.walk || 0) + Math.abs(e.vx || 0) * dt * .042; DRAWB[e.ty](e, body, frozen ? 0 : dt); }
  else {
    if (!frozen) animate(e, 'e', dt);
    const pts = skeleton(e.pose || poseFor(e, 'e'));
    drawBones(pts, body, 7, 11);
    g.fillStyle = '#ff2a2a'; g.fillRect(pts[2][0] + 3, pts[2][1] - 4, 5, 3.5);
    if (e.ty === 3 && e.st === 1 && e.t < .42) { g.fillStyle = '#222'; g.beginPath(); g.arc(pts[6][0], pts[6][1], 7, 0, 6.3); g.fill(); }
    if (e.ty === 2) { g.fillStyle = '#111'; g.beginPath(); g.moveTo(pts[2][0] - 10, pts[2][1] - 6); g.lineTo(pts[2][0] - 8, pts[2][1] - 24); g.lineTo(pts[2][0] - 1, pts[2][1] - 9); g.lineTo(pts[2][0] + 8, pts[2][1] - 24); g.lineTo(pts[2][0] + 10, pts[2][1] - 5); g.fill(); }
  }
  g.restore();
  g.globalAlpha = 1;
  const hp = e.hp / e.max;
  if (!T.boss && hp < .99 && hp > 0) {
    const w = 46 * T.s, y = e.y - (T.h || 95 * T.s) - 22;
    g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(e.x - w / 2, y, w, 6); g.fillStyle = '#ffcf33'; g.fillRect(e.x - w / 2, y, w * hp, 6);
  }
}
function drawShots() {
  for (const b of S.shots) {
    g.save(); g.translate(b.x, b.y);
    switch (b.k) {
      case 1: g.fillStyle = 'rgba(255,120,30,.45)'; g.beginPath(); g.arc(-b.vx * .03, -b.vy * .03, 20, 0, 6.3); g.fill(); g.fillStyle = '#ff7a1a'; g.beginPath(); g.arc(0, 0, 15, 0, 6.3); g.fill(); g.fillStyle = '#ffe07a'; g.beginPath(); g.arc(0, 0, 7, 0, 6.3); g.fill(); break;
      case 2: { const s = Math.sign(b.vx) || 1; g.scale(s, 1); g.fillStyle = '#d9b48a'; g.beginPath(); g.moveTo(-34, 30); g.lineTo(-8, -20 - Math.random() * 8); g.lineTo(4, 6); g.lineTo(16, -30 - Math.random() * 8); g.lineTo(34, 30); g.fill(); g.fillStyle = '#fff'; g.fillRect(-30, 24, 60, 4); break; }
      case 3: g.globalAlpha = .8; g.fillStyle = Math.random() < .5 ? '#ff9a1a' : '#ffd23c'; g.beginPath(); g.arc(0, 0, 12 + Math.random() * 6, 0, 6.3); g.fill(); break;
      case 4: g.fillStyle = 'rgba(90,255,255,.35)'; g.beginPath(); g.arc(-b.vx * .06, -b.vy * .06, 12, 0, 6.3); g.fill(); g.fillStyle = '#8ff'; g.beginPath(); g.arc(0, 0, 12, 0, 6.3); g.fill(); g.fillStyle = '#111'; g.fillRect(-5, -3, 3, 3); g.fillRect(2, -3, 3, 3); break;
      case 5: g.rotate(clock * 6); g.fillStyle = '#6b5240'; g.beginPath(); g.arc(0, 0, 26, 0, 6.3); g.fill(); g.strokeStyle = '#3a2a20'; g.lineWidth = 3; g.beginPath(); g.moveTo(-14, -6); g.lineTo(4, 2); g.lineTo(10, 16); g.stroke(); break;
      default: g.fillStyle = '#111'; g.beginPath(); g.arc(0, 0, 9, 0, 6.3); g.fill(); g.strokeStyle = '#ff5a2a'; g.lineWidth = 3; g.stroke();
    }
    g.restore();
  }
}
function drawZaps() {
  for (const z of S.zaps) {
    const col = COL[z.pid] || '#fff', glow = GLOW[z.pid] || '#fff', s = Math.sign(z.vx) || 1;
    g.save(); g.translate(z.x, z.y);
    const ball = (r, a, b) => { g.fillStyle = a; g.globalAlpha = .45; g.beginPath(); g.arc(0, 0, r * 1.5, 0, 6.3); g.fill(); g.globalAlpha = 1; g.fillStyle = b; g.beginPath(); g.arc(0, 0, r, 0, 6.3); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, r * .45, 0, 6.3); g.fill(); };
    switch (z.k) {
      case 'bolt': g.strokeStyle = glow; g.lineWidth = 6; g.globalAlpha = .6; g.beginPath(); g.moveTo(-s * 40, 0); g.lineTo(0, 0); g.stroke(); g.globalAlpha = 1; ball(9, glow, '#c070ff'); break;
      case 'fire': if (Math.random() < .5) add({ k: 'p', x: z.x, y: z.y, vx: -z.vx * .2, vy: -60, d: .3, col: '#ff9a1a', r: 6 }); ball(22 + Math.random() * 3, '#ff7a1a', '#ff9a1a'); break;
      case 'nova': ball(42 + Math.sin(clock * 30) * 4, glow, col); break;
      case 'met': { const n = Math.hypot(z.vx, z.vy); g.strokeStyle = 'rgba(255,150,40,.6)'; g.lineWidth = 18; g.beginPath(); g.moveTo(0, 0); g.lineTo(-z.vx / n * 110, -z.vy / n * 110); g.stroke(); ball(20, '#ff5a1a', '#ff8a2a'); break; }
      case 'cres': g.scale(s, 1); g.globalAlpha = .6; g.strokeStyle = glow; g.lineWidth = 18; g.beginPath(); g.arc(-40, 0, 85, -1.15, 1.15); g.stroke(); g.globalAlpha = 1; g.strokeStyle = '#fff'; g.lineWidth = 6; g.stroke(); break;
      case 'star': {
        g.rotate(z.t * 30); g.fillStyle = '#e8e8f0'; g.strokeStyle = glow; g.lineWidth = 2; g.beginPath();
        for (let i = 0; i < 8; i++) { const r = i % 2 ? 5 : 16, a = i * Math.PI / 4; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
        g.closePath(); g.fill(); g.stroke(); break;
      }
      case 'clone': g.scale(s, 1); g.globalAlpha = .65; drawBones(skeleton([.9, 1.5, 1.5, -1.5, -1.2, .6, -.6, -.9, -1.5]).map(p => [p[0], p[1] + 50]), '#1d1526', 8, 12); g.strokeStyle = glow; g.lineWidth = 5; g.beginPath(); g.moveTo(-90, -10); g.lineTo(40, -10); g.stroke(); break;
      case 'smoke': {
        g.globalAlpha = clamp((z.life - z.t) * 1.5, 0, .85);
        for (let i = 0; i < 9; i++) { g.fillStyle = i % 2 ? '#8a8a96' : '#a4a4b0'; g.beginPath(); g.arc(Math.cos(i * 2.4 + z.t) * 120 * hash(i + 1), Math.sin(i * 1.7 + z.t * .7) * 50, 45 + hash(i) * 30, 0, 6.3); g.fill(); }
        break;
      }
      case 'shock': g.scale(s, 1); g.fillStyle = glow; g.beginPath(); g.moveTo(-36, 30); g.lineTo(-10, -22 - Math.random() * 8); g.lineTo(2, 6); g.lineTo(14, -32 - Math.random() * 8); g.lineTo(36, 30); g.fill(); break;
      case 'ham': g.rotate(z.t * 22); g.strokeStyle = '#8a5a2b'; g.lineWidth = 6; g.beginPath(); g.moveTo(0, -26); g.lineTo(0, 26); g.stroke(); g.fillStyle = '#5a5a66'; g.fillRect(-20, -38, 40, 22); g.strokeStyle = glow; g.lineWidth = 3; g.strokeRect(-20, -38, 40, 22); break;
    }
    g.restore();
  }
  g.globalAlpha = 1;
}
function drawItems() {
  for (const it of S.items) {
    const I = ITEM[it.k] || ITEM[0], y = it.y - 32 + Math.sin(clock * 4 + it.id) * 6;
    g.globalAlpha = .35 + .15 * Math.sin(clock * 6); g.fillStyle = I[1]; g.beginPath(); g.arc(it.x, y, 30, 0, 6.3); g.fill();
    g.globalAlpha = 1; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(it.x, y, 24, 0, 6.3); g.stroke();
    g.font = '28px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText(I[0], it.x, y + 1); g.textBaseline = 'alphabetic';
  }
}

// ---------- players ----------
// weapons and hats, drawn in the player's own space (facing right). Returns where the weapon tip is.
function gear(p, pts, col, glow) {
  const [, , h, eA, hA, eB, hB, , , , fB] = pts;
  const out = (a, b, l) => { const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1; return [b[0] + dx / d * l, b[1] + dy / d * l]; };
  const line = (a, b, w, c) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); };
  const band = (c, len) => {
    const wv = Math.sin(clock * 12) * 4, pull = Math.min(14, Math.abs(p.vx) * .03);
    line([h[0] - 11, h[1] - 3], [h[0] + 11, h[1] - 3], 4, c);
    g.lineWidth = 3; g.beginPath(); g.moveTo(h[0] - 11, h[1] - 3); g.lineTo(h[0] - 24 * len - pull, h[1] + 2 + wv); g.moveTo(h[0] - 11, h[1] - 2); g.lineTo(h[0] - 20 * len - pull, h[1] + 9 - wv); g.stroke();
  };
  const st = isBasic(p.act) ? styleOf(p.hero, +p.act[1]) : '';
  const limb = st === 'kick' ? fB : st === 'cross' ? hB : hA;
  switch (p.hero) {
    case 0: band('#fff', 1); return limb;
    case 1: { // sword
      const tip = out(eA, hA, 64), base = out(eA, hA, -8), dx = tip[0] - hA[0], dy = tip[1] - hA[1], d = Math.hypot(dx, dy) || 1, px = -dy / d * 9, py = dx / d * 9;
      g.globalAlpha *= .5; line(base, tip, 10, glow); g.globalAlpha *= 2;
      line(hA, tip, 5, '#eef4ff'); line(base, hA, 5, '#3a2a20'); line([hA[0] + px, hA[1] + py], [hA[0] - px, hA[1] - py], 4, '#ffc928');
      band(col, .6); return tip;
    }
    case 2: { // wizard hat and staff
      const orb = out(eA, hA, 46);
      line(out(eA, hA, -28), out(eA, hA, 40), 5, '#8a5a2b');
      g.fillStyle = glow; g.beginPath(); g.arc(orb[0], orb[1], 9 + Math.sin(clock * 8) * 1.5, 0, 6.3); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(orb[0], orb[1], 4, 0, 6.3); g.fill();
      g.save(); g.translate(h[0], h[1]); g.rotate((p.pose ? p.pose[0] : 0) * .6);
      g.fillStyle = '#3a2370'; g.beginPath(); g.ellipse(0, -8, 20, 5, 0, 0, 6.3); g.fill();
      g.beginPath(); g.moveTo(-12, -9); g.lineTo(-4, -38); g.quadraticCurveTo(-10, -48, -22, -44); g.lineTo(12, -9); g.fill();
      g.fillStyle = col; g.fillRect(-12, -14, 24, 4); g.restore();
      return orb;
    }
    case 3: { // ninja mask, long scarf, two daggers
      band('#1d1526', 1.6); line([h[0] - 2, h[1] + 3], [h[0] + 12, h[1] + 3], 6, '#1d1526');
      const tA = out(eA, hA, 22), tB = out(eB, hB, 22);
      line(hA, tA, 4, '#dde'); line(hB, tB, 4, '#dde');
      return st === 'kick' ? fB : st === 'cross' ? tB : tA;
    }
    case 4: { // hammer and helmet
      const head = out(eA, hA, 50), dx = head[0] - hA[0], dy = head[1] - hA[1], d = Math.hypot(dx, dy) || 1, px = -dy / d * 20, py = dx / d * 20;
      line(out(eA, hA, -14), head, 6, '#8a5a2b'); line([head[0] + px, head[1] + py], [head[0] - px, head[1] - py], 22, '#4a4a55'); line([head[0] + px, head[1] + py], [head[0] - px, head[1] - py], 8, '#7a7a88');
      g.fillStyle = '#4a4a55'; g.beginPath(); g.arc(h[0], h[1] - 2, 13, Math.PI, 0); g.fill(); g.fillRect(h[0] - 13, h[1] - 3, 26, 4);
      return head;
    }
  }
  return hA;
}
const SWINGY = ['whirl', 'wave', 'rise', 'quake', 'shatter', 'spin', 'charge'];
function drawPlayer(p, dt) {
  animate(p, 'p', dt);
  const col = COL[p.id], glow = GLOW[p.id], a = p.act, pts = skeleton(p.pose), sc = p.hero === 4 ? 1.15 : 1, lw = p.hero === 4 ? 10 : 8;
  // after-images for fast moves
  p.trail = p.trail || [];
  if (a === 'dash' || a === 'storm' || LIFT[a] || a === 'spin' || a === 'whirl' || a === 'charge') p.trail.push({ x: p.x, y: p.y, f: p.f, pts, t: .22 });
  p.trail = p.trail.filter(q => (q.t -= dt) > 0);
  for (const q of p.trail) { g.save(); g.globalAlpha = q.t * 1.6; g.translate(q.x, q.y); g.scale(q.f * sc, sc); drawBones(q.pts, glow, 6, 10); g.restore(); }
  // weapon swoosh
  p.sw = (p.sw || []).filter(q => (q.t -= dt) > 0);
  for (let i = 1; i < p.sw.length; i++) {
    const A = p.sw[i - 1], B = p.sw[i], k = B.t / .16;
    g.globalAlpha = k * .85; g.strokeStyle = i % 2 ? glow : '#fff'; g.lineWidth = 3 + 18 * k;
    g.beginPath(); g.moveTo(A.x, A.y); g.lineTo(B.x, B.y); g.stroke();
  }
  g.globalAlpha = 1;

  g.save(); g.translate(p.x, p.y);
  if ((a === 'beam' && p.t < .4) || (a === 'fire' && p.t < .3)) {
    const k = Math.min(1, p.t / .35); g.globalAlpha = .8; g.fillStyle = a === 'fire' ? '#ff8a2a' : glow; g.beginPath(); g.arc(p.f * (a === 'fire' ? 40 : -14), -50, 6 + 26 * k + Math.random() * 5, 0, 6.3); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(p.f * (a === 'fire' ? 40 : -14), -50, 3 + 14 * k, 0, 6.3); g.fill(); g.globalAlpha = 1;
  }
  if (a === 'nova' && p.t > .3 && p.t < 1.05) { const r = 10 + (p.t - .3) * 50; g.globalAlpha = .5; g.fillStyle = glow; g.beginPath(); g.arc(0, -125, r * 1.4, 0, 6.3); g.fill(); g.globalAlpha = 1; g.fillStyle = col; g.beginPath(); g.arc(0, -125, r, 0, 6.3); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(0, -125, r * .5, 0, 6.3); g.fill(); }
  if ((a === 'storm' && p.t < ULT_T0) || (a === 'moon' && p.t < 1) || a === 'meteor' || a === 'chain') { g.globalAlpha = .3; g.fillStyle = glow; g.beginPath(); g.arc(0, -50, 70 + Math.random() * 10, 0, 6.3); g.fill(); g.globalAlpha = 1; }
  if (p.fury > 0) { g.globalAlpha = .35 + Math.random() * .2; g.fillStyle = '#ff7a1a'; g.beginPath(); g.ellipse(0, -48, 40, 64, 0, 0, 6.3); g.fill(); g.globalAlpha = 1; }
  if (p.inv > 0 && !p.down && Math.floor(clock * 18) % 2) g.globalAlpha = .55;
  if (a === 'smoke' || a === 'clone') g.globalAlpha = .35;
  g.save();
  const spin = a === 'spin' || a === 'whirl' ? Math.cos(p.t * 32) : 1;
  g.scale(p.f * spin * sc, sc);
  g.globalAlpha *= p.down ? .6 : 1;
  g.save(); g.globalAlpha *= .3; drawBones(pts, glow, lw + 7, 16); g.restore();
  drawBones(pts, p.flash > 0 ? '#fff' : col, lw, 12);
  const tipL = gear(p, pts, col, glow);
  g.restore();
  if (tipL && (isBasic(a) || SWINGY.includes(a))) p.sw.push({ x: p.x + tipL[0] * p.f * spin * sc, y: p.y + tipL[1] * sc, t: .16 });
  if (a === 'spin' || a === 'whirl') {
    g.lineWidth = 7; g.strokeStyle = glow; g.globalAlpha = .8;
    for (let i = 0; i < 3; i++) { const u = p.t * 26 + i * 2.1; g.beginPath(); g.ellipse(0, -30 - i * 22, (a === 'spin' ? 120 : 105) - i * 12, 28, 0, u, u + 2.2); g.stroke(); }
    g.globalAlpha = 1;
  }
  if (a === 'beam' && p.t > .35) {
    const k = Math.min(1, (p.t - .35) * 9) * clamp((p.dur - p.t) * 7, 0, 1), h2 = 46 * k + Math.random() * 8 * k;
    g.scale(p.f, 1);
    g.globalAlpha = .4; g.fillStyle = glow; g.fillRect(40, -62 - h2, 1060, h2 * 2); g.globalAlpha = .85; g.fillStyle = col; g.fillRect(40, -62 - h2 * .62, 1060, h2 * 1.24);
    g.globalAlpha = 1; g.fillStyle = '#fff'; g.fillRect(40, -62 - h2 * .3, 1060, h2 * .6);
    g.fillStyle = glow; g.beginPath(); g.arc(44, -62, h2 * 1.15, 0, 6.3); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(44, -62, h2 * .7, 0, 6.3); g.fill();
    if (Math.random() < .7) sparks(p.x + p.f * (60 + Math.random() * 900), p.y - 62, 1, glow, 300, 4);
  }
  g.restore();
  g.globalAlpha = 1;
  if (p.down && !S.over) {
    g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,.5)'; g.beginPath(); g.arc(p.x, p.y - 75, 24, 0, 6.3); g.stroke();
    g.strokeStyle = '#5dff7a'; g.beginPath(); g.arc(p.x, p.y - 75, 24, -1.57, -1.57 + 6.28 * p.rev); g.stroke();
  }
}
function drawFx(dt) {
  fxs = fxs.filter(f => (f.t += dt) < f.d);
  for (const f of fxs) {
    const k = f.t / f.d, q = 1 - k;
    g.globalAlpha = q;
    if (f.k === 'p') { f.vy += 900 * dt; f.x += f.vx * dt; f.y += f.vy * dt; g.fillStyle = f.col; g.fillRect(f.x - f.r, f.y - f.r, f.r * 2 * q + 1, f.r * 2 * q + 1); }
    else if (f.k === 'ring') { const r = mix(f.r0, f.r1, 1 - q * q); g.strokeStyle = f.col; g.lineWidth = (f.w || 7) * q + 1; g.beginPath(); g.ellipse(f.x, f.y, r, f.flat ? r * .22 : r, 0, 0, 6.3); g.stroke(); }
    else if (f.k === 'arc') {
      const e = Math.min(1, k * 3), a1 = f.a0 + (f.a1 - f.a0) * e;
      g.save(); g.translate(f.x, f.y); g.scale(f.f, 1); g.strokeStyle = f.col; g.lineWidth = f.w * q + 1;
      g.beginPath(); g.arc(0, 0, f.r, Math.min(f.a0, a1), Math.max(f.a0, a1)); g.stroke();
      g.strokeStyle = '#fff'; g.lineWidth = f.w * q * .35 + .5; g.stroke(); g.restore();
    } else if (f.k === 'cut') {
      const L = 230, c = Math.cos(f.a) * L, s = Math.sin(f.a) * L * .7;
      for (const [w, col] of [[16, f.col], [6, '#fff']]) { g.strokeStyle = col; g.lineWidth = w * q + .5; g.beginPath(); g.moveTo(f.x - c, f.y - s); g.lineTo(f.x + c, f.y + s); g.stroke(); }
    } else if (f.k === 'crack') {
      g.strokeStyle = f.col; g.lineWidth = 5 * q + 1; g.beginPath();
      for (let i = -3; i <= 3; i++) { let x = f.x, y = f.y + 4; g.moveTo(x, y); for (let j = 0; j < 4; j++) { x += i * 26 + Math.sin(f.seed + i * 5 + j) * 18; y += 6 + 7 * Math.abs(Math.sin(f.seed * j + i)); g.lineTo(x, y); } }
      g.stroke();
    } else if (f.k === 'num') {
      const size = f.size || (f.big ? 34 : 22);
      g.font = `900 ${size}px system-ui,Roboto,sans-serif`; g.textAlign = 'center'; g.lineWidth = size / 4.4; g.strokeStyle = '#1d1526'; const y = f.y - 46 * (1 - q * q);
      g.strokeText(f.s, f.x, y); g.fillStyle = f.big ? '#ffd23c' : f.col; g.fillText(f.s, f.x, y);
    } else if (f.k === 'flash') {
      g.fillStyle = '#fff'; g.beginPath(); const r = f.r * (.6 + k);
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr = i % 2 ? r * .3 : r; g.lineTo(f.x + Math.cos(a) * rr, f.y + Math.sin(a) * rr); }
      g.fill();
    } else if (f.k === 'blast') { g.fillStyle = f.col; g.beginPath(); g.arc(f.x, f.y, f.r * (.5 + k * .5), 0, 6.3); g.fill(); g.fillStyle = '#fff'; g.globalAlpha = q * q; g.beginPath(); g.arc(f.x, f.y, f.r * .5, 0, 6.3); g.fill(); }
    else if (f.k === 'moon') {
      const h = 40 * q * q + 4;
      g.fillStyle = f.col; g.fillRect(f.x - 900, f.y - h, 1800, h * 2); g.fillStyle = '#fff'; g.fillRect(f.x - 900, f.y - h * .35, 1800, h * .7);
    } else if (f.k === 'bolt') {
      for (const [w, col] of [[12, f.col], [4, '#fff']]) {
        g.strokeStyle = col; g.lineWidth = w * q + 1; g.beginPath(); g.moveTo(f.x + Math.sin(f.seed) * 60, f.y - 700);
        for (let i = 1; i <= 8; i++) g.lineTo(f.x + (i < 8 ? Math.sin(f.seed * i) * 30 : 0), f.y - 700 + i * 82);
        g.stroke();
      }
    } else if (f.k === 'spike') {
      const h = 130 * Math.min(1, k * 6);
      g.fillStyle = '#6b5a4a'; g.beginPath(); g.moveTo(f.x - 40, f.y); g.lineTo(f.x - 18, f.y - h * .7); g.lineTo(f.x - 6, f.y - 10); g.lineTo(f.x + 4, f.y - h); g.lineTo(f.x + 16, f.y - 8); g.lineTo(f.x + 28, f.y - h * .6); g.lineTo(f.x + 40, f.y); g.fill();
      g.strokeStyle = f.col; g.lineWidth = 3; g.stroke();
    } else if (f.k === 'warn') {
      const s = 1 + Math.sin(f.t * 30) * .15; g.globalAlpha = 1; text('!', f.x, f.y, 48 * s, '#ff3b3b');
    }
  }
  g.globalAlpha = 1;
}
function text(s, x, y, size, col, al) {
  g.font = `900 ${size}px system-ui,Roboto,sans-serif`; g.textAlign = al || 'center'; g.textBaseline = 'middle'; g.lineWidth = size / 5; g.strokeStyle = '#1d1526';
  g.strokeText(s, x, y); g.fillStyle = col || '#fff'; g.fillText(s, x, y); g.textBaseline = 'alphabetic';
}
function emoji(s, x, y, size) { g.font = `${size}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText(s, x, y); g.textBaseline = 'alphabetic'; }
function hpBar(p, x, al) {
  const w = 250, left = al === 'right' ? x - w : x, M = maxHp(p);
  g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(left - 4, 18, w + 8, 30);
  g.fillStyle = COL[p.id]; const f = S.immortal ? 1 : clamp(p.hp / M, 0, 1); g.fillRect(al === 'right' ? left + w * (1 - f) : left, 22, w * f, 22);
  if (!S.immortal && f < .3 && Math.floor(clock * 5) % 2) { g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(left, 22, w, 22); }
  text(S.immortal ? '∞ IMMORTAL' : p.down ? 'DOWN' : Math.ceil(p.hp) + ' HP', left + w / 2, 34, 18);
  text((p.id === me ? 'YOU' : 'FRIEND') + ' · ' + HEROES[p.hero].n + ' · ' + p.kills + ' kills', al === 'right' ? left + w : left, 64, 17, GLOW[p.id], al || 'left');
  if (p.fury > 0) text('💪 FURY x2 ' + Math.ceil(p.fury) + 's', al === 'right' ? left + w : left, 88, 17, '#ff9a1a', al || 'left');
}

// ---------- touch controls ----------
const touches = new Map();
let BTN = [];
function layout() { // jump up-right of attack, dash down-left of it, skills in an arc around it
  const ax = VW - 110, ay = VH - 110;
  BTN = [
    { k: 'atk', x: ax, y: ay, r: 64 }, { k: 'jump', x: ax + 60, y: ay - 112, r: 44 }, { k: 'dash', x: ax - 112, y: ay + 60, r: 40 },
    { k: 's1', x: ax - 162, y: ay - 28, r: 42 }, { k: 's2', x: ax - 118, y: ay - 118, r: 42 }, { k: 's3', x: ax - 30, y: ay - 165, r: 42 }, { k: 'ult', x: ax - 230, y: ay - 140, r: 47 },
    { k: 'pause', x: VW / 2, y: VH - 32, r: 24 },
  ];
}
const pos = e => [e.clientX / innerWidth * VW, e.clientY / innerHeight * VH];
cv.addEventListener('pointerdown', e => {
  audioOn();
  if (mode === 'menu') return;
  const [x, y] = pos(e);
  const b = BTN.filter(q => Math.hypot(q.x - x, q.y - y) < q.r + 12).sort((m, n) => Math.hypot(m.x - x, m.y - y) - Math.hypot(n.x - x, n.y - y))[0];
  if (b) { touches.set(e.pointerId, { k: b.k }); press(b.k); }
  else if (x < VW * .5) touches.set(e.pointerId, { k: 'stick', x0: x, y0: y, x, y });
});
cv.addEventListener('pointermove', e => { const t = touches.get(e.pointerId); if (t && t.k === 'stick') [t.x, t.y] = pos(e); });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => touches.delete(e.pointerId));
addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('pointerdown', audioOn);
function press(k) {
  if (k === 'pause') return onBack();
  const p = S.players[me];
  if (k in inp.buf) { inp.buf[k] = .25; if (p.cd[k] > .25 && k !== 'dash') sfx('no'); }
}
const KEYS = { Space: 'jump', KeyW: 'jump', KeyK: 'dash', Digit1: 's1', Digit2: 's2', Digit3: 's3', Digit4: 'ult' }, held = new Set(); // keyboard for testing on a PC
addEventListener('keydown', e => { if (e.target.tagName === 'INPUT' || mode === 'menu') return; audioOn(); if (!e.repeat && KEYS[e.code]) press(KEYS[e.code]); held.add(e.code); if (e.code === 'Escape') onBack(); });
addEventListener('keyup', e => held.delete(e.code));
function readInput(dt) {
  inp.mx = (held.has('KeyD') ? 1 : 0) - (held.has('KeyA') ? 1 : 0); inp.my = held.has('KeyS') ? 1 : 0; inp.atk = held.has('KeyJ');
  let up = false;
  for (const t of touches.values()) {
    if (t.k === 'stick') {
      inp.mx = clamp((t.x - t.x0) / 60, -1, 1); inp.my = clamp((t.y - t.y0) / 60, -1, 1);
      if (Math.abs(inp.mx) < .18) inp.mx = 0;
      up = inp.my < -.7;
    }
    if (t.k === 'atk') inp.atk = true;
  }
  if (up && !stickUp) inp.buf.jump = .2; // flick the stick up to jump
  stickUp = up;
  for (const k in inp.buf) inp.buf[k] -= dt;
}
function icon(k, x, y, r, col) {
  g.save(); g.translate(x, y); g.strokeStyle = g.fillStyle = col; g.lineWidth = r * .13; g.beginPath();
  const L = (...a) => { g.moveTo(a[0] * r, a[1] * r); for (let i = 2; i < a.length; i += 2) g.lineTo(a[i] * r, a[i + 1] * r); };
  if (k === 'jump') L(-.4, .1, 0, -.35, .4, .1, 0, -.35, 0, .45);
  if (k === 'dash') { L(-.5, -.35, -.1, 0, -.5, .35); L(.05, -.35, .45, 0, .05, .35); }
  if (k === 'pause') { L(-.25, -.35, -.25, .35); L(.25, -.35, .25, .35); }
  g.stroke(); g.restore();
}
let wasCd = {};
function drawControls() {
  const p = S.players[me], H = HEROES[p.hero];
  for (const b of BTN) {
    const si = SLOTS.indexOf(b.k), spec = si >= 0, mv = spec ? H.sp[si] : null;
    const cd = p.cd[b.k] || 0, total = CD[b.k], ready = cd <= 0;
    let down = false; for (const t of touches.values()) if (t.k === b.k) down = true;
    if (spec) {
      if (ready && wasCd[b.k] > 0) { sfx('ready'); b.pop = .5; }
      wasCd[b.k] = cd;
    }
    b.pop = Math.max(0, (b.pop || 0) - .016);
    const r = b.r * (down ? .92 : 1) * (1 + b.pop * .3);
    g.globalAlpha = .8;
    g.fillStyle = spec ? (ready ? (b.k === 'ult' ? '#d99a00' : COL[me]) : '#2b2633') : 'rgba(20,14,28,.6)';
    g.beginPath(); g.arc(b.x, b.y, r, 0, 6.3); g.fill();
    if (!ready) { g.fillStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.moveTo(b.x, b.y); g.arc(b.x, b.y, r, -1.57, -1.57 + 6.28 * (1 - cd / total)); g.fill(); }
    g.globalAlpha = 1;
    g.strokeStyle = ready ? (spec ? '#fff' : 'rgba(255,255,255,.7)') : 'rgba(255,255,255,.25)'; g.lineWidth = spec && ready ? 3 + Math.sin(clock * 6) : 2;
    g.beginPath(); g.arc(b.x, b.y, r, 0, 6.3); g.stroke();
    if (b.k === 'atk') emoji(ATK_ICON[p.hero], b.x, b.y + 2, r * .75);
    else if (!spec) icon(b.k, b.x, b.y, r * .8, '#fff');
    else if (!ready) text(cd < 1 ? cd.toFixed(1) : Math.ceil(cd) + '', b.x, b.y, 30);
    else { emoji(MV[mv][0], b.x, b.y - 7, r * .62); text(MV[mv][1], b.x, b.y + r * .62, 12); }
  }
  let st = null; for (const t of touches.values()) if (t.k === 'stick') st = t;
  const x0 = st ? st.x0 : 140, y0 = st ? st.y0 : VH - 130;
  g.globalAlpha = st ? .6 : .3; g.strokeStyle = '#fff'; g.lineWidth = 4; g.beginPath(); g.arc(x0, y0, 74, 0, 6.3); g.stroke();
  g.fillStyle = '#fff'; g.beginPath();
  if (st) { const dx = st.x - x0, dy = st.y - y0, d = Math.hypot(dx, dy) || 1, m = Math.min(60, d); g.arc(x0 + dx / d * m, y0 + dy / d * m, 34, 0, 6.3); } else g.arc(x0, y0, 34, 0, 6.3);
  g.fill(); g.globalAlpha = 1;
}
function drawHud() {
  hpBar(S.players[me], 24);
  if (S.players[1 - me]) hpBar(S.players[1 - me], VW - 24, 'right');
  text('ROUND ' + S.lv, VW / 2, 30, 28);
  text(S.kills + ' kills · ' + (S.lv % 5 ? `${Math.min(S.lvKills, goal(S.lv))}/${goal(S.lv)} · ` : '') + S.map.n, VW / 2, 56, 16, '#ffe08a');
  const bosses = S.enemies.filter(e => TYPES[e.ty].boss);
  if (bosses.length) {
    const f = bosses.reduce((s, e) => s + clamp(e.hp / e.max, 0, 1), 0) / bosses.length, w = Math.max(200, Math.min(460, VW - 600)), x = VW / 2 - w / 2;
    text(TYPES[bosses[0].ty].n + (bosses.length > 1 ? ' x' + bosses.length : ''), VW / 2, 84, 17, '#ff8a7a');
    g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x - 3, 95, w + 6, 16); g.fillStyle = '#e8342a'; g.fillRect(x, 98, w * f, 10);
  }
  if (chain > 2) text(chain + ' HITS', 24, 118, Math.min(34, 18 + chain * .6), '#ffd23c', 'left');
  if (streak > 2) { const k = 1 + Math.max(0, streakT - 2.2); text(streak + ' KILL COMBO', VW / 2, 150, Math.min(40, 22 + streak * .5) * k, '#ffd23c'); }
  if (banner) {
    g.globalAlpha = Math.min(1, banner.t * 2); text(banner.s, VW / 2, 215, 56, banner.col || '#fff');
    if (banner.sub) text(banner.sub, VW / 2, 262, 26, '#ffe08a');
    g.globalAlpha = 1;
  }
  const q = S.players[1 - me];
  if (q) { // arrow to friend off screen
    const sx = q.x - camX + VW / 2;
    if (sx < 0 || sx > VW) { const L = sx < 0, x = L ? 26 : VW - 26; g.fillStyle = COL[q.id]; g.beginPath(); g.moveTo(x + (L ? -16 : 16), 300); g.lineTo(x + (L ? 10 : -10), 282); g.lineTo(x + (L ? 10 : -10), 318); g.fill(); }
  }
  if (mode === 'host' && !linked && tip) text('Friend can join: ' + tip, VW / 2, VH - 72, 18);
  if (linked && performance.now() - heardAt > 2000) text('Friend\'s phone is not answering…', VW / 2, 300, 26, '#ffd23c');
  if (S.players[me].down && !S.over) text('Friend can revive you by standing close', VW / 2, 300, 24);
}

// ---------- main loop ----------
let last = performance.now();
const bots = [newInput(), newInput()];
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(.05, Math.max(0, (now - last) / 1000)); last = now;
  pumpNet();
  if (!S) return;
  const stop = paused && mode === 'solo';
  if (hitstop > 0) { hitstop -= dt; dt *= .12; } // tiny freeze when a strong hit lands
  if (!stop) {
    clock += dt;
    if (mode === 'menu') {
      bots.forEach((b, i) => { bot(S, i, b); }); // two bots fight behind the menu
      control(S, S.players[1], bots[1], dt); step(S, 0, bots[0], dt); S.out = []; S.acts = [];
      if (S.lv > 6) startGame('menu', 0);
    } else {
      readInput(dt);
      if (paused) { inp.mx = inp.my = 0; inp.atk = false; }
      step(S, me, inp, dt);
      if (mode === 'solo') { S.out = []; S.acts = []; }
    }
    stepCorpses(dt);
    shake = Math.max(0, shake - dt * 45); flash = Math.max(0, flash - dt * 1.6);
    if (banner && (banner.t -= dt) <= 0) banner = null;
    if ((streakT -= dt) <= 0) streak = 0;
    if ((chainT -= dt) <= 0) chain = 0;
    if (S.map !== shownMap) { oldMap = shownMap; shownMap = S.map; mapT = 1; }
    mapT = Math.max(0, mapT - dt / 1.2);
    sendNet(dt);
  }
  draw(stop ? 0 : dt);
}
function draw(dt) {
  const p = S.players[me], frz = S.players.some(q => MOVES[q.act] && MOVES[q.act].frz), th = themeOf(S.map);
  camX += (clamp(p.x + p.f * 60, VW / 2 - 40, W - VW / 2 + 40) - camX) * Math.min(1, dt * 7);
  const sx = (Math.random() - .5) * shake, sy = (Math.random() - .5) * shake, x0 = camX - VW / 2;
  const up = clamp(-p.y - 200, 0, 400) * .6, old = mapT > 0 && oldMap ? themeOf(oldMap) : null, k = mapT * mapT;
  dark += ((frz ? .72 : 0) - dark) * Math.min(1, dt * 12);
  g.setTransform(SC, 0, 0, SC, 0, 0);
  drawWorld(th, x0);
  if (old) { g.globalAlpha = k; drawWorld(old, x0); g.globalAlpha = 1; }
  g.save(); g.translate(-x0 + sx, GY + up + sy);
  drawGround(th, x0);
  if (old) { g.globalAlpha = k; drawGround(old, x0); drawPlats(old, oldMap, x0, (1 - k) * 300); g.globalAlpha = 1; }
  g.globalAlpha = 1 - k; drawPlats(th, S.map, x0, k * 300); g.globalAlpha = 1; // new platforms rise up, old ones sink
  if (dark > .01) { g.fillStyle = `rgba(8,2,20,${dark.toFixed(3)})`; g.fillRect(x0 - 60, -GY - 500, VW + 120, VH + 1000); }
  for (const c of corpses) {
    if (Math.abs(c.pts[0].x - camX) > VW) continue;
    g.globalAlpha = clamp((2.2 - c.t) * 1.5, 0, 1); drawBones(c.pts.map(q => [q.x, q.y]), '#111', 7 * c.s, 11 * c.s);
  }
  g.globalAlpha = 1;
  drawItems();
  if (frz) { g.save(); g.globalAlpha = .5; for (const e of S.enemies) if (e.ty < 4 && e.pose && Math.abs(e.x - camX) < VW) { const s = TYPES[e.ty].s; g.save(); g.translate(e.x, e.y); g.scale(e.f * s, s); drawBones(skeleton(e.pose), '#fff', 12, 14); g.restore(); } g.restore(); }
  for (const e of S.enemies) if (Math.abs(e.x - camX) < VW / 2 + 260) drawEnemy(e, dt, frz); else if (!frz) e.pose = null;
  drawShots(); drawZaps();
  for (const q of S.players) if (q.id !== me) drawPlayer(q, dt);
  drawPlayer(p, dt);
  drawFx(dt);
  g.restore();
  weather(th);
  if (flash > 0) { g.fillStyle = `rgba(255,255,255,${Math.min(.7, flash).toFixed(3)})`; g.fillRect(0, 0, VW, VH); }
  if (mode === 'menu') return;
  if (!S.immortal && p.hp < maxHp(p) * .3) { const v = g.createRadialGradient(VW / 2, VH / 2, VH * .4, VW / 2, VH / 2, VW * .6); v.addColorStop(0, 'rgba(255,0,0,0)'); v.addColorStop(1, 'rgba(255,0,0,.4)'); g.fillStyle = v; g.fillRect(0, 0, VW, VH); }
  drawControls(); drawHud();
}

// ---------- wifi ----------
// window.Net comes from the Android app (MainActivity.java). Messages: ">" = from friend, "!" = from this phone.
const net = window.Net || null;
function pumpNet() {
  if (!net) return;
  const raw = net.poll();
  if (!raw) return;
  for (const line of raw.split('\n')) {
    if (line[0] === '!') local(line.slice(1).split(' '));
    else if (line[0] === '>') {
      let m; try { m = JSON.parse(line.slice(1)); } catch (e) { continue; }
      if (!m || typeof m !== 'object') continue;
      heardAt = performance.now();
      if (mode === 'host' && m.t === 'p') applyPeer(S, m);
      else if (mode === 'client' && m.t === 's') { const was = S.over; applySnap(S, m, me); if (was && !S.over) { startGame('client', 1); applySnap(S, m, me); show(null); } }
    }
  }
}
function local(a) {
  if (a[0] === 'linked') { // both phones are connected now
    linked = true; heardAt = performance.now();
    if (hosting) {
      if (mode === 'host') { if (!S.players[1]) S.players.push(newPlayer(1, 0)); banner = { s: 'FRIEND JOINED!', t: 1.5 }; }
      else { startGame('host', 0); show(null); }
    } else { startGame('client', 1); show(null); }
  } else if (a[0] === 'closed') {
    linked = false;
    if (mode === 'host') { S.players.length = 1; banner = { s: 'FRIEND LEFT', t: 2 }; if (S.players[0].down) { S.over = true; gameOver(); } }
    else if (mode === 'client') { toMenu(); openJoin('Connection lost. Join again?'); }
    else if (!hosting && $('join').classList.contains('show')) $('joinT').textContent = a[1] === 'full' ? 'That game already has two players' : 'Could not connect. Same wifi?';
  } else if (a[0] === 'found') {
    const ip = a[1];
    for (const b of $('found').children) if (b.dataset.ip === ip) return;
    const b = document.createElement('button');
    b.className = 'r'; b.dataset.ip = ip; b.textContent = 'Join ' + (a.slice(2).join(' ') || ip); b.onclick = () => join(ip);
    $('found').appendChild(b); $('joinT').textContent = 'Game found!';
  } else if (a[0] === 'scanned') { if ($('join').classList.contains('show')) setTimeout(() => { if ($('join').classList.contains('show')) net.scan(); }, 800); }
}
function sendNet(dt) {
  if (!net || !linked || (mode !== 'host' && mode !== 'client')) { if (S.out.length > 400) S.out = []; if (!linked) { S.out = []; S.acts = []; } return; }
  sendT += dt;
  if (sendT < 1 / 30) return;
  if (net.backlog() > 3) { if (S.out.length > 400) S.out = S.out.slice(-200); return; } // wifi is slow right now: skip this one
  sendT = 0;
  net.send(JSON.stringify(mode === 'host' ? snap(S) : peerMsg(S)));
}

// ---------- menus ----------
let hosting = false;
function labels() {
  $('bImm').textContent = 'Immortal: ' + (immortal ? 'ON' : 'OFF'); $('bImm').classList.toggle('on', immortal);
  for (const id of ['bSnd', 'bSnd2']) $(id).textContent = 'Sound: ' + (sound ? 'ON' : 'OFF');
  $('best').textContent = `Best: ${load('best', '0')} kills · When two play, the host's Immortal setting counts for both`;
  [...$('heroes').children].forEach((b, i) => b.classList.toggle('sel', i === hero));
  $('heroT').textContent = HERO_INFO[hero][1] + ' · ' + HEROES[hero].sp.map(k => MV[k][2]).join(' · ');
}
HEROES.forEach((H, i) => {
  const b = document.createElement('button');
  b.className = 'h'; b.textContent = HERO_INFO[i][0] + ' ' + H.n;
  b.onclick = () => { hero = i; save('hero', i); labels(); startGame('menu', 0); };
  $('heroes').appendChild(b);
});
function toMenu() {
  if (net) net.stop();
  linked = hosting = false; startGame('menu', 0); labels(); show('menu');
}
function openJoin(t) {
  if (!net) return;
  hosting = false; $('found').textContent = ''; $('joinT').textContent = t || 'Looking for games…'; show('join'); net.scan();
}
function join(ip) { $('joinT').textContent = 'Connecting…'; save('ip', ip); net.join(ip); }
function togglePause(v) { paused = v; $('pauseT').textContent = mode === 'solo' ? 'Paused' : 'Menu (game keeps running)'; touches.clear(); show(v ? 'pause' : null); }
// Android back button. Returns false when the app may close.
function onBack() {
  if (mode !== 'menu') { if (!S.over) togglePause(!paused); else toMenu(); return true; }
  if (!$('menu').classList.contains('show')) { toMenu(); return true; }
  return false;
}
window.onBack = onBack;
$('bSolo').onclick = () => { startGame('solo', 0); show(null); };
$('bHost').onclick = () => { if (!net) return; hosting = true; net.host(); tip = net.ips(); $('ip').textContent = tip || 'No wifi or hotspot found'; show('host'); };
$('bEarly').onclick = () => { startGame('host', 0); show(null); };
$('bHostBack').onclick = $('bJoinBack').onclick = $('bQuit').onclick = $('bQuit2').onclick = toMenu;
$('bJoin').onclick = () => openJoin();
$('bIp').onclick = () => { const v = $('ipIn').value.trim(); if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) join(v); else $('joinT').textContent = 'Number looks like 192.168.1.5'; };
$('bResume').onclick = () => togglePause(false);
$('bAgain').onclick = () => { startGame(mode, 0); show(null); };
$('bImm').onclick = () => { immortal = !immortal; save('imm', immortal ? '1' : '0'); labels(); };
$('bSnd').onclick = $('bSnd2').onclick = () => { sound = !sound; save('snd', sound ? '1' : '0'); labels(); };
if (!net) $('bHost').disabled = $('bJoin').disabled = true;
$('ipIn').value = load('ip', '');
document.addEventListener('visibilitychange', () => { last = performance.now(); touches.clear(); if (document.hidden && mode === 'solo' && !S.over) togglePause(true); });

resize(); startGame('menu', 0); labels(); requestAnimationFrame(frame);
