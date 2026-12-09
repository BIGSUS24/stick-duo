// Run: node test/sim.test.js
const A = require('assert');
const G = require('../app/src/main/assets/sim.js');
const DT = 1 / 60;
const tick = (S, inp, sec, useBot) => { for (let i = 0; i < sec * 60; i++) { if (useBot) G.bot(S, 0, inp); G.step(S, 0, inp, DT); S.out = []; S.acts = []; } };
const finite = S => { for (const e of S.enemies) A.ok(Number.isFinite(e.x + e.y + e.hp), 'enemy NaN'); for (const p of S.players) A.ok(Number.isFinite(p.x + p.y + p.hp), 'player NaN'); };

// Every hero: every special kills several enemies, starts its cooldown, cannot start again early.
G.HEROES.forEach((H, h) => ['s1', 's2', 's3', 'ult'].forEach((k, i) => {
  const S = G.newSim(true, false, () => {}, h), inp = G.newInput(), p = S.players[0];
  S.spawnT = 1e9; S.itemT = 1e9;
  for (let j = 0; j < 5; j++) { G.spawn(S, 0); Object.assign(S.enemies[j], { x: p.x + 40 + j * 15, y: 0 }); }
  inp.buf[k] = .1; G.step(S, 0, inp, DT);
  A.equal(p.act, H.sp[i], `${H.n} ${k}`);
  A.ok(p.cd[k] > G.CD[k] - .1, k + ' cooldown started');
  tick(S, inp, 4);
  A.ok(S.kills >= 3, `${H.n} ${H.sp[i]} killed ${S.kills}`);
  A.equal(p.act, null);
  inp.buf[k] = .1; G.step(S, 0, inp, DT);
  A.equal(p.act, null, k + ' must not start before its timer reaches 0');
}));

// Every hero: holding attack runs the whole combo, then starts over.
G.HEROES.forEach((H, h) => {
  const S = G.newSim(true, true, () => {}, h), inp = G.newInput(), p = S.players[0], seen = [];
  S.spawnT = 1e9; inp.atk = true;
  for (let i = 0; i < 300 && seen.length < H.combo.length + 1; i++) { G.step(S, 0, inp, DT); if (p.act && p.act !== seen[seen.length - 1]) seen.push(p.act); }
  A.deepEqual(seen, H.combo.map((_, i) => 'c' + i).concat('c0'), H.n + ' combo');
});

// Damage lowers HP, kills and time give it back, 0 HP ends a solo game.
{
  const S = G.newSim(true, false, () => {}), p = S.players[0], inp = G.newInput(), M = G.maxHp(p);
  S.spawnT = 1e9; S.itemT = 1e9;
  G.hurtP(S, p, 50, 1); A.equal(p.hp, M - 50);
  G.hurtP(S, p, 50, 1); A.equal(p.hp, M - 50, 'short safety time after a hit');
  G.spawn(S, 0); G.hurtE(S, S.enemies[0], 999, 0, 0, p); A.equal(p.hp, M - 47);
  tick(S, inp, 1); A.ok(p.hp > M - 46);
  p.inv = 0; G.hurtP(S, p, 9999, 1); A.ok(p.down);
  tick(S, inp, .1); A.ok(S.over);
}
// Immortal: HP never drops.
{
  const S = G.newSim(true, true, () => {}), p = S.players[0];
  for (let i = 0; i < 50; i++) { p.inv = 0; G.hurtP(S, p, 9999, 1); }
  A.equal(p.hp, G.maxHp(p)); A.ok(!p.down);
}
// Downed friend gets back up.
{
  const S = G.newSim(true, false, () => {}), inp = G.newInput();
  S.spawnT = 1e9; S.players.push(G.newPlayer(1, 4));
  G.hurtP(S, S.players[1], 9999, 1); A.ok(S.players[1].down);
  tick(S, inp, 4); A.ok(!S.players[1].down && !S.over);
}
// Rounds: map changes each round, round 5 is a boss round that only ends when the boss dies.
{
  const S = G.newSim(true, true, () => {}), inp = G.newInput(), maps = new Set([S.map.n]);
  S.spawnT = 1e9; S.itemT = 1e9;
  for (let lv = 1; lv < 5; lv++) { for (let i = 0; i < G.goal(lv); i++) { G.spawn(S, 0); G.hurtE(S, S.enemies[S.enemies.length - 1], 999, 0, 0, S.players[0]); } maps.add(S.map.n); }
  A.equal(S.lv, 5); A.equal(maps.size, 5, 'new map every round'); A.equal(S.map.n, 'Boss Arena');
  tick(S, inp, 3);
  const boss = S.enemies.find(e => G.TYPES[e.ty].boss); A.ok(boss, 'boss came');
  for (let i = 0; i < 40; i++) { G.spawn(S, 0); G.hurtE(S, S.enemies[S.enemies.length - 1], 999, 0, 0, S.players[0]); }
  A.equal(S.lv, 5, 'killing small ones does not end a boss round');
  G.hurtE(S, boss, 1e6, 0, 0, S.players[0]); tick(S, inp, .1);
  A.equal(S.lv, 6); A.ok(S.items.length >= 3, 'boss drops goodies');
}
// Every boss fights an immortal bot for a while: it attacks, nothing turns into NaN.
for (const lv of [5, 10, 15, 20, 25]) {
  let hurt = 0;
  const S = G.newSim(true, true, e => { if (e.e === 'ph') hurt++; }), inp = G.newInput();
  G.setLv(S, lv); S.bossT = .1; S.spawnT = 1e9;
  tick(S, inp, 1);
  const bosses = S.enemies.filter(e => G.TYPES[e.ty].boss);
  A.ok(bosses.length, 'boss at ' + lv);
  for (let i = 0; i < 40 * 60 && S.lv === lv; i++) { inp.mx = 0; G.step(S, 0, inp, DT); S.out = []; } // stand still and take it
  finite(S);
  A.ok(hurt > 3, `${G.TYPES[bosses[0].ty].n} hit the player ${hurt} times`);
  const T = G.TYPES[bosses[0].ty]; console.log(`${T.n}: hit a standing player ${hurt} times in 40s`);
}
// Pickups: heart heals, bolt resets cooldowns, fury doubles damage.
{
  const S = G.newSim(true, false, () => {}), p = S.players[0], inp = G.newInput();
  S.spawnT = 1e9; S.itemT = 1e9; p.hp = 50; p.cd.ult = 20;
  for (const k of [0, 1, 2]) { G.dropItem(S, k, p.x, -20); tick(S, inp, .5); }
  A.ok(p.hp >= 100); A.equal(p.cd.ult, 0); A.ok(p.fury > 8);
}
// Long immortal bot game with every hero: rounds go up, nothing turns into NaN.
G.HEROES.forEach((H, h) => {
  const S = G.newSim(true, true, () => {}, h), inp = G.newInput(); const m1 = G.maxAlive(S);
  tick(S, inp, 240, true);
  A.ok(S.lv > 4, H.n + ' round ' + S.lv); A.ok(G.maxAlive(S) > m1);
  finite(S);
  console.log(`4 min immortal ${H.n} bot: round ${S.lv}, kills ${S.kills}`);
});
// How long does a mortal bot last? (balance hint only)
{
  const r = [];
  for (let i = 0; i < 5; i++) { const S = G.newSim(true, false, () => {}, i), inp = G.newInput(); while (!S.over && S.time < 1200) tick(S, inp, 1, true); r.push(`${G.HEROES[i].n} ${Math.round(S.time)}s/R${S.lv}`); }
  console.log('mortal bot survived:', r.join(', '));
}
// Two phones: friend's special kills on the host, the friend sees it, heroes sync, garbage is ignored.
{
  const died = [], H = G.newSim(true, false, () => {}, 1), C = G.newSim(false, false, e => e.e === 'die' && died.push(e), 0);
  H.players.push(G.newPlayer(1, 0)); C.players.push(G.newPlayer(1, 2)); H.spawnT = 1e9; H.itemT = 1e9;
  const hi = G.newInput(), ci = G.newInput(), wire = o => JSON.parse(JSON.stringify(o));
  const p = C.players[1];
  for (let i = 0; i < 6; i++) { G.spawn(H, 0); Object.assign(H.enemies[i], { x: p.x - 60 + i * 20, y: 0 }); }
  for (let i = 0; i < 300; i++) {
    if (i === 10) ci.buf.ult = .2;
    G.step(H, 0, hi, DT); G.step(C, 1, ci, DT);
    if (i % 2) { G.applySnap(C, wire(G.snap(H)), 1); G.applyPeer(H, wire(G.peerMsg(C))); }
  }
  A.equal(H.players[1].hero, 2, 'host knows friend is a mage'); A.equal(C.players[0].hero, 1, 'friend knows host is blade');
  A.equal(H.kills, 6); A.equal(died.length, 6); A.equal(C.enemies.length, 0); A.equal(H.players[1].kills, 6);
  for (const bad of [{}, { lv: 'x', P: 5, E: [null, 'x', [NaN, 'constructor']], B: {}, I: [[1, 'constructor']], ev: [null, 1, { e: 'zzz' }, { e: 'die', ty: 99 }, { e: 'pick', k: 1, pid: 1 }], ac: [null, { a: 'constructor' }, { a: 'storm', tg: 'x' }, { a: 'c7' }], h: 'toString' }]) {
    G.applySnap(C, bad, 1); G.applyPeer(H, bad); G.step(C, 1, ci, DT); G.step(H, 0, hi, DT);
  }
  A.ok(Number.isFinite(H.players[1].x)); finite(C); finite(H);
}
console.log('all ok');
