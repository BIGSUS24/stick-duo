'use strict';
// Game rules only: no drawing, no network, so plain node can test it.
// The host phone owns enemies, HP and pickups. Each phone owns its own player's movement and cooldowns.

const W = 3200, GRAV = 2400;

// ---------- maps: a new one every round, every 5th round is a boss round in the arena ----------
const P_ = (x, w, y) => ({ x, w, y });
const MAPS = [
  { n: 'Sunset Hills', plats: [P_(350, 380, -150), P_(950, 300, -270), P_(1400, 400, -150), P_(1950, 300, -270), P_(2470, 380, -150)], pads: [] },
  { n: 'Frozen Peaks', plats: [P_(180, 300, -160), P_(640, 240, -300), P_(1080, 480, -180), P_(1720, 240, -320), P_(2120, 300, -170), P_(2620, 360, -270)], pads: [1000, 2520] },
  { n: 'Desert Ruins', plats: [P_(300, 200, -140), P_(520, 200, -290), P_(1300, 600, -210), P_(2280, 200, -290), P_(2500, 200, -140)], pads: [900, 2050] },
  { n: 'Volcano', plats: [P_(380, 260, -200), P_(880, 260, -340), P_(1470, 260, -200), P_(2060, 260, -340), P_(2560, 260, -200)], pads: [700, 1640, 2420] },
  { n: 'Neon City', plats: [P_(150, 340, -120), P_(640, 280, -240), P_(1000, 260, -380), P_(1450, 300, -230), P_(1900, 260, -380), P_(2280, 280, -240), P_(2710, 340, -120)], pads: [1330, 1860] },
  { n: 'Boss Arena', plats: [P_(650, 320, -210), P_(2230, 320, -210)], pads: [420, 2780] },
];
const mapOf = lv => lv % 5 === 0 ? 5 : (lv - 1 - Math.floor(lv / 5)) % 5;
const goal = lv => 6 + lv * 3; // kills needed to clear a normal round

// ---------- enemies: hp, speed, damage, size, HP given back on kill, reach; w/h = body box ----------
const TYPES = [
  { hp: 30, spd: 135, dmg: 7, s: 1, heal: 3, reach: 55 },      // 0 grunt
  { hp: 18, spd: 270, dmg: 5, s: .85, heal: 2, reach: 48 },    // 1 runner
  { hp: 150, spd: 85, dmg: 16, s: 1.5, heal: 10, reach: 80 },  // 2 brute
  { hp: 24, spd: 120, dmg: 8, s: .95, heal: 4, reach: 430 },   // 3 thrower
  { n: 'GORILLA KING', hp: 1500, spd: 170, dmg: 22, s: 2, heal: 60, reach: 150, boss: 1, w: 60, h: 170 },
  { n: 'DARK WARLOCK', hp: 1150, spd: 260, dmg: 13, s: 1.7, heal: 60, reach: 0, boss: 1, fly: 1, w: 40, h: 160 },
  { hp: 22, spd: 230, dmg: 6, s: .8, heal: 2, reach: 50, w: 30, h: 40 }, // 6 spider (the warlock calls them)
  { n: 'HULK', hp: 950, spd: 120, dmg: 24, s: 2.1, heal: 40, reach: 150, boss: 1, w: 55, h: 200 },
  { n: 'SKY DRAGON', hp: 1700, spd: 320, dmg: 22, s: 2.2, heal: 60, reach: 0, boss: 1, fly: 1, w: 120, h: 130 },
  { n: 'THE REAPER', hp: 1400, spd: 260, dmg: 26, s: 1.9, heal: 60, reach: 200, boss: 1, fly: 1, w: 45, h: 190 },
];
const BOSSES = [[4], [5], [7, 7], [8], [9]]; // round 5, 10, 15, 20, 25, then again, stronger
const BOSS_LEN = { 4: [.9, 1.8, 2.3], 5: [1.2, 1.4, .9], 7: [.8, 1.3, 1.3], 8: [2.1, 1.8, 1.5], 9: [1, 1.5, 1.3] };
// enemy bullets: gravity, radius. 0 ball, 1 fireball, 2 ground wave, 3 dragon fire, 4 soul, 5 boulder
const SHOTS = [{ g: 600, r: 10 }, { g: 0, r: 16 }, { g: 0, r: 22 }, { g: 0, r: 14 }, { g: 0, r: 14 }, { g: 700, r: 26 }];
const ebox = e => { const T = TYPES[e.ty]; return [T.w || 18 * T.s, T.h || 95 * T.s]; };

// ---------- heroes ----------
// combo hit: [length, hit time, box from, box to, box up, box down, damage, push, lift, lunge, extra]
const HEROES = [
  { n: 'Brawler', hp: 150, spd: 1, jumps: 2, sp: ['spin', 'beam', 'slam', 'nova'],
    combo: [[.22, .07, -10, 95, 110, 30, 15, 180, -60, 240], [.24, .08, -10, 100, 110, 30, 17, 200, -60, 250],
      [.34, .13, -15, 125, 120, 40, 23, 320, -140, 200], [.44, .15, -20, 120, 160, 40, 34, 260, -850, 280]] },
  { n: 'Blade', hp: 140, spd: 1.05, jumps: 2, sp: ['whirl', 'wave', 'rise', 'moon'],
    combo: [[.25, .09, -30, 145, 130, 40, 19, 200, -60, 250], [.25, .09, -30, 145, 130, 40, 19, 220, -120, 250],
      [.3, .11, -10, 180, 90, 30, 25, 320, -60, 380], [.5, .2, -70, 165, 170, 50, 42, 600, -320, 200]] },
  { n: 'Mage', hp: 120, spd: .95, jumps: 2, sp: ['frost', 'fire', 'chain', 'meteor'],
    combo: [[.26, .09, -10, 115, 110, 30, 15, 200, -60, 180], [.26, .09, -10, 115, 120, 30, 17, 220, -110, 180],
      [.4, .14, 0, 0, 0, 0, 34, 320, -200, 0, 'bolt']] },
  { n: 'Ninja', hp: 120, spd: 1.25, jumps: 3, sp: ['star', 'clone', 'smoke', 'storm'],
    combo: [[.16, .05, -10, 95, 110, 30, 12, 120, -40, 280], [.16, .05, -10, 95, 110, 30, 12, 120, -40, 280],
      [.16, .05, -10, 95, 110, 30, 12, 140, -40, 280], [.18, .06, -10, 100, 110, 30, 14, 160, -60, 280],
      [.36, .13, -25, 125, 130, 40, 30, 520, -320, 340]] },
  { n: 'Titan', hp: 220, spd: .85, jumps: 2, sp: ['quake', 'hammer', 'charge', 'shatter'],
    combo: [[.36, .15, -30, 150, 140, 40, 27, 380, -120, 160], [.36, .15, -30, 150, 140, 40, 27, 380, -500, 160],
      [.6, .27, -60, 175, 170, 60, 50, 520, -560, 120, 'shock']] },
];
const SLOTS = ['s1', 's2', 's3', 'ult'], CD = { dash: .9, s1: 7, s2: 11, s3: 15, ult: 30 };
// sp = special (player can't be hurt), frz = enemies stop while it plays, tg = [how many, how far] picked when it starts
const MOVES = {
  dash: { dur: .22 }, c0: {}, c1: {}, c2: {}, c3: {}, c4: {},
  spin: { dur: 1.6, sp: 1 }, beam: { dur: 1.3, sp: 1 }, slam: { dur: 1, sp: 1 }, nova: { dur: 1.8, sp: 1 },
  whirl: { dur: 1.2, sp: 1 }, wave: { dur: .7, sp: 1 }, rise: { dur: 1, sp: 1 }, moon: { dur: 1.9, sp: 1, frz: 1 },
  frost: { dur: .8, sp: 1 }, fire: { dur: .6, sp: 1 }, chain: { dur: 1.5, sp: 1, tg: [8, 800] }, meteor: { dur: 2.4, sp: 1, tg: [12, 900] },
  star: { dur: .55, sp: 1 }, clone: { dur: .8, sp: 1 }, smoke: { dur: .6, sp: 1 }, storm: { dur: 0, sp: 1, frz: 1, tg: [14, 1000] },
  quake: { dur: .95, sp: 1 }, hammer: { dur: .6, sp: 1 }, charge: { dur: 1.1, sp: 1 }, shatter: { dur: 1.6, sp: 1 },
};
// moves that jump up and crash down: [height, up until, hang until, landed at, forward speed going up]
const LIFT = { slam: [260, .3, .48, .6, 0], rise: [230, .3, .5, .62, 520], nova: [220, .3, 1.3, 1.45, 0], shatter: [330, .4, .58, .72, 150] };
const ULT_T0 = .4, ULT_STEP = .09;

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const num = v => { v = +v; return Number.isFinite(v) ? v : 0; };
const arr = v => Array.isArray(v) ? v : [];
const idx = (v, n) => Number.isInteger(v) && v >= 0 && v < n ? v : 0;
const R = Math.round;
const isBasic = a => typeof a === 'string' && a.length === 2 && a[0] === 'c';
const maxHp = p => HEROES[p.hero].hp;
const immune = p => p.act === 'dash' || !!(MOVES[p.act] && MOVES[p.act].sp);
const floorUnder = (S, x, y) => {
  let f = 0;
  for (const q of S.map.plats) if (x > q.x && x < q.x + q.w && q.y >= y - 1 && q.y < f) f = q.y;
  return f;
};

function newPlayer(id, hero) {
  hero = idx(hero, HEROES.length);
  return {
    id, hero, x: W / 2 + (id ? 60 : -60), y: 0, vx: 0, vy: 0, f: id ? -1 : 1, hp: HEROES[hero].hp, down: false, rev: 0,
    act: null, t: 0, dur: 0, hit: new Set(), tg: [], y0: 0, ax: 0, tp: 0, ground: true, jumps: 0, inv: 0, calm: 9, fury: 0,
    kills: 0, combo: 0, comboT: 0, flash: 0, cd: { dash: 0, s1: 0, s2: 0, s3: 0, ult: 0 },
  };
}

// on(ev) is called for everything worth showing or hearing.
function newSim(host, immortal, on, hero) {
  return {
    host, immortal, on, players: [newPlayer(0, hero)], enemies: [], shots: [], zaps: [], items: [], lv: 1, map: MAPS[0],
    lvKills: 0, kills: 0, time: 0, over: false, spawnT: 1, itemT: 10, bossT: 0, bossUp: false, nextId: 1, out: [], acts: [],
  };
}
function setLv(S, lv) { S.lv = lv; S.map = MAPS[mapOf(lv)]; }
// Shared event: shown here and also sent to the friend (host only).
function emit(S, ev) { S.out.push(ev); S.on(ev); }

function phys(S, o, dt, drop) {
  if (drop) o.y += 3;
  const py = o.y;
  o.vy += GRAV * dt; o.x = clamp(o.x + o.vx * dt, 20, W - 20); o.y += o.vy * dt; o.ground = false;
  if (o.vy < 0) return;
  if (!drop) for (const q of S.map.plats)
    if (o.x > q.x && o.x < q.x + q.w && py <= q.y + 1 && o.y >= q.y) { o.y = q.y; o.vy = 0; o.ground = true; }
  if (o.y >= 0) {
    o.y = 0; o.vy = 0; o.ground = true;
    if (!o.noPad) for (const x of S.map.pads) if (Math.abs(o.x - x) < 34) { o.vy = -1500; o.ground = false; o.pad = 1; }
  }
}

// ---------- players ----------
function startAct(S, p, a, tg) {
  p.act = a; p.t = 0; p.hit.clear(); p.y0 = p.y; p.ax = R(p.x); p.tp = 0; p.tg = tg || [];
  const C = isBasic(a) && HEROES[p.hero].combo[+a[1]];
  p.dur = a === 'storm' ? ULT_T0 + p.tg.length * ULT_STEP + .55 : C ? C[0] : MOVES[a].dur || .3;
  S.on({ e: 'act', pid: p.id, a, x: p.x, y: p.y, f: p.f, h: p.hero });
}
function begin(S, p, a, tg) { // started on this phone: tell the other one
  startAct(S, p, a, tg);
  S.acts.push({ a, x: R(p.x), y: R(p.y), f: p.f, tg: p.tg });
}
const targets = (S, p, [n, r]) => S.enemies.filter(e => Math.abs(e.x - p.x) < r)
  .sort((m, q) => Math.abs(m.x - p.x) - Math.abs(q.x - p.x)).slice(0, n).map(e => e.id);
const resetCd = p => { for (const k in p.cd) p.cd[k] = 0; };

// Moves the player who uses this phone. inp: {mx,my,atk,buf:{jump,dash,s1,s2,s3,ult}}
function control(S, p, inp, dt) {
  for (const k in p.cd) p.cd[k] = Math.max(0, p.cd[k] - dt);
  p.comboT -= dt;
  const b = inp.buf, H = HEROES[p.hero];
  if (p.down) { p.act = null; p.vx = 0; phys(S, p, dt); return; }
  const turn = () => { // face where the stick points, or else the closest enemy
    if (Math.abs(inp.mx) > .2) { p.f = inp.mx > 0 ? 1 : -1; return; }
    let best = 300, f = 0;
    for (const e of S.enemies) { const d = Math.abs(e.x - p.x); if (d < best && Math.abs(e.y - p.y) < 220) { best = d; f = e.x > p.x ? 1 : -1; } }
    if (f) p.f = f;
  };
  if (!p.act || isBasic(p.act) || p.act === 'dash') {
    for (let i = 3; i >= 0; i--) {
      const k = SLOTS[i], a = H.sp[i];
      if (!(b[k] > 0) || p.cd[k] > 0) continue;
      let tg = [];
      if (MOVES[a].tg) { tg = targets(S, p, MOVES[a].tg); if (!tg.length) continue; } // nobody to hit: do not waste it
      b[k] = 0; turn(); p.cd[k] = CD[k]; begin(S, p, a, tg); break;
    }
  }
  if (b.dash > 0 && p.cd.dash <= 0 && (!p.act || isBasic(p.act))) {
    b.dash = 0; if (Math.abs(inp.mx) > .2) p.f = inp.mx > 0 ? 1 : -1; p.cd.dash = CD.dash; begin(S, p, 'dash');
  }
  if (inp.atk && !p.act) {
    turn();
    p.combo = p.comboT > 0 ? (p.combo + 1) % H.combo.length : 0;
    p.comboT = H.combo[p.combo][0] + .35;
    begin(S, p, 'c' + p.combo);
  }

  const a = p.act, t = p.t;
  if (a === 'storm') { // jump from victim to victim
    const i = Math.floor((t - ULT_T0) / ULT_STEP), id = p.tg[clamp(i, 0, p.tg.length - 1)];
    const e = i >= 0 && S.enemies.find(q => q.id === id);
    if (e) { p.f = i % 2 ? 1 : -1; p.x = clamp(e.x - p.f * 30, 20, W - 20); p.y = e.y; }
    p.vx = p.vy = 0; return;
  }
  const L = LIFT[a];
  if (L) { // up, hang, crash down
    const [hgt, t1, t2, t3, fwd] = L, fl = floorUnder(S, p.x, p.y0), top = p.y0 - hgt;
    p.y = t < t1 ? p.y0 + (top - p.y0) * Math.sin(t / t1 * Math.PI / 2) : t < t2 ? top : t < t3 ? top + (fl - top) * ((t - t2) / (t3 - t2)) : fl;
    p.vy = 0; p.vx = 0; p.ground = t >= t3;
    if (t < t3) p.x = clamp(p.x + (inp.mx * 380 + (t < t1 ? p.f * fwd : 0)) * dt, 20, W - 20);
    return;
  }
  if (a === 'beam') { p.vx = -p.f * (t > .35 ? 25 : 0); p.vy = Math.min(p.vy, 40); phys(S, p, dt); return; }
  if (a === 'dash' || a === 'charge' || a === 'whirl') {
    p.vx = p.f * (a === 'dash' ? 1050 : a === 'charge' ? 820 : 470); if (a === 'dash') p.vy = 0; phys(S, p, dt); return;
  }
  if (a === 'smoke' && t >= .25 && !p.tp) { p.tp = 1; p.x = clamp(p.x + p.f * 280, 20, W - 20); }

  const M = MOVES[a] || {}, C = isBasic(a) && H.combo[+a[1]];
  let want = inp.mx * 340 * H.spd * (a === 'spin' ? 1.25 : C ? .35 : M.sp ? 0 : 1);
  if (C && t < .12) want += p.f * C[9];
  p.vx += (want - p.vx) * Math.min(1, dt * 14);
  if ((!a || a === 'spin') && Math.abs(inp.mx) > .2) p.f = inp.mx > 0 ? 1 : -1;
  if (p.ground) p.jumps = 0;
  if (b.jump > 0 && p.jumps < H.jumps && (!M.sp || a === 'spin')) {
    b.jump = 0; p.jumps++; p.vy = -880; S.on({ e: 'jump', x: p.x, y: p.y, n: p.jumps });
  }
  phys(S, p, dt, inp.my > .7 && p.ground && p.y < 0);
  if (p.pad) { p.pad = 0; p.jumps = 1; S.on({ e: 'pad', x: p.x, y: p.y }); }
}

// Hits every enemy in a box (world units). Only the host changes enemies. Pushes away from the player.
function box(S, p, x0, x1, y0, y1, dmg, kx, ky, o) {
  if (!S.host) return;
  for (const e of S.enemies.slice()) {
    if (p.hit.has(e.id)) continue;
    const [hw, hh] = ebox(e);
    if (e.x + hw < x0 || e.x - hw > x1 || e.y < y0 || e.y - hh > y1) continue;
    p.hit.add(e.id);
    hurtE(S, e, dmg, (Math.sign(e.x - p.x) || p.f) * kx, ky, p, o);
  }
}
// Same, but the box is in front of (or around) the player.
function area(S, p, d0, d1, up, dn, dmg, kx, ky, o) {
  box(S, p, p.f > 0 ? p.x + d0 : p.x - d1, p.f > 0 ? p.x + d1 : p.x - d0, p.y - up, p.y + dn, dmg, kx, ky, o);
}

// Player projectiles ("zaps"). Made the same way on both phones from the moves; only the host deals damage.
const zap = (S, p, o) => S.zaps.push(Object.assign({ pid: p.id, t: 0, hit: new Set(), vx: 0, vy: 0, w: 20, h: 20, kx: 200, ky: -100 }, o));
function explode(S, z) {
  S.on({ e: 'zboom', x: z.x, y: z.y, r: z.boom, pid: z.pid, k: z.k });
  const p = S.players[z.pid];
  if (!S.host || !p) return;
  for (const e of S.enemies.slice()) {
    const [hw, hh] = ebox(e), dx = e.x - z.x;
    if (Math.abs(dx) < z.boom + hw && Math.abs(e.y - hh / 2 - z.y) < z.boom * .7 + hh / 2) hurtE(S, e, z.dmg, (Math.sign(dx) || 1) * 420, -500, p, z);
  }
}
function stepZaps(S, dt) {
  S.zaps = S.zaps.filter(z => {
    const t0 = z.t; z.t += dt;
    if (z.k === 'ham' && z.t > .45) { // the hammer flies back to its owner
      const p = S.players[z.pid];
      if (!p) return false;
      if (!z.back) { z.back = 1; z.hit.clear(); }
      const dx = p.x - z.x, dy = p.y - 60 - z.y, d = Math.hypot(dx, dy);
      if (d < 45) return false;
      z.vx = dx / d * 1100; z.vy = dy / d * 1100;
    }
    z.x += z.vx * dt; z.y += z.vy * dt;
    if (z.tick && Math.floor(z.t / z.tick) > Math.floor(t0 / z.tick)) z.hit.clear();
    if (z.t >= z.life) { if (z.boom) explode(S, z); return false; }
    if (z.fall) return true; // falls until it lands, then explodes
    const p = S.players[z.pid];
    for (const e of S.enemies.slice()) {
      if (z.hit.has(e.id)) continue;
      const [hw, hh] = ebox(e);
      if (Math.abs(e.x - z.x) > hw + z.w || e.y - hh > z.y + z.h || e.y < z.y - z.h) continue;
      if (z.boom) { explode(S, z); return false; }
      z.hit.add(e.id);
      if (S.host && p) hurtE(S, e, z.dmg, z.kx * (Math.sign(z.vx) || Math.sign(e.x - z.x) || 1), z.ky, p, z);
      if (!z.pierce) { S.on({ e: 'zhit', x: z.x, y: z.y, k: z.k, pid: z.pid }); return false; }
    }
    return true;
  });
}

// Plays a player's current move. Runs on both phones; damage happens only on the host.
function stepAct(S, p, dt) {
  p.inv = Math.max(0, p.inv - dt); p.flash = Math.max(0, p.flash - dt);
  if (!p.act) return;
  if (p.down) { p.act = null; return; }
  const t0 = p.t, t = p.t += dt, at = T => t0 < T && t >= T, every = T => Math.floor(t / T) > Math.floor(t0 / T);
  const fx = (k, o) => S.on(Object.assign({ e: k, pid: p.id, x: p.x, y: p.y, f: p.f, h: p.hero }, o));
  const f = p.f, X = p.x, Y = p.y;
  const shock = dmg => { for (const d of [-1, 1]) zap(S, p, { k: 'shock', x: X + d * 60, y: Y - 28, vx: d * 820, life: .75, w: 40, h: 30, dmg, kx: 250, ky: -650, pierce: 1 }); };
  switch (p.act) {
    case 'dash': area(S, p, -30, 50, 100, 20, 12, 120, -120); break;
    // Brawler
    case 'spin': if (every(.12)) { p.hit.clear(); fx('spin'); area(S, p, -165, 165, 150, 50, 30, 130, -60); } break;
    case 'beam':
      if (at(.35)) fx('beam');
      if (t > .35 && t < 1.15 && every(.1)) { p.hit.clear(); area(S, p, 0, 1100, 140, 60, 45, 320, -80); }
      break;
    case 'slam': if (at(.6)) { fx('slam'); area(S, p, -430, 430, 280, 120, 170, 520, -620); } break;
    case 'nova':
      if (at(.3)) fx('charge');
      if (at(1.05)) {
        fx('throw'); const fl = floorUnder(S, X + f * 300, Y);
        zap(S, p, { k: 'nova', x: X, y: Y - 110, vx: f * 750, vy: (fl - Y + 110) / .4, life: .4, boom: 520, dmg: 380, fall: 1 });
      }
      break;
    // Blade
    case 'whirl': if (every(.1)) { p.hit.clear(); fx('whirl'); area(S, p, -130, 130, 140, 40, 20, 260, -160); } break;
    case 'wave':
      if (at(.12) || at(.38)) { fx('cast'); zap(S, p, { k: 'cres', x: X + f * 40, y: Y - 60, vx: f * 1150, life: .8, w: 40, h: 85, dmg: 70, kx: 420, ky: -160, pierce: 1 }); }
      break;
    case 'rise':
      if (at(.1)) { fx('swing', { c: 9 }); area(S, p, -20, 150, 260, 40, 45, 160, -1050); }
      if (at(.62)) { p.hit.clear(); fx('slam', { s: .5 }); area(S, p, -230, 230, 220, 90, 90, 420, -520); }
      break;
    case 'moon':
      if (at(.15)) fx('sheath');
      if (at(1)) { fx('moon'); box(S, p, X - 760, X + 760, Y - 520, Y + 320, 650, 500, -500); }
      break;
    // Mage
    case 'frost': if (at(.25)) { fx('frost'); area(S, p, -330, 330, 220, 80, 35, 150, -100, { frz: 3 }); } break;
    case 'fire': if (at(.25)) { fx('cast'); zap(S, p, { k: 'fire', x: X + f * 50, y: Y - 62, vx: f * 850, life: 1.3, w: 28, h: 28, boom: 190, dmg: 140 }); } break;
    case 'chain':
      for (let i = 0; i < p.tg.length; i++) if (at(.3 + i * .12)) {
        const e = S.enemies.find(q => q.id === p.tg[i]);
        if (e) { fx('bolt', { x: e.x, y: e.y, i }); if (S.host) hurtE(S, e, 110, f * 100, -200, p, { stun: .6 }); }
      }
      break;
    case 'meteor':
      if (at(.15)) fx('charge');
      for (let i = 0; i < 12; i++) if (at(.4 + i * .15)) {
        const e = S.enemies.find(q => q.id === p.tg[i % p.tg.length]);
        const tx = e ? e.x : p.ax + ((i * 5) % 11 - 5) * 120, ty = e ? e.y : 0;
        zap(S, p, { k: 'met', x: tx - 260, y: ty - 820, vx: 520, vy: 1640, life: .5, boom: 150, dmg: 160, fall: 1 });
      }
      break;
    // Ninja
    case 'star':
      if (at(.08) || at(.22) || at(.36)) {
        fx('throw');
        for (const a of [-.14, 0, .14]) zap(S, p, { k: 'star', x: X + f * 30, y: Y - 64, vx: f * 1050 * Math.cos(a), vy: 1050 * Math.sin(a), life: .6, w: 16, h: 16, dmg: 32, kx: 150, pierce: 1 });
      }
      break;
    case 'clone': if (at(.2)) { fx('clone'); for (const d of [-1, 1]) zap(S, p, { k: 'clone', x: X, y: Y - 50, vx: d * 1150, life: .6, w: 40, h: 60, dmg: 65, kx: 300, ky: -300, pierce: 1 }); } break;
    case 'smoke': if (at(.05)) { fx('poof'); zap(S, p, { k: 'smoke', x: X, y: Y - 50, life: 3, w: 200, h: 110, dmg: 12, kx: 30, ky: 0, tick: .25, pierce: 1, stun: .5 }); } break;
    case 'storm': {
      for (let i = 0; i < p.tg.length; i++) if (at(ULT_T0 + i * ULT_STEP)) {
        const e = S.enemies.find(q => q.id === p.tg[i]);
        if (e) fx('cut', { x: e.x, y: e.y, i });
      }
      if (at(ULT_T0 + p.tg.length * ULT_STEP + .15)) {
        fx('boom');
        if (S.host) for (const id of p.tg) {
          const e = S.enemies.find(q => q.id === id);
          if (e) hurtE(S, e, 520, (Math.random() - .5) * 900, -500, p);
        }
      }
      break;
    }
    // Titan
    case 'quake': if (at(.45)) { fx('slam', { s: .6 }); area(S, p, -160, 160, 150, 60, 50, 300, -400); shock(55); } break;
    case 'hammer': if (at(.2)) { fx('throw'); zap(S, p, { k: 'ham', x: X + f * 30, y: Y - 70, vx: f * 1000, life: 1.4, w: 40, h: 40, dmg: 50, kx: 300, ky: -250, pierce: 1 }); } break;
    case 'charge': // carry them along, then a big shove at the end
      if ((t0 === 0 || every(.08)) && t < 1) { p.hit.clear(); area(S, p, -10, 120, 130, 30, 22, 860, -150); }
      if (at(1)) { p.hit.clear(); fx('swing', { c: 9 }); area(S, p, -20, 140, 140, 40, 45, 650, -550); }
      break;
    case 'shatter':
      if (at(.72)) { fx('slam'); area(S, p, -220, 220, 240, 100, 120, 450, -650); }
      for (let i = 1; i <= 8; i++) if (at(.72 + i * .07)) for (const d of [-1, 1]) {
        const x = X + d * i * 90;
        fx('spike', { x, y: Y }); box(S, p, x - 45, x + 45, Y - 170, Y + 30, 140, 200, -1000);
      }
      break;
    default:
      if (isBasic(p.act)) { // basic combo hit
        const H = HEROES[p.hero], i = +p.act[1], C = H.combo[i];
        if (C && at(C[1])) {
          fx('swing', { c: i, fin: i === H.combo.length - 1 ? 1 : 0 });
          if (C[10] === 'bolt') zap(S, p, { k: 'bolt', x: X + f * 40, y: Y - 64, vx: f * 1150, life: .55, w: 18, h: 18, dmg: C[6], kx: C[7], ky: C[8] });
          else area(S, p, C[2], C[3], C[4], C[5], C[6], C[7], C[8]);
          if (C[10] === 'shock') shock(30);
        }
      }
  }
  if (p.act && p.t >= p.dur) p.act = null;
}

// ---------- host only: enemies, HP, rounds, pickups ----------
function hurtE(S, e, dmg, kx, ky, p, o) {
  const T = TYPES[e.ty], i = S.enemies.indexOf(e);
  if (i < 0) return;
  const d = R(dmg * (1 + .04 * (S.lv - 1)) * (p.fury > 0 ? 2 : 1) * (.9 + Math.random() * .2)), k = T.boss ? .15 : 1;
  e.hp -= d;
  if (o && o.frz) { e.st = 3; e.t = T.boss ? 1 : o.frz; }
  else if (!T.boss && e.st !== 3) { e.st = 2; e.t = Math.max(.3, (o && o.stun) || 0); }
  e.vx = kx * k / T.s; if (ky && !T.fly) { e.vy = ky * k / T.s; e.ground = false; }
  emit(S, { e: 'hit', id: e.id, x: R(e.x), y: R(e.y - ebox(e)[1] * .6), d, pid: p.id });
  if (e.hp > 0) return;
  S.enemies.splice(i, 1);
  S.kills++; S.lvKills++; p.kills++;
  if (!p.down) p.hp = Math.min(maxHp(p), p.hp + T.heal);
  emit(S, { e: 'die', id: e.id, ty: e.ty, x: R(e.x), y: R(e.y), f: e.f, vx: R(kx / T.s), vy: R(ky / T.s), pid: p.id });
  if (T.boss) for (let j = 0; j < 3; j++) dropItem(S, j, e.x + (j - 1) * 80, e.y - 100);
  else if (e.ty === 2 && Math.random() < .25) dropItem(S, Math.floor(Math.random() * 3), e.x, e.y - 60);
  if (S.lv % 5 && S.lvKills >= goal(S.lv)) levelUp(S);
}
function levelUp(S) {
  const wasBoss = S.lv % 5 === 0;
  setLv(S, S.lv + 1); S.lvKills = 0;
  for (const p of S.players) if (!p.down) p.hp = wasBoss ? maxHp(p) : Math.min(maxHp(p), p.hp + 25);
  emit(S, { e: 'lv', lv: S.lv });
  if (S.lv % 5 === 0) S.bossT = 2.5; // boss arrives after the banner
}
function spawnBosses(S) {
  const n = S.lv / 5, list = BOSSES[(n - 1) % BOSSES.length], k = (1 + .45 * (n - 1)) * (S.players.length > 1 ? 1.5 : 1);
  list.forEach((ty, i) => {
    const p = S.players[i % S.players.length], e = spawn(S, ty, clamp(p.x + (i % 2 ? -1 : 1) * 600, 100, W - 100), TYPES[ty].fly ? -450 : -350);
    e.hp = e.max = R(TYPES[ty].hp * k);
  });
  S.bossUp = true;
  emit(S, { e: 'boss', ty: list[0] });
}
function hurtP(S, p, d, dir) {
  if (p.down || p.inv > 0 || immune(p)) return;
  p.inv = .5; p.calm = 0;
  if (!S.immortal) p.hp -= d * (1 + .06 * (S.lv - 1));
  emit(S, { e: 'ph', pid: p.id, dir, x: R(p.x), y: R(p.y) });
  if (p.hp <= 0) { p.hp = 0; p.down = true; p.rev = 0; p.act = null; emit(S, { e: 'down', pid: p.id }); }
}
const maxAlive = S => Math.min(80, R((4 + S.lv * 3) * (S.players.length > 1 ? 1.5 : 1)));

function spawn(S, ty, x, y) {
  if (ty === undefined) {
    const r = Math.random();
    ty = S.lv >= 4 && r < .1 ? 2 : S.lv >= 3 && r < .24 ? 3 : S.lv >= 2 && r < .48 ? 1 : 0;
  }
  if (x === undefined) {
    const p = S.players[Math.floor(Math.random() * S.players.length)];
    const side = Math.random() < .5 ? -1 : 1;
    x = p.x + side * (720 + Math.random() * 250);
    if (x < 20 || x > W - 20) x = p.x - side * (720 + Math.random() * 250);
    x = clamp(x, 20, W - 20); y = Math.random() < .25 ? -500 : 0;
  }
  const T = TYPES[ty], hp = T.boss ? T.hp : T.hp * Math.min(6, 1 + .07 * (S.lv - 1));
  const e = {
    id: S.nextId++, ty, x, y, vx: 0, vy: 0, f: 1, st: 0, t: 0, m: 0, hp, max: hp, cool: T.boss ? 1.5 : .5, ground: false, noPad: !!T.boss,
    off: (Math.random() - .5) * 50, sp: T.boss ? 1 : .85 + Math.random() * .3, hop: Math.random() * 2,
  };
  S.enemies.push(e);
  return e;
}
function shoot(S, k, x, y, vx, vy, life, d) { S.shots.push({ id: S.nextId++, k, x, y, vx, vy, life, d }); }
function aim(S, k, x, y, tx, ty, sp, d, life) { const dx = tx - x, dy = ty - y, n = Math.hypot(dx, dy) || 1; shoot(S, k, x, y, dx / n * sp, dy / n * sp, life, d); }
function dropItem(S, k, x, y) { S.items.push({ id: S.nextId++, k, x: clamp(x, 40, W - 40), y, vx: 0, vy: -300, ground: false, noPad: true, life: 20 }); }

// boss hits players in a box in front of it
function bhit(S, e, x0, x1, up, dn, dmg) {
  for (const p of S.players) { const d = (p.x - e.x) * e.f; if (!p.down && d >= x0 && d <= x1 && p.y > e.y - up && p.y < e.y + dn) hurtP(S, p, dmg, e.f); }
}
function touch(S, e, dmg) {
  const [hw, hh] = ebox(e);
  for (const p of S.players) if (!p.down && Math.abs(p.x - e.x) < hw + 15 && p.y > e.y - hh && p.y - 100 < e.y) hurtP(S, p, dmg, Math.sign(p.x - e.x) || e.f);
}
function quake(S, e, dmg) { // crash into the ground: waves run along it both ways (jump over them)
  emit(S, { e: 'quake', x: R(e.x), y: R(e.y), ty: e.ty });
  bhit(S, e, -180, 180, 120, 40, dmg);
  for (const d of [-1, 1]) shoot(S, 2, e.x + d * 70, e.y - 30, d * 620, 0, 1.6, R(dmg * .8));
}
function fly(e, tx, ty, sp, dt) {
  const k = Math.min(1, dt * 3);
  e.vx += (clamp((tx - e.x) * 2.5, -sp, sp) - e.vx) * k; e.vy += (clamp((ty - e.y) * 2.5, -sp, sp) - e.vy) * k;
  e.x = clamp(e.x + e.vx * dt, 40, W - 40); e.y = Math.min(-10, e.y + e.vy * dt); e.ground = false;
}

function stepBoss(S, e, p, dt) {
  const T = TYPES[e.ty], t0 = e.t, rage = e.hp < e.max / 2 ? 1.3 : 1, dx = p.x - e.x, ad = Math.abs(dx);
  const at = x => t0 < x && e.t >= x;
  const go = m => { e.st = 1; e.m = m; e.t = 0; e.land = 0; emit(S, { e: 'batk', ty: e.ty, m, x: R(e.x), y: R(e.y) }); };
  if (e.st === 1) {
    e.t += dt;
    if (e.t >= BOSS_LEN[e.ty][e.m] && !(e.ty === 4 && e.m === 1 && !e.land)) { e.st = 0; e.t = 0; e.cool = (.5 + Math.random() * .9) / rage; }
  }
  const idle = e.st === 0, m = idle ? -1 : e.m;
  if (idle && ad > 8) e.f = dx > 0 ? 1 : -1;
  switch (e.ty) {
    case 4: case 7: { // gorilla king, hulk: on the ground
      if (idle) {
        e.vx += (Math.sign(dx) * (ad > T.reach * .8 ? T.spd * rage : 0) - e.vx) * Math.min(1, dt * 6);
        if (e.cool <= 0) { if (ad < T.reach && Math.abs(p.y - e.y) < 150) go(0); else if (ad < 800) go(Math.random() < .5 ? 1 : 2); }
      } else if (m === 0) { // swipe / punch
        e.vx *= Math.max(0, 1 - dt * 8);
        if (at(e.ty === 4 ? .45 : .4)) bhit(S, e, -20, T.reach + 30, 180, 60, T.dmg);
      } else if (e.ty === 4 && m === 1) { // leap and crash
        if (e.t < .45) e.vx *= Math.max(0, 1 - dt * 8);
        if (at(.45)) { e.vy = -1150; e.vx = clamp(dx / .95, -950, 950); e.ground = false; }
        if (e.t > .6 && e.ground && !e.land) { e.land = 1; e.t = BOSS_LEN[4][1] - .5; quake(S, e, T.dmg); }
        if (e.land) e.vx = 0;
        if (e.t > 4) e.land = 1;
      } else if (e.ty === 4) { // roar, then charge
        if (e.t < .9) e.vx = 0; else { e.vx = e.f * 720 * rage; touch(S, e, T.dmg); }
        if (e.t > .95 && (e.x <= 25 || e.x >= W - 25)) e.t = 99;
      } else if (m === 1) { // hulk throws a boulder
        e.vx = 0;
        if (at(.6)) { const tt = Math.max(.6, ad / 700); shoot(S, 5, e.x + e.f * 30, e.y - 200, dx / tt, (p.y - 40 - e.y + 200) / tt - 350 * tt, 3, T.dmg); }
      } else { e.vx = 0; if (at(.65)) quake(S, e, T.dmg); } // hulk ground pound
      phys(S, e, dt);
      break;
    }
    case 5: { // warlock: floats, throws fire, calls spiders, teleports
      fly(e, p.x + (e.x < p.x ? -1 : 1) * 380, -70 + Math.sin(S.time * 2) * 25, T.spd, dt);
      if (ad > 8) e.f = dx > 0 ? 1 : -1;
      if (idle && e.cool <= 0) go(S.enemies.filter(q => q.ty === 6).length < 6 && Math.random() < .35 ? 1 : Math.random() < .3 ? 2 : 0);
      if (m === 0) for (const T0 of [.4, .6, .8]) if (at(T0)) aim(S, 1, e.x + e.f * 50, e.y - 130, p.x, p.y - 50, 560, T.dmg, 3);
      if (m === 1 && at(.7)) { for (let i = -1; i <= 1; i++) spawn(S, 6, clamp(e.x + i * 90, 30, W - 30), e.y + 20); emit(S, { e: 'summon', x: R(e.x), y: R(e.y) }); }
      if (m === 2 && at(.45)) {
        emit(S, { e: 'tp', x: R(e.x), y: R(e.y) });
        e.x = clamp(p.x + (Math.random() < .5 ? -1 : 1) * 320, 60, W - 60); e.vx = 0;
        emit(S, { e: 'tp', x: R(e.x), y: R(e.y) });
      }
      break;
    }
    case 8: { // dragon: hovers, breathes fire, dives
      if (m !== 1) {
        fly(e, p.x - e.f * 330, -150 + Math.sin(S.time * 1.7) * 30, T.spd, dt);
        if (idle && e.cool <= 0) go(Math.random() < .4 ? 0 : Math.random() < .5 ? 1 : 2);
      }
      if (m === 0 && e.t > .5 && e.t < 1.7 && Math.floor(e.t / .05) > Math.floor(t0 / .05))
        aim(S, 3, e.x + e.f * 100, e.y - 70, p.x + (Math.random() - .5) * 120, p.y - 30, 650, R(T.dmg * .35), .9);
      if (m === 1) {
        if (e.t < .4) { e.vx *= Math.max(0, 1 - dt * 5); e.vy = -150; }
        if (at(.4)) { const tx = p.x - e.x, ty = p.y - 20 - e.y, d = Math.hypot(tx, ty) || 1; e.dvx = tx / d * 1000; e.dvy = ty / d * 1000; e.f = tx > 0 ? 1 : -1; }
        if (e.t >= .4) { e.vx = e.dvx; e.vy = e.t < 1.1 ? e.dvy : -500; touch(S, e, T.dmg); }
        e.x = clamp(e.x + e.vx * dt, 40, W - 40); e.y = clamp(e.y + e.vy * dt, -600, -10);
      }
      if (m === 2) for (let i = 0; i < 5; i++) if (at(.5 + i * .15)) aim(S, 1, e.x + e.f * 100, e.y - 70, p.x + (i - 2) * 110, p.y - 20, 600, T.dmg, 2);
      break;
    }
    case 9: { // reaper: scythe, dash through, homing souls
      if (m !== 1) fly(e, p.x - (Math.sign(dx) || 1) * (m === 0 ? 90 : 150), Math.min(-30, p.y - 30) + Math.sin(S.time * 3) * 12, T.spd * rage, dt);
      if (idle && e.cool <= 0) go(ad < T.reach ? 0 : Math.random() < .55 ? 1 : 2);
      if (m === 0 && at(.5)) bhit(S, e, -30, T.reach + 20, 200, 80, T.dmg);
      if (m === 1) {
        if (at(.4)) {
          const s = Math.random() < .5 ? -1 : 1;
          emit(S, { e: 'tp', x: R(e.x), y: R(e.y) });
          e.x = clamp(p.x + s * 520, 40, W - 40); e.y = Math.min(-30, p.y - 30); e.f = -s;
          emit(S, { e: 'tp', x: R(e.x), y: R(e.y) });
        }
        if (e.t > .65 && e.t < 1.3) { e.vx = e.f * 1300; e.x = clamp(e.x + e.vx * dt, 40, W - 40); touch(S, e, T.dmg); } else e.vx = 0;
      }
      if (m === 2 && at(.6)) for (let i = 0; i < 5; i++) {
        const a = i / 5 * 6.28; shoot(S, 4, e.x + Math.cos(a) * 70, e.y - 100 + Math.sin(a) * 70, Math.cos(a) * 200, Math.sin(a) * 200, 5, 12);
      }
      break;
    }
  }
}

function stepEnemy(S, e, dt) {
  const T = TYPES[e.ty];
  let p = null, best = 1e9;
  for (const q of S.players) if (!q.down && Math.abs(q.x - e.x) + Math.abs(q.y - e.y) < best) { best = Math.abs(q.x - e.x) + Math.abs(q.y - e.y); p = q; }
  e.cool -= dt; e.hop -= dt;
  if (e.st >= 2) { // knocked (2) or frozen (3)
    e.t -= dt; if (e.ground || T.fly) e.vx *= Math.max(0, 1 - dt * 6);
    if (e.t <= 0) { e.st = 0; e.t = 0; }
    if (T.fly) { e.x = clamp(e.x + e.vx * dt, 40, W - 40); e.vy = 0; } else phys(S, e, dt);
    return;
  }
  if (!p) { e.vx = 0; if (!T.fly) phys(S, e, dt); return; }
  if (T.boss) { stepBoss(S, e, p, dt); return; }
  let drop = false;
  if (e.st === 1) {
    const t0 = e.t; e.t += dt; e.vx *= Math.max(0, 1 - dt * 10);
    if (t0 < .42 && e.t >= .42) {
      if (e.ty === 3) {
        const dx = p.x - e.x, tt = Math.max(.35, Math.abs(dx) / 620);
        shoot(S, 0, e.x, e.y - 70, dx / tt, (p.y - e.y) / tt - 300 * tt, 2.5, T.dmg);
      } else if ((p.x - e.x) * e.f > -30 && Math.abs(p.x - e.x) < T.reach + 25 && p.y > e.y - 110 * T.s && p.y < e.y + 70)
        hurtP(S, p, T.dmg, e.f);
    }
    if (e.t > .7) { e.st = 0; e.cool = .5 + Math.random() * .9; }
  } else {
    const dx = p.x + (e.ty === 3 ? 0 : e.off) - e.x, ad = Math.abs(p.x - e.x), dy = p.y - e.y;
    if (ad > 8) e.f = p.x > e.x ? 1 : -1;
    const near = ad < T.reach && (e.ty === 3 || Math.abs(dy) < 80 * T.s);
    if (near && e.cool <= 0) { e.st = 1; e.t = 0; }
    const want = near ? (e.ty === 3 && ad < 220 ? -e.f : 0) : clamp(dx / 30, -1, 1);
    if (e.ty === 6 && e.ground && e.hop <= 0 && ad < 260 && ad > 70 && Math.abs(dy) < 60) { e.vy = -620; e.vx = e.f * 520; e.ground = false; e.hop = 1.6; } // spider pounce
    else if (e.ty !== 6 || e.ground) e.vx += (want * T.spd * e.sp * Math.min(1.5, 1 + S.lv * .015) - e.vx) * Math.min(1, dt * 8);
    if (e.ground && e.hop <= 0 && ad < 300) {
      if (dy < -70) { e.vy = -Math.sqrt(2 * GRAV * Math.min(330, 40 - dy)); e.hop = 1 + Math.random() * 1.5; }
      else if (dy > 70 && e.y < 0) { drop = true; e.hop = .5; }
    }
  }
  phys(S, e, dt, drop);
}

function pick(S, p, it) {
  if (it.k === 0) p.hp = Math.min(maxHp(p), p.hp + 50);
  if (it.k === 1 && p.id === 0) resetCd(p); // host's own player; the friend's phone resets its own (applySnap)
  if (it.k === 2) p.fury = 10;
  emit(S, { e: 'pick', pid: p.id, k: it.k, x: R(it.x), y: R(it.y) });
}
function stepItems(S, dt) {
  if ((S.itemT -= dt) <= 0) {
    S.itemT = 12 + Math.random() * 6;
    const p = S.players[Math.floor(Math.random() * S.players.length)];
    if (S.items.length < 3) dropItem(S, Math.floor(Math.random() * 3), p.x + (Math.random() - .5) * 900, -700);
  }
  S.items = S.items.filter(it => {
    phys(S, it, dt); it.life -= dt;
    for (const p of S.players) if (!p.down && Math.abs(p.x - it.x) < 45 && it.y > p.y - 110 && it.y < p.y + 40) { pick(S, p, it); return false; }
    return it.life > 0;
  });
}

function stepHost(S, dt) {
  if (S.over) return;
  S.time += dt;
  const frozen = S.players.some(p => MOVES[p.act] && MOVES[p.act].frz);
  if (!frozen) {
    const boss = S.lv % 5 === 0;
    if (boss && S.bossT > 0 && (S.bossT -= dt) <= 0) spawnBosses(S);
    if (boss && S.bossUp && !S.enemies.some(e => TYPES[e.ty].boss)) { S.bossUp = false; levelUp(S); }
    if ((S.spawnT -= dt) <= 0) {
      if (!boss && S.enemies.length < maxAlive(S)) { spawn(S); S.spawnT = Math.max(.12, 1.1 * Math.pow(.9, S.lv - 1)); }
      else if (boss && S.bossUp && S.enemies.length < 5) { spawn(S, Math.random() < .5 ? 0 : 1); S.spawnT = 3; }
    }
    for (const e of S.enemies.slice()) stepEnemy(S, e, dt);
    S.shots = S.shots.filter(b => {
      const K = SHOTS[b.k];
      if (b.k === 4) { // souls drift toward the closest player
        let q = null, best = 1e9;
        for (const p of S.players) if (!p.down && Math.hypot(p.x - b.x, p.y - b.y) < best) { best = Math.hypot(p.x - b.x, p.y - b.y); q = p; }
        if (q) { const dx = q.x - b.x, dy = q.y - 50 - b.y, d = Math.hypot(dx, dy) || 1, k = Math.min(1, dt * 1.5); b.vx += (dx / d * 280 - b.vx) * k; b.vy += (dy / d * 280 - b.vy) * k; }
      }
      b.vy += K.g * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      for (const p of S.players) if (!p.down && Math.abs(p.x - b.x) < 14 + K.r && b.y - K.r < p.y + 5 && b.y + K.r > p.y - 100) {
        hurtP(S, p, b.d, Math.sign(b.vx) || 1);
        if (b.k !== 2) return false;
      }
      if (b.k === 2 && floorUnder(S, b.x, b.y + 30) !== b.y + 30) return false; // wave ran off the edge
      return b.life > 0 && b.y < 5;
    });
    stepItems(S, dt);
  }
  for (const p of S.players) {
    p.calm += dt; p.fury = Math.max(0, p.fury - dt);
    if (!p.down) { p.hp = Math.min(maxHp(p), p.hp + (p.calm > 3 ? 8 : 2.5) * dt); continue; }
    const friend = S.players.find(q => q !== p && !q.down);
    if (!friend) continue;
    p.rev += dt / 12 * (Math.hypot(friend.x - p.x, friend.y - p.y) < 140 ? 5 : 1); // standing close = faster revive
    if (p.rev >= 1) { p.down = false; p.hp = maxHp(p) * .6; p.inv = 2; emit(S, { e: 'up', pid: p.id }); }
  }
  if (S.players.every(p => p.down)) { S.over = true; emit(S, { e: 'over' }); }
}

// One frame. me = index of the player on this phone.
function step(S, me, inp, dt) {
  const p = S.players[me];
  if (S.over) { for (const q of S.players) { q.act = null; q.vx = 0; } return; }
  if (p) control(S, p, inp, dt);
  for (const q of S.players) {
    if (q.id !== me && q.tx !== undefined) glide(q, dt);
    stepAct(S, q, dt);
  }
  stepZaps(S, dt);
  if (S.host) stepHost(S, dt);
  else {
    for (const e of S.enemies) glide(e, dt);
    for (const b of S.shots) { b.vy += SHOTS[b.k].g * dt; b.x += b.vx * dt; b.y += b.vy * dt; }
  }
}
// Smoothly follow the last position heard over wifi.
function glide(o, dt) {
  const k = Math.hypot(o.tx - o.x, o.ty_ - o.y) > 350 ? 1 : Math.min(1, dt * 18);
  o.x += (o.tx - o.x) * k; o.y += (o.ty_ - o.y) * k;
}

// ---------- wifi messages (all values are checked, never trusted) ----------
function snap(S) { // host -> friend
  const m = {
    t: 's', lv: S.lv, lk: S.lvKills, k: S.kills, im: S.immortal ? 1 : 0, ov: S.over ? 1 : 0,
    P: S.players.map(p => [R(p.x), R(p.y), R(p.vx), p.f, R(p.hp), p.down ? 1 : 0, +p.rev.toFixed(2), p.kills, p.ground ? 1 : 0, R(p.vy), p.hero, +p.fury.toFixed(1)]),
    E: S.enemies.map(e => [e.id, e.ty, R(e.x), R(e.y), e.f, e.st, +e.t.toFixed(2), +(e.hp / e.max).toFixed(3), R(e.vx), e.ground ? 1 : 0, e.m]),
    B: S.shots.map(b => [b.id, R(b.x), R(b.y), R(b.vx), R(b.vy), b.k]),
    I: S.items.map(i => [i.id, i.k, R(i.x), R(i.y)]),
    ev: S.out, ac: S.acts,
  };
  S.out = []; S.acts = [];
  return m;
}
const EVS = ['hit', 'die', 'lv', 'ph', 'down', 'up', 'over', 'pick', 'quake', 'batk', 'tp', 'summon', 'boss'];
function applySnap(S, m, me) {
  const lv = clamp(Math.floor(num(m.lv)), 1, 1e6);
  if (lv !== S.lv) setLv(S, lv);
  S.lvKills = num(m.lk); S.kills = num(m.k); S.immortal = !!m.im; S.over = !!m.ov;
  arr(m.P).slice(0, 2).forEach((a, i) => {
    a = arr(a);
    const p = S.players[i] || (S.players[i] = newPlayer(i, 0));
    p.hp = num(a[4]); p.down = !!a[5]; p.rev = num(a[6]); p.kills = num(a[7]); p.fury = num(a[11]);
    if (i === me) return;
    p.hero = idx(a[10], HEROES.length);
    p.tx = clamp(num(a[0]), 0, W); p.ty_ = clamp(num(a[1]), -3000, 0); p.vx = num(a[2]); p.f = num(a[3]) < 0 ? -1 : 1;
    p.ground = !!a[8]; p.vy = num(a[9]);
  });
  const old = new Map(S.enemies.map(e => [e.id, e]));
  S.enemies = arr(m.E).slice(0, 200).map(a => {
    a = arr(a);
    const id = num(a[0]), x = num(a[2]), y = num(a[3]), e = old.get(id) || { id, x, y, max: 1 };
    e.ty = idx(a[1], TYPES.length); e.tx = x; e.ty_ = y; e.f = num(a[4]) < 0 ? -1 : 1; e.st = num(a[5]); e.t = num(a[6]);
    e.hp = num(a[7]); e.vx = num(a[8]); e.ground = !!a[9]; e.m = idx(a[10], 3);
    return e;
  });
  S.shots = arr(m.B).slice(0, 300).map(a => (a = arr(a), { id: num(a[0]), x: num(a[1]), y: num(a[2]), vx: num(a[3]), vy: num(a[4]), k: idx(a[5], SHOTS.length) }));
  S.items = arr(m.I).slice(0, 20).map(a => (a = arr(a), { id: num(a[0]), k: idx(a[1], 3), x: num(a[2]), y: num(a[3]) }));
  applyActs(S, S.players[0], m.ac);
  for (const ev of arr(m.ev).slice(0, 300)) {
    if (!ev || typeof ev !== 'object' || !EVS.includes(ev.e)) continue;
    const o = { e: ev.e };
    for (const k of ['x', 'y', 'd', 'id', 'ty', 'f', 'vx', 'vy', 'pid', 'lv', 'dir', 'k', 'm']) if (k in ev) o[k] = num(ev[k]);
    if (o.ty !== undefined) o.ty = idx(o.ty, TYPES.length);
    if (o.e === 'pick' && o.k === 1 && o.pid === me && S.players[me]) resetCd(S.players[me]);
    S.on(o);
  }
}
function peerMsg(S) { // friend -> host
  const p = S.players[1], m = { t: 'p', x: R(p.x), y: R(p.y), vx: R(p.vx), vy: R(p.vy), f: p.f, g: p.ground ? 1 : 0, h: p.hero, ac: S.acts };
  S.acts = [];
  return m;
}
function applyPeer(S, m) {
  const p = S.players[1];
  if (!p) return;
  const h = idx(m.h, HEROES.length);
  if (h !== p.hero) { p.hero = h; p.hp = maxHp(p); }
  p.tx = clamp(num(m.x), 0, W); p.ty_ = clamp(num(m.y), -3000, 0); p.vx = num(m.vx); p.vy = num(m.vy);
  p.f = num(m.f) < 0 ? -1 : 1; p.ground = !!m.g;
  applyActs(S, p, m.ac);
}
function applyActs(S, p, acts) {
  for (const c of arr(acts).slice(0, 8)) {
    if (!c || !p || p.down || !Object.prototype.hasOwnProperty.call(MOVES, c.a)) continue;
    if (isBasic(c.a) && !HEROES[p.hero].combo[+c.a[1]]) continue;
    p.x = p.tx = clamp(num(c.x), 0, W); p.y = p.ty_ = clamp(num(c.y), -3000, 0); p.f = num(c.f) < 0 ? -1 : 1;
    startAct(S, p, c.a, arr(c.tg).slice(0, 14).map(num));
  }
}

// Simple computer player: used behind the main menu and by the tests.
function bot(S, me, inp) {
  const p = S.players[me];
  let e = null, best = 1e9, near = 0;
  for (const q of S.enemies) {
    const d = Math.abs(q.x - p.x);
    if (d < best) { best = d; e = q; }
    if (d < 350) near += TYPES[q.ty].boss ? 5 : 1;
  }
  inp.mx = inp.my = 0; inp.atk = false;
  if (!e) return;
  if (best > 70) inp.mx = Math.sign(e.x - p.x); else { inp.atk = true; inp.mx = Math.sign(e.x - p.x) * .3; }
  if (e.y < p.y - 100 && p.ground) inp.buf.jump = .1;
  if (near >= 3 && !p.act) for (const k of ['ult', 's3', 's2', 's1']) if (p.cd[k] <= 0) { inp.buf[k] = .1; break; }
}
const newInput = () => ({ mx: 0, my: 0, atk: false, buf: { jump: 0, dash: 0, s1: 0, s2: 0, s3: 0, ult: 0 } });

if (typeof module !== 'undefined') module.exports = {
  newSim, newPlayer, newInput, step, snap, applySnap, peerMsg, applyPeer, bot, startAct, spawn, hurtP, hurtE, maxAlive, levelUp, setLv, dropItem,
  maxHp, CD, TYPES, HEROES, MOVES, MAPS, W, goal,
};
