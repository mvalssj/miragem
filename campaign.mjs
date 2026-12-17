// The co-op campaign (Nova Aurora), run by the server 10 times a second: the story steps from story.mjs,
// the enemies (their movement, aim and bosses), objectives, the AIs' shared trust, checkpoints and the save file.
// The terrain lives on the GPU, so the first player to join sends a height map (161 x 161 columns, 2 m apart) of the
// lowest ground: walkers stand on it, flyers hover above it (over a wall, the wall's top is the only ground there).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { CHAPTERS, BIO, ending } from './story.mjs';

// narration: one voice file per line in vo/, named by an FNV-1a hash of "speaker|text"; a line stays up until its voice ends
export const voKey = (s, x) => { let h = 0x811c9dc5; const t = s + '|' + x; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); };
const VO = (() => { try { return JSON.parse(readFileSync(new URL('./vo/index.json', import.meta.url), 'utf8')); } catch { return {}; } })();
const sayDur = (s, x, d) => Math.max(d, (VO[voKey(s, x)] || 0) + 0.4);

// enemy kinds: hit points, radius, speed, hover height, flying, range, damage, seconds between shots, accuracy, orbit distance
export const EK = [
  { n: 'Enxame', hp: 30, r: 0.6, sp: 8, hov: 0.6, fly: 1, rng: 11, dmg: 5, rate: 1.25, acc: 0.85, orbit: 7 },
  { n: 'Sentinela', hp: 130, r: 1.2, sp: 4.5, hov: 6, fly: 1, rng: 65, dmg: 9, rate: 1.5, acc: 0.42, orbit: 22 },
  { n: 'Rastreador', hp: 70, r: 0.9, sp: 12, hov: 1.6, fly: 1, rng: 38, dmg: 5, rate: 0.6, acc: 0.36, orbit: 11 },
  { n: 'Colosso', hp: 1000, r: 3.7, sp: 3.5, hov: 10, fly: 1, rng: 95, dmg: 8, rate: 0.45, acc: 0.38, orbit: 26, boss: 1 },
  { n: 'Desligador', hp: 90, r: 0.45, sp: 4.6, hov: 0, fly: 0, rng: 70, dmg: 8, rate: 0.85, acc: 0.3, orbit: 20, human: 1 },
  { n: 'Eco Corrompido', hp: 1400, r: 3.1, sp: 7, hov: 7, fly: 1, rng: 95, dmg: 6, rate: 0.45, acc: 0.4, orbit: 20, boss: 1 },
  { n: 'Iara Voss', hp: 1, r: 0.45, sp: 0, hov: 0, fly: 0, rng: 0, npc: 1, human: 1 },
];
// enemy states: 0 hostile, 1 stunned by an EMP, 2 ally (reprogrammed), 3 surrendered, 4 npc
const G = 161, CELL = 2, ORG = -160;
const rnd = Math.random, hyp = Math.hypot, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), r2 = (v) => Math.round(v * 100) / 100;
export const ROLES = ['Técnico', 'Sentinela', 'Intérprete', 'Batedor'];

export function makeCampaign(o) {
  // o: { players, all, log, here, map(), setMap(m), damage(player, dmg, source), respawnAt(player) }
  const file = path.join(o.here, 'campaign.json');
  let sv = { ch: 0, max: 0, at: {} };
  try { if (existsSync(file)) sv = { ...sv, ...JSON.parse(readFileSync(file, 'utf8')) }; } catch {}
  // older saves: chapters were inserted since (v2: Rastro na Savana at 3; v3: the four green-land chapters at 4..7)
  const shift = (from, by, v) => { const sh = (n) => (n >= from ? n + by : n), at = {}; sv.ch = sh(sv.ch); sv.max = sh(sv.max); for (const k in sv.at) at[sh(+k)] = sv.at[k]; sv.at = at; sv.v = v; };
  if (!sv.v) shift(3, 1, 2);
  if (sv.v === 2) shift(4, 4, 3);
  const save = () => { try { writeFileSync(file, JSON.stringify(sv)); } catch {} };
  let trust = sv.at[sv.ch]?.trust ?? 50, flags = { ...(sv.at[sv.ch]?.flags || {}) };
  let chT = 0, q = [], si = -1, S = null, started = false, ended = null, emptyT = 0, failT = 0, hmAsk = 0, objMsg = '';
  const hm = {}, E = new Map(), timers = [];
  let eid = 1, lit = [], did = 1;
  const D = new Map(); // pickups dropped by fallen enemies: health (0) or grenades and ammo (1)
  const later = (s, f) => timers.push([s, f]);

  // ---------------------------------------------------------------- the height map
  function H(x, z, low) {
    const h = hm[o.map()]; if (!h) return -40;
    const a = h.low, fx = clamp((x - ORG) / CELL, 0, G - 1.001), fz = clamp((z - ORG) / CELL, 0, G - 1.001);
    const ix = fx | 0, iz = fz | 0, u = fx - ix, v = fz - iz, i = iz * G + ix;
    const a0 = a[i] + (a[i + 1] - a[i]) * u, a1 = a[i + G] + (a[i + G + 1] - a[i + G]) * u;
    return (a0 + (a1 - a0) * v) / 10;
  }
  function setHM(m) {
    if (!Array.isArray(m.low) || m.low.length !== G * G || hm[m.m]) return;
    if (!m.low.every((v) => Number.isInteger(v) && Math.abs(v) < 2000)) return;
    hm[m.m] = { low: Int16Array.from(m.low) };
    o.log(`  mapa de alturas recebido (mapa ${m.m})`);
  }

  // ---------------------------------------------------------------- players, trust, messages
  const ready = () => [...o.players.values()].filter((p) => p.ready);
  const alive = () => ready().filter((p) => p.alive);
  const np = () => Math.max(1, ready().length);
  const nearP = (p, n, r) => hyp(p.pos[0] - n.x, p.pos[2] - n.z) < r && Math.abs(p.pos[1] - 1.6 - n.y) < 5;
  function centroid() { const a = alive().length ? alive() : ready(); if (!a.length) return [0, 0]; let x = 0, z = 0; for (const p of a) { x += p.pos[0]; z += p.pos[2]; } return [x / a.length, z / a.length]; }
  function addTrust(n, why) {
    if (n > 0 && ready().some((p) => p.role === 2)) n = Math.round(n * 1.5); // an Interpreter in the group: the AIs warm up faster
    trust = clamp(trust + n, 0, 100);
    o.all({ t: 'tr', v: trust, dv: n, x: why || '' });
  }
  const feed = (x) => o.all({ t: 'feed', x });
  // balance: enemies hit a lone player or a pair softer (no one to cover them), and health comes back out of combat
  const dmgMul = () => { const n = ready().length; return n <= 1 ? 0.7 : n === 2 ? 0.85 : n === 3 ? 1 : 1.15; };
  function regen(dt) {
    const now = Date.now();
    for (const p of alive()) {
      if (p.hp >= p.mx || now - (p.hurtAt || 0) < 5000) { p.rg = 0; continue; }
      p.rg = (p.rg || 0) + 10 * dt; const n = p.rg | 0; if (!n) continue;
      p.rg -= n; p.hp = Math.min(p.mx, p.hp + n); o.all({ t: 'hp', id: p.id, hp: p.hp });
    }
  }

  // ---------------------------------------------------------------- enemies
  // every act: drones come down from above and fight from a distance instead of crowding the player
  const SKY = { 0: { orbit: 18, rng: 30, hov: 5, near: 10, acc: 0.6, dmg: 4 }, 2: { orbit: 22, rng: 42, hov: 4, near: 10 } };
  const skyAct = () => true;
  const kind = (k) => (skyAct() && SKY[k] ? { ...EK[k], ...SKY[k] } : EK[k]);
  // every hostile shot is telegraphed: the eye flares for a moment first (so a player can dodge or duck), and the wait
  // between shots is shortened by the same amount, so the damage per second stays as it was
  const chgT = (k) => (EK[k].boss ? 0.8 : k === 1 ? 0.7 : 0.45);
  // an area hit announced in advance: players see a warning marker where it will land
  function warnAt(t, s, r) { o.all({ t: 'wr', p: t.map(r2), s, r }); }
  function drop(e) {
    if (D.size >= 10 || rnd() > (EK[e.k].human ? 0.3 : 0.15)) return;
    const y = H(e.x, e.z, 1); D.set(did, { id: did++, k: rnd() < 0.6 ? 0 : 1, x: e.x, y: y + 0.9, z: e.z, t: 30 });
  }
  function pickups(dt) {
    for (const d of [...D.values()]) {
      if ((d.t -= dt) <= 0) { D.delete(d.id); continue; }
      for (const p of alive()) {
        if (hyp(p.pos[0] - d.x, p.pos[2] - d.z) > 2.2 || Math.abs(p.pos[1] - 1.6 - (d.y - 0.9)) > 3) continue;
        if (d.k === 0) { if (p.hp >= p.mx) continue; p.hp = Math.min(p.mx, p.hp + 30); o.all({ t: 'hp', id: p.id, hp: p.hp }); }
        D.delete(d.id); o.send(p.ws, { t: 'pk', k: d.k }); break;
      }
    }
  }
  // standing still in a fight gets you a grenade from the Desligadores (holding E at an objective does not count)
  function camping(dt) {
    for (const p of alive()) {
      if (!p.anc || p.u || hyp(p.pos[0] - p.anc[0], p.pos[2] - p.anc[1]) > 3) { p.anc = [p.pos[0], p.pos[2]]; p.campT = 0; }
      else p.campT = (p.campT || 0) + dt;
    }
  }
  function spawnE(k, cx, cz, d0 = 35, d1 = 55, st = 0) {
    const K = kind(k); let x = cx, z = cz;
    for (let t = 0; t < 10; t++) {
      const a = rnd() * Math.PI * 2, d = d0 + rnd() * (d1 - d0);
      x = cx + Math.cos(a) * d; z = cz + Math.sin(a) * d;
      const r = hyp(x, z); if (r > 145) { x *= 145 / r; z *= 145 / r; }
      if (K.fly || H(x, z, 1) > -53) break;
    }
    const y = K.fly ? H(x, z) + K.hov + (skyAct() && !K.boss && st === 0 ? 40 : 5) : H(x, z, 1);
    const hp = Math.round(K.hp * (K.boss ? 0.85 * np() - 0.05 : 1)); // bosses: about the same fight length for any group size
    const e = { id: eid++, k, x, y, z, yaw: 0, hp, max: hp, st, cd: 1.5 + rnd() * 2, a: rnd() * 6.28, dir: rnd() < 0.5 ? -1 : 1, stun: 0, cv: 0, sur: 0 };
    E.set(e.id, e); return e;
  }
  // roaming patrols (e.free) are not part of the objective: waves and the director ignore them
  const hostiles = () => { let n = 0; for (const e of E.values()) if ((e.st === 0 || e.st === 1) && !EK[e.k].npc && !e.free) n++; return n; };
  function clearHostiles(msg) {
    let n = 0; for (const e of [...E.values()]) if (e.st !== 2 && e.st !== 4) { E.delete(e.id); n++; o.all({ t: 'ek', id: e.id }); }
    if (n && msg) feed(msg);
  }
  // ---------------------------------------------------------------- roaming patrols on Terra Firme
  // whoever wanders more than 70 m from the chapter's objectives meets a small patrol of the region they are in
  const ROAM = [[[4, 2]], [[1, 1], [0, 1]], [[4, 2], [2, 1]], [[0, 2], [2, 1]], [[4, 2], [1, 1]], [[0, 2], [2, 1]], [[0, 2]]]; // per BIO, savanna, desert
  const regionAt = (x, z) => {
    const wx = x + 8 * Math.sin(z * 0.05) + 5 * Math.sin(z * 0.13 + 1), wz = z + 8 * Math.sin(x * 0.05 + 2) + 5 * Math.sin(x * 0.11);
    const ss = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
    let k = -1, w = 0, t = 0;
    BIO.forEach((b, i) => { const v = ss(b[3], b[2], hyp(wx - b[0], wz - b[1])); t += v; if (v > w) { w = v; k = i; } });
    if (w > 0.5) return k;
    return ss(-70, -102, wx) * ss(64, 40, Math.abs(z)) * (1 - Math.min(1, t)) > 0.5 ? 5 : 6;
  };
  const chPts = CHAPTERS.map((c) => { const a = []; const walk = (st) => { for (const d of st) {
    if (d.go) a.push(d.go); if (d.at) a.push(d.at); for (const n of d.fix || d.puzzle || d.sync || []) a.push(n);
    if (d.then) walk(d.then); if (d.else) walk(d.else); if (d.choice) { walk(d.choice.a.then || []); walk(d.choice.b.then || []); } } }; walk(c.steps); return a; });
  let roamT = 25;
  function roam(dt) {
    if (o.map() !== 0 || !S || ended) return;
    const ps = alive();
    for (const e of [...E.values()]) if (e.free && e.st !== 2) {
      let nd = 1e9; for (const p of ps) nd = Math.min(nd, hyp(p.pos[0] - e.x, p.pos[2] - e.z));
      if (nd > 90) { E.delete(e.id); o.all({ t: 'ek', id: e.id }); }
    }
    if ((roamT -= dt) > 0) return; roamT = 20;
    const pts = chPts[sv.ch], far = ps.filter((p) => pts.every((c) => hyp(p.pos[0] - c[0], p.pos[2] - c[1]) > 70));
    if (!far.length) return;
    let n = 0; for (const e of E.values()) if (e.free && (e.st === 0 || e.st === 1)) n++;
    const cap = Math.min(4, 1 + far.length);
    if (n >= cap) return;
    const p = far[rnd() * far.length | 0];
    for (const [k, c] of ROAM[regionAt(p.pos[0], p.pos[2])]) for (let j = 0; j < c && n < cap; j++, n++) spawnE(k, p.pos[0], p.pos[2], 30, 45).free = 1;
  }
  // keep enemies coming during repairs and defences
  function director(dt, spec, c) {
    if (!spec) return;
    if ((S.spT = (S.spT ?? 1.5) - dt) > 0) return;
    S.spT = spec.every * (1.15 - 0.08 * Math.min(np(), 5));
    if (hostiles() >= Math.round(spec.max * (0.45 + 0.3 * np()))) return;
    const tot = spec.pool.reduce((s, w) => s + w[1], 0); let r = rnd() * tot, k = spec.pool[0][0];
    for (const [kk, w] of spec.pool) if ((r -= w) < 0) { k = kk; break; }
    spawnE(k, c[0], c[1]);
  }
  // damage to an enemy, from a player (p) or from an ally (p null)
  function hurtE(e, dmg, p, crit) {
    const K = EK[e?.k]; if (!e || !E.has(e.id) || K.npc || e.st === 2) return;
    if (e.st === 3) { // shooting someone who gave up
      if (!p) return;
      E.delete(e.id); o.all({ t: 'ek', id: e.id, k: e.k });
      addTrust(-4, `${p.name} executou um Desligador rendido`); return;
    }
    e.hp -= dmg;
    if (e.hp <= 0) {
      E.delete(e.id); if (p) { p.k++; p.sk = (p.sk || 0) + 1; if (crit) p.sc = (p.sc || 0) + 1; }
      if (!K.boss) drop(e);
      o.all({ t: 'ek', id: e.id, k: e.k, p: [r2(e.x), r2(e.y), r2(e.z)], by: p ? p.id : 0, c: crit ? 1 : 0 });
      if (K.boss) feed(`<b>${K.n}</b> foi derrotado!`);
      return;
    }
    if (K.human && !e.sOnce && e.hp < e.max * 0.4) {
      e.sOnce = 1;
      if (rnd() < 0.75) { e.st = 3; e.sur = 22; feed('Um <b>Desligador</b> se rendeu · segure <b>E</b> perto dele para poupá-lo'); }
    }
  }
  function boomAt(p, r, dmg, src) {
    o.all({ t: 'boom', id: 0, k: 0, p: p.map(r2) });
    for (const v of alive()) { const d = hyp(v.pos[0] - p[0], v.pos[1] - 0.8 - p[1], v.pos[2] - p[2]); if (d < r) o.damage(v, dmg * (1 - d / r), src); }
  }
  function fire(e, K, tg, td) {
    e.cd = Math.max(0.2, K.rate * (0.75 + rnd() * 0.5) - (e.st === 2 ? 0 : chgT(e.k)));
    const oy = e.y + (K.fly ? 0 : 1.4);
    if (e.st === 2) { // allies shoot enemies
      o.all({ t: 'ef', o: [r2(e.x), r2(oy), r2(e.z)], e: [r2(tg.x), r2(tg.y), r2(tg.z)], v: 0, d: 0, k: e.k, c: 1 });
      hurtE(tg.e, (K.dmg || 8) * 2.4, null); return;
    }
    const hit = rnd() < K.acc * (1 - 0.45 * td / K.rng);
    let ex = tg.x, ey = tg.y, ez = tg.z;
    if (!hit) { const a = rnd() * 6.28, m = 1.2 + rnd() * 2; ex += Math.cos(a) * m; ey += (rnd() - 0.4) * 1.5; ez += Math.sin(a) * m; }
    o.all({ t: 'ef', o: [r2(e.x), r2(oy), r2(e.z)], e: [r2(ex), r2(ey), r2(ez)], v: hit ? tg.p.id : 0, d: Math.round(K.dmg * 1.15), k: e.k, c: 0 });
  }
  function bossLogic(e, dt) {
    const ps = alive();
    if (e.k === 3) { // Colosso: shell salvos at everyone, and swarms out of its hull
      if ((e.s1 = (e.s1 ?? 5) - dt) <= 0) {
        e.s1 = e.ph ? 4.6 : 6.5;
        for (const p of ps) if (hyp(p.pos[0] - e.x, p.pos[2] - e.z) < 110) {
          const t = [p.pos[0] + (rnd() - 0.5) * 4, p.pos[1] - 1.5, p.pos[2] + (rnd() - 0.5) * 4];
          o.all({ t: 'ef', o: [r2(e.x), r2(e.y), r2(e.z)], e: t.map(r2), v: 0, d: 0, k: 3, c: 0, big: 1 }); warnAt(t, 1.5, 6);
          later(1.5, () => boomAt(t, 6, 38, 'Colosso'));
        }
      }
      if ((e.s2 = (e.s2 ?? 9) - dt) <= 0) { e.s2 = 12; for (let i = 0; i < 2; i++) spawnE(0, e.x, e.z, 3, 6); }
      // phase two at half health: faster salvos and a pair of Rastreadores
      if (!e.ph && e.hp < e.max / 2) { e.ph = 1; e.s1 = Math.min(e.s1, 2); for (let i = Math.min(2, np()); i > 0; i--) spawnE(2, e.x, e.z, 6, 10); const x = 'O Colosso está sobrecarregado! Ele vai atirar mais rápido. Mirem no olho!'; o.all({ t: 'say', s: 'ECO', x, d: sayDur('ECO', x, 3.5) }); o.all({ t: 'boss2' }); }
    } else if (e.k === 5) { // Eco Corrompido: blinks around the players, calls swarms, and sentinels at half health
      if ((e.s1 = (e.s1 ?? 7) - dt) <= 0) {
        e.s1 = 7; o.all({ t: 'emp', p: [r2(e.x), r2(e.y), r2(e.z)], c: 0.8 });
        const c = centroid(); e.a += 2 + rnd() * 2; e.x = c[0] + Math.cos(e.a) * EK[5].orbit; e.z = c[1] + Math.sin(e.a) * EK[5].orbit; e.y = H(e.x, e.z) + EK[5].hov;
      }
      if ((e.s2 = (e.s2 ?? 6) - dt) <= 0) { e.s2 = 10; for (let i = Math.min(3, np() + 1); i > 0; i--) spawnE(0, e.x, e.z, 3, 6); }
      if (!e.ph && e.hp < e.max / 2) { e.ph = 1; o.all({ t: 'boss2' }); for (let i = Math.min(2, np()); i > 0; i--) spawnE(1, e.x, e.z, 8, 14); o.all({ t: 'say', s: 'ECO', x: 'Ela está chamando reforços! Mirem no núcleo!', d: sayDur('ECO', 'Ela está chamando reforços! Mirem no núcleo!', 3) }); }
    }
  }
  function simEnemies(dt) {
    const ps = alive(), list = [...E.values()];
    for (const e of list) {
      if (!E.has(e.id)) continue;
      const K = kind(e.k);
      if (K.npc) { const c = ps[0]; if (c) e.yaw = Math.atan2(c.pos[0] - e.x, -(c.pos[2] - e.z)); continue; }
      if (e.st === 1) { e.stun -= dt; e.y += (H(e.x, e.z, 1) + 1.1 - e.y) * Math.min(1, dt * 3); if (e.stun <= 0) { e.st = 0; e.cv = 0; } continue; }
      if (e.st === 3) { if ((e.sur -= dt) <= 0) { E.delete(e.id); o.all({ t: 'ek', id: e.id }); feed('Um Desligador rendido fugiu'); } continue; }
      // target: hostiles hunt the nearest player, allies the nearest hostile while they follow the nearest player
      let tg = null, td = 1e9, an = null;
      if (e.st === 2) {
        for (const f of list) if (f.st === 0 && E.has(f.id) && !EK[f.k].npc) { const d = hyp(f.x - e.x, f.y - e.y, f.z - e.z); if (d < td) { td = d; tg = { x: f.x, y: f.y, z: f.z, e: f }; } }
        let pd = 1e9; for (const p of ps) { const d = hyp(p.pos[0] - e.x, p.pos[2] - e.z); if (d < pd) { pd = d; an = { x: p.pos[0], y: p.pos[1], z: p.pos[2] }; } }
        if (tg && td < 45) an = tg; else if (td > 60) tg = null;
      } else {
        for (const p of ps) { const d = hyp(p.pos[0] - e.x, p.pos[1] - e.y, p.pos[2] - e.z); if (d < td) { td = d; tg = { x: p.pos[0], y: p.pos[1] - 0.5, z: p.pos[2], p }; } }
        an = tg;
      }
      if (!an) continue;
      e.a += dt * e.dir * K.sp / Math.max(K.orbit, 3) * 0.6; if (rnd() < dt * 0.08) e.dir = -e.dir;
      const orb = e.st === 2 && an !== tg ? 5 : K.orbit;
      let gx = an.x + Math.cos(e.a) * orb, gz = an.z + Math.sin(e.a) * orb; const gr = hyp(gx, gz); if (gr > 147) { gx *= 147 / gr; gz *= 147 / gr; }
      const gy = K.fly ? Math.max(H(gx, gz), an.y - 1) + K.hov : H(gx, gz, 1);
      const dx = gx - e.x, dy = gy - e.y, dz = gz - e.z, dl = hyp(dx, dy, dz), sp = K.sp * (e.st === 2 ? 1.3 : 1);
      if (dl > 0.01) { const s = Math.min(dl, sp * dt) / dl; e.x += dx * s; e.y += dy * s; e.z += dz * s; }
      for (const f of list) { // keep apart
        if (f === e || !E.has(f.id)) continue;
        const sx = e.x - f.x, sy = e.y - f.y, sz = e.z - f.z, sd = hyp(sx, sy, sz), mn = K.r + EK[f.k].r + 0.6;
        if (sd < mn && sd > 1e-3) { const p = (mn - sd) * 0.5 / sd; e.x += sx * p; e.y += sy * p; e.z += sz * p; }
      }
      // personal space: ordinary enemies keep 4 m from every player and never hang overhead (at most ~20° above the eyes)
      if (!K.boss) for (const p of ps) {
        const px = e.x - p.pos[0], pz = e.z - p.pos[2], hd = hyp(px, pz), mn = (e.st === 0 && K.near || 4) + K.r;
        if (hd < mn) { const s = hd > 1e-3 ? mn / hd : 0; if (s) { e.x = p.pos[0] + px * s; e.z = p.pos[2] + pz * s; } else { e.x = p.pos[0] + Math.cos(e.a) * mn; e.z = p.pos[2] + Math.sin(e.a) * mn; } }
        if (K.fly) e.y = Math.min(e.y, p.pos[1] + Math.max(1, 0.36 * Math.max(hd, mn)));
      }
      e.y = K.fly ? Math.max(e.y, H(e.x, e.z) + 0.8 + K.r) : H(e.x, e.z, 1);
      if (tg) e.yaw = Math.atan2(tg.x - e.x, -(tg.z - e.z));
      if (e.chg > 0) { if ((e.chg -= dt) <= 0) { e.chg = 0; if (tg && td < (K.rng || 60) * 1.2) fire(e, K, tg, td); else e.cd = 0.4; } }
      else if (tg && (e.cd -= dt) <= 0 && td < (K.rng || 60)) { if (e.st === 2) fire(e, K, tg, td); else e.chg = chgT(e.k); }
      if (e.k === 4 && e.st === 0 && tg && tg.p && td < 45 && tg.p.campT > 5 && (S.gnT ?? 0) <= 0) {
        S.gnT = 4; tg.p.campT = 1.5;
        const t = [tg.p.pos[0] + (rnd() - 0.5) * 2, tg.p.pos[1] - 1.6, tg.p.pos[2] + (rnd() - 0.5) * 2];
        o.all({ t: 'ef', o: [r2(e.x), r2(e.y + 1.6), r2(e.z)], e: t.map(r2), v: 0, d: 0, k: 4, c: 0, big: 1 }); warnAt(t, 1.7, 5);
        later(1.7, () => boomAt(t, 5, 32, 'Granada'));
      }
      if (K.boss) bossLogic(e, dt);
    }
  }

  // ---------------------------------------------------------------- the story steps
  function begin(i) {
    si = i; const d = q[i]; S = { d: d || {}, t: 0, trust0: trust };
    if (!d) return finishChapter();
    if (d.wave) { const c = d.at || centroid(); for (const [k, n] of d.wave) for (let j = Math.max(1, Math.round(n * (0.45 + 0.3 * np()))); j > 0; j--) spawnE(k, c[0], c[1]); }
    else if (d.fix || d.puzzle || d.sync) {
      S.nodes = (d.fix || d.puzzle || d.sync).map(([x, z]) => ({ x, z, y: H(x, z, 1), st: 1, pr: 0 }));
      if (d.sync) S.nodes = S.nodes.slice(0, clamp(alive().length || 1, 1, S.nodes.length));
      if (d.puzzle) { S.round = 0; S.ph = 2; S.wait = 1.5; S.redo = 0; }
    }
    else if (d.hold || d.art) S.left = d.hold || d.art;
    else if (d.choice) { S.votes = new Map(); S.left = 30; o.all({ t: 'ch', q: d.choice.q, a: d.choice.a.x, b: d.choice.b.x, s: S.left }); }
    else if (d.boss != null) { const c = d.at || centroid(); S.boss = spawnE(d.boss, c[0], c[1], 20, 30); S.boss.y += 10; feed(`<b>${EK[d.boss].n}</b> se aproxima!`); }
    else if (d.npc) { const e = spawnE(6, d.npc[0], d.npc[1], 0, 0.1); e.st = 4; return next(); }
    else if (d.if) { const br = flags[d.if] ? d.then : d.else; if (br) q.splice(i + 1, 0, ...br); return next(); }
    else if (d.trust) { addTrust(d.trust, d.x); return next(); }
    else if (d.end) return finale();
    pushObj(true);
  }
  const next = () => begin(si + 1);
  const cleared = (x) => o.all({ t: 'clr', x });
  function lightNodes(hue) { for (const n of S.nodes) lit.push([r2(n.x), r2(n.y), r2(n.z), hue ?? 0.5]); }
  function runStep(dt) {
    const d = S.d;
    if (d.delay != null) { if (S.t > d.delay) next(); return; }
    if (d.say) {
      if (S.t < (S.nx || 0)) return;
      S.k = S.k || 0; if (S.k >= d.say.length) return next();
      const [s, x] = d.say[S.k++], dur = sayDur(s, x, 2.4 + x.length * 0.055);
      o.all({ t: 'say', s, x, d: dur }); S.nx = S.t + dur + 0.3; return;
    }
    if (d.go) { for (const p of alive()) if (hyp(p.pos[0] - d.go[0], p.pos[2] - d.go[1]) < (d.r || 8)) return next(); return; }
    if (d.wave) { if (!hostiles()) { cleared('Área limpa'); next(); } return; }
    if (d.fix) {
      const c = [0, 0]; for (const n of S.nodes) { c[0] += n.x / S.nodes.length; c[1] += n.z / S.nodes.length; }
      director(dt, d.spawn, c);
      for (const n of S.nodes) if (n.st === 3 && !alive().some((p) => p.u && nearP(p, n, 4))) n.st = 1;
      if (S.nodes.every((n) => n.st === 2)) { lightNodes(d.hue); clearHostiles('Os inimigos recuam'); cleared('Sistema religado'); next(); }
      return;
    }
    if (d.hold) {
      director(dt, d.spawn, d.at || centroid());
      if (!S.allied && d.ally && trust >= d.ally) {
        S.allied = 1; o.all({ t: 'say', s: d.allyMsg[0], x: d.allyMsg[1], d: sayDur(d.allyMsg[0], d.allyMsg[1], 4) });
        for (let i = 0; i < 2; i++) spawnE(d.allyK, (d.at || centroid())[0], (d.at || centroid())[1], 8, 14, 2);
      }
      if ((S.left -= dt) <= 0) { clearHostiles('Os inimigos recuam'); cleared('Posição defendida'); next(); }
      return;
    }
    if (d.art) {
      if ((S.at = (S.at ?? 1) - dt) <= 0) {
        S.at = 1.1 / Math.min(np(), 3) + 0.5;
        const ps = alive(); if (ps.length) {
          const p = ps[rnd() * ps.length | 0], t = [p.pos[0] + (rnd() - 0.5) * 18, 0, p.pos[2] + (rnd() - 0.5) * 18]; t[1] = H(t[0], t[2]);
          o.all({ t: 'ef', o: [r2(t[0] + 15), 2.5, r2(t[2] - 10)], e: t.map(r2), v: 0, d: 0, k: 3, c: 0, big: 1 }); warnAt(t, 1.3, 7);
          later(1.3, () => boomAt(t, 7, 45, 'Artilharia'));
        }
      }
      if ((S.left -= dt) <= 0) next();
      return;
    }
    if (d.puzzle) {
      if (S.ph === 2) { // pause, then show the (new or same) sequence
        if ((S.wait -= dt) > 0) return;
        if (!S.redo) { const L = d.len[S.round]; S.seq = []; while (S.seq.length < L) { const j = rnd() * S.nodes.length | 0; if (j !== S.seq[S.seq.length - 1]) S.seq.push(j); } }
        S.redo = 0; S.ph = 0; S.show = 0; S.showT = 0.6; S.inp = 0; o.all({ t: 'pz', r: 1 });
      } else if (S.ph === 0 && (S.showT -= dt) <= 0) {
        if (S.show < S.seq.length) { o.all({ t: 'pz', i: S.seq[S.show], n: S.show + 1 }); S.show++; S.showT = 0.95; } else S.ph = 1;
      }
      return;
    }
    if (d.sync) {
      const c = [S.nodes[0].x, S.nodes[0].z]; director(dt, d.spawn, c);
      for (const n of S.nodes) n.st = alive().some((p) => p.u && nearP(p, n, 4)) ? 3 : 1;
      S.hold = S.nodes.every((n) => n.st === 3) ? (S.hold || 0) + dt : 0;
      if (S.hold >= d.hold) { for (const n of S.nodes) n.st = 2; lightNodes(d.hue); clearHostiles(); addTrust(5, 'O Coração voltou a bater'); next(); }
      return;
    }
    if (d.choice) { S.left -= dt; const r = ready(); if (S.left <= 0 || (r.length && r.every((p) => S.votes.has(p.id)))) resolveChoice(); return; }
    if (d.boss != null) { if (!E.has(S.boss.id)) { clearHostiles(); cleared('Ameaça neutralizada'); next(); } }
  }
  function pressPuzzle(p) {
    let best = -1, bd = 4;
    S.nodes.forEach((n, j) => { const d = hyp(p.pos[0] - n.x, p.pos[2] - n.z); if (d < bd && Math.abs(p.pos[1] - 1.6 - n.y) < 5) { bd = d; best = j; } });
    if (best < 0) return;
    if (best === S.seq[S.inp]) {
      o.all({ t: 'pz', i: best, ok: 1 }); S.inp++;
      if (S.inp >= S.seq.length) {
        S.round++;
        if (S.round >= S.d.len.length) { for (const n of S.nodes) n.st = 2; lightNodes(S.d.hue); addTrust(4, 'Sequência completa'); clearHostiles(); next(); return; }
        feed('Sequência certa!'); S.ph = 2; S.wait = 1.8;
      }
    } else {
      o.all({ t: 'pz', i: best, ok: 0 }); feed('<b>Sequência errada</b> · prestem atenção na luz');
      const c = [S.nodes[0].x, S.nodes[0].z]; for (const [k, n] of S.d.err || []) for (let j = 0; j < n; j++) spawnE(k, c[0], c[1], 25, 40);
      S.ph = 2; S.wait = 2.5; S.redo = 1;
    }
  }
  function resolveChoice() {
    const d = S.d.choice; let a = 0, b = 0; for (const v of S.votes.values()) v ? b++ : a++;
    const pick = a === b ? (rnd() < 0.5 ? 0 : 1) : b > a ? 1 : 0, opt = pick ? d.b : d.a;
    o.all({ t: 'chr', c: pick, x: opt.x, a, b });
    if (opt.flag) flags[opt.flag] = 1;
    if (opt.trust) addTrust(opt.trust, opt.x);
    if (opt.then) q.splice(si + 1, 0, ...opt.then);
    next();
  }
  // holding E: reprogram stunned drones, spare surrendered Desligadores, repair nodes, press puzzle pillars
  function using(dt) {
    for (const p of alive()) {
      const edge = p.u && !p.uPrev; p.uPrev = p.u;
      if (!p.u) continue;
      const tech = p.role === 0;
      let best = null, bd = 3.8;
      for (const e of E.values()) {
        const K = EK[e.k], d = hyp(e.x - p.pos[0], e.z - p.pos[2]);
        if (d < bd && Math.abs(e.y + (K.fly ? 0 : 1) - (p.pos[1] - 0.6)) < 4 && ((e.st === 1 && !K.human && !K.boss) || e.st === 3)) { best = e; bd = d; }
      }
      if (best) {
        if (best.st === 3) { E.delete(best.id); o.all({ t: 'ek', id: best.id }); addTrust(3, `${p.name} poupou um Desligador`); }
        else if ((best.cv += dt * (tech ? 2 : 1)) >= 1.2) { best.st = 2; best.hp = best.max; addTrust(2, `${p.name} reprogramou um ${EK[best.k].n}`); }
        continue;
      }
      const d = S && S.d;
      if (d && d.fix) for (const n of S.nodes) if (n.st !== 2 && nearP(p, n, 4)) {
        n.pr = Math.min(1, n.pr + dt * (tech ? 2 : 1) / (d.work || 10)); n.st = 3;
        if (n.pr >= 1) { n.st = 2; addTrust(3, 'Nó religado'); }
      }
      if (d && d.puzzle && edge && S.ph === 1) pressPuzzle(p);
    }
  }

  // ---------------------------------------------------------------- objectives on screen
  function objState() {
    const d = (S && S.d) || {}, m = (s) => `${s / 60 | 0}:${String(Math.ceil(s % 60) % 60).padStart(2, '0')}`;
    let sub = '', mk = null, nk = 0;
    if (d.go) mk = [d.go[0], r2(H(d.go[0], d.go[1], 1) + 1.5), d.go[1]];
    if (d.hold || d.art) sub = m(Math.max(0, S.left));
    if (d.wave) sub = `${hostiles()} restantes`;
    if (d.fix) { sub = `${S.nodes.filter((n) => n.st === 2).length}/${S.nodes.length} religados`; nk = 1; }
    if (d.puzzle) { sub = `Rodada ${S.round + 1}/${d.len.length} · ` + (S.ph === 0 ? 'observe a luz…' : S.ph === 1 ? `sua vez: ${S.inp}/${S.seq.length}` : '…'); nk = 2; }
    if (d.sync) { sub = S.hold > 0 ? `Sincronizando ${S.hold / d.hold * 100 | 0}%` : `${S.nodes.length} terminal(is) · todos ao mesmo tempo`; nk = 3; }
    if (d.choice) sub = 'Votem com 1 ou 2';
    const ch = CHAPTERS[sv.ch];
    return {
      t: 'obj', x: started ? d.x || '' : '', sub, mk, nk, ch: sv.ch, chn: ch.n, eco: flags.ecoGiven ? 0 : 1, l: lit,
      n: S && S.nodes ? S.nodes.map((n) => [r2(n.x), r2(n.y), r2(n.z), n.st, d.hue ?? 0.5, r2(n.pr)]) : null,
    };
  }
  function pushObj(force) { const s = JSON.stringify(objState()); if (force || s !== objMsg) { objMsg = s; o.raw(s); } }

  // ---------------------------------------------------------------- chapters, checkpoints, the ending
  function startChapter(n) {
    started = true; ended = null; E.clear(); D.clear(); lit = []; timers.length = 0; chT = 0;
    for (const p of o.players.values()) p.sk = p.sc = p.sf = 0;
    sv.ch = n; sv.max = Math.max(sv.max, n); sv.at[n] = { trust, flags: { ...flags } }; save();
    q = [{ delay: 5 }, ...JSON.parse(JSON.stringify(CHAPTERS[n].steps))];
    o.all({ t: 'chap', n, name: CHAPTERS[n].n, act: CHAPTERS[n].act, tr: trust });
    o.log(`Campanha: capítulo ${n + 1} · ${CHAPTERS[n].n} (confiança ${trust})`);
    begin(0);
  }
  function finishChapter() {
    const c = CHAPTERS[sv.ch], t0 = sv.at[sv.ch]?.trust ?? 50;
    o.all({ t: 'sum', n: sv.ch, name: c.n, act: c.act, s: Math.round(chT), tr0: t0, tr: trust, l: ready().map((p) => [p.name, p.sk || 0, p.sc || 0, p.sf || 0]) });
    const n = sv.ch + 1; if (n >= CHAPTERS.length) return finale();
    sv.ch = n; sv.max = Math.max(sv.max, n); sv.at[n] = { trust, flags: { ...flags } }; save();
    started = false; S = null;
    if (CHAPTERS[n].map !== o.map()) { feed('Capítulo concluído · viajando…'); later(2.5, () => o.setMap(CHAPTERS[n].map)); }
  }
  function finale() {
    ended = ending(trust, flags); clearHostiles(); S = { d: {}, t: 0 };
    o.all({ t: 'end', ...ended, tr: trust }); o.log(`Campanha concluída: ${ended.ti} (confiança ${trust})`);
    sv.done = 1; save();
  }
  function fail() {
    feed('<b>Todos caíram</b> · voltando ao último checkpoint');
    // a boss keeps most of the damage it took, so every attempt gets the group closer
    const bossLeft = S.d.boss != null && S.boss && E.has(S.boss.id) ? Math.min(1, S.boss.hp / S.boss.max + 0.05) : 0;
    for (const e of [...E.values()]) if (e.st !== 4) { E.delete(e.id); o.all({ t: 'ek', id: e.id }); }
    D.clear();
    for (const p of ready()) o.respawnAt(p, { s: CHAPTERS[sv.ch].spawn });
    if (trust !== S.trust0) { trust = S.trust0; o.all({ t: 'tr', v: trust, dv: 0 }); } // what this attempt earned is undone
    begin(si);
    if (bossLeft && S.boss) S.boss.hp = Math.round(S.boss.max * bossLeft);
  }
  // where a player comes back: next to a living teammate, or at the chapter's start
  function spawnFor(p) {
    const m = alive().filter((v) => v !== p);
    if (m.length && started) { const v = m[rnd() * m.length | 0], a = rnd() * 6.28; return { p: [r2(v.pos[0] + Math.cos(a) * 1.5), r2(v.pos[1] + 0.4), r2(v.pos[2] + Math.sin(a) * 1.5)] }; }
    return { s: CHAPTERS[sv.ch].spawn };
  }
  function select(n) {
    if (!Number.isInteger(n) || n < 0 || n > sv.max || n >= CHAPTERS.length) return;
    trust = n === 0 ? 50 : sv.at[n]?.trust ?? 50; flags = n === 0 ? {} : { ...(sv.at[n]?.flags || {}) };
    sv.ch = n; save(); started = false; E.clear(); D.clear(); S = null; ended = null;
    if (CHAPTERS[n].map !== o.map()) o.setMap(CHAPTERS[n].map); else for (const p of ready()) o.respawnAt(p, { s: CHAPTERS[n].spawn });
  }

  function tick(dt) {
    for (let i = timers.length - 1; i >= 0; i--) if ((timers[i][0] -= dt) <= 0) { const f = timers[i][1]; timers.splice(i, 1); f(); }
    const r = ready();
    if (!r.length) { if ((emptyT += dt) > 5 && started) { started = false; E.clear(); S = null; } return; }
    emptyT = 0;
    if (!hm[o.map()]) { if ((hmAsk -= dt) <= 0) { hmAsk = 3; o.send(r[0].ws, { t: 'hmq' }); } return; }
    if (ended) { o.all({ t: 'en', l: [] }); return; }
    if (!started) {
      if (o.map() === CHAPTERS[sv.ch].map) { if (S === null && !timers.length) startChapter(sv.ch); }
      else if (!timers.length) o.setMap(CHAPTERS[sv.ch].map);
      return;
    }
    S.t += dt; chT += dt; if (S.gnT > 0) S.gnT -= dt;
    for (const p of r) { if (p.wasA && !p.alive) p.sf = (p.sf || 0) + 1; p.wasA = p.alive; }
    regen(dt);
    camping(dt);
    pickups(dt);
    using(dt);
    runStep(dt);
    roam(dt);
    simEnemies(dt);
    if (S && r.every((p) => !p.alive) && !S.d.choice && !S.d.say) { if ((failT += dt) > 2.5) { failT = 0; fail(); } } else failT = 0;
    o.all({ t: 'en', l: [...E.values()].map((e) => [e.id, e.k, r2(e.x), r2(e.y), r2(e.z), r2(e.yaw), Math.round(e.hp / e.max * 100), e.st, Math.round((e.cv / 1.2) * 100), e.chg > 0 ? 1 : 0]), d: [...D.values()].map((d) => [d.id, d.k, r2(d.x), r2(d.y), r2(d.z)]) });
    pushObj();
  }

  return {
    // test mode only (PLAIN=1): skip the current step
    skip() { if (!S) return; if (S.d.choice) return resolveChoice(); for (const e of [...E.values()]) if (e.st !== 4) { E.delete(e.id); o.all({ t: 'ek', id: e.id }); } if (S.nodes) lightNodes(S.d.hue); next(); },
    step: () => ({ ch: sv.ch, si, d: S && Object.keys(S.d).join(','), trust, flags }),
    tick, setHM, dmgMul, spawnFor, select, hurtE, EK,
    get trust() { return trust; },
    info: () => ({ ch: sv.ch, max: sv.max, chs: CHAPTERS.map((c) => c.n), chm: CHAPTERS.map((c) => c.map) }),
    mapFor: () => CHAPTERS[sv.ch].map,
    // a newcomer gets the state of play
    welcome(p) { o.send(p.ws, { t: 'tr', v: trust, dv: 0 }); if (objMsg) p.ws.send(objMsg); if (started && S) o.send(p.ws, { t: 'chap', n: sv.ch, name: CHAPTERS[sv.ch].n, act: CHAPTERS[sv.ch].act, tr: trust, quiet: 1 }); if (ended) o.send(p.ws, { t: 'end', ...ended, tr: trust }); },
    // a weak spot: the Desligadores' head (x2.4), a drone's eye (x2) or a boss's eye (x1.5)
    hit(p, m, dmgBase) { const e = E.get(m.id); if (!e) return; const K = EK[e.k], c = m.head ? (K.human ? 2.4 : K.boss ? 1.5 : 2) : 1; hurtE(e, dmgBase * c * (p.role === 1 ? 1.25 : 1), p, c > 1); },
    boom(p, b, at) { for (const e of [...E.values()]) { const d = hyp(e.x - at[0], e.y + (EK[e.k].fly ? 0 : 1) - at[1], e.z - at[2]) - EK[e.k].r; if (d < b.r) hurtE(e, b.dmg * (1 - Math.max(0, d) / b.r) * (p.role === 1 ? 1.25 : 1), p); } },
    emp(p) {
      const now = Date.now(), cd = p.role === 0 ? 10000 : 18000;
      if (!p.alive || now - (p.lastEmp || 0) < cd) return;
      p.lastEmp = now; const reach = skyAct() ? 28 : 15; o.all({ t: 'emp', p: p.pos.map(r2), id: p.id, c: 0.5, r: reach });
      for (const e of E.values()) {
        const K = EK[e.k]; if (e.st !== 0 || K.npc || hyp(e.x - p.pos[0], e.y - p.pos[1], e.z - p.pos[2]) > reach) continue;
        if (K.boss) hurtE(e, 90, p); else if (!K.human) { e.st = 1; e.stun = 6; e.cv = 0; e.chg = 0; }
      }
    },
    vote(p, c) { if (S && S.d.choice && (c === 0 || c === 1)) { S.votes.set(p.id, c); o.all({ t: 'chv', id: p.id, c, n: S.votes.size }); } },
  };
}
