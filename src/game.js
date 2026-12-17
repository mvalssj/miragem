// ============================================================================
// FPS + LAN multiplayer: walking, the rifle, other players, HUD and the WebSocket link to server.mjs
// ============================================================================
// Opened from server.mjs (https://<ip>:8787) the page joins the match; opened as a file it is a solo walk with
// the weapons (and V to fly). The server keeps health, kills and respawns; each client checks its own shots
// against the terrain and the other players and reports hits.
const EYE = 1.62, MAXP = 16, NTR = 48, NPJ = 40, NEX = 16, NADES = 3, MYPJ = 6;
// 0 rifle, 1 pistol, 2 guided missile; grenades: G / RB; the right button aims
const WPN = [{ n: 'Rifle', mag: 30, rel: 1.9, rate: 0.1, auto: 1 }, { n: 'Pistola', mag: 12, rel: 1.3, rate: 0.17, auto: 0 }, { n: 'Míssil teleguiado', mag: 1, rel: 2.6, rate: 0.4, auto: 0 }];
const WNAME = ['rifle', 'pistola', 'míssil', 'granada'];
const VM = [[0.19, 0.19, 0.5], [0.15, 0.14, 0.4], [0.27, 0.2, 0.4]];   // viewmodel: right, down, forward
const MUZ = [[0.19, 0.15, 1.1], [0.15, 0.09, 0.56], [0.27, 0.1, 1.05]];   // muzzle: right, down, forward
const AIM = [[0, 0.19, 0.36], [0, 0.098, 0.34], [0.13, 0.2, 0.36]];        // viewmodel while aiming: sights on the centre line
// aiming (right button, LT, the Aim button): the view narrows; in the campaign it also slows the fight while the focus lasts
const FOCO = 6; let foco = FOCO, slowK = 1, focoS = '';
const GUNM = meshes[30], AVA = meshes[31], FLASH = meshes[32], TRC = meshes[33], PIST = meshes[34], LAUN = meshes[35], MISM = meshes[36], NADM = meshes[37], BALL = meshes[38];
// instance layout: 4 in hand, 5 per player (body, 3 weapons, flash), tracers, projectiles (missile, grenade, exhaust), explosions (fire, smoke)
const A0 = 4, TR0 = A0 + MAXP * 5, P0 = TR0 + NTR, E0 = P0 + NPJ * 3, SEA = E0 + NEX * 7;
// campaign (campaign.js): 6 per enemy (hull, robed body, missile body, eye, rifle, cannon), 3 per objective node (base, core, light pillar),
// enemy bolts, ECO orbs (mine + one per player) and the EMP pulse
const NEN = 48, NND = 18, NBO = 40, CB = SEA + 1, ND0 = CB + NEN * 12, BO0 = ND0 + NND * 3, EC0 = BO0 + NBO, NDR = 12, DR0 = EC0 + MAXP + 2, ER0 = DR0 + NDR, SH0 = ER0 + MAXP + 1, NDYN = SH0 + 2;
const SEAM = meshes[39], ARMS = [meshes[40], meshes[41], meshes[42]], VIEWW = [meshes[43], meshes[44], meshes[45]];
const DYN = new Float32Array(NDYN * 12), ibDyn = device.createBuffer({ size: DYN.byteLength, usage: BU.VERTEX | BU.COPY_DST });
const TR = new Float64Array(NTR * 8); // tracers: origin, direction, length, start time
const EX = new Float64Array(NEX * 4); let nEx = 0; // explosions: position, start time
const PJ = []; let pjN = 0; // my missiles and grenades in flight
let artT = 4, wpn = 0, ammoW = WPN.map((w) => w.mag), relW = 0, swapT = 0, nades = NADES, nadeT = 0, nadeRe = 0;
let walk = true, grounded = false, jmp = 0, firing = 0, fireT = 0, reloadT = 0, hp = 100, alive = true, kick = 0, recoil = 0, flashT = 0, bobT = 0, nTr = 0;
let dashT = 0, dashCd = 0, iframeT = 0, dashX = 0, dashZ = 0;
let ws = null, online = false, myId = -1, hitT = 0, hurtT = 0, MXHP = 100, beatT = 0;
const players = new Map(); // id -> remote player
const slots = new Int32Array(MAXP).fill(-1);
const slEl = $('sl'), hudEl = $('u'), hpEl = $('hp'), amEl = $('am'), feedEl = $('kf'), sbEl = $('sb'), deadEl = $('dd'), hmEl = $('hm'), netEl = $('ns');

// ---------------------------------------------------------------- terrain queries (the collision bricks, in metres)
function sdp(px, py, pz) {
  const x = (px - OX) / VS - CO, y = (py - OY) / VS, z = (pz - OZ) / VS - CO;
  if (x < 1 || z < 1 || x > CN * 4 - 2 || z > CN * 4 - 2 || y < 4 || y > NY - 6) return -1;
  const ix = x | 0, iy = y | 0, iz = z | 0, u = x - ix, v = y - iy, a = cv(ix, iy, iz), b = cv(ix, iy + 1, iz), c = cv(ix, iy, iz + 1), d = cv(ix, iy + 1, iz + 1);
  const p = a + (cv(ix + 1, iy, iz) - a) * u, q = b + (cv(ix + 1, iy + 1, iz) - b) * u, r = c + (cv(ix + 1, iy, iz + 1) - c) * u, s = d + (cv(ix + 1, iy + 1, iz + 1) - d) * u;
  const e = p + (q - p) * v; return (e + (r + (s - r) * v - e) * (z - iz)) / 127;
}
// distance from the eye down to the ground (up to `max`), or -1
function groundBelow(x, y, z, lim) {
  for (let t = 0; t < lim;) { const d = sdp(x, y - t, z); if (d > 0) return t - d; t += d < -0.1 ? -d * 0.9 : 0.05; }
  return -1;
}
// distance along a ray to the rock, or `max`
function rayRock(ox, oy, oz, dx, dy, dz, lim) {
  for (let t = 0.3; t < lim;) {
    const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
    if (y > 4 || x * x + z * z > 154 * 154) return lim;
    const d = sdp(x, y, z); if (d > 0) return t;
    t += max(-d * 0.9, 0.06);
  }
  return lim;
}
// ray against a vertical capsule (bottom a, top b, radius r): distance or -1
function rayCap(ox, oy, oz, dx, dy, dz, cx, ay, by, cz, r) {
  // closest approach of the ray to the segment, refined by a few samples along it
  let best = -1;
  for (let k = 0; k <= 6; k++) {
    const sy = ay + (by - ay) * k / 6, wx = cx - ox, wy = sy - oy, wz = cz - oz, t = wx * dx + wy * dy + wz * dz;
    if (t < 0) continue;
    const ex = ox + dx * t - cx, ez = oz + dz * t - cz, ey = oy + dy * t; const yy = ey < ay ? ay : ey > by ? by : ey, fy = ey - yy;
    if (ex * ex + ez * ez + fy * fy < r * r && (best < 0 || t < best)) best = t;
  }
  return best;
}

// ---------------------------------------------------------------- movement (called from frame() instead of flying)
function step(dt, yaw, pitch) {
  const sp = (ks ? 9 : 5.4) * (CAMP && roleV === 3 ? 1.15 : 1) * (BEACH && F[CY] - EYE < WL - 0.3 ? 0.55 : ABYSS ? 0.85 : 1), mf = alive ? (tId >= 0 ? 0.7 : kf - kb) : 0, mr = alive ? kr - kl : 0, sy = sin(yaw), cw = cos(yaw);
  let tx = sy * mf + cw * mr, tz = -cw * mf + sy * mr; const l = sqrt(tx * tx + tz * tz); if (l > 1) { tx /= l; tz /= l; }
  const k = 1 - exp(-dt * (ABYSS ? (grounded ? 6 : 3) : grounded ? 11 : 2));
  let vx = F[VX] + (tx * sp - F[VX]) * k, vz = F[VZ] + (tz * sp - F[VZ]) * k;
  if (dashT > 0) { dashT -= dt; vx = dashX * 19; vz = dashZ * 19; } // the dodge: a short burst along the keys held
  let vy = F[VY] - (ABYSS ? 2.5 : 21) * dt;
  if (ABYSS) { if (alive && jmp) vy += 15 * dt; if (alive && kd) vy -= 12 * dt; vy *= exp(-dt * 1.6); vy = clamp(vy, -5, 5); if (jmp && grounded) grounded = false; }
  else if (grounded && jmp && alive) { vy = 7.2; grounded = false; jmp = 0; }
  let x = F[CX] + vx * dt, y = F[CY] + vy * dt, z = F[CZ] + vz * dt;
  const rad = sqrt(x * x + z * z); if (rad > 150) { x *= 150 / rad; z *= 150 / rad; }
  if (y < -52) { y = -52; vy = 0; } else if (y > -1.2) { y = -1.2; if (vy > 0) vy = 0; }
  F[YAW] = yaw; F[PIT] = pitch; F[VX] = vx; F[VY] = vy; F[VZ] = vz; F[MX] = x - F[CX]; F[MY] = y - F[CY]; F[MZ] = z - F[CZ];
  collide();
  // stand on the ground: step up slopes and rocks, fall when there is nothing below
  const g = groundBelow(F[CX], F[CY], F[CZ], EYE + 0.45);
  if (g >= 0 && g < EYE + (grounded && F[VY] <= 0 ? 0.4 : 0.02)) { F[CY] += EYE - g; if (F[VY] < 0) F[VY] = 0; grounded = true; } else grounded = false;
  if (grounded) { const b0 = floor(bobT * 1.7 / PI), sp = sqrt(vx * vx + vz * vz); bobT += sp * dt; if (walk && sp > 1.5 && floor(bobT * 1.7 / PI) !== b0) fx(STEP, min(1, sp / 7)); }
}

// a dodge (F): 0.22 s at 19 m/s in the direction of the keys held (forward if none), untouchable for 0.4 s, every 2.2 s
function dash() {
  if (!alive || menu || !walk || ABYSS || dashCd > 0) return;
  let mf = kf - kb, mr = kr - kl; if (!mf && !mr) mf = 1;
  const sy = sin(F[YAW]), cw = cos(F[YAW]); let x = sy * mf + cw * mr, z = -cw * mf + sy * mr; const l = hypot(x, z) || 1;
  dashX = x / l; dashZ = z / l; dashT = 0.22; dashCd = 2.2; iframeT = 0.4; fx(DASH); hudText();
}

// ---------------------------------------------------------------- the rifle
function reload() { if (alive && reloadT <= 0 && ammoW[wpn] < WPN[wpn].mag) { reloadT = WPN[wpn].rel; relW = wpn; fx(RELOAD, 0); } }
function pickW(i) { if (i === wpn || !alive) return; wpn = i; reloadT = 0; swapT = 0.3; fireT = max(fireT, 0.3); firing = 0; click(0.35); hudText(); }
function shoot() {
  const fx = F[FX], fy = F[FY], fz = F[FZ], rx = F[RX], rz = F[RZ], ux = F[UX], uy = F[UY], uz = F[UZ];
  const mv = sqrt(F[VX] * F[VX] + F[VZ] * F[VZ]), spr = ((wpn ? 0.003 : 0.006) + mv * 0.004 + (grounded ? 0 : 0.03) + recoil * 0.02) * (1 - 0.6 * adsK);
  const a = (rnd() - 0.5) * spr, b = (rnd() - 0.5) * spr;
  let dx = fx + rx * a + ux * b, dy = fy + uy * b, dz = fz + rz * a + uz * b; const dl = sqrt(dx * dx + dy * dy + dz * dz); dx /= dl; dy /= dl; dz /= dl;
  const ox = F[CX], oy = F[CY], oz = F[CZ];
  let t = rayRock(ox, oy, oz, dx, dy, dz, 220), hit = -1, head = 0;
  if (CAMP) { const r = enemyRay(ox, oy, oz, dx, dy, dz, t); if (r) { t = r[0]; send({ t: 'ehit', id: r[1], head: r[2], w: wpn }); const he = EN.get(r[1]); if (he) he.hT = F[TIME]; hitT = 0.18; fx(HITM, r[2] ? 1.35 : 1); hmEl.className = r[2] ? 'h' : ''; } }
  else for (const p of players.values()) {
    if (!p.alive) continue;
    const fy0 = p.y - EYE, hb = rayCap(ox, oy, oz, dx, dy, dz, p.x, fy0 + 1.72, fy0 + 1.74, p.z, 0.2), bb = rayCap(ox, oy, oz, dx, dy, dz, p.x, fy0 + 0.35, fy0 + 1.45, p.z, 0.4);
    if (hb >= 0 && hb < t) { t = hb; hit = p.id; head = 1; }
    if (bb >= 0 && bb < t) { t = bb; hit = p.id; head = 0; }
  }
  if (hit >= 0) { send({ t: 'hit', id: hit, head, w: wpn }); hitT = 0.18; fx(HITM, head ? 1.35 : 1); hmEl.className = head ? 'h' : ''; }
  // tracer from the muzzle to where the bullet stops
  const [mr, md, mf] = MUZ[wpn], mx = ox + rx * mr - ux * md + fx * mf, my = oy - uy * md + fy * mf, mz = oz + rz * mr - uz * md + fz * mf;
  const ex = ox + dx * t, ey = oy + dy * t, ez = oz + dz * t;
  tracer(mx, my, mz, ex, ey, ez);
  send({ t: 'shot', o: [mx, my, mz], e: [ex, ey, ez], w: wpn });
  ammoW[wpn]--; fireT = WPN[wpn].rate; flashT = 0.05; recoil = min(recoil + 1, 3); kick += wpn ? 0.022 + rnd() * 0.008 : 0.011 + rnd() * 0.006; l2x += (rnd() - 0.5) * 0.008;
  bang(wpn ? 0.75 : 1, 0);
}

// ---------------------------------------------------------------- guided missile and grenades
// the missile steers toward whatever is under the crosshair while its owner is alive; the grenade bounces and goes off after 2.3 s
function fireMissile() {
  if (PJ.length >= MYPJ) return;
  const [mr, md, mf] = MUZ[2], fx = F[FX], fy = F[FY], fz = F[FZ];
  const x = F[CX] + F[RX] * mr - F[UX] * md + fx * mf, y = F[CY] - F[UY] * md + fy * mf, z = F[CZ] + F[RZ] * mr - F[UZ] * md + fz * mf;
  PJ.push({ id: pjN++, k: 0, x, y, z, vx: fx * 24, vy: fy * 24, vz: fz * 24, t: 0 });
  send({ t: 'shot', o: [x, y, z], e: [x, y, z], w: 2 });
  ammoW[2]--; fireT = WPN[2].rate; flashT = 0.08; recoil = 3; kick += 0.045; whoosh(1, 0);
}
function throwNade() {
  if (!alive || menu || !walk || nades <= 0 || nadeT > 0 || PJ.length >= MYPJ) return;
  const fx = F[FX], fy = F[FY], fz = F[FZ];
  PJ.push({ id: pjN++, k: 1, x: F[CX] + fx * 0.5 - F[RX] * 0.15, y: F[CY] + fy * 0.5 - 0.1, z: F[CZ] + fz * 0.5 - F[RZ] * 0.15, vx: fx * 17 + F[VX], vy: fy * 17 + 3.5 + max(F[VY], 0), vz: fz * 17 + F[VZ], t: 0 });
  nades--; nadeT = 0.8; click(0.25); hudText();
}
// first contact with the rock along a short segment, or -1
function segRock(x, y, z, dx, dy, dz, len) {
  for (let t = 0; t <= len;) { const d = sdp(x + dx * t, y + dy * t, z + dz * t); if (d > 0) return t; t += max(-d * 0.9, 0.04); }
  return -1;
}
const capD = (x, y, z, p) => { const f = p.y - EYE, yy = y < f + 0.3 ? f + 0.3 : y > f + 1.65 ? f + 1.65 : y; return hypot(x - p.x, y - yy, z - p.z); };
function stepPJ(dt) {
  let aim = -1;
  for (let i = PJ.length - 1; i >= 0; i--) {
    const q = PJ[i]; q.t += dt;
    if (q.k === 0) {
      let sp = hypot(q.vx, q.vy, q.vz), dx = q.vx / sp, dy = q.vy / sp, dz = q.vz / sp;
      if (alive) { // turn toward the point under the crosshair
        if (aim < 0) aim = rayRock(F[CX], F[CY], F[CZ], F[FX], F[FY], F[FZ], 260);
        let tx = F[CX] + F[FX] * aim - q.x, ty = F[CY] + F[FY] * aim - q.y, tz = F[CZ] + F[FZ] * aim - q.z; const tl = hypot(tx, ty, tz) || 1;
        const k = min(1, dt * 3.2); dx += (tx / tl - dx) * k; dy += (ty / tl - dy) * k; dz += (tz / tl - dz) * k; const l = hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
      }
      sp = min(46, sp + dt * 40); q.vx = dx * sp; q.vy = dy * sp; q.vz = dz * sp;
      const len = sp * dt, h = segRock(q.x, q.y, q.z, dx, dy, dz, len);
      if (h >= 0) { q.x += dx * h; q.y += dy * h; q.z += dz * h; explode(i); continue; }
      q.x += dx * len; q.y += dy * len; q.z += dz * len;
      let hitP = CAMP ? enemyNear(q.x, q.y, q.z) : false; if (!CAMP) for (const p of players.values()) if (p.alive && capD(q.x, q.y, q.z, p) < 0.6) hitP = true;
      if (hitP || q.t > 7) { explode(i); continue; }
      if (q.x * q.x + q.z * q.z > 175 * 175 || q.y > 60) PJ.splice(i, 1);
    } else {
      q.vy -= 17 * dt;
      const nx = q.x + q.vx * dt, ny = q.y + q.vy * dt, nz = q.z + q.vz * dt;
      if (sdp(nx, ny, nz) > 0) { // bounce off the rock
        const e = 0.12; let gx = sdp(nx + e, ny, nz) - sdp(nx - e, ny, nz), gy = sdp(nx, ny + e, nz) - sdp(nx, ny - e, nz), gz = sdp(nx, ny, nz + e) - sdp(nx, ny, nz - e);
        let gl = hypot(gx, gy, gz); if (gl < 1e-6) { gx = 0; gy = -1; gz = 0; gl = 1; }
        const n0 = -gx / gl, n1 = -gy / gl, n2 = -gz / gl, vn = q.vx * n0 + q.vy * n1 + q.vz * n2;
        if (vn < 0) { q.vx -= 1.4 * vn * n0; q.vy -= 1.4 * vn * n1; q.vz -= 1.4 * vn * n2; q.vx *= 0.65; q.vy *= 0.65; q.vz *= 0.65; if (-vn > 2) click(0.12); }
      } else { q.x = nx; q.y = ny; q.z = nz; }
      if (q.t > 2.3) explode(i);
    }
  }
}
function explode(i) {
  const q = PJ[i]; PJ.splice(i, 1);
  send({ t: 'boom', k: q.k, p: [+q.x.toFixed(2), +q.y.toFixed(2), +q.z.toFixed(2)] });
  blast(q.x, q.y, q.z);
}
// fireball, smoke, sound, screen shake and a push for anyone close (rocket jumps work)
function blast(x, y, z) {
  const o = (nEx++ % NEX) * 4; EX[o] = x; EX[o + 1] = y; EX[o + 2] = z; EX[o + 3] = F[TIME];
  const dx = x - F[CX], dy = y - (F[CY] - 0.8), dz = z - F[CZ], d = hypot(dx, dy, dz);
  boomS(min(1, 30 / (d + 12)), (dx * F[RX] + dz * F[RZ]) / (d + 1));
  if (d < 30) kick += (30 - d) * 0.0012 * (rnd() - 0.3);
  if (d < 7 && alive && walk) { const f = (7 - d) * 2.6 / (d + 0.3); F[VX] -= dx * f; F[VZ] -= dz * f; F[VY] = max(F[VY], 0) + (7 - d) * 1.4; grounded = false; }
}
function tracer(ox, oy, oz, ex, ey, ez) {
  const dx = ex - ox, dy = ey - oy, dz = ez - oz, l = sqrt(dx * dx + dy * dy + dz * dz) || 1, o = (nTr++ % NTR) * 8;
  TR[o] = ox; TR[o + 1] = oy; TR[o + 2] = oz; TR[o + 3] = dx / l; TR[o + 4] = dy / l; TR[o + 5] = dz / l; TR[o + 6] = l; TR[o + 7] = F[TIME];
}
// per-frame game logic, before render()
function tick(dt) {
  fireT -= dt; hitT -= dt; hurtT -= dt; dashCd -= dt; iframeT -= dt; recoil = max(0, recoil - dt * 6); flashT -= dt; swapT -= dt; nadeT -= dt;
  if (nades < NADES && (nadeRe += dt) > 12) { nades++; nadeRe = 0; }
  const aiming = ads && alive && walk && !menu ? 1 : 0; adsK += (aiming - adsK) * (1 - exp(-dt * 12)); TZ = TANH * (1 - 0.42 * adsK);
  if (CAMP) { foco = aiming ? max(0, foco - dt * (slowK < 0.95 ? 1 : 0.25)) : min(FOCO, foco + dt * 0.5); const s = 'Foco ' + '▮'.repeat(Math.ceil(foco / 1.2)) + '▯'.repeat(5 - Math.ceil(foco / 1.2)); if (s !== focoS) { focoS = s; hudText(); } }
  if (reloadT > 0 && (reloadT -= dt) <= 0) { ammoW[relW] = WPN[relW].mag; fx(RELOAD, 1); }
  if (alive && hp > 0 && hp < 30 && (beatT -= dt) < 0) { beatT = 0.75 + hp / 60; fx(BEAT, 1 - hp / 45); }
  if (alive && !ammoW[wpn] && reloadT <= 0 && fireT <= 0) reload();
  if (firing && alive && !menu && walk && reloadT <= 0 && ammoW[wpn] > 0 && fireT <= 0) { if (wpn === 2) fireMissile(); else shoot(); if (!WPN[wpn].auto) firing = 0; }
  stepPJ(dt);
  if (CAMP) campTick(dt);
  if (BEACH && (artT -= dt) < 0) { artT = 5 + rnd() * 10; boomS(0.06 + rnd() * 0.12, rnd() * 2 - 1); } // distant artillery
  hmEl.style.opacity = hitT > 0 ? 1 : 0;
  hudEl.style.setProperty('--hurt', hurtT > 0 ? hurtT : 0);
  const k = 1 - exp(-dt * 14);
  for (const p of players.values()) {
    p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k; p.z += (p.tz - p.z) * k; p.pitch += (p.tp - p.pitch) * k;
    let dy = p.tyaw - p.yaw; dy -= floor((dy + PI) / TAU) * TAU; p.yaw += dy * k;
    p.fl -= dt;
  }
}
function respawn(i, p) { alive = true; hp = MXHP; ammoW = WPN.map((w) => w.mag); nades = NADES; reloadT = 0; if (p) { F[CX] = p[0]; F[CY] = p[1]; F[CZ] = p[2]; } else lookAt(...POSES[i | 0]); F[VX] = F[VY] = F[VZ] = 0; deadEl.className = ''; hudText(); }

// ---------------------------------------------------------------- dynamic instances: rifle in hand, muzzle flashes, other players, tracers
const qyp = (o, yaw, pitch) => { const a = (PI - yaw) / 2, b = -pitch / 2, sy = sin(a), cy = cos(a), sx = sin(b), cx = cos(b); DYN[o + 4] = cy * sx; DYN[o + 5] = sy * cx; DYN[o + 6] = -sy * sx; DYN[o + 7] = cy * cx; };
const put = (i, x, y, z, s, mat, seed) => { const o = i * 12; DYN[o] = x; DYN[o + 1] = y; DYN[o + 2] = z; DYN[o + 3] = s; DYN[o + 8] = mat; DYN[o + 9] = seed; DYN[o + 10] = 1; DYN[o + 11] = 0; return o; };
function fillDyn() {
  const cx = F[CX], cy = F[CY], cz = F[CZ], fx = F[FX], fy = F[FY], fz = F[FZ], rx = F[RX], rz = F[RZ], ux = F[UX], uy = F[UY], uz = F[UZ], t = F[TIME];
  // the weapon in hand, low and to the right, bobbing with the stride, kicking back when it fires, dipping to reload or swap
  const rl = reloadT > 0 ? sin(min(reloadT / WPN[wpn].rel, 1) * PI) : 0, sw = swapT > 0 ? swapT / 0.3 : 0;
  const bq = 1 - 0.8 * adsK, bx = sin(bobT * 1.7) * 0.012 * bq, by = (abs(cos(bobT * 1.7)) * 0.014 - 0.02) * bq - recoil * 0.012;
  const vm = (i, c) => VM[i][c] + (AIM[i][c] - VM[i][c]) * adsK;
  for (let i = 0; i < 3; i++) {
    const vr = vm(i, 0), vd = vm(i, 1), vf = vm(i, 2), back = vf - recoil * 0.035 - rl * 0.1, down = vd + rl * 0.12 + sw * 0.35;
    const o = put(i, cx + rx * (vr + bx) + ux * (by - down) + fx * back, cy + uy * (by - down) + fy * back, cz + rz * (vr + bx) + uz * (by - down) + fz * back, alive && walk && wpn === i ? 1 : 0, 7, 0);
    qyp(o, F[YAW], F[PIT] + recoil * 0.03 - rl * 0.5 - sw * 0.6);
  }
  const mr = vm(wpn, 0) + MUZ[wpn][0] - VM[wpn][0], md = vm(wpn, 1) + MUZ[wpn][1] - VM[wpn][1], mf = vm(wpn, 2) + MUZ[wpn][2] - VM[wpn][2];
  let o = put(3, cx + rx * mr - ux * md + fx * mf, cy - uy * md + fy * mf, cz + rz * mr - uz * md + fz * mf, flashT > 0 && walk ? (wpn === 2 ? 0.25 : 0.11) + rnd() * 0.05 : 0, 9, 0);
  qyp(o, F[YAW] + rnd(), F[PIT]);
  // other players: body, the weapon they hold, muzzle flash
  for (let s = 0; s < MAXP; s++) {
    const p = slots[s] >= 0 ? players.get(slots[s]) : null, on = p && p.alive ? 1 : 0, px = p ? p.x : 0, py = p ? p.y - EYE : 0, pz = p ? p.z : 0, yaw = p ? p.yaw : 0, pt = p ? p.pitch : 0, w = p ? p.w : 0;
    o = put(A0 + s, px, py, pz, on, 8, p ? p.col : 0); qyp(o, yaw, 0);
    const sy = sin(yaw), cw = cos(yaw), hx = px + cw * 0.12 + sy * 0.38, hz = pz + sy * 0.12 - cw * 0.38;
    o = put(A0 + MAXP + s, hx, py + 1.3, hz, on && w === 0 ? 1 : 0, 7, 0); qyp(o, yaw, pt);
    o = put(A0 + MAXP * 2 + s, hx, py + 1.3, hz, on && w === 1 ? 1 : 0, 7, 0); qyp(o, yaw, pt);
    o = put(A0 + MAXP * 3 + s, px + cw * 0.22 + sy * 0.1, py + 1.48, pz + sy * 0.22 - cw * 0.1, on && w === 2 ? 1 : 0, 7, 0); qyp(o, yaw, pt);
    const ml = w === 1 ? 0.2 : 0.62;
    o = put(A0 + MAXP * 4 + s, hx + sy * cos(pt) * ml, py + 1.33 + sin(pt) * ml, hz - cw * cos(pt) * ml, on && p.fl > 0 && w < 2 ? 0.12 : 0, 9, 0); qyp(o, yaw + rnd(), pt);
  }
  // tracers: a 5 m streak flying at 240 m/s (slower than a real bullet, so it can be seen) along each shot
  for (let i = 0; i < NTR; i++) {
    const a = i * 8, s = (t - TR[a + 7]) * 240, L = TR[a + 6], vis = TR[a + 6] > 0 && s - 5 < L && s > 0, d = (s < L ? s : L) - 2.5;
    o = put(TR0 + i, TR[a] + TR[a + 3] * d, TR[a + 1] + TR[a + 4] * d, TR[a + 2] + TR[a + 5] * d, vis ? 5 : 0, 9, 1);
    const yaw = atan2(TR[a + 3], -TR[a + 5]), pit = Math.asin(TR[a + 4] < -1 ? -1 : TR[a + 4] > 1 ? 1 : TR[a + 4]); qyp(o, yaw, pit);
  }
  // missiles (with their exhaust) and grenades: mine, then everyone else's moved on from their last report
  let im = 0, ig = 0;
  const pj = (k, x, y, z, vx, vy, vz) => {
    const l = hypot(vx, vy, vz) || 1, yaw = atan2(vx, -vz), pit = Math.asin(clamp(vy / l, -1, 1));
    if (k === 0 && im < NPJ) {
      qyp(put(P0 + im, x, y, z, 1, 7, 0), yaw, pit);
      qyp(put(P0 + NPJ * 2 + im, x - vx / l * 0.38, y - vy / l * 0.38, z - vz / l * 0.38, 0.14 + rnd() * 0.08, 9, rnd()), yaw + PI, -pit); im++;
    } else if (k === 1 && ig < NPJ) { qyp(put(P0 + NPJ + ig, x, y, z, 1, 7, 0), t * 9 + x, t * 6 + z); ig++; }
  };
  for (const q of PJ) pj(q.k, q.x, q.y, q.z, q.vx, q.vy, q.vz);
  for (const p of players.values()) if (p.pj) { const e = min(t - p.pjT, 0.2); for (const q of p.pj) pj(q[0], q[1] + q[4] * e, q[2] + q[5] * e, q[3] + q[6] * e, q[4], q[5], q[6]); }
  for (; im < NPJ; im++) { put(P0 + im, 0, 0, 0, 0, 7, 0); put(P0 + NPJ * 2 + im, 0, 0, 0, 0, 9, 0); }
  for (; ig < NPJ; ig++) put(P0 + NPJ + ig, 0, 0, 0, 0, 7, 0);
  // explosions: a fireball that swells and cools in half a second, then dust and smoke that rise and thin out
  for (let i = 0; i < NEX; i++) {
    const e = i * 4, a = t - EX[e + 3], on = EX[e + 3] > 0;
    o = put(E0 + i, EX[e], EX[e + 1] + a * 0.6, EX[e + 2], on && a < 0.55 ? 3.6 * (1 - exp(-a * 16)) : 0, 10, max(0, 1 - a / 0.55)); qyp(o, i * 1.7, i * 0.9 + a);
    // six dust puffs thrown outward, rising and shrinking away
    for (let j = 0; j < 6; j++) {
      const an = j * 1.047 + i * 0.7, out = 2.2 * (1 - exp(-a * 3)), px = EX[e] + cos(an) * out, pz = EX[e + 2] + sin(an) * out, py = EX[e + 1] + a * (0.8 + (j & 1) * 0.6) + (j % 3) * 0.3;
      o = put(E0 + NEX * (1 + j) + i, px, py, pz, on && a < 1.8 ? (0.45 + 0.5 * a) * min(1, (1.8 - a) * 1.6) * min(1, a * 8) : 0, 11, max(0, 1 - a * 2)); qyp(o, an + a * 0.3, j);
    }
  }
  if (CAMP) campPut(t);
  // my own body and gun, drawn only into the moving-object shadow map so I see my shadow on the ground
  {
    const yaw = F[YAW], pt = F[PIT], sy = sin(yaw), cw = cos(yaw), on = alive && walk ? 1 : 0, py = cy - EYE;
    o = put(SH0, cx, py, cz, on, 8, 0); qyp(o, yaw, 0);
    o = wpn === 2 ? put(SH0 + 1, cx + cw * 0.22 + sy * 0.1, py + 1.48, cz + sy * 0.22 - cw * 0.1, on, 7, 0) : put(SH0 + 1, cx + cw * 0.12 + sy * 0.38, py + 1.3, cz + sy * 0.12 - cw * 0.38, on, 7, 0);
    qyp(o, yaw, pt);
  }
  Q.writeBuffer(ibDyn, 0, DYN);
}
function shadowDyn(r) {
  r.setPipeline(pSolidSh); r.setVertexBuffer(0, vbMesh); r.setIndexBuffer(ibMesh, 'uint32'); r.setVertexBuffer(1, ibDyn);
  const dr = (M, n, first) => r.drawIndexed(M.ib.length, n, M.i0, M.v0, first);
  dr(AVA, MAXP, A0); dr(GUNM, MAXP, A0 + MAXP); dr(PIST, MAXP, A0 + MAXP * 2); dr(LAUN, MAXP, A0 + MAXP * 3);
  dr(AVA, 1, SH0); dr(wpn === 0 ? GUNM : wpn === 1 ? PIST : LAUN, 1, SH0 + 1);
  dr(MISM, NPJ, P0); dr(NADM, NPJ, P0 + NPJ);
  if (CAMP) campShadow(dr);
}
function drawDyn(r) {
  r.setPipeline(pSolid); r.setVertexBuffer(0, vbMesh); r.setIndexBuffer(ibMesh, 'uint32'); r.setVertexBuffer(1, ibDyn);
  const dr = (M, n, first) => r.drawIndexed(M.ib.length, n, M.i0, M.v0, first);
  dr(VIEWW[0], 1, 0); dr(VIEWW[1], 1, 1); dr(VIEWW[2], 1, 2); dr(FLASH, 1, 3); dr(ARMS[0], 1, 0); dr(ARMS[1], 1, 1); dr(ARMS[2], 1, 2);
  dr(AVA, MAXP, A0); dr(GUNM, MAXP, A0 + MAXP); dr(PIST, MAXP, A0 + MAXP * 2); dr(LAUN, MAXP, A0 + MAXP * 3); dr(FLASH, MAXP, A0 + MAXP * 4);
  dr(TRC, NTR, TR0); dr(MISM, NPJ, P0); dr(NADM, NPJ, P0 + NPJ); dr(FLASH, NPJ, P0 + NPJ * 2);
  dr(BALL, NEX, E0); dr(BALL, NEX * 6, E0 + NEX);
  if (BEACH) { qyp(put(SEA, 0, WL, 0, 1, 12, 0), 0, 0); dr(SEAM, 1, SEA); }
  if (CAMP) campDraw(dr);
}

// ---------------------------------------------------------------- HUD
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
function hudText() {
  const v = alive ? hp : 0, hb = hpEl.parentNode;
  hpEl.textContent = v; hb.style.setProperty('--hp', v / MXHP); hb.classList.toggle('low', v / MXHP < 0.3);
  const emp = CAMP ? `<span class=${empT > 0 ? 'cd' : ''}>EMP ${empT > 0 ? Math.ceil(empT) + ' s' : 'pronto'}</span>` : '';
  const h = `<small>${WPN[wpn].n}</small><b>${reloadT > 0 ? '··' : ammoW[wpn]}</b><i>/ ${WPN[wpn].mag}</i><em><span>Granadas ${'▮'.repeat(nades)}${'▯'.repeat(NADES - nades)}</span>${emp}${CAMP ? `<span class=${foco < 1 ? 'cd' : ''}>${focoS}</span>` : ''}<span class=${dashCd > 0 ? 'cd' : ''}>Esquiva ${dashCd > 0 ? Math.ceil(dashCd) + ' s' : 'pronta'}</span></em>`;
  amEl.classList.toggle('low', ammoW[wpn] <= WPN[wpn].mag * 0.25);
  if (amEl.innerHTML !== h) amEl.innerHTML = h;
}
setInterval(hudText, 100);
function feed(html) {
  const d = document.createElement('p'); d.innerHTML = html; feedEl.prepend(d);
  setTimeout(() => d.remove(), 6000); while (feedEl.children.length > 5) feedEl.lastChild.remove();
}
const nameOf = (id) => (id === myId ? myName : players.get(id)?.name) || '?';
function scoreboard() {
  const all = [{ name: myName, k: myK, d: myD, me: 1 }, ...[...players.values()].map((p) => ({ name: p.name, k: p.k, d: p.d }))].sort((a, b) => b.k - a.k || a.d - b.d);
  sbEl.innerHTML = '<p><b>Jogador</b><b>Abates</b><b>Mortes</b></p>' + all.map((p) => `<p${p.me ? ' class=me' : ''}><span>${esc(p.name)}</span><span>${p.k}</span><span>${p.d}</span></p>`).join('');
}
let myName = '', myK = 0, myD = 0, sendLoop = 0, tagT = 0;
// name tags: each living player gets their name and distance over their head (dimmed when behind rock)
const tagEl = $('tg'), tags = Array.from({ length: MAXP }, () => tagEl.appendChild(document.createElement('p')));
function nameTags(dt) {
  const m = UB, w = canvas.clientWidth, h = canvas.clientHeight, cx = F[CX], cy = F[CY], cz = F[CZ], chk = (tagT -= dt) < 0;
  if (chk) tagT = 0.25;
  for (let s = 0; s < MAXP; s++) {
    const p = slots[s] >= 0 ? players.get(slots[s]) : null, el = tags[s];
    let show = false;
    if (p && p.alive) {
      const x = p.x, y = p.y + 0.5, z = p.z, dx = x - cx, dy = y - cy, dz = z - cz, d = sqrt(dx * dx + dy * dy + dz * dz);
      if (chk) p.vis = rayRock(cx, cy, cz, dx / d, dy / d, dz / d, d) >= d - 0.6;
      const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (d < 320 && cw > 0.1) {
        const sx = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / cw * 0.5 + 0.5) * w, sy = (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / cw * 0.5) * h;
        if (sx > -50 && sx < w + 50 && sy > -20 && sy < h + 20) {
          show = true; el.style.transform = `translate(${sx | 0}px,${sy | 0}px) translate(-50%,-100%)`;
          const txt = p.name + ' · ' + (d | 0) + ' m'; if (el.textContent !== txt) el.textContent = txt;
          el.style.opacity = !p.vis ? 0.45 : d < 8 ? 0.6 : 1;
        }
      }
    }
    if (el.hidden === show) el.hidden = !show;
  }
}

// ---------------------------------------------------------------- network
function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
function addPlayer(id, name) {
  if (id === myId || players.has(id)) return players.get(id);
  const s = slots.indexOf(-1); if (s < 0) return null;
  slots[s] = id;
  const p = { id, name, slot: s, x: 0, y: -40, z: 0, yaw: 0, pitch: 0, tx: 0, ty: -40, tz: 0, tyaw: 0, tp: 0, alive: false, hp: 100, k: 0, d: 0, fl: 0, w: 0, pj: null, pjT: 0, col: fract(id * 0.618 + 0.13) };
  players.set(id, p); return p;
}
function dropPlayer(id) { const p = players.get(id); if (p) { slots[p.slot] = -1; players.delete(id); } }
function joinGame(name) {
  myName = name.slice(0, 16) || 'Viajante';
  if (ws || !/^https?:$/.test(location.protocol)) { netEl.textContent = location.protocol === 'file:' ? 'Modo solo · abra pelo servidor para jogar em rede' : netEl.textContent; return; }
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  netEl.textContent = 'Conectando…';
  ws.onopen = () => send({ t: 'hello', name: myName, role: roleV });
  ws.onclose = () => {
    online = false; ws = null; for (const id of [...players.keys()]) dropPlayer(id);
    netEl.textContent = 'Conexão perdida · tentando de novo…'; setTimeout(() => joinGame(myName), 3000);
  };
  ws.onerror = () => 0;
  ws.onmessage = (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    switch (m.t) {
      case 'welcome': if ((m.m ?? MAP) !== MAP || (m.mode ?? MODE) !== MODE) { location.reload(); return; } myId = m.id; online = true; walk = true; MXHP = m.mx || 100; for (const p of m.l) addPlayer(p[0], p[1]); respawn(m.s, m.p); feed(CAMP ? 'Você entrou na campanha' : 'Você entrou na partida'); break;
      case 'full': netEl.textContent = `Servidor cheio (${m.n || 16} jogadores)`; break;
      case 'mx': MXHP = m.mx; hudText(); break;
      case 'join': addPlayer(m.id, m.name); feed(`<b>${esc(m.name)}</b> entrou`); break;
      case 'leave': feed(`<b>${esc(nameOf(m.id))}</b> saiu`); dropPlayer(m.id); break;
      case 'st':
        slowK = m.ts || 1; slEl.className = slowK < 0.9 ? 'on' : '';
        for (const r of m.l) {
          if (r[0] === myId) { myK = r[8]; myD = r[9]; continue; }
          const p = players.get(r[0]) || addPlayer(r[0], r[10]); if (!p) continue;
          const was = p.alive; p.tx = r[1]; p.ty = r[2]; p.tz = r[3]; p.tyaw = r[4]; p.tp = r[5]; p.hp = r[6]; p.alive = !!r[7]; p.k = r[8]; p.d = r[9]; p.w = r[11] | 0; p.pj = r[12]; p.pjT = F[TIME];
          if (p.alive && !was) { p.x = p.tx; p.y = p.ty; p.z = p.tz; p.yaw = p.tyaw; }
        }
        netEl.textContent = `${CAMP ? 'Campanha' : 'Online'} · ${players.size + 1} jogador${players.size ? 'es' : ''}`;
        if (sbEl.className) scoreboard();
        break;
      case 'shot': {
        const p = players.get(m.id); if (p) p.fl = 0.06;
        tracer(m.o[0], m.o[1], m.o[2], m.e[0], m.e[1], m.e[2]);
        const dx = m.o[0] - F[CX], dz = m.o[2] - F[CZ], d = hypot(dx, m.o[1] - F[CY], dz), v = min(1, 14 / (d + 6)), pan = (dx * F[RX] + dz * F[RZ]) / (d + 1);
        if (m.w === 2) whoosh(v, pan); else bang(m.w === 1 ? v * 0.75 : v, pan);
        break;
      }
      case 'map': feed('Trocando de mapa…'); $('fade').className = 'on'; setTimeout(() => { location.href = location.pathname; }, 900); break;
      case 'boom': if (m.id !== myId) blast(m.p[0], m.p[1], m.p[2]); break;
      case 'hp': if (m.id === myId) { if (m.hp < hp) { hurtT = 0.5; ouch(); kick += min(0.05, (hp - m.hp) * 0.0012) * (rnd() < 0.5 ? -1 : 1); } hp = m.hp; hudText(); } break;
      case 'kill': {
        if (m.k === 0) { // fell to an enemy (campaign)
          feed(`<b>${esc(nameOf(m.v))}</b> caiu <i>(${esc(m.en || '')})</i>`);
          if (m.v === myId) { alive = false; hp = 0; firing = 0; deadEl.className = 'on'; $('dk').textContent = m.en || ''; hudText(); fx(DEATH); }
          const p = players.get(m.v); if (p) p.alive = false;
          break;
        }
        const hs = m.head ? ' <i>na cabeça</i>' : '', wn = WNAME[m.w | 0];
        feed(m.k === m.v ? `<b>${esc(nameOf(m.v))}</b> se explodiu <i>(${wn})</i>` : `<b>${esc(nameOf(m.k))}</b> ✦ <b>${esc(nameOf(m.v))}</b> <i>${wn}</i>${hs}`);
        if (m.v === myId) { alive = false; hp = 0; firing = 0; deadEl.className = 'on'; $('dk').textContent = nameOf(m.k); hudText(); fx(DEATH); }
        if (m.k === myId && m.v !== myId) { hitT = 0.4; hmEl.className = 'k'; fx(KILLC); }
        const p = players.get(m.v); if (p) p.alive = false;
        break;
      }
      case 'spawn': if (m.id === myId) respawn(m.s, m.p); break;
      default: if (CAMP) campMsg(m);
    }
  };
  if (!sendLoop) sendLoop = setInterval(() => { if (online) send({ t: 's', p: [+F[CX].toFixed(2), +F[CY].toFixed(2), +F[CZ].toFixed(2)], y: +F[YAW].toFixed(3), pi: +F[PIT].toFixed(3), w: wpn, u: ku && alive ? 1 : 0, a: CAMP && adsK > 0.5 && foco > 0 ? 1 : 0, pj: PJ.map((q) => [q.k, +q.x.toFixed(2), +q.y.toFixed(2), +q.z.toFixed(2), +q.vx.toFixed(1), +q.vy.toFixed(1), +q.vz.toFixed(1)]) }); }, 50);
}
// map buttons in the menu: online the server switches everyone; solo the page reloads with ?mapa=
function setMap(i) { if (online) send({ t: 'map', m: i }); else location.search = '?mapa=' + ['deserto', 'praia', 'abismo'][i]; }
try { $('nm').value = localStorage.miragemName || ''; } catch {}
$('nm').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') bDive.click(); });

