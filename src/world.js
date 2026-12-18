// ============================================================================
// world layout + procedural content generation (load-time only)
// ============================================================================

// designed rock masses: ax, az, bx, bz, radius, top, overhang, waist
const MESAS = [
  [-37, -42, -33, -22, 9, -7, 3.5, 2], [-29, -15, -33, 5, 12, -14, 3, 2], [-36, 11, -30, 27, 9, -5, 4, 2],   // west wall of the main canyon
  [30, -45, 35, -27, 9, -9, 4, 2], [37, -20, 31, -3, 11, -16, 3, 2], [32, 5, 35, 9, 7, -8, 4, 2],          // east wall
  [19, -15, 19, -15, 4.4, -6, 2, 1.5],   // pillar with window
  [6, -88, 6, -88, 10, -34, 0, 0],       // mound in the kelp basin
  [0, -106, 0, -106, 8, 3, 2, 2],        // pillar reaching the surface
  [44, 6, 47, -8, 7, -17, 3, 1],         // ship supports
  [33, 29, 37, 12, 9, -19, -6.5, 0],     // sloped sunlit wall beside the wreck
  [74, 14, 74, 14, 8, -15, 3, 1],
  [-84, -34, -80, -12, 10, -7, 6, 2], [-78, -6, -83, 12, 12, -13, 5, 2], [-82, 18, -79, 32, 9, -8, 6, 2],   // sponge canyon west wall
  [-17, 62, -19, 78, 10, -6, 9, 3], [-21, 84, -18, 100, 11, -9, 8, 3],     // grotto overhang cliff
  [22, 67, 24, 80, 7, -11, 6, 2],        // grotto coral rock
  [-16, 122, 34, 122, 9, -27, 3, 2],     // grotto far wall
];
// vertical ring arches: cx, cy, cz, yaw, major radius, minor radius, y squash
const ARCHES = [
  [-23, -9.5, -16, 0.3, 4.2, 1.4, 1.2],
  [0, -45, -34, 1.57, 14, 2.7, 1.2],
  [-40, -45, 44, 1.57, 10, 2.2, 1.3],
];
// carved tunnels: ax, ay, az, radius, bx, by, bz
const HOLES = [
  [19, -21, -23, 2.5, 19, -21, -7],
  [9, -37, 108, 4.2, 9, -34, 136],
];
// regions kept free of random mesas: ax, az, bx, bz, radius, softness
const CLEARS = [
  [0, -45, 0, 35, 22, 10], [0, -86, 0, -86, 46, 12], [42, 24, 74, 6, 22, 10], [72, -26, 72, -26, 26, 10],
  [-60, -36, -60, 36, 13, 8], [-60, 42, -18, 46, 12, 8], [4, 58, 8, 100, 24, 10], [-34, -74, -56, -46, 11, 8],
];
const savW = (x, z) => (DESERT ? bioJS(x, z)[5] : 0);
// how much of (x, z) belongs to the green / built biomes (not desert, not savanna)
const odd = (x, z) => { if (!DESERT) return 0; const B = bioJS(x, z); return max(0, 1 - B[6] - B[5]); };
const PURPLE = [6, 84];
const zoneP = (x, z) => (BEACH ? 0 : sstep(44, 26, hypot(x - PURPLE[0], z - PURPLE[1])));
const MAGENTA = [[14, 6, 13], [-4, 20, 9], [6, 84, 30], [-58, 8, 10], [50, 30, 12], [8, -70, 10], [-12, -98, 9], [-36, 44, 9], [-46, -60, 9], [24, 42, 8], [-56, 26, 9], [-44, 38, 8], [-10, 44, 8], [12, 24, 8], [-50, -45, 8]];
const magAt = (x, z) => {
  if (BEACH) return 0;
  let m = sstep(0.54, 0.66, fbm(x * 0.03, 7, z * 0.03, 3)) * 0.9;
  for (const p of MAGENTA) m = max(m, sstep(p[2], p[2] * 0.45, hypot(x - p[0], z - p[1])));
  return m * sstep(0.3, 0.55, fbm(x * 0.17, 1, z * 0.17, 2) + m * 0.25) * (1 - odd(x, z));
};

function primBuffer() {
  const a = [];
  for (const m of MESAS) a.push(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7]);
  for (const m of ARCHES) a.push(m[0], m[1], m[2], m[3], m[4], m[5], m[6], 0);
  for (const m of HOLES) a.push(m[0], m[1], m[2], m[3], m[4], m[5], m[6], 0);
  for (const m of CLEARS) a.push(m[0], m[1], m[2], m[3], m[4], m[5], 0, 0);
  return new Float32Array(a);
}

// ---------------------------------------------------------------- terrain mesh from the density grid
function buildTerrain(D) {
  const sn = surfaceNets(D, NX, NY, NZ), nv = sn.nv, gp = sn.pos;
  const smp = sampler3(D, NX, NY, NZ);
  const vb = new ArrayBuffer(nv * 16), vf = new Float32Array(vb), v8 = new Int8Array(vb);
  const wp = new Float32Array(nv * 3), wn = new Float32Array(nv * 3);
  for (let k = 0; k < nv; k++) {
    const x = gp[k * 3], y = gp[k * 3 + 1], z = gp[k * 3 + 2], e = 0.8;
    let nx = smp(x - e, y, z) - smp(x + e, y, z), ny = smp(x, y - e, z) - smp(x, y + e, z), nz = smp(x, y, z - e) - smp(x, y, z + e);
    const l = hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const X = OX + x * VS, Y = OY + y * VS, Z = OZ + z * VS;
    wp[k * 3] = vf[k * 4] = X; wp[k * 3 + 1] = vf[k * 4 + 1] = Y; wp[k * 3 + 2] = vf[k * 4 + 2] = Z;
    wn[k * 3] = nx; wn[k * 3 + 1] = ny; wn[k * 3 + 2] = nz;
    v8[k * 16 + 12] = round(nx * 127); v8[k * 16 + 13] = round(ny * 127); v8[k * 16 + 14] = round(nz * 127); v8[k * 16 + 15] = 127;
  }
  // bucket quads into the XZ culling grid
  const nq = sn.ni / 6, key = new Uint8Array(nq), cnt = new Uint32Array(CELLS * CELLS + 1);
  const lo = new Float32Array(CELLS * CELLS).fill(1e9), hi = new Float32Array(CELLS * CELLS).fill(-1e9);
  for (let q = 0; q < nq; q++) {
    const a = sn.idx[q * 6] * 3;
    const c = clamp(floor((wp[a] - OX) / CELLW), 0, CELLS - 1) + CELLS * clamp(floor((wp[a + 2] - OZ) / CELLW), 0, CELLS - 1);
    key[q] = c; cnt[c + 1]++;
    for (let j = 0; j < 6; j++) { const y = wp[sn.idx[q * 6 + j] * 3 + 1]; if (y < lo[c]) lo[c] = y; if (y > hi[c]) hi[c] = y; }
  }
  for (let c = 0; c < CELLS * CELLS; c++) cnt[c + 1] += cnt[c];
  const ib = new Uint32Array(sn.ni), fill = cnt.slice();
  for (let q = 0; q < nq; q++) { const o = fill[key[q]]++ * 6; for (let j = 0; j < 6; j++) ib[o + j] = sn.idx[q * 6 + j]; }
  return { vb, ib, nv, wp, wn, smp, start: cnt, lo, hi };
}

// ---------------------------------------------------------------- instance stores
function makeWorld(D, T, flyPts, POSES) {
  const gi = (x, y, z) => x + NX * (y + NY * z);
  const smp = T.smp;
  const Dw = (x, y, z) => smp((x - OX) / VS, (y - OY) / VS, (z - OZ) / VS);
  const nCells = CELLS * CELLS;
  const cellOf = (x, z) => clamp(floor((x - OX) / CELLW), 0, CELLS - 1) + CELLS * clamp(floor((z - OZ) / CELLW), 0, CELLS - 1);
  const big = Array.from({ length: nCells }, () => []), small = Array.from({ length: nCells }, () => []);
  // Medium and Low keep every 2nd / 4th leaf (but every kelp stem), made wider; the random stream is the same
  let nth = 0;
  const leaf = (L, x, y, z, len, yaw, tilt, wid, hA, type, s1, s2, bend) => { if (type === 1 || !(nth++ % THIN)) L[cellOf(x, z)].push(x, y, z, len, yaw, tilt, type === 1 ? wid : wid * (1 + LV / 2), hA, type, s1, s2, bend); };
  const glint = (...a) => { nth++ % THIN || glints.push(...a); };
  const solids = []; // per mesh id: arrays of 12 floats
  const props = Array.from({ length: 6 }, () => Array.from({ length: nCells }, () => []));
  const solid = (mesh, x, y, z, sc, q, mat, seed, ts = 1, bob = 0) => { (mesh > 3 && mesh < 10 ? props[mesh - 4][cellOf(x, z)] : (solids[mesh] ||= [])).push(x, y, z, sc, q[0], q[1], q[2], q[3], mat, seed, ts, bob); };
  const chunks = Array.from({ length: NCHUNK }, () => Array.from({ length: nCells }, () => []));
  const glints = [];
  const rel = (i, f, r) => { const p = POSES[i]; let fx = p[3] - p[0], fz = p[5] - p[2]; const l = hypot(fx, fz); fx /= l; fz /= l; return [p[0] + fx * f - fz * r, p[2] + fz * f + fx * r]; };
  const bubbles = [], kelpAbs = new Float32Array((NX / 2) * (NY / 2) * (NZ / 2));

  // --- surface queries
  const fl = [];
  const floorsAt = (x, z) => {
    const ix = clamp(round((x - OX) / VS), 1, NX - 2), iz = clamp(round((z - OZ) / VS), 1, NZ - 2);
    fl.length = 0; let ceil = 3;
    for (let gy = NY - 2; gy >= 0; gy--) {
      const d = D[gi(ix, gy, iz)], da = D[gi(ix, gy + 1, iz)];
      if (da <= 0 && d > 0) { const y = OY + (gy + d / (d - da)) * VS; fl.push(y, min(ceil, 0) - y); } else if (da > 0 && d <= 0) ceil = OY + (gy + 0.5) * VS;
    }
    return fl;
  };
  const grad = (x, y, z) => {
    const e = 0.6; let nx = Dw(x - e, y, z) - Dw(x + e, y, z), ny = Dw(x, y - e, z) - Dw(x, y + e, z), nz = Dw(x, y, z - e) - Dw(x, y, z + e);
    const l = hypot(nx, ny, nz) || 1; return [nx / l, ny / l, nz / l];
  };
  // march from outside along -n to the surface
  const snap = (x, y, z, n) => {
    let px = x + n[0] * 2.5, py = y + n[1] * 2.5, pz = z + n[2] * 2.5, prev = Dw(px, py, pz);
    if (prev > 0) return null;
    for (let i = 0; i < 24; i++) {
      const qx = px - n[0] * 0.25, qy = py - n[1] * 0.25, qz = pz - n[2] * 0.25, d = Dw(qx, qy, qz);
      if (d > 0) { const t = prev / (prev - d); const p = [mix(px, qx, t), mix(py, qy, t), mix(pz, qz, t)]; return p.concat(grad(p[0], p[1], p[2])); }
      px = qx; py = qy; pz = qz; prev = d;
    }
    return null;
  };
  const pickV = () => ((rnd() * T.nv) | 0) * 3;
  const tangent = (n) => { let t = abs(n[1]) < 0.9 ? [n[2], 0, -n[0]] : [1, 0, 0]; const l = hypot(...t); t = t.map((v) => v / l); return [t, [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]]]; };
  const nearFly = (x, y, z, r) => { for (const p of flyPts) if (hypot(x - p[0], z - p[2]) < r && y < p[1] + 3 && y > p[1] - 13) return true; return false; };
  const nearPose = (x, z, r = 3) => { for (const p of POSES) if (hypot(x - p[0], z - p[2]) < r) return true; return false; };
  // --- kelp columns
  // a palm: leaning curved trunk (mesh 29) with a crown of arching fronds and a few dead ones hanging below
  const column = (x, y, z, H, kind, dens = 1) => {
    // the abyss: kelp instead (a few long ribbons rising from the floor)
    if (ABYSS) { for (let k = 3 + rnd() * 3 | 0; k > 0; k--) leaf(big, x + rr(-0.4, 0.4), y, z + rr(-0.4, 0.4), H * rr(0.75, 1.05), rnd() * TAU, rr(0.02, 0.14), rr(0.28, 0.42), 1.5, 0, rnd(), rnd() * 0.8, rr(0.2, 0.5)); return; }
    const yaw = rnd() * TAU, q = qMul(qAxis(0, 1, 0, yaw), qAxis(0, 0, 1, -rr(0, 0.22) * (kind === 1 ? 0.5 : 1)));
    solid(29, x, y + 0.2, z, H, q, 6, rnd(), 1, 0);
    const tp = qVec(q, [0.07 * H, H, 0]), cx = x + tp[0], cy = y + 0.2 + tp[1], cz = z + tp[2], fs = sqrt(H / 11);
    const n = (16 + rnd() * 10 | 0) * min(dens, 1.2), ph = rnd() * TAU;
    for (let i = 0; i < n; i++) {
      const t = i / n, L = rr(3, 4.6) * fs * (1 - 0.3 * t * t);
      leaf(big, cx, cy, cz, L, ph + i * 2.4 + rr(-0.2, 0.2), mix(rr(0.25, 0.6), rr(1.1, 1.65), sqrt(t)), rr(0.36, 0.55) * fs, 0, kind === 1 ? 3 : 0, rnd(), rnd() * 0.85, rr(0.55, 0.95));
    }
    for (let i = 3 + rnd() * 5 | 0; i > 0; i--) leaf(big, cx, cy - 0.3, cz, rr(2.2, 3.4) * fs, rnd() * TAU, rr(2.3, 2.8), rr(0.25, 0.4) * fs, 0, 0, rnd(), rr(0.86, 1), rr(0.3, 0.5));
    for (let i = 4 + rnd() * 6 | 0; i > 0; i--) glint(cx + rr(-1.5, 1.5) * fs, cy + rr(-1.2, 0.6), cz + rr(-1.5, 1.5) * fs, 0, rnd() * 0.7, rnd() * 0.45, rr(0.02, 0.05), 0);
    // light absorption footprint for the skylight bake
    const hx = round((x - OX) / VS / 2), hz = round((z - OZ) / VS / 2);
    for (let hy = floor((y - OY) / VS / 2); hy <= floor((y + H - OY) / VS / 2); hy++) {
      if (hy >= 0 && hy < NY / 2 && hx > 0 && hx < NX / 2 - 1 && hz > 0 && hz < NZ / 2 - 1) kelpAbs[hx + NX / 2 * (hy + NY / 2 * hz)] += 0.17;
    }
  };
  const KELPZ = [[-32, -5, 13, 0.85], [0, -86, 46, 1], [72, -26, 27, 0.9], [-60, -4, 11, 0.8], [0, -36, 12, 0.55], [-17, -8, 6, 0.8], [15, -8, 6, 0.8], [-4, 120, 20, 0.4], [-45, -63, 15, 0.9], [62, -26, 12, 0.9], [-100, 70, 30, 0.8], [100, 60, 30, 0.8], [-95, -90, 32, 0.8], [105, -85, 30, 0.7]];
  const NOKELP = [[-5, -106.5, 8], [4.6, -109.4, 10], [14.2, -112.3, 12], [-26, -100, 6], [-20.5, -101.7, 4.5], [-14.8, -104.5, 6], [-7.5, -107.8, 7], [4, 112, 11], [2, 4, 15], [42, 22, 12], [6, 78, 19], [-58, -16, 8], [9, -66, 9], [8, -76, 8]];
  const kelpDens = (x, z) => {
    for (const p of NOKELP) if (hypot(x - p[0], z - p[1]) < p[2]) return 0;
    let d = sstep(0.52, 0.64, fbm(x * 0.022, 4, z * 0.022, 3)) * 0.5;
    for (const p of KELPZ) d = max(d, p[3] * sstep(p[2], p[2] * 0.75, hypot(x - p[0], z - p[1])));
    return d;
  };
  const occ = new Set();
  rseed(1);
  const tryColumn = (x, z, kind, force, dens = 1) => {
    const key = floor(x / 5.5) * 4096 + floor(z / 5.5);
    if (occ.has(key) || odd(x, z) > 0.35) return;
    const f = floorsAt(x, z); const c = [];
    for (let i = 0; i < f.length; i += 2) if (f[i + 1] > 9) c.push(i);
    if (!c.length) return;
    const i = c[(rnd() * c.length) | 0], y = f[i];
    if (grad(x, y, z)[1] < 0.55) return;
    if (!force && flyPts.some((p) => hypot(x - p[0], z - p[2]) < 5)) return;
    occ.add(key);
    column(x, y - 0.3, z, min(f[i + 1] - rr(2, 5), force ? rr(9, 16) : rr(7, 15)), kind, dens);
  };
  // hand-placed columns framing the viewpoints: x, z, kind, density (the desert only)
  if (!BEACH) for (const p of [[...rel(0, 11, -8.5), 0], [...rel(0, 16, -10.5), 0], [...rel(0, 21, -9), 0], [...rel(0, 9, 7), 0], [...rel(0, 14, 9.5), 0], [...rel(0, 19, 8), 0], [...rel(0, 26, 6), 0],
    [...rel(5, 6.5, 5.2), 1], [...rel(5, 12, 7), 1], [...rel(5, 15, -8), 0], [...rel(5, 22, -5), 1], [...rel(3, 12, -5.5), 0], [...rel(3, 16, 5.5), 0], [...rel(3, 20, -4.5), 0], [...rel(3, 25, 6), 0], [...rel(3, 13, 8), 0], [...rel(3, 30, -7), 0], [24, 62, 1], [-6, 96, 1], [20, 96, 2], [-10, 70, 0], [16, 52, 1],
    [...rel(4, 15, -9), 0, 1.2], [...rel(4, 19, -13), 0, 1.2], [...rel(4, 23, -8.5), 0, 1.2], [...rel(4, 25, -15), 0, 1.2],
    [...rel(4, 25, 0.5), 2, 1.2], [...rel(4, 27, -3), 2, 1.2], [...rel(4, 28, 3.5), 2, 1.2], [...rel(4, 31, 0), 0, 1.3], [...rel(4, 33, -5), 0, 1.3], [...rel(4, 33, 5), 0, 1.3], [...rel(4, 21, 9), 0, 1.2], [...rel(4, 27, 11), 0, 1.2],
    [...rel(2, 6.5, -5.5), 0, 1.5], [...rel(2, 9.5, -8), 0, 1.3], [...rel(2, 8, 6), 0, 1.4], [...rel(2, 12, 3.6), 0, 1.3], [...rel(2, 17, -2.5), 0, 1.2], [...rel(2, 21, 4), 0, 1.2], [...rel(2, 12, -4.5), 2, 1.2], [...rel(2, 27, -9), 0, 1.2], [...rel(2, 30, 8.5), 0, 1.2], [...rel(2, 37, -3), 0, 1.1],
    [...rel(2, 13.5, 6.5), 0, 1.3], [...rel(2, 14.5, -7), 0, 1.3], [...rel(2, 6.5, 6.5), 0, 1.3], [...rel(2, 9, -8), 2, 1.3]]) tryColumn(p[0], p[1], p[2], true, p[3]);
  // random columns across the world
  rseed(2);
  for (let i = 0; i < (BEACH ? 0 : 15000); i++) {
    const a = rnd() * TAU, r = sqrt(rnd()) * 170, x = cos(a) * r, z = sin(a) * r;
    if (rnd() < kelpDens(x, z)) tryColumn(x, z, zoneP(x, z) > 0.5 && rnd() < 0.5 ? 1 : rnd() < 0.03 ? 2 : 0);
  }

  // --- clusters of ribbon leaves on the ground
  const cluster = (x, y, z, n, type, lmin, lmax, wmin, wmax, tmax, sway) => {
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU, r = rnd() * 0.5, L = rr(lmin, lmax);
      leaf(big, x + cos(a) * r, y - 0.15, z + sin(a) * r, L, a, rr(0.05, tmax), rr(wmin, wmax), sway, type, rnd(), rnd(), rr(0.3, 0.8));
    }
  };
  const HOT = [[0, 5, 30], [42, 30, 24], [6, 82, 34], [-58, 10, 24], [4, -88, 30], [-36, 44, 18], [-46, -60, 20]];
  const hot = (x, z) => { let h = 0.4; for (const p of HOT) h = max(h, sstep(p[2], p[2] * 0.4, hypot(x - p[0], z - p[1]))); return h; };
  rseed(3);
  for (let i = 0; i < 40000; i++) {
    const k = pickV(), x = T.wp[k], y = T.wp[k + 1], z = T.wp[k + 2], ny = T.wn[k + 1];
    if (hypot(x, z) > 172 || y > -6 || (BEACH && y < -40)) continue;
    const h = hot(x, z), zp = zoneP(x, z), u = rnd();
    if (nearFly(x, y, z, 4) || hypot(x + 1, z - 2) < 9 || nearPose(x, z, 8) || (ny > 0.6 && odd(x, z) > 0.5)) continue;
    if (ny > 0.75 && u < 0.10 * h) cluster(x, y, z, 14 + rnd() * 20 | 0, 2, 0.6, 1.8, 0.04, 0.08, 0.7, 1.2);
    else if (ny > 0.6 && u < 0.10 * h + 0.07 * max(zp, h * 0.4)) cluster(x, y, z, 14 + rnd() * 18 | 0, zp > 0.4 ? 3 : 4, 0.5, 1.6, 0.05, 0.1, 0.9, 1);
    else if (ny < -0.35 && u < 0.5 * max(zp, 0.2)) { // hanging fronds
      const n = 12 + rnd() * 20 | 0;
      for (let j = 0; j < n; j++) leaf(big, x + rr(-0.6, 0.6), y + 0.2, z + rr(-0.6, 0.6), rr(0.8, 3.2), rnd() * TAU, PI - rr(0, 0.4), rr(0.08, 0.18), 0, 6, rnd(), rnd(), rr(0.3, 0.6));
    } else if (ny > -0.2 && ny < 0.8 && u < 0.07) { // wall tufts
      const yaw = atan2(T.wn[k + 2], T.wn[k]), n = 5 + rnd() * 7 | 0;
      for (let j = 0; j < n; j++) leaf(big, x, y, z, rr(0.5, 1.4), yaw + rr(-0.9, 0.9), rr(0.3, 1.1), rr(0.06, 0.12), 0.5, zp > 0.4 && rnd() < 0.6 ? 3 : 7, rnd(), rnd(), rr(0.2, 0.6));
    }
  }
  // --- ground cover: dense carpets of small tufts in the magenta patches
  rseed(4);
  if (!BEACH) for (const p of MAGENTA) for (let i = p[2] * p[2] * PI * 45; i > 0; i--) {
    const a = rnd() * TAU, r = sqrt(rnd()) * p[2], x = p[0] + cos(a) * r, z = p[1] + sin(a) * r;
    if (rnd() > magAt(x, z) + 0.12 || nearPose(x, z)) continue;
    const f = floorsAt(x, z); if (!f.length) continue;
    const y = f[f.length - 2]; if (grad(x, y, z)[1] < 0.7) continue;
    const nl = 2 + (rnd() * 3 | 0), yw = rnd() * TAU;
    for (let j = 0; j < nl; j++) leaf(small, x, y - 0.03, z, rr(0.08, 0.26), yw + j * TAU / nl + rr(-0.4, 0.4), rr(0.15, 0.85), rr(0.035, 0.07), 0, 5, rnd(), rnd(), rr(0.3, 0.7));
    if (rnd() < 0.3) for (let j = 0; j < 2; j++) leaf(small, x + rr(-0.2, 0.2), y - 0.04, z + rr(-0.2, 0.2), rr(0.2, 0.55), rnd() * TAU, rr(0.05, 0.6), rr(0.03, 0.06), 0, 7, rnd(), rnd(), rr(0.3, 0.8));
    if (rnd() < 0.3) glint(x, y + rr(0.08, 0.22), z, 0, rnd(), 0.82 + rnd() * 0.18, rr(0.01, 0.02), 0);
  }
  rseed(5);
  for (let i = 0; i < 620000; i++) {
    const k = pickV(), ny = T.wn[k + 1];
    if (ny < 0.72) continue;
    const x = T.wp[k] + rr(-0.45, 0.45), z = T.wp[k + 2] + rr(-0.45, 0.45), y = T.wp[k + 1];
    if (hypot(x, z) > 170 || nearPose(x, z) || (BEACH && y < -40)) continue;
    const m = magAt(x, z), zp = zoneP(x, z), u = rnd(), B = DESERT ? bioJS(x, z) : null, sv = B ? B[5] : 0;
    if (B && B[6] + B[5] < 0.8) {
      // the green biomes: crops in the valley, ferns in the forest, sparse tufts on the mountain, reeds in the mangrove, weeds in the city
      const rv = rnd();
      if (rv < B[0] && y < -44.6) {
        const sc = (x * 0.8 + z * 0.6) * 0.085, gold = fract(floor(sc) * 0.618 + 0.2) > 0.45, row = abs(fract((x * 0.6 - z * 0.8) * 1.4) - 0.5);
        if (row > 0.12 && fract(sc) > 0.05 && u < 0.85) for (let j = 0; j < 3; j++) leaf(small, x + rr(-0.12, 0.12), y - 0.05, z + rr(-0.12, 0.12), gold ? rr(0.6, 1.05) : rr(0.25, 0.5), rnd() * TAU, rr(0.05, 0.35), rr(0.03, 0.06), 0, gold ? 2 : 0, rnd(), rnd(), rr(0.3, 0.7));
      } else if (rv < B[0] + B[2]) { if (u < 0.55) for (let j = 0, n = 3 + (rnd() * 4 | 0); j < n; j++) leaf(small, x, y - 0.05, z, rr(0.4, 1.1), rnd() * TAU, rr(0.5, 1.2), rr(0.08, 0.15), 0, rnd() < 0.75 ? 0 : 7, rnd(), rnd(), rr(0.4, 0.8)); }
      else if (rv < B[0] + B[2] + B[1]) { if (u < 0.2 && y < -30) for (let j = 0; j < 3; j++) leaf(small, x + rr(-0.1, 0.1), y - 0.05, z + rr(-0.1, 0.1), rr(0.2, 0.5), rnd() * TAU, rr(0.1, 0.7), rr(0.04, 0.07), 0, rnd() < 0.5 ? 7 : 2, rnd(), rnd(), rr(0.3, 0.7)); }
      else if (rv < B[0] + B[2] + B[1] + B[3]) { if (u < 0.45) for (let j = 0; j < 4; j++) leaf(small, x + rr(-0.1, 0.1), y - 0.05, z + rr(-0.1, 0.1), rr(0.5, 1.2), rnd() * TAU, rr(0.02, 0.25), rr(0.03, 0.05), 0, 7, rnd(), rnd(), rr(0.3, 0.7)); }
      else if (u < 0.12 && y < -44.4) for (let j = 0; j < 3; j++) leaf(small, x + rr(-0.1, 0.1), y - 0.05, z + rr(-0.1, 0.1), rr(0.15, 0.45), rnd() * TAU, rr(0.1, 0.8), rr(0.04, 0.08), 0, rnd() < 0.6 ? 7 : 2, rnd(), rnd(), rr(0.3, 0.7));
      continue;
    }
    if (sv > 0.02 && u < sv * 0.42) for (let j = 0; j < 2; j++) leaf(small, x + rr(-0.15, 0.15), y - 0.05, z + rr(-0.15, 0.15), rr(0.35, 0.95), rnd() * TAU, rr(0.05, 0.55), rr(0.04, 0.07), 0, rnd() < 0.8 ? 2 : 7, rnd(), rnd(), rr(0.3, 0.7));
    else if (m > 0.3 && u < m * 0.9) for (let j = 0; j < 4; j++) leaf(small, x + rr(-0.1, 0.1), y - 0.05, z + rr(-0.1, 0.1), rr(0.12, 0.34), rnd() * TAU, rr(0.05, 0.75), rr(0.04, 0.08), 0, 5, rnd(), rnd(), rr(0.3, 0.7));
    else if (u < m * 0.9 + 0.5 * max(zp, hot(x, z)) * sstep(0.42, 0.6, fbm(x * 0.09, 9, z * 0.09, 2))) for (let j = 0; j < 3; j++) leaf(small, x + rr(-0.1, 0.1), y - 0.05, z + rr(-0.1, 0.1), rr(0.25, 0.7), rnd() * TAU, rr(0.1, 0.8), rr(0.05, 0.1), 0, 7, rnd(), rnd(), rr(0.3, 0.8));
  }

  // --- sponges and coral (clustered on rock)
  const spots = [];
  const ZS = [[-58, 8, 30, 1], [0, 0, 30, 0.7], [6, 84, 36, 0.9], [4, -88, 22, 0.6], [44, 20, 24, 0.5]];
  const zw = (x, z) => { let h = 0.45; for (const p of ZS) h = max(h, p[3] * sstep(p[2], p[2] * 0.4, hypot(x - p[0], z - p[1]))); return h; };
  rseed(6);
  for (let i = 0; i < (BEACH ? 0 : 13000); i++) {
    const k = pickV(), x = T.wp[k], y = T.wp[k + 1], z = T.wp[k + 2];
    if (hypot(x, z) > 170 || y > -8 || T.wn[k + 1] < (rnd() < 0.3 ? -0.15 : 0.5) || rnd() > zw(x, z) || nearFly(x, y, z, 3)) continue;
    const n0 = [T.wn[k], T.wn[k + 1], T.wn[k + 2]], [t1, t2] = tangent(n0), coral = T.wn[k + 1] > 0.85 || rnd() < 0.35, cnt = coral ? 2 + rnd() * 5 | 0 : 3 + rnd() * 9 | 0, sd = rnd();
    for (let j = 0; j < cnt; j++) {
      const a = rr(-1, 1) * (0.5 + cnt * 0.13), b = rr(-1, 1) * (0.5 + cnt * 0.13);
      const s = snap(x + t1[0] * a + t2[0] * b, y + t1[1] * a + t2[1] * b, z + t1[2] * a + t2[2] * b, n0);
      if (!s) continue;
      let ux = s[3], uy = s[4] + (coral ? 0.9 : 1.1), uz = s[5]; const l = hypot(ux, uy, uz); ux /= l; uy /= l; uz /= l;
      const q = qMul(qFromY(ux, uy, uz), qAxis(0, 1, 0, rnd() * TAU)), sc = coral ? rr(0.5, 1.5) : rr(0.35, 0.9) * (rnd() < 0.1 ? 1.6 : 1);
      solid(coral ? 7 + (rnd() * 3 | 0) : 4 + (rnd() * 3 | 0), s[0] - ux * 0.12 * sc, s[1] - uy * 0.12 * sc, s[2] - uz * 0.12 * sc, sc, q, coral ? 5 : 4, fract(sd + rr(-0.03, 0.03)), 1, 0);
    }
    if (!coral && rnd() < 0.3) spots.push([x + n0[0], y + n0[1] + 0.5, z + n0[2]]);
  }

  // dense sponge / coral gardens: x, z, radius, count
  rseed(7);
  if (!BEACH) for (const g of [[-68, -6, 9, 260], [-66, 6, 7, 160], [16, 72, 7, 200], [-6, 74, 6, 120], [-13, -2, 6, 80], [8, -88, 8, 160], [44, 12, 7, 120], [-62, 22, 6, 140], [-47, 40, 6, 140], [-30, 47, 6, 120], [-12, 48, 5, 100], [14, 28, 6, 140], [28, 45, 6, 120], [-36, -76, 6, 130], [-49, -58, 6, 130], [-58, -38, 6, 120]]) {
    let made = 0;
    for (let i = 0; i < 400000 && made < g[3]; i++) {
      const k = pickV(), x = T.wp[k], y = T.wp[k + 1], z = T.wp[k + 2];
      if (hypot(x - g[0], z - g[1]) > g[2] || y > -14 || T.wn[k + 1] < -0.1 || nearFly(x, y, z, 2.2)) continue;
      made++;
      const coral = T.wn[k + 1] > 0.85 || rnd() < 0.3, nx = T.wn[k], ny = T.wn[k + 1] + (coral ? 0.9 : 1.1), nz = T.wn[k + 2], l = hypot(nx, ny, nz);
      const sc = coral ? rr(0.5, 1.4) : rr(0.35, 0.9) * (rnd() < 0.15 ? 1.7 : 1);
      solid(coral ? 7 + (rnd() * 3 | 0) : 4 + (rnd() * 3 | 0), x - nx / l * 0.1 * sc, y - ny / l * 0.1 * sc, z - nz / l * 0.1 * sc, sc, qMul(qFromY(nx / l, ny / l, nz / l), qAxis(0, 1, 0, rnd() * TAU)), coral ? 5 : 4, rnd(), 1, 0);
    }
  }
  // --- rocks: floating boulder clusters + scattered ground rocks
  const BOULD = [[-11, -11, -105, 14, 5], [-56, -19, -18, 18, 6], [10, -13, -88, 22, 7], [24, -15, -24, 22, 7], [-18, -12, 4, 14, 6], [30, -14, 30, 16, 6], [36, -12, -70, 22, 8], [-30, -13, -84, 16, 7], [-58, -14, 0, 14, 6], [19, -13, 98, 18, 6], [62, -9, 34, 14, 6]];
  rseed(8);
  for (let i = 0; i < 9; i++) { const a = rnd() * TAU, r = rr(60, 150); BOULD.push([cos(a) * r, rr(-20, -9), sin(a) * r, 10 + rnd() * 12 | 0, rr(5, 9)]); }
  if (!BEACH) for (const b of BOULD) for (let i = 0; i < b[3]; i++) {
    const sc = rnd() < 0.12 ? rr(1.8, 3.2) : rr(0.35, 1.5);
    const x = b[0] + rr(-1, 1) * b[4], y = b[1] + rr(-1, 1) * b[4] * 0.6, z = b[2] + rr(-1, 1) * b[4];
    if (Dw(x, y, z) > -sc) continue;
    const bob = rr(0.12, 0.4), sd = rnd();
    solid(rnd() * 4 | 0, x, min(y, -2 - sc), z, sc, qRand(), 1, sd, 1, bob);
    if (sc > 1.1) for (let j = 0; j < 7; j++) solid(rnd() * 4 | 0, x + rr(-1.6, 1.6) * sc, min(y, -2 - sc) + rr(-1.4, 1) * sc, z + rr(-1.6, 1.6) * sc, rr(0.1, 0.35), qRand(), 1, sd, 1, bob);
  }
  rseed(9);
  for (let i = 0; i < 2600; i++) {
    const k = pickV(); if (T.wn[k + 1] < 0.7 || (BEACH && (T.wp[k + 1] < -44 || rnd() < 0.7 || BUNK.some((b) => hypot(T.wp[k] - b[0], T.wp[k + 2] - b[1]) < 9))) || hypot(T.wp[k], T.wp[k + 2]) > 170 || nearFly(T.wp[k], T.wp[k + 1], T.wp[k + 2], 6)) continue;
    const sc = rr(0.25, 1.3) * (rnd() < 0.1 ? 2 : 1);
    solid(rnd() * 4 | 0, T.wp[k], T.wp[k + 1] + sc * 0.2, T.wp[k + 2], sc, qRand(), 1, rnd(), 1, 0);
  }

  rseed(10);
  for (let i = 0; i < 60000; i++) {
    const k = pickV(), x = T.wp[k], y = T.wp[k + 1], z = T.wp[k + 2], ny = T.wn[k + 1];
    if (hypot(x, z) > 172 || y > -3 || (BEACH && (y < -44 || ny > 0.55 || BUNK.some((b) => hypot(x - b[0], z - b[1]) < 9))) || (ny > 0.8 && rnd() < 0.6) || nearFly(x, y, z, 3.5)) continue;
    const sc = (0.35 + 2.1 * pow(rnd(), 2.6)) * (ny > 0.8 ? 0.5 : 1), q = qRand();
    chunks[(sc > 1.15 ? 3 : 0) + (rnd() * 3 | 0)][cellOf(x, z)].push(x - T.wn[k] * sc * 0.3, y - ny * sc * 0.3, z - T.wn[k + 2] * sc * 0.3, sc, q[0], q[1], q[2], q[3], 1, rnd(), sc > 1.15 ? 0 : 96, 0);
  }
  rseed(11);
  for (let i = 0; i < 170000; i++) { // pebbles and rubble on the sea floor
    const k = pickV(), x = T.wp[k] + rr(-0.4, 0.4), z = T.wp[k + 2] + rr(-0.4, 0.4), y = T.wp[k + 1];
    if (T.wn[k + 1] < 0.8 || hypot(x, z) > 170 || nearFly(x, y, z, 1.3)) continue;
    const sc = 0.05 + 0.3 * pow(rnd(), 2), q = qRand();
    nth++ % THIN || chunks[6][cellOf(x, z)].push(x, y - sc * 0.25, z, sc, q[0], q[1], q[2], q[3], 1, rnd(), 44, 0);
  }
  // --- set pieces
  const gy = (x, z) => { const f = floorsAt(x, z); return f.length ? f[f.length - 2] : -45; };
  if (!BEACH) solid(10, -5, gy(-5, -4) - 0.6, -4, 1, qMul(qAxis(0, 1, 0, 1.2), qMul(qAxis(0, 0, 1, 0.16), qAxis(1, 0, 0, -0.3))), 2, 0.3, 1, 0);          // whale fluke
  if (!BEACH) solid(11, 59.5, -23, 6, 1, qMul(qAxis(0, 1, 0, -PI / 2), qMul(qAxis(0, 0, 1, -0.1), qAxis(1, 0, 0, 0.32))), 3, 0.5, 1, 0); // ship hull
  // barrel sponges in front of viewpoint 4, small sponges around the fluke base
  rseed(12);
  if (!BEACH) for (const b of [[7, 3.2, 1.3, 4], [8.4, 4.6, 1.0, 6], [9.6, 2.6, 1.5, 4], [11, 5, 1.1, 5], [8, -3.6, 1.2, 4], [12.5, 2, 1.2, 6], [9, 3.9, 0.8, 4]]) { const p = rel(3, b[0], b[1]), c = POSES[3]; let ux = (c[0] - p[0]) * 0.07, uz = (c[2] - p[1]) * 0.07; const l = hypot(ux, 1, uz); solid(b[3], p[0], gy(p[0], p[1]) - 0.1, p[1], b[2], qFromY(ux / l, 1 / l, uz / l), 4, rnd(), 1, 0); }
  if (!BEACH) for (let i = 0; i < 9; i++) { const a = rnd() * TAU; const x = -5 + cos(a) * rr(1.2, 2.6), z = -4 + sin(a) * rr(1.5, 4); solid(6, x, gy(x, z) + 0.05, z, rr(0.4, 0.9), qAxis(0, 1, 0, rnd() * 6), 4, rnd(), 1, 0); }

  // --- saguaros on the open canyon floor
  rseed(15);
  // the beach instead: steel hedgehogs (mesh 26) and wooden stakes leaning toward the sea (27) between the tide lines
  if (BEACH) for (let i = 0; i < 230; i++) {
    const hh = i < 150, x = rr(-140, 140), z = hh ? rr(-46, 22) : rr(-50, -14);
    if (CRAFT.some((c) => hypot(x - c[0], z - c[1]) < 7) || nearPose(x, z, 5)) continue;
    const y = gy(x, z), sc = hh ? rr(1.4, 1.9) : rr(1.6, 2.6);
    if (hh) solid(26, x, y + sc * 0.42, z, sc, qMul(qAxis(0, 1, 0, rnd() * TAU), qMul(qAxis(1, 0, 0, 0.62), qAxis(0, 0, 1, 0.785))), 7, rnd(), 1, 0);
    else solid(27, x, y - 0.3, z, sc, qMul(qAxis(0, 1, 0, rr(-0.3, 0.3)), qAxis(1, 0, 0, -rr(0.35, 0.6))), 6, rnd(), 1, 0);
  }
  // the abyss: sunken server racks, some toppled, instead of saguaros
  if (ABYSS) for (let i = 0, made = 0; i < 200000 && made < 110; i++) {
    const k = pickV(), x = T.wp[k], y = T.wp[k + 1], z = T.wp[k + 2];
    if (T.wn[k + 1] < 0.85 || y > -24 || hypot(x, z) > 160 || nearFly(x, y, z, 4) || nearPose(x, z, 6)) continue;
    made++;
    solid(26 + (rnd() * 3 | 0), x, y - 0.2, z, rr(1, 1.5), qMul(qAxis(0, 1, 0, rnd() * TAU), qAxis(1, 0, 0, rnd() < 0.3 ? rr(1.2, 1.57) : rr(-0.1, 0.1))), 7, rnd(), 1, 0);
  }
  for (let i = 0, made = 0; i < (BEACH || ABYSS ? 0 : 200000) && made < 170; i++) {
    const k = pickV(), x = T.wp[k], y = T.wp[k + 1], z = T.wp[k + 2];
    if (T.wn[k + 1] < 0.9 || y > -24 || hypot(x, z) > 165 || nearFly(x, y, z, 4) || nearPose(x, z, 6) || kelpDens(x, z) > 0.3 || (DESERT && bioJS(x, z)[6] < 0.7)) continue;
    made++;
    solid(26 + (rnd() * 3 | 0), x, y - 0.3, z, rr(4.5, 10), qMul(qAxis(0, 1, 0, rnd() * TAU), qAxis(1, 0, 0, rr(-0.05, 0.05))), 4, rnd(), 1, 0);
  }
  // --- acacias on the savanna: a leaning trunk and a flat umbrella crown
  rseed(16);
  if (DESERT) for (let i = 0, made = 0; i < 4000 && made < 46; i++) {
    const x = rr(-156, -70), z = rr(-100, 100), sv = savW(x, z);
    if (rnd() > sv * sv || hypot(x, z) > 150 || nearPose(x, z, 7) || kelpDens(x, z) > 0.3) continue;
    const f = floorsAt(x, z); if (!f.length) continue;
    const y = f[f.length - 2]; if (y > -24 || grad(x, y, z)[1] < 0.85) continue;
    made++;
    const H = rr(4.2, 6.5), yaw = rnd() * TAU, q = qMul(qAxis(0, 1, 0, yaw), qAxis(0, 0, 1, -rr(0.08, 0.25)));
    solid(29, x, y + 0.1, z, H, q, 6, rnd(), 1, 0);
    const tp = qVec(q, [0.07 * H, H, 0]), cx = x + tp[0], cy = y + 0.1 + tp[1], cz = z + tp[2], R = rr(2.6, 3.8);
    for (let l = 0; l < 2; l++) for (let j = 0, n = 26 + (rnd() * 10 | 0); j < n; j++) {
      const a = rnd() * TAU, r = sqrt(rnd()) * R * 0.45;
      leaf(big, cx + cos(a) * r, cy - l * 0.45 + rr(-0.1, 0.1), cz + sin(a) * r, rr(1.4, 2.4) * (1 - l * 0.2), a + rr(-0.3, 0.3), rr(1.35, 1.62), rr(0.5, 0.8), 0, 0, rr(0.2, 0.9), rnd() * 0.7, rr(0.1, 0.3));
    }
  }
  // --- trees of the green biomes: broadleaf giants in the forest, pines on the mountain, mangroves on arching roots,
  // a few shade trees between the farmhouses
  const ground = (x, z) => { const f = floorsAt(x, z); if (!f.length) return null; const y = f[f.length - 2]; return grad(x, y, z)[1] < 0.75 ? null : y; };
  const inBld = (x, z, r) => HOUSES.some((h) => hypot(x - h[0], z - h[1]) < max(h[3], h[4]) + r) || SILOS.some((h) => hypot(x - h[0], z - h[1]) < h[2] + r) || TOWERS.some((t) => hypot(x - t[0], z - t[1]) < max(t[2], t[3]) * 1.42 + r);
  const crown = (cx, cy, cz, R, n, type, droop) => {
    for (let j = 0; j < n; j++) {
      const a = rnd() * TAU, r = sqrt(rnd()) * R * 0.55, h = rr(-0.5, 0.5) * R * 0.5;
      leaf(big, cx + cos(a) * r, cy + h, cz + sin(a) * r, rr(1.2, 2.2) * R / 3, a + rr(-0.6, 0.6), rr(droop, droop + 0.7), rr(0.45, 0.75), 0, type, rr(0.2, 0.9), rnd() * 0.7, rr(0.1, 0.4));
    }
  };
  rseed(17);
  if (DESERT) for (let i = 0, nf = 0, np = 0, nm = 0, nr = 0; i < 30000; i++) {
    const a = rnd() * TAU, rad = sqrt(rnd()) * 147, x = cos(a) * rad, z = sin(a) * rad, B = bioJS(x, z), u = rnd();
    if (nearPose(x, z, 6) || inBld(x, z, 3)) continue;
    if (u < B[2] * 0.6 && nf < 110) {
      const y = ground(x, z); if (y === null || y > -20) continue;
      nf++;
      const H = rr(9, 15), q = qMul(qAxis(0, 1, 0, rnd() * TAU), qAxis(0, 0, 1, -rr(0, 0.08)));
      solid(29, x, y + 0.1, z, H, q, 6, rnd(), 1, 0);
      const tp = qVec(q, [0.07 * H, H, 0]);
      for (let t = 0; t < 3; t++) crown(x + tp[0] + rr(-1.2, 1.2), y + tp[1] - t * 2.2, z + tp[2] + rr(-1.2, 1.2), rr(3.2, 4.6) - t * 0.4, 30 + (rnd() * 12 | 0), t ? 7 : 0, 1.15);
    } else if (u < B[1] * 0.5 && np < 70) {
      const y = ground(x, z); if (y === null || y > -24) continue;
      np++;
      const H = rr(6, 10);
      solid(29, x, y + 0.1, z, H * 0.9, qAxis(0, 1, 0, rnd() * TAU), 6, rnd(), 1, 0);
      for (let t = 0; t < 6; t++) {
        const ty = y + H * (0.3 + t * 0.12), R = (1 - t / 6) * 2.6 + 0.4;
        for (let j = 0, n = 12 - t; j < n; j++) leaf(big, x, ty, z, R * rr(0.9, 1.15), j * TAU / n + rr(-0.2, 0.2) + t, rr(1.75, 2.1), rr(0.35, 0.5), 0, 7, rnd(), rnd() * 0.3, rr(0.05, 0.2));
      }
    } else if (u < B[3] * 0.55 && nm < 60) {
      const y = ground(x, z); if (y === null) continue;
      nm++;
      const H = rr(3.2, 5);
      // prop roots arching out from the trunk into the mud
      for (let j = 0, n = 5 + (rnd() * 3 | 0); j < n; j++) { const a2 = j * TAU / n + rr(-0.3, 0.3); solid(29, x + cos(a2) * 1.4, y - 0.2, z + sin(a2) * 1.4, rr(1.8, 2.4), qMul(qAxis(0, 1, 0, -a2), qAxis(0, 0, 1, 0.75)), 6, rnd(), 1, 0); }
      solid(29, x, y + 1, z, H, qAxis(0, 1, 0, rnd() * TAU), 6, rnd(), 1, 0);
      crown(x, y + 1 + H, z, rr(3, 4), 40 + (rnd() * 12 | 0), 0, 1.3);
    } else if (u < B[0] * 0.04 && nr < 16) {
      const y = ground(x, z); if (y === null) continue;
      nr++;
      const H = rr(4, 6);
      solid(29, x, y + 0.1, z, H, qAxis(0, 1, 0, rnd() * TAU), 6, rnd(), 1, 0);
      crown(x, y + H, z, rr(2.8, 3.6), 44, 0, 1.2);
    }
  }
  // --- dust devils
  // (on the beach: smoke from the burning landing craft and a shelled casemate)
  const VENTS = BEACH ? [...CRAFT.map((c) => [c[0], -44, c[1]]), [72, -44, 83], [-40, -44, 10]] : [[14, -44, 18], [40, -44, 26], [-54, -44, 14], [0, -44, -40], [20, -44, -96], [-45, -44, -66], [14, -44, 84], [-20, -44, 40]];
  rseed(13);
  for (const v of VENTS) {
    const y0 = gy(v[0], v[2]), H = rr(16, 26), w = rr(0.06, 0.12);
    for (let i = 0; i < 900; i++) {
      const sz = rnd() < 0.3 ? rr(0.5, 1.4) : rr(0.12, 0.4);
      bubbles.push(v[0], y0, v[2], sz, rnd(), rr(1.6, 3.2), H * rr(0.5, 1), w * rr(0.6, 1.4));
    }
  }

  // --- pack leaves (36 bytes: 8 floats + 4 unorm8), sorted by culling cell
  const pack = (L, step = 1, wm = 1) => {
    let n = 0; const start = new Uint32Array(nCells + 1);
    for (let c = 0; c < nCells; c++) { start[c] = n; n += Math.ceil(L[c].length / 12 / step); }
    start[nCells] = n;
    const buf = new ArrayBuffer(n * 36), f = new Float32Array(buf), u8 = new Uint8Array(buf), lo = new Float32Array(nCells).fill(1e9), hi = new Float32Array(nCells).fill(-1e9);
    let k = 0;
    for (let c = 0; c < nCells; c++) { const a = L[c]; for (let i = 0; i < a.length; i += 12 * step, k++) {
      for (let j = 0; j < 8; j++) f[k * 9 + j] = a[i + j];
      f[k * 9 + 6] *= wm;
      u8[k * 36 + 32] = a[i + 8]; u8[k * 36 + 33] = a[i + 9] * 255; u8[k * 36 + 34] = a[i + 10] * 255; u8[k * 36 + 35] = a[i + 11] * 255;
      const y = a[i + 1], l = a[i + 3]; if (y - l < lo[c]) lo[c] = y - l; if (y + l > hi[c]) hi[c] = y + l;
    } }
    return { buf, n, start, lo, hi };
  };

  // --- half-res volume: r = openness, g = skylight
  const hx = NX / 2, hy = NY / 2, hz = NZ / 2, volD = new Uint8Array(hx * hy * hz * 2);
  let Lp = new Float32Array(hx * hz).fill(1), Ln = new Float32Array(hx * hz), tmp = new Float32Array(hx * hz);
  for (let y = hy - 1; y >= 0; y--) {
    for (let z = 0; z < hz; z++) for (let x = 0; x < hx; x++) { const i = x + hx * z; tmp[i] = (Lp[x > 0 ? i - 1 : i] + 2 * Lp[i] + Lp[x < hx - 1 ? i + 1 : i]) * 0.25; }
    for (let z = 0; z < hz; z++) for (let x = 0; x < hx; x++) {
      const i = x + hx * z, b = (tmp[z > 0 ? i - hx : i] + 2 * tmp[i] + tmp[z < hz - 1 ? i + hx : i]) * 0.25;
      const g0 = gi(x * 2, y * 2, z * 2);
      const d = (D[g0] + D[g0 + 1] + D[g0 + NX] + D[g0 + NX + 1] + D[g0 + NX * NY] + D[g0 + NX * NY + 1] + D[g0 + NX * NY + NX] + D[g0 + NX * NY + NX + 1]) * 0.125;
      const o = x + hx * (y + hy * z);
      const l = b * clamp(0.5 - d / 1.5, 0, 1) * (1 - min(kelpAbs[o], 0.5));
      Ln[i] = l;
      volD[o * 2] = clamp(0.5 - d / 12, 0, 1) * 255; volD[o * 2 + 1] = min(1, b) * 255;
    }
    const t = Lp; Lp = Ln; Ln = t;
  }

  // --- ground map: r magenta cover, b purple zone, a sand
  const gm = new Uint8Array(512 * 512 * 4);
  for (let j = 0; j < 512; j++) for (let i = 0; i < 512; i++) {
    const x = (i + 0.5) / 512 * 384 - 192, z = (j + 0.5) / 512 * 384 - 192, o = (i + 512 * j) * 4;
    gm[o] = magAt(x, z) * 255; gm[o + 2] = zoneP(x, z) * 255; gm[o + 3] = sstep(0.42, 0.6, fbm(x * 0.04, 3, z * 0.04, 3)) * 255;
  }

  // --- fish schools + mantas
  const fish = [];
  rseed(14);
  const SCH = [[-2, -36, -10, 15, 520, 0.3, 1, 0.945], [8, -30, -70, 22, 420, 0.32, -1], [48, -30, 14, 18, 360, 0.3, 1], [-58, -30, -8, 11, 420, 0.28, -1, 0.3], [8, -36, 84, 16, 320, 0.28, 1],
    [-90, -28, -70, 25, 300, 0.3, 1], [95, -30, 70, 25, 300, 0.3, -1], [0, -22, 20, 30, 380, 0.34, -1], [-30, -30, -100, 18, 300, 0.3, 1], [16, -36, 30, 12, 300, 0.3, 1], [-48, -34, -58, 12, 300, 0.3, -1], [-45, -35, 38, 14, 320, 0.3, 1]];
  for (const s of SCH) { const ss = s[7] === undefined ? rnd() : s[7]; for (let i = 0; i < s[4] * 0.35; i++) fish.push(s[0], s[1] + 4, s[2], s[3], rnd(), s[6] * 2.6 / s[3], s[5] * 1.5, ss); }
  const mantas = [];
  for (const m of [[1, -22, 3.5, 16, 3.012, 0.11, 2.2, 0.1], [49, -24, 24.5, 9, 0.029, -0.12, 2.0, 0.4], [0, -10, -80, 34, 0.3, 0.07, 2.6, 0.7], [-50, -12, 20, 26, 5, -0.09, 2.3, 0.55], [10, -12, 86, 26, 2.2, 0.08, 2.4, 0.85], [20, -7, -20, 46, 4.2, -0.055, 2.8, 0.25], [-30, -6, -40, 40, 1.1, 0.05, 2.6, 0.9]]) mantas.push(...m);

  // --- drifting particles
  const snow = new Float32Array(7000 * 4);
  for (let i = 0; i < snow.length; i++) snow[i] = rnd();

  const sol = { data: [], ranges: [] }; let si = 0;
  for (let m = 0; m < 30; m++) { const a = solids[m] || []; sol.ranges.push([si, a.length / 12]); si += a.length / 12; for (let i = 0; i < a.length; i++) sol.data.push(a[i]); }
  const packC = (L) => {
    let n = 0; const start = new Uint32Array(nCells + 1);
    for (let c = 0; c < nCells; c++) { start[c] = n; n += L[c].length / 12; }
    start[nCells] = n;
    const data = new Float32Array(n * 12), lo = new Float32Array(nCells).fill(1e9), hi = new Float32Array(nCells).fill(-1e9);
    let k = 0;
    for (let c = 0; c < nCells; c++) { const a = L[c]; for (let i = 0; i < a.length; i += 12) { for (let j = 0; j < 12; j++) data[k++] = a[i + j]; lo[c] = min(lo[c], a[i + 1] - 3); hi[c] = max(hi[c], a[i + 1] + 3); } }
    return { data, n, start, lo, hi };
  };
  return { gy, floorsAt, glints: new Float32Array(glints), chunks: chunks.map(packC), props: props.map(packC), big: pack(big), bigF: pack(big, 2, 1.5), small: pack(small), solids: { data: new Float32Array(sol.data), ranges: sol.ranges }, bubbles: new Float32Array(bubbles), volD, gm, fish: new Float32Array(fish), mantas: new Float32Array(mantas), snow };
}
const fract = (x) => x - floor(x);

// ---------------------------------------------------------------- procedural meshes
function meshChunk(sd, sub = 2, det = sub > 2) {
  if (LV > 1 && sub > 1) sub--; // Low: a quarter of the triangles
  rseed(100 + sd);
  const pl = []; for (let i = 0; i < 4; i++) { const q = qRand(); pl.push([q[0], q[1], q[2], rr(0.8, 0.98)]); const l = hypot(q[0], q[1], q[2]) || 1; pl[i][0] /= l; pl[i][1] /= l; pl[i][2] /= l; }
  return icosphere(sub, (x, y, z) => {
    let r = 1 + (fbm(x * 1.6 + sd, y * 1.6, z * 1.6, 2) - 0.5) * 0.9 + (det ? (fbm(x * 4 + sd, y * 4, z * 4, 2) - 0.5) * 0.25 : 0);
    let px = x * r, py = y * r * 0.8, pz = z * r;
    for (const p of pl) { const d = px * p[0] + py * p[1] + pz * p[2] - p[3]; if (d > 0) { px -= p[0] * d; py -= p[1] * d; pz -= p[2] * d; } }
    return [px, py, pz];
  });
}
function meshLathe(prof, seg, lump, ribs = 0) {
  const m = new Mesh(), rings = [];
  for (const [r, h, ao] of prof) { const ring = []; for (let s = 0; s < seg; s++) { const a = s / seg * TAU, rl = r * (1 + lump * (fbm(cos(a) * 1.5 + h * 2, h * 3, sin(a) * 1.5, 2) - 0.5) + 0.07 * cos(ribs * a + h * 1.5)); ring.push(m.v(cos(a) * rl, h, sin(a) * rl, ao)); } rings.push(ring); }
  for (let k = 0; k < rings.length - 1; k++) for (let s = 0; s < seg; s++) { const s2 = (s + 1) % seg; m.quad(rings[k][s], rings[k + 1][s], rings[k + 1][s2], rings[k][s2]); }
  return m;
}
function meshCoral(fan, lo = LV > 1) {
  rseed(200 + fan);
  const m = new Mesh();
  const nrm = (v) => { const l = hypot(...v) || 1; return v.map((c) => c / l); };
  const br = (p, d, r, len, depth) => {
    const pts = [p]; let q = p;
    for (let i = 0; i < 3; i++) { d = nrm([d[0] + rr(-0.3, 0.3), d[1] + rr(-0.1, 0.3), d[2] + (fan ? rr(-0.05, 0.05) : rr(-0.3, 0.3))]); q = [q[0] + d[0] * len / 3, q[1] + d[1] * len / 3, q[2] + d[2] * len / 3]; pts.push(q); }
    if (!depth) pts.push([q[0] + d[0] * r * 1.6, q[1] + d[1] * r * 1.6, q[2] + d[2] * r * 1.6]);
    if (lo) m.tube(depth ? [pts[0], pts[3]] : [pts[0], pts[3], pts[4]], (k) => (k > 1 ? r * 0.36 : r * (1 - 0.22 * k)) * 1.25, 3, true, (k) => clamp(1 - (depth + 1 - k) / 5, 0, 1));
    else m.tube(pts, (k) => k > 3 ? r * 0.36 : r * (1 - 0.22 * k / 3), fan ? 5 : 6, true, (k) => clamp(1 - (depth + 1 - k / 3) / 5, 0, 1));
    if (depth > 0) { const n = 2 + (rnd() < 0.5); for (let i = 0; i < n; i++) br(q, nrm([d[0] + rr(-0.8, 0.8), d[1] + rr(-0.1, 0.5), d[2] + (fan ? rr(-0.08, 0.08) : rr(-0.8, 0.8))]), r * 0.78, len * 0.8, depth - 1); }
  };
  const n0 = fan ? 1 : 2 + (rnd() * 2 | 0);
  for (let i = 0; i < n0; i++) br([rr(-0.08, 0.08), 0, rr(-0.08, 0.08)], nrm([rr(-0.5, 0.5), 1, fan ? 0 : rr(-0.5, 0.5)]), fan ? 0.06 : 0.08, fan ? 0.5 : 0.45, 3);
  return m;
}
function meshTubes() {
  rseed(210);
  const m = new Mesh();
  for (let i = 0; i < 9; i++) {
    const a = rnd() * TAU, r0 = rr(0, 0.28), h = rr(0.45, 1.1), rad = rr(0.07, 0.12), lean = rr(0.05, 0.3), pts = [];
    for (let k = 0; k <= 4; k++) pts.push([cos(a) * (r0 + lean * k / 4 * h), h * k / 4, sin(a) * (r0 + lean * k / 4 * h)]);
    m.tube(pts, (k) => rad * (1.05 - 0.15 * k / 4), 12, false, (k) => 0.35 + 0.65 * k / 4);
    // rim + dark throat
    const e = pts[4], n = m.p.length / 3, c = m.v(e[0], e[1] + rad * 0.7, e[2], 1);
    for (let s2 = 0; s2 < 12; s2++) m.tri(n - 12 + s2, n - 12 + (s2 + 1) % 12, c);
  }
  return m;
}
// stone whale fluke: SDF of tapered capsules -> surface nets
function meshFluke() {
  const C = [];
  const chain = (pts, zs) => { for (let i = 0; i < pts.length - 1; i++) C.push([...pts[i], ...pts[i + 1], zs]); };
  chain([[0, -1.6, 3.7, 1.2], [0, 1.8, 2.35, 0.98], [0, 4.6, 1.0, 0.76], [0, 6.9, 0.1, 0.6]], 0.8);
  chain([[0, 6.6, 0.1, 0.72], [1.9, 7.9, 0, 0.98], [3.9, 8.8, -0.1, 0.9], [5.7, 9.8, -0.25, 0.64], [7.0, 11.2, -0.4, 0.38], [7.7, 12.8, -0.55, 0.2], [7.9, 14.1, -0.65, 0.1]], 0.18);
  chain([[0, 6.6, 0.1, 0.72], [-1.7, 8.3, 0.05, 0.96], [-3.3, 9.7, -0.05, 0.88], [-4.7, 11.2, -0.2, 0.64], [-5.6, 12.9, -0.4, 0.38], [-6.0, 14.6, -0.5, 0.2], [-5.9, 15.9, -0.6, 0.1]], 0.18);
  const sdf = (x, y, z) => {
    let d = 1e9;
    for (const c of C) {
      const zs = c[8], pz = z / zs, az = c[2] / zs, bz = c[6] / zs;
      const bax = c[4] - c[0], bay = c[5] - c[1], baz = bz - az, pax = x - c[0], pay = y - c[1], paz = pz - az;
      const h = clamp((pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz), 0, 1);
      const e = (hypot(pax - bax * h, pay - bay * h, paz - baz * h) - mix(c[3], c[7], h)) * zs;
      const k = 0.45, hh = max(k - abs(d - e), 0) / k;
      d = min(d, e) - hh * hh * k * 0.25;
    }
    return d;
  };
  const vs = 0.09, ox = -7.6, oy = -2.6, oz = -2.2, nx = 186, ny = 216, nz = 76, D = new Float32Array(nx * ny * nz);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) D[x + nx * (y + ny * z)] = -sdf(ox + x * vs, oy + y * vs, oz + z * vs);
  const sn = surfaceNets(D, nx, ny, nz), smp = sampler3(D, nx, ny, nz);
  const vb = new ArrayBuffer(sn.nv * 16), f = new Float32Array(vb), s = new Int8Array(vb);
  for (let k = 0; k < sn.nv; k++) {
    const x = sn.pos[k * 3], y = sn.pos[k * 3 + 1], z = sn.pos[k * 3 + 2], e = 0.7;
    let ax = smp(x - e, y, z) - smp(x + e, y, z), ay = smp(x, y - e, z) - smp(x, y + e, z), az = smp(x, y, z - e) - smp(x, y, z + e);
    const l = hypot(ax, ay, az) || 1;
    f[k * 4] = ox + x * vs; f[k * 4 + 1] = oy + y * vs; f[k * 4 + 2] = oz + z * vs;
    s[k * 16 + 12] = round(ax / l * 127); s[k * 16 + 13] = round(ay / l * 127); s[k * 16 + 14] = round(az / l * 127); s[k * 16 + 15] = 127;
  }
  return { vb, ib: new Uint32Array(sn.idx), nv: sn.nv };
}
// sunken ship (bow at +x): keel with stem and stern posts, curved ribs, hull planking with a breach,
// raised stern castle with transom, deck remnants, two masts with yards, bowsprit
function meshShip() {
  rseed(220);
  const m = new Mesh(), Lh = 17, B = 5.6, Dp = 7.6;
  const hb = (x) => B * pow(max(1 - pow(abs(x / Lh), x < 0 ? 3.6 : 2.6), 0), 0.5);
  const dp = (x) => Dp * (1 - 0.36 * pow(abs(x / Lh), 2.5));
  const sheer = (x) => 0.5 + (x > 0 ? 3.0 : 3.8) * pow(abs(x / Lh), 2.2);
  const pt = (x, ph, off = 0) => { const b = hb(x) + off, d = dp(x) + off, s = sheer(x); return [x, s - (d + s) * pow(max(cos(ph), 0), 0.66), b * Math.sign(ph) * pow(abs(sin(ph)), 0.8)]; };
  const out = (p) => { const l = hypot(p[1] + 0.5, p[2] * 1.3) || 1; return [0, (p[1] + 0.5) / l, p[2] * 1.3 / l]; };
  const up = () => [0, 1, 0];
  const keel = [];
  for (let i = 0; i <= 44; i++) { const x = mix(-Lh - 1.0, Lh + 2.4, i / 44), e = max(abs(x) / Lh - 0.78, 0) * 4.2; keel.push([x, -dp(clamp(x, -Lh, Lh)) - 0.3 + e * e * e * 4.2, 0]); }
  m.sweep(keel, 0.55, 0.95, up);
  for (let x = -Lh + 0.7; x < Lh - 0.3; x += 0.8) {
    const a0 = rnd() < 0.1 ? rr(-0.9, -0.2) : -PI / 2, a1 = rnd() < 0.1 ? rr(0.2, 0.9) : PI / 2, pts = [];
    for (let i = 0; i <= 16; i++) pts.push(pt(x, mix(a0, a1, i / 16)));
    m.sweep(pts, 0.24, 0.3, out);
  }
  const holeX = rr(-6, 2), holeS = rnd() < 0.5 ? 1 : -1;
  const BR = [[holeX, holeS * 0.8, 3.2, 0.42], [7, -holeS * 0.95, 2.4, 0.34], [12, holeS * 0.5, 1.7, 0.28], [-11, -holeS * 0.55, 2.1, 0.3]];
  const holed = (x, ph) => { for (const h of BR) { const a = (x - h[0]) / h[2], b = (ph - h[1]) / h[3]; if (a * a + b * b < 1 + 0.45 * sin(x * 3.1 + ph * 9)) return true; } return false; };
  const NS = 14, xs = []; for (let x = -Lh + 0.35; x <= Lh - 0.3; x += 0.85) xs.push(x);
  for (let j = 0; j < NS; j++) {
    const p0 = mix(-1.5, 1.5, j / NS), p1 = mix(-1.5, 1.5, (j + 1) / NS), sg = p0 + p1 < 0 ? -1 : 1, lo = sg < 0 ? p1 : p0, hi = sg < 0 ? p0 : p1;
    let pv = null;
    for (const x of xs) {
      const cu = [m.v(...pt(x, lo, 0.27)), m.v(...pt(x, hi, 0.14)), m.v(...pt(x, lo, 0.1)), m.v(...pt(x, hi, 0.1))];
      if (pv && !holed(x - 0.42, (p0 + p1) / 2)) {
        if (sg > 0) { m.quad(pv[0], pv[1], cu[1], cu[0]); m.quad(pv[2], cu[2], cu[3], pv[3]); }
        else { m.quad(pv[0], cu[0], cu[1], pv[1]); m.quad(pv[2], pv[3], cu[3], cu[2]); }
      }
      pv = cu;
    }
  }
  for (const sgn of [-1, 1]) {
    let pts = []; for (let x = -Lh + 0.6; x <= Lh - 0.6; x += 1) pts.push(pt(x, sgn * PI / 2, 0.2)); m.sweep(pts, 0.3, 0.28, up);
    // stern castle bulwarks
    for (let j = 0; j < 3; j++) { pts = []; for (let x = -Lh + 0.4; x <= -Lh + 8.5 - j; x += 0.9) pts.push([x, sheer(x) + 0.55 + j * 0.86, sgn * (max(hb(x), 2.6) + 0.15)]); m.sweep(pts, 0.82, 0.09, () => [0, 0, sgn]); }
  }
  // transom
  for (let y = -3; y < sheer(-Lh) + 3; y += 0.86) { const w = max(1.2, 2.9 * sstep(-4.5, 1.5, y)); if (rnd() < 0.9) m.sweep([[-Lh + 0.35, y, -w], [-Lh + 0.35, y, w]], 0.82, 0.1, () => [1, 0, 0]); }
  for (let x = -Lh + 2; x < Lh - 2; x += rr(1.8, 3.2)) m.sweep([[x, sheer(x) - 0.25, -hb(x)], [x, sheer(x) - 0.2, 0], [x, sheer(x) - 0.25, hb(x)]], 0.26, 0.26, up);
  for (let z = -3.9; z <= 3.9; z += 0.62) { let x = -Lh + rr(1, 5); while (x < Lh - 4) { const x1 = min(x + rr(3, 9), Lh - 3.5); if (rnd() < 0.6) { const pts = []; for (let xx = x; xx <= x1; xx += 1) if (hb(xx) > abs(z) + 0.3) pts.push([xx, sheer(xx) - 0.05, z]); if (pts.length > 1) m.sweep(pts, 0.56, 0.07, up); } x = x1 + rr(0.5, 3); } }
  // foremast with yard, broken main mast, bowsprit
  m.sweep([[7, -Dp + 0.6, 0], [7.1, 1, 0], [7.4, 8, 0.3], [7.8, 15, 0.8]], (k) => 0.62 - k * 0.1, (k) => 0.62 - k * 0.1, () => [1, 0, 0]);
  m.sweep([[7.5, 9.5, -5.2], [7.5, 9.6, 0.3], [7.5, 9.2, 5.6]], 0.26, 0.26, up);
  m.sweep([[7.7, 13.2, -3.2], [7.7, 13.3, 3.6]], 0.2, 0.2, up);
  m.sweep([[-3, -Dp + 0.6, 0], [-3.2, 1, 0.2], [-3.9, 6, 1.0], [-5.2, 9.5, 2.6]], (k) => 0.74 - k * 0.1, (k) => 0.74 - k * 0.1, () => [1, 0, 0]);
  m.sweep([[Lh + 1.4, 2.6, 0], [Lh + 8, 5.2, 0.2]], 0.34, 0.34, up);
  return m;
}
// great bird: span along x (half span = 1), head +z; aux = span coordinate for the wing beat
function meshManta() {
  const m = new Mesh(), NU = 64, M = 14, rings = [];
  for (let j = 0; j <= NU; j++) {
    const u = j / NU * 2 - 1, au = abs(u);
    // long broad wings with a rounded fingered tip, a protruding head and a fanned tail at the centre
    const tip = sstep(0.78, 1, au);
    let zl = 0.16 - 0.06 * au - 0.16 * tip * tip + 0.2 * exp(-pow(u / 0.07, 2)) + 0.012 * sin(au * 40) * tip;
    let zt = -0.17 + 0.05 * au + 0.12 * tip - 0.34 * exp(-pow(u / 0.13, 2)) - 0.02 * abs(sin(au * 55)) * tip;
    if (zl < zt + 0.006) zl = zt + 0.006;
    const th = 0.018 * (1 - au) + 0.003 + 0.07 * exp(-pow(u / 0.07, 2)), ring = [];
    for (let k = 0; k < M; k++) { const a = k / M * TAU; ring.push(m.v(u, th * sin(a) * (0.62 + 0.38 * cos(a)), mix(zt, zl, 0.5 + 0.5 * cos(a)), u)); }
    rings.push(ring);
  }
  for (let j = 0; j < NU; j++) for (let k = 0; k < M; k++) { const k2 = (k + 1) % M; m.quad(rings[j][k], rings[j + 1][k], rings[j + 1][k2], rings[j][k2]); }
  return m;
}
// small bird: body along x (head +x), wings out along z; the shader beats the wings by |z|
function meshFish() {
  const m = new Mesh();
  const X = [0.32, 0.22, 0.05, -0.15, -0.3], H = [0.01, 0.05, 0.06, 0.04, 0.012], rings = [];
  for (let i = 0; i < 5; i++) { const r = []; for (let k = 0; k < 6; k++) { const a = k / 6 * TAU; r.push(m.v(X[i], sin(a) * H[i], cos(a) * H[i] * 0.9)); } rings.push(r); }
  for (let i = 0; i < 4; i++) for (let k = 0; k < 6; k++) { const k2 = (k + 1) % 6; m.quad(rings[i][k], rings[i + 1][k], rings[i + 1][k2], rings[i][k2]); }
  for (const sz of [-1, 1]) { // swept wings
    const a = m.v(0.12, 0.01, 0), b = m.v(-0.08, 0.01, 0), c = m.v(-0.16, 0.01, sz * 0.62), d = m.v(0.02, 0.01, sz * 0.5);
    m.quad(a, b, c, d);
  }
  const t0 = m.v(-0.26, 0.005, 0), t1 = m.v(-0.46, 0.005, -0.12), t2 = m.v(-0.46, 0.005, 0.12); m.tri(t0, t1, t2); // forked tail
  return m;
}
// saguaro: a ribbed column, unit height, with up to three upturned arms
function meshSaguaro(sd) {
  rseed(240 + sd);
  const m = new Mesh(), r0 = 0.05, rib = (pts, r) => m.tube(pts, (k) => r * (k === pts.length - 1 ? 0.55 : k === pts.length - 2 ? 0.92 : 1), 14, true, (k) => (k === pts.length - 1 ? 1 : 0.4 + 0.5 * k / pts.length));
  rib([[0, -0.05, 0], [0, 0.3, 0], [0, 0.6, 0], [0, 0.86, 0], [0, 0.97, 0], [0, 1, 0]], r0);
  const na = 1 + rnd() * 3 | 0;
  for (let i = 0; i < na; i++) {
    const a = rnd() * TAU + i * 2.1, h = rr(0.32, 0.58), out = rr(0.12, 0.18), top = h + rr(0.15, 0.3), c = cos(a), s = sin(a), r = r0 * 0.72;
    rib([[c * 0.02, h, s * 0.02], [c * out * 0.6, h + 0.01, s * out * 0.6], [c * out, h + 0.06, s * out], [c * out * 1.05, h + 0.14, s * out * 1.05], [c * out * 1.05, top - 0.02, s * out * 1.05], [c * out * 1.05, top, s * out * 1.05]], r);
  }
  // fine vertical ribs through the normals
  return m.build((x, y, z, nx, ny, nz) => { const l = hypot(nx, ny, nz) || 1, r = hypot(x, z) || 1, k = sin(atan2(z, x) * 14) * 0.45 * (1 - abs(ny / l)); return [nx / l - z / r * k, ny / l, nz / l + x / r * k]; });
}
// palm trunk: unit height, slightly curved, swollen at the base
function meshPalm() {
  const m = new Mesh(), pts = [];
  for (let k = 0; k <= 12; k++) { const t = k / 12; pts.push([0.07 * t * t, t, 0]); }
  m.tube(pts, (k) => 0.026 * (1 - 0.25 * k / 12) + 0.02 * exp(-k * 1.2), 9, true);
  return m.build();
}
// weapon parts: aux 1 = dark steel, 0.88 = black polymer / rubber, 0.5 = wood, 0.3 = sand-coloured polymer
const STL = 1, PLY = 0.88, TAN = 0.3, UPZ = () => [0, 0, 1], UPX = () => [1, 0, 0];
// chamfer faces from Mesh.bsweep get aux 0.025 lower: the shader reads them as worn edges
function part(m, a, f) { const n = m.aux.length; f(); for (let k = n; k < m.aux.length; k++) m.aux[k] = a - (m.ed && m.ed[k] ? 0.025 : 0); }
// rifle: a modern carbine, grip at the origin, barrel along +z (muzzle near z 0.66, y 0.075)
function meshGun(hi) {
  const m = new Mesh(), S = hi ? m.bsweep.bind(m) : m.sweep.bind(m), sd = (n) => (hi ? n * 2 : n); // hi: first-person version
  part(m, STL, () => {
    S([[0, 0.078, -0.15], [0, 0.078, 0.2]], 0.05, 0.046);                       // upper receiver
    S([[0, 0.036, -0.12], [0, 0.036, 0.1]], 0.044, 0.04);                       // lower receiver
    S([[0, 0.012, 0.035], [0, 0.012, 0.108]], 0.05, 0.03);                      // magazine well
    S([[0, 0.106, -0.15], [0, 0.106, 0.44]], 0.022, 0.01);                      // top rail
    for (let z = -0.14; z < 0.43; z += 0.016) S([[0, 0.114, z], [0, 0.114, z + 0.008]], 0.027, 0.007); // rail teeth
    S([[0, 0.096, -0.178], [0, 0.096, -0.15]], 0.038, 0.012);                   // charging handle
    m.tube([[0.03, 0.085, -0.085], [0.044, 0.085, -0.065]], 0.009, 10, true);         // forward assist
    m.tube([[0, 0.07, -0.15], [0, 0.07, -0.33]], 0.016, 12, true);                    // buffer tube
    m.tube([[0, 0.075, 0.4], [0, 0.075, 0.6]], 0.0105, sd(12), false);                   // barrel
    S([[0, 0.08, 0.465], [0, 0.08, 0.495]], 0.03, 0.036);                       // gas block
    m.tube([[0, 0.075, 0.595], [0, 0.075, 0.665]], 0.017, 10, true);                  // muzzle brake
    S([[0, 0.128, 0.415], [0, 0.128, 0.435]], 0.022, 0.024);                    // front sight base
    S([[0, 0.146, 0.422], [0, 0.146, 0.428]], 0.004, 0.016);                    // front sight post
    S([[0, 0.128, -0.135], [0, 0.128, -0.11]], 0.022, 0.026);                   // rear sight
    S([[0, 0.126, 0.0], [0, 0.126, 0.06]], 0.026, 0.018);                       // optic mount
    S([[0, 0.012, -0.03], [0, -0.034, -0.022], [0, -0.042, 0.03], [0, -0.034, 0.07], [0, 0.012, 0.078]], 0.006, 0.012, UPX); // trigger guard
    S([[0, 0.006, 0.012], [0, -0.026, 0.02]], 0.006, 0.006, UPZ);              // trigger
    S([[-0.024, 0.05, -0.065], [-0.03, 0.05, -0.045]], 0.004, 0.01);           // selector
    if (hi) {
      for (const z of [-0.1, 0.085]) m.tube([[-0.0235, 0.036, z], [0.0235, 0.036, z]], 0.0035, 8, true);   // takedown pins
      m.tube([[-0.0215, 0.066, -0.03], [0.0215, 0.066, -0.03]], 0.0028, 8, true);                     // hammer pin
      m.tube([[0, 0.075, 0.44], [0, 0.075, 0.455]], 0.03, 16, false);                                  // handguard nut
      S([[0, 0.052, -0.34], [0, 0.03, -0.34]], 0.03, 0.006, UPZ);                                      // sling plate
    }
  });
  part(m, PLY, () => {
    S([[0.026, 0.082, -0.02], [0.026, 0.082, 0.065]], 0.003, 0.024);            // ejection port
    for (const z of [0.61, 0.628, 0.646]) for (const x of [-0.016, 0.016]) S([[x, 0.075, z], [x, 0.075, z + 0.008]], 0.006, 0.02); // brake ports
    m.tube([[0, 0.152, -0.008], [0, 0.152, 0.068]], 0.021, sd(14), true);                 // red-dot body
    m.tube([[0, 0.152, 0.062], [0, 0.152, 0.075]], 0.025, 14, false);                 // red-dot hood
    S([[0, 0.04, -0.445], [0, 0.038, -0.46]], 0.046, 0.13);                     // butt pad
    for (let z = 0.245; z < 0.42; z += 0.05) for (const x of [-0.033, 0.033]) S([[x, 0.075, z], [x, 0.075, z + 0.028]], 0.004, 0.011); // handguard slots
    S([[0, -0.162, 0.13], [0, -0.172, 0.142]], 0.03, 0.08, UPZ);               // magazine base plate
    if (hi) {
      for (let k = 0; k < 7; k++) { const t = k / 7; S([[0, 0.0 - t * 0.1, 0.075 + t * 0.03], [0, -0.008 - t * 0.1, 0.077 + t * 0.03]], 0.003, 0.0095, UPZ); } // grip texture strips (front strap)
      m.tube([[0.0255, 0.08, 0.2], [0.0255, 0.08, 0.44]], 0.0016, 6, true);                         // handguard seam
    }
  });
  part(m, TAN, () => {
    m.tube([[0, 0.075, 0.2], [0, 0.075, 0.44]], 0.034, sd(8), true);                     // handguard
    S([[0, 0.02, -0.042], [0, -0.04, -0.062], [0, -0.108, -0.084]], 0.03, 0.05, UPZ); // pistol grip
    S([[0, 0.058, -0.26], [0, 0.04, -0.445]], 0.038, (k) => 0.075 + k * 0.05); // stock
    S([[0, 0.092, -0.3], [0, 0.092, -0.43]], 0.04, 0.022);                      // cheek riser
    S([[0, 0.006, 0.072], [0, -0.05, 0.084], [0, -0.11, 0.106], [0, -0.162, 0.136]], 0.027, 0.07, UPZ); // magazine
    if (hi) for (const x of [-0.0145, 0.0145]) S([[x, -0.06, 0.088], [x, -0.112, 0.11], [x, -0.15, 0.131]], 0.003, 0.03, UPZ); // magazine side ribs
  });
  return m;
}
// a desert traveller: hooded robe, head wrap, arms forward holding the rifle; feet at the origin, facing +z.
// aux 1 = robe, 0.5 = head wrap, 0.2 = face shadow / eye slit
// travellers (other players and Iara Voss), material 8. Aux bands: .95 dyed cloth (player colour), .83 skin, .7 linen,
// .53 leather, .35 scavenged metal, .18 canvas, .04 rubber and lenses. Feet at 0, +z forward; the hands sit where the
// held weapon is drawn (right .1 1.24 .36, left -.03 1.27 .55).
const TCL = 0.95, TSK = 0.83, TLN = 0.7, TLE = 0.53, TME = 0.35, TCV = 0.18, TDK = 0.04;
const thash = (i) => { const s = sin(i * 12.9898 + 7.3) * 43758.5453; return s - floor(s); };
// cloth hanging in rings [y, rx, rz, cz, open]: open is the half-angle of the gap at the front; the last ring is ragged
function drape(m, R, n = 22, seed = 0) {
  const o = m.p.length / 3, L = R.length - 1;
  R.forEach(([y, rx, rz, cz, op], k) => {
    for (let j = 0; j <= n; j++) {
      const a = op + (TAU - 2 * op) * j / n, rag = k === L ? (thash(j + seed) - 0.5) * 0.09 + (j % 3 === 1 ? -0.03 : 0) : 0;
      const fold = 1 + 0.045 * sin(a * 7 + k) * min(1, k / 2);
      m.v(sin(a) * rx * fold, y + rag, cz + cos(a) * rz * fold);
    }
  });
  for (let k = 0; k < L; k++) for (let j = 0; j < n; j++) { const p0 = o + k * (n + 1) + j; m.quad(p0, p0 + 1, p0 + n + 2, p0 + n + 1); }
}
function legsBoots(m, kneePad) {
  part(m, TCV, () => { for (const sx of [-1, 1]) m.tube([[sx * 0.1, 0.96, 0], [sx * 0.112, 0.74, 0.02], [sx * 0.114, 0.52, 0.035], [sx * 0.11, 0.3, 0.005], [sx * 0.108, 0.13, -0.005]], (k) => [0.092, 0.084, 0.07, 0.064, 0.058][k] * (1 + 0.06 * sin(k * 2.3 + sx)), 10, false); });
  part(m, TLE, () => { for (const sx of [-1, 1]) {
    m.blob([sx * 0.11, 0.08, 0.035], [0.066, 0, 0], [0, 0.085, 0], [0, 0, 0.13], 0.6);                   // boot
    m.tube([[sx * 0.108, 0.13, -0.005], [sx * 0.108, 0.2, 0]], 0.066, 10, false);                          // boot shaft
    if (kneePad) m.blob([sx * 0.114, 0.52, 0.09], [0.058, 0, 0], [0, 0.06, 0], [0, 0, 0.03], 0.6);      // knee pad
  } });
  part(m, TDK, () => { for (const sx of [-1, 1]) m.blob([sx * 0.11, 0.014, 0.04], [0.07, 0, 0], [0, 0.016, 0], [0, 0, 0.138], 0.5); }); // soles
}
// the player: a hooded dust cloak over linen and canvas, a shemagh wrap with goggles and a respirator, a pack with a
// bedroll, belt pouches, a bandolier and one scavenged shoulder plate
function meshNomad() {
  const m = new Mesh();
  legsBoots(m, true);
  part(m, TLN, () => {
    m.tube([[0, 0.92, 0], [0, 1.12, 0.005], [0, 1.32, 0.012], [0, 1.47, 0]], (k) => [0.165, 0.16, 0.185, 0.17][k], 12, false); // shirt
    m.blob([0, 1.67, 0.0], [0.108, 0, 0], [0, 0.125, 0], [0, 0, 0.118], 0.9);                                 // shemagh round the head
    m.tube([[-0.11, 1.56, 0.06], [0, 1.53, 0.12], [0.11, 1.56, 0.06]], 0.045, 8, false);                       // wrap folds under the chin
    m.tube([[0.06, 1.55, -0.1], [0.09, 1.4, -0.17], [0.1, 1.2, -0.2], [0.09, 1.05, -0.19]], (k) => [0.05, 0.045, 0.035, 0.02][k], 6, true); // tail of the wrap
    for (const [sh, el, hd] of [[[0.2, 1.4, 0], [0.22, 1.18, 0.16], [0.1, 1.24, 0.36]], [[-0.2, 1.4, 0], [-0.17, 1.2, 0.24], [-0.03, 1.27, 0.55]]])
      m.tube([sh, lp3(sh, el, 0.5), el, lp3(el, hd, 0.55)], (k) => [0.07, 0.066, 0.06, 0.052][k], 9, false);          // sleeves
    m.tube([[-0.2, 1.46, -0.24], [0.2, 1.46, -0.24]], 0.062, 10, true);                                          // bedroll
  });
  part(m, TCL, () => {
    drape(m, [[1.5, 0.15, 0.12, 0, 0], [1.43, 0.25, 0.17, 0, 0], [1.3, 0.285, 0.2, 0, 0.15], [1.1, 0.285, 0.215, 0, 0.45], [0.88, 0.3, 0.23, -0.01, 0.62], [0.66, 0.32, 0.24, -0.02, 0.72]], 24, 3); // cloak
    ring(m, [0, 1.52, -0.03], [1, 0, 0], [0, 0.25, 0.97], 0.13, 0.055, 16, 8);                                  // hood pushed back
    m.blob([0, 1.6, -0.12], [0.1, 0, 0], [0, 0.08, 0], [0, 0, 0.06], 0.8);
  });
  part(m, TLE, () => {
    ring(m, [0, 0.96, 0.005], [1, 0, 0], [0, 0, 1.08], 0.172, 0.022, 20, 6);                                   // belt
    for (const x of [-0.12, 0.12]) m.blob([x, 0.92, 0.16], [0.05, 0, 0], [0, 0.055, 0], [0, 0, 0.035], 0.5);  // pouches
    m.blob([0.19, 0.9, 0.0], [0.035, 0, 0], [0, 0.07, 0], [0, 0, 0.06], 0.5);
    m.tube([[0.2, 1.43, 0.08], [0.1, 1.33, 0.235], [-0.08, 1.12, 0.245], [-0.2, 0.98, 0.14]], 0.022, 6, false);  // bandolier over the cloak
    for (let k = 0; k < 5; k++) { const p = lp3([0.13, 1.37, 0.24], [-0.12, 1.07, 0.25], k / 4); m.blob([p[0], p[1], p[2] + 0.015], [0.014, 0, 0], [0, 0.022, 0], [0, 0, 0.012], 0.6, 8, 5); }
    for (const [sh, el, hd] of [[[0.2, 1.4, 0], [0.22, 1.18, 0.16], [0.1, 1.24, 0.36]], [[-0.2, 1.4, 0], [-0.17, 1.2, 0.24], [-0.03, 1.27, 0.55]]]) {
      m.tube([lp3(el, hd, 0.5), lp3(el, hd, 0.88)], 0.058, 9, false);                                           // bracer
      m.blob(hd, [0.045, 0, 0], [0, 0.04, 0], [0, 0, 0.05], 0.75);                                              // glove
    }
    for (const sx of [-1, 1]) m.tube([[sx * 0.1, 1.44, 0.1], [sx * 0.15, 1.3, -0.1], [sx * 0.14, 1.12, -0.17]], 0.018, 6, false); // pack straps
  });
  part(m, TCV, () => {
    m.blob([0, 1.2, -0.26], [0.16, 0, 0], [0, 0.2, 0], [0, 0, 0.1], 0.45);                                    // pack
    m.blob([0, 1.08, -0.35], [0.11, 0, 0], [0, 0.07, 0], [0, 0, 0.04], 0.5);                                   // pack pocket
  });
  part(m, TME, () => {
    m.blob([-0.24, 1.43, 0.0], [0.1, 0, 0], [0, 0.045, 0], [0, 0, 0.12], 0.45);                                // shoulder plate
    m.tube([[0.2, 0.98, -0.16], [0.2, 1.14, -0.16]], 0.045, 10, true);                                         // canteen
    for (const sx of [-1, 1]) m.tube([[sx * 0.045, 1.7, 0.09], [sx * 0.045, 1.7, 0.125]], 0.032, 10, false); // goggle frames
    for (const sx of [-1, 1]) m.tube([[sx * 0.05, 1.59, 0.12], [sx * 0.085, 1.57, 0.15]], 0.022, 8, true);  // respirator filters
  });
  part(m, TDK, () => {
    for (const sx of [-1, 1]) m.blob([sx * 0.045, 1.7, 0.125], [0.029, 0, 0], [0, 0.029, 0], [0, 0, 0.008], 1, 10, 4); // lenses
    m.tube([[-0.1, 1.7, 0.04], [0, 1.715, 0.105], [0.1, 1.7, 0.04]], 0.012, 5, false);                          // goggle strap
    m.blob([0, 1.6, 0.105], [0.055, 0, 0], [0, 0.045, 0], [0, 0, 0.045], 0.7);                                // respirator
  });
  return m;
}
// Iara Voss, commander of the Desligadores: a long worn leather greatcoat over plate armour, a red sash and armband
// (her colour comes from the seed), cropped dark hair, a headset, a gas mask hanging at her chest, arms loose at her sides
function meshIara() {
  const m = new Mesh();
  legsBoots(m, false);
  part(m, TLE, () => {
    drape(m, [[1.5, 0.16, 0.12, 0, 0], [1.42, 0.245, 0.16, 0, 0.12], [1.28, 0.23, 0.17, 0, 0.3], [1.05, 0.21, 0.16, 0, 0.42], [0.8, 0.26, 0.2, -0.01, 0.55], [0.5, 0.3, 0.23, -0.02, 0.62], [0.32, 0.32, 0.25, -0.03, 0.66]], 26, 11); // greatcoat
    ring(m, [0, 1.5, -0.005], [1, 0, 0], [0, 0.3, 0.95], 0.125, 0.04, 16, 8);                                  // turned-up collar
    for (const sx of [-1, 1]) {
      const sh = [sx * 0.21, 1.42, 0], el = [sx * 0.24, 1.15, -0.02], hd = [sx * 0.22, 0.92, 0.04];
      m.tube([sh, lp3(sh, el, 0.5), el, lp3(el, hd, 0.5), lp3(el, hd, 0.85)], (k) => [0.075, 0.07, 0.064, 0.058, 0.062][k], 10, false); // coat sleeves
      m.blob(hd, [0.038, 0, 0], [0, 0.05, 0], [0, 0, 0.04], 0.75);                                                // gloves
    }
    ring(m, [0, 1.0, 0.0], [1, 0, 0], [0, 0, 1.1], 0.165, 0.02, 20, 6);                                        // belt
    m.blob([-0.18, 0.93, 0.05], [0.04, 0, 0], [0, 0.08, 0], [0, 0, 0.055], 0.5);                               // holster
  });
  part(m, TCV, () => m.tube([[0, 0.92, 0], [0, 1.12, 0.005], [0, 1.32, 0.01], [0, 1.47, 0]], (k) => [0.15, 0.145, 0.165, 0.155][k], 12, false)); // fatigues
  part(m, TME, () => {
    m.blob([0, 1.27, 0.075], [0.16, 0, 0], [0, 0.17, 0], [0, 0, 0.07], 0.4);                                 // chest plate
    for (const sx of [-1, 1]) m.blob([sx * 0.25, 1.43, 0], [0.09, 0, 0], [0, 0.05, 0], [0, 0, 0.11], 0.45);  // pauldrons
    m.tube([[0.1, 1.72, 0.0], [0.115, 1.7, 0.05], [0.09, 1.66, 0.11]], 0.008, 5, false);                        // headset boom
    m.tube([[0.112, 1.7, -0.005], [0.122, 1.7, -0.005]], 0.035, 10, true);                                      // earpiece
    m.tube([[-0.03, 1.14, 0.155], [0.03, 1.14, 0.155]], 0.03, 8, true);                                         // mask filter
  });
  part(m, TCL, () => {
    m.tube([[0.2, 1.42, 0.1], [0.05, 1.25, 0.15], [-0.12, 1.06, 0.13], [-0.19, 0.95, 0.06]], (k) => [0.035, 0.045, 0.045, 0.035][k], 8, false); // sash
    for (const sx of [-1, 1]) if (sx < 0) m.tube([[sx * 0.245, 1.3, -0.015], [sx * 0.25, 1.22, -0.02]], 0.078, 10, false); // armband
  });
  part(m, TSK, () => {
    m.tube([[0, 1.5, 0], [0, 1.58, 0.01]], 0.055, 10, false);                                                  // neck
    m.blob([0, 1.665, 0.01], [0.092, 0, 0], [0, 0.118, 0], [0, 0, 0.105], 0.95);                               // head
    m.blob([0, 1.64, 0.1], [0.02, 0, 0], [0, 0.03, 0], [0, 0, 0.02], 0.9, 8, 5);                                // nose
  });
  part(m, TDK, () => {
    m.blob([0, 1.705, -0.01], [0.097, 0, 0], [0, 0.09, 0], [0, 0, 0.105], 0.9);                                // cropped hair
    m.blob([0, 1.17, 0.14], [0.06, 0, 0], [0, 0.05, 0], [0, 0, 0.035], 0.7);                                   // gas mask at the chest
    for (const sx of [-1, 1]) m.blob([sx * 0.038, 1.68, 0.098], [0.016, 0, 0], [0, 0.007, 0], [0, 0, 0.006], 1, 8, 4); // eyes
  });
  return m;
}
// pistol: steel slide on a sand-coloured frame; muzzle near z 0.16, y 0.06
function meshPistol(hi) {
  const m = new Mesh(), S = hi ? m.bsweep.bind(m) : m.sweep.bind(m), sd = (n) => (hi ? n * 2 : n); // hi: first-person version
  part(m, STL, () => {
    S([[0, 0.062, -0.075], [0, 0.062, 0.152]], 0.03, 0.034);                  // slide
    m.tube([[0, 0.062, 0.148], [0, 0.062, 0.158]], 0.0075, 10, false);               // barrel crown
    S([[0, 0.083, 0.132], [0, 0.083, 0.142]], 0.005, 0.009);                    // front sight
    for (const x of [-0.006, 0.006]) S([[x, 0.083, -0.066], [x, 0.083, -0.054]], 0.005, 0.01); // rear sight
    S([[0, 0.012, -0.01], [0, -0.024, -0.004], [0, -0.03, 0.034], [0, -0.02, 0.06], [0, 0.016, 0.066]], 0.006, 0.01, UPX); // trigger guard
    S([[0, 0.01, 0.016], [0, -0.016, 0.022]], 0.005, 0.006, UPZ);              // trigger
  });
  part(m, PLY, () => {
    for (let z = -0.068; z < -0.02; z += 0.009) for (const x of [-0.0155, 0.0155]) S([[x, 0.064, z], [x, 0.064, z + 0.004]], 0.002, 0.026); // slide serrations
    S([[0.008, 0.08, 0.0], [0.008, 0.08, 0.045]], 0.016, 0.003);               // ejection port
    m.tube([[0, 0.062, 0.157], [0, 0.062, 0.159]], 0.0042, 8, true);                 // bore
    S([[0, -0.098, -0.07], [0, -0.108, -0.074]], 0.031, 0.058, UPZ);           // magazine base
  });
  part(m, TAN, () => {
    S([[0, 0.032, -0.05], [0, 0.032, 0.14]], 0.028, 0.022);                    // frame and dust cover
    for (let z = 0.08; z < 0.135; z += 0.012) S([[0, 0.018, z], [0, 0.018, z + 0.006]], 0.03, 0.006); // accessory rail
    S([[0, 0.025, -0.032], [0, -0.04, -0.052], [0, -0.1, -0.068]], 0.029, 0.052, UPZ); // grip
    S([[0, 0.036, -0.055], [0, 0.03, -0.078]], 0.026, 0.012);                  // beavertail
    if (hi) for (let k = 0; k < 6; k++) { const y = 0.005 - k * 0.017, z = -0.04 - (0.025 - y) / 0.125 * 0.036; for (const x of [-0.0152, 0.0152]) S([[x, y, z], [x, y - 0.009, z - 0.0026]], 0.002, 0.04, UPZ); } // grip stippling panels
  });
  return m;
}
// guided-missile launcher: a sand-coloured tube with steel ends, an optic on the left and two grips
function meshLauncher(hi) {
  const m = new Mesh(), S = hi ? m.bsweep.bind(m) : m.sweep.bind(m), sd = (n) => (hi ? n * 2 : n); // hi: first-person version
  part(m, TAN, () => m.tube([[0, 0.1, -0.48], [0, 0.1, 0.5]], 0.062, sd(16), false));    // launch tube
  part(m, STL, () => {
    m.tube([[0, 0.1, -0.56], [0, 0.1, -0.48]], (k) => [0.08, 0.065][k], 16, false);  // rear flare
    m.tube([[0, 0.1, 0.5], [0, 0.1, 0.6]], (k) => [0.066, 0.075][k], 16, false);      // front ring
    for (const z of [-0.3, 0.0, 0.3]) m.tube([[0, 0.1, z], [0, 0.1, z + 0.016]], 0.065, 16, false); // bands
    S([[-0.06, 0.15, -0.05], [-0.06, 0.15, 0.09]], 0.035, 0.012);               // optic mount
    m.tube([[-0.085, 0.172, 0.12], [-0.085, 0.172, 0.135]], 0.021, 12, true);         // objective lens ring
    S([[0, 0.012, -0.21], [0, -0.03, -0.205], [0, -0.034, -0.16], [0, 0.012, -0.15]], 0.006, 0.012, UPX); // trigger guard
  });
  part(m, PLY, () => {
    m.tube([[0, 0.1, 0.585], [0, 0.1, 0.59]], 0.066, 16, true);                      // dark front bore
    m.tube([[0, 0.1, -0.555], [0, 0.1, -0.55]], 0.077, 16, true);                    // dark rear bore
    S([[-0.085, 0.172, -0.1], [-0.085, 0.172, 0.12]], 0.046, 0.054);            // optic body
    m.tube([[-0.085, 0.172, -0.135], [-0.085, 0.172, -0.1]], 0.023, 12, true);        // eyepiece
    m.tube([[0, 0.1, -0.46], [0, 0.1, -0.3]], 0.07, 16, false);                      // shoulder pad
    S([[0, 0.04, 0.06], [0, -0.07, 0.035]], 0.03, 0.045, UPZ);                 // front grip
    S([[0, 0.04, -0.21], [0, -0.09, -0.24]], 0.03, 0.05, UPZ);                 // rear grip
  });
  return m;
}
// first-person arms (only for my own view): tactical gloves (aux .18, knuckle and cuff pads .135) and olive sleeves
// (aux .04), built in each weapon's frame so they share its instance; +x is the screen's left. No rnd() here: it would
// shift the world seed.
const GLV = 0.18, PAD = 0.135, SLV = 0.04;
const lp3 = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
// one finger from the knuckle (P[0]) through two joints to the tip (P[3]): joints a little thicker, the tip rounded
function finger(m, P, r) {
  const L = (i, t) => lp3(P[i], P[i + 1], t);
  const pts = [P[0], L(0, 0.5), P[1], L(1, 0.5), P[2], L(2, 0.45), L(2, 0.78), L(2, 0.93), P[3]];
  const R = [1.08, 0.95, 1.03, 0.93, 0.97, 0.9, 0.84, 0.68, 0.34];
  m.tube(pts, (k) => r * R[k], 10, true);
}
// a gloved fist closed round a grip running from p0 (top) to p1 (bottom), half-width a, half-depth b; s 1 = right hand, -1 = left.
// ys: heights of the three lower fingers; trig: index tip on the trigger (null: it curls too); thumb: 3 points base to tip
function fist(m, p0, p1, a, b, s, ys, trig, thumb) {
  const at = (y) => { const t = (p0[1] - y) / (p0[1] - p1[1]); return [p0[0] + (p1[0] - p0[0]) * t, y, p0[2] + (p1[2] - p0[2]) * t]; };
  const rp = (y, r, ph) => { const c = at(y); return [c[0] + s * cos(ph * PI / 180) * (a + r), y, c[2] + sin(ph * PI / 180) * (b + r)]; };
  const yT = ys[0] + 0.024, yB = ys[ys.length - 1] - 0.014, ym = (yT + yB) / 2, cm = at(ym), hl = (yT - yB) / 2 + 0.008;
  part(m, GLV, () => {
    m.blob([cm[0] - s * (a + 0.013), ym, cm[2] - 0.004], [0.015, 0, 0], [0, hl, 0], [0, 0, b + 0.012], 0.6);            // back of the hand
    m.blob([cm[0] - s * 0.004, ym - 0.006, cm[2] - b - 0.009], [a + 0.014, 0, 0], [0, hl * 0.9, 0], [0, 0, 0.013], 0.65); // heel of the palm on the back strap
    const fl = [0.0102, 0.0098, 0.0088];
    for (let i = 0; i < ys.length; i++) finger(m, [rp(ys[i], fl[i], 172), rp(ys[i] - 0.002, fl[i], 118), rp(ys[i] - 0.003, fl[i], 58), rp(ys[i] - 0.003, fl[i] * 0.9, 16)], fl[i]);
    if (trig) { const k0 = rp(yT - 0.002, 0.0105, 168); finger(m, [k0, [k0[0] - s * 0.005, (k0[1] + trig[1]) / 2 + 0.002, lp3(k0, trig, 0.42)[2]], [trig[0] - s * 0.009, trig[1] + 0.002, trig[2] - 0.012], trig], 0.0096); } // index on the trigger
    else finger(m, [rp(yT - 0.002, 0.0104, 172), rp(yT - 0.004, 0.0104, 118), rp(yT - 0.005, 0.0104, 58), rp(yT - 0.005, 0.0094, 16)], 0.0104);
    m.blob(lp3(thumb[0], [cm[0], ym, cm[2]], 0.35), [0.014, 0, 0], [0, 0.022, 0], [0, 0, 0.02], 0.8);                      // thumb muscle
    finger(m, [lp3(thumb[0], [cm[0], ym, cm[2]], 0.2), ...thumb], 0.0118);                                                  // thumb
  });
  part(m, PAD, () => {
    m.blob(rp(ym + 0.004, 0.02, 176), [0.0065, 0, 0], [0, hl * 0.95, 0], [0, 0, 0.013], 0.45);                          // armoured knuckle pad
    for (let i = 0; i < ys.length; i++) m.blob(rp(ys[i] - 0.002, 0.0186, 118), [0.006, 0, 0], [0, 0.007, 0], [0, 0, 0.006], 0.7, 10, 6); // finger joint pads
  });
}
// forearm from the hand through the wrist and elbow to off screen: glove cuff with a strap, then a creased sleeve with a rolled band
function forearm(m, wr, el, sh, hand) {
  part(m, GLV, () => m.tube([lp3(hand, wr, 0.35), lp3(wr, el, -0.05), lp3(wr, el, 0.17)], (k) => [0.026, 0.031, 0.035][k], 14, true));
  part(m, PAD, () => m.tube([lp3(wr, el, 0.03), lp3(wr, el, 0.11)], 0.0365, 14, false));                                   // cuff strap
  part(m, SLV, () => {
    const pts = [], n = 12;
    for (let k = 0; k <= n; k++) { const t = k / n; pts.push(t < 0.5 ? lp3(lp3(wr, el, 0.15), el, t * 2) : lp3(el, sh, (t - 0.5) * 2)); }
    m.tube(pts, (k) => (0.036 + 0.022 * k / n) * (1 + 0.06 * sin(k * 2.7) + 0.035 * sin(k * 5.3 + 1)), 16, false);    // sleeve with creases
    m.tube([lp3(wr, el, 0.15), lp3(wr, el, 0.2), lp3(wr, el, 0.27)], (k) => [0.04, 0.046, 0.044][k], 16, false);     // rolled cuff band
  });
}
function meshArms(w) {
  const m = new Mesh();
  if (w === 0) { // rifle: right hand on the pistol grip, left hand under the handguard
    fist(m, [0, 0.02, -0.042], [0, -0.108, -0.084], 0.015, 0.025, 1, [-0.038, -0.06, -0.081], [-0.007, -0.014, 0.017], [[0.016, -0.018, -0.084], [0.023, 0.0, -0.064], [0.025, 0.014, -0.04]]);
    forearm(m, [-0.012, -0.068, -0.14], [-0.05, -0.23, -0.43], [-0.07, -0.32, -0.8], [-0.015, -0.045, -0.075]);
    // support hand round the handguard (axis y .075, radius .034): palm below, fingers up the right side, thumb on the left
    const pol = (th, R, z) => [-R * sin(th * PI / 180), 0.075 - R * cos(th * PI / 180), z];
    part(m, GLV, () => {
      m.blob([0.006, 0.025, 0.3], [0.028, 0, 0], [0, 0.014, 0], [0, 0, 0.048], 0.6);                                       // palm under the handguard
      const fr = [0.0104, 0.0102, 0.0096, 0.0086];
      for (let i = 0; i < 4; i++) { const z = 0.268 + i * 0.022 - (i === 3 ? 0.002 : 0); finger(m, [pol(28, 0.046, z), pol(78, 0.046, z + 0.003), pol(122, 0.045, z + 0.005), pol(152, 0.043, z + 0.006)], fr[i]); }
      m.blob([0.032, 0.04, 0.27], [0.013, 0, 0], [0, 0.02, 0], [0, 0, 0.024], 0.8);                                         // thumb muscle
      finger(m, [[0.03, 0.036, 0.266], [0.044, 0.058, 0.29], [0.045, 0.08, 0.316], [0.04, 0.094, 0.338]], 0.0118);         // thumb along the left side
      m.blob([0.03, 0.012, 0.235], [0.024, 0, 0], [0, 0.02, 0], [0, 0, 0.034], 0.7);                                        // heel of the hand
    });
    part(m, PAD, () => { for (let i = 0; i < 4; i++) m.blob(pol(78, 0.056, 0.271 + i * 0.022), [0.006, 0, 0], [0, 0.006, 0], [0, 0, 0.007], 0.7, 10, 6); });
    forearm(m, [0.048, -0.01, 0.18], [0.2, -0.17, -0.06], [0.4, -0.18, -0.55], [0.03, 0.012, 0.235]);
  } else if (w === 1) { // pistol: right hand on the grip, left hand cupping it from the left and over the right fingers
    fist(m, [0, 0.025, -0.032], [0, -0.1, -0.068], 0.0145, 0.026, 1, [-0.032, -0.055, -0.077], [-0.006, -0.01, 0.02], [[0.016, -0.016, -0.07], [0.023, 0.004, -0.042], [0.025, 0.016, -0.01]]);
    forearm(m, [-0.012, -0.066, -0.13], [-0.045, -0.22, -0.38], [-0.07, -0.32, -0.75], [-0.014, -0.045, -0.07]);
    const at = (y) => -0.032 - (0.025 - y) / 0.125 * 0.036, rq = (y, ph, r) => [cos(ph * PI / 180) * (0.0145 + r), y, at(y) + sin(ph * PI / 180) * (0.026 + r)];
    part(m, GLV, () => {
      m.blob([0.045, -0.062, -0.058], [0.015, 0, 0], [0, 0.04, 0], [0, 0, 0.036], 0.6);                                     // support palm on the left
      const fr = [0.0102, 0.0098, 0.009];
      for (let i = 0; i < 3; i++) { const y = -0.046 - i * 0.021; finger(m, [rq(y, -8, 0.032), rq(y, 42, 0.032), rq(y, 98, 0.031), rq(y, 150, 0.029)], fr[i]); } // fingers over the front
      m.blob([0.038, -0.03, -0.068], [0.012, 0, 0], [0, 0.02, 0], [0, 0, 0.02], 0.8);                                       // thumb muscle
      finger(m, [[0.036, -0.026, -0.064], [0.036, -0.008, -0.036], [0.033, 0.004, -0.008], [0.03, 0.01, 0.018]], 0.0118);    // support thumb along the frame
    });
    forearm(m, [0.062, -0.09, -0.105], [0.2, -0.22, -0.34], [0.34, -0.3, -0.75], [0.046, -0.07, -0.06]);
  } else { // launcher: right hand on the rear grip (index on the trigger), left hand on the front grip
    fist(m, [0, 0.04, -0.21], [0, -0.09, -0.24], 0.015, 0.025, 1, [-0.042, -0.064, -0.085], [-0.004, -0.016, -0.18], [[0.016, -0.026, -0.25], [0.023, -0.004, -0.235], [0.026, 0.024, -0.208]]);
    forearm(m, [-0.012, -0.11, -0.31], [-0.02, -0.3, -0.56], [-0.04, -0.4, -0.9], [-0.015, -0.07, -0.26]);
    fist(m, [0, 0.04, 0.06], [0, -0.07, 0.035], 0.015, 0.0225, -1, [-0.02, -0.042, -0.063], null, [[-0.016, -0.004, 0.028], [-0.023, 0.014, 0.044], [-0.026, 0.032, 0.062]]);
    forearm(m, [0.018, -0.08, -0.04], [0.22, -0.3, -0.28], [0.42, -0.36, -0.7], [0.014, -0.03, 0.03]);
  }
  return m;
}
// ---------------------------------------------------------------- enemies (campaign): one model per kind, material 14
// aux: 1 painted armour (worn chamfer edges .975), .5 dark machinery, .3 cloth and cables, .08 glowing (hostile red,
// violet for the corrupted ECO, green once reprogrammed). Built round a unit hull, +z forward, the eye light at (0, .12, .8).
// No rnd() here: it would shift the world seed; the shards use a fixed hash.
const HUL = 1, MEC = 0.5, CLO = 0.3, GLO = 0.08;
// a closed ring of radius R in the plane of u and v round c, tube radius r
function ring(m, c, u, v, R, r, n = 16, s = 8) {
  const pts = []; for (let k = 0; k <= n; k++) { const a = k / n * TAU; pts.push([c[0] + (u[0] * cos(a) + v[0] * sin(a)) * R, c[1] + (u[1] * cos(a) + v[1] * sin(a)) * R, c[2] + (u[2] * cos(a) + v[2] * sin(a)) * R]); }
  m.tube(pts, r, s, false);
}
// the eye socket: a dark cup and an armoured rim round the light
function socket(m, er, z = 0.78) {
  part(m, MEC, () => m.blob([0, 0.12, z - 0.1], [er + 0.06, 0, 0], [0, er + 0.06, 0], [0, 0, 0.12], 0.8));
  part(m, HUL, () => ring(m, [0, 0.12, z], [1, 0, 0], [0, 1, 0], er + 0.05, 0.045, 18, 8));
}
const UPY = () => [0, 1, 0];
// Enxame: a small quad-rotor scout
function meshSwarm() {
  const m = new Mesh();
  part(m, HUL, () => {
    m.blob([0, 0, 0], [0.58, 0, 0], [0, 0.36, 0], [0, 0, 0.74], 0.55);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.bsweep([[sx * 0.3, 0.02, sz * 0.3], [sx * 0.92, 0.1, sz * 0.82]], 0.13, 0.07, UPY, 0.02);
  });
  part(m, MEC, () => {
    m.blob([0, 0.3, -0.12], [0.34, 0, 0], [0, 0.14, 0], [0, 0, 0.4], 0.8);                       // sensor dome
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const c = [sx * 0.98, 0.1, sz * 0.88];
      m.tube([[c[0], -0.06, c[2]], [c[0], 0.08, c[2]], [c[0], 0.18, c[2]]], (k) => [0.09, 0.1, 0.06][k], 10, true);  // motor
      ring(m, [c[0], 0.17, c[2]], [1, 0, 0], [0, 0, 1], 0.4, 0.03, 18, 6);                       // rotor guard
      m.bsweep([[c[0] - 0.36, 0.2, c[2]], [c[0] + 0.36, 0.2, c[2]]], 0.07, 0.012, UPY, 0.004);   // blades
      m.bsweep([[c[0], 0.205, c[2] - 0.36], [c[0], 0.205, c[2] + 0.36]], 0.07, 0.012, () => [0, 1, 0], 0.004);
    }
    m.tube([[0, -0.32, 0.1], [0, -0.42, 0.2], [0, -0.44, 0.34]], (k) => [0.07, 0.06, 0.05][k], 8, true);   // under-gun
  });
  part(m, GLO, () => {
    for (const sx of [-1, 1]) m.bsweep([[sx * 0.565, 0, -0.35], [sx * 0.57, 0.02, 0.3]], 0.025, 0.05, () => [0, 1, 0], 0.008); // side light strips
    m.blob([0, -0.36, -0.05], [0.12, 0, 0], [0, 0.02, 0], [0, 0, 0.12], 1, 10, 4);               // belly light
  });
  socket(m, 0.36);
  return m;
}
// Sentinela: an armoured gunship with side engines, a dorsal fin and a gun hung under its chin
function meshSentinel() {
  const m = new Mesh();
  part(m, HUL, () => {
    m.blob([0, 0, 0], [0.74, 0, 0], [0, 0.52, 0], [0, 0, 0.9], 0.6);
    m.blob([0, 0.26, -0.06], [0.8, 0, 0], [0, 0.28, 0], [0, 0, 0.86], 0.42);                     // upper carapace
    m.blob([0, 0.36, 0.5], [0.46, 0, 0], [0, 0.12, 0], [0, 0, 0.3], 0.5);                        // brow over the eye
    for (const sx of [-1, 1]) {
      m.blob([sx * 0.7, -0.02, 0.06], [0.14, 0, 0], [0, 0.34, 0], [0, 0, 0.6], 0.4);              // side armour
      m.tube([[sx * 0.98, -0.05, -0.62], [sx * 0.98, -0.05, -0.45], [sx * 0.98, -0.05, -0.1], [sx * 0.98, -0.05, 0.22], [sx * 0.98, -0.05, 0.38]], (k) => [0.13, 0.2, 0.23, 0.2, 0.15][k], 14, true); // engine pod
    }
    m.bsweep([[0, 0.5, -0.62], [0, 0.6, -0.2], [0, 0.56, 0.18]], 0.06, (k) => [0.3, 0.24, 0.08][k], () => [1, 0, 0], 0.012); // dorsal fin
  });
  part(m, MEC, () => {
    for (const sx of [-1, 1]) {
      m.bsweep([[sx * 0.62, -0.02, 0], [sx * 0.86, -0.04, 0]], 0.3, 0.12, () => [0, 0, 1], 0.02); // pylon
      ring(m, [sx * 0.98, -0.05, 0.38], [1, 0, 0], [0, 1, 0], 0.15, 0.03, 16, 6);                  // intake lip
      m.tube([[sx * 0.24, 0.46, -0.34], [sx * 0.3, 0.72, -0.56], [sx * 0.34, 0.92, -0.74]], (k) => [0.022, 0.016, 0.01][k], 6, true); // antennae
    }
    m.bsweep([[0, -0.46, 0.08], [0, -0.66, 0.22]], 0.2, 0.22, () => [0, 0, 1], 0.03);            // gun mount
    for (let i = 0; i < 4; i++) m.bsweep([[-0.45, -0.42 + i * 0.03, -0.5 + i * 0.12], [0.45, -0.42 + i * 0.03, -0.5 + i * 0.12]], 0.05, 0.03, UPY, 0.008); // belly vents
  });
  part(m, GLO, () => {
    for (const sx of [-1, 1]) {
      m.blob([sx * 0.98, -0.05, -0.63], [0.13, 0, 0], [0, 0.13, 0], [0, 0, 0.025], 1, 12, 4);       // exhaust
      m.blob([sx * 0.34, 0.93, -0.75], [0.03, 0, 0], [0, 0.03, 0], [0, 0, 0.03], 1, 8, 4);          // antenna tips
    }
    ring(m, [0, 0, 0], [0.77, 0, 0], [0, 0, 0.93], 1, 0.018, 28, 5);                               // seam light round the hull
  });
  socket(m, 0.3, 0.9);
  return m;
}
// Colosso: a heavy armoured carrier on four thrusters, plated back, spines and mandibles
function meshColossus() {
  const m = new Mesh();
  part(m, HUL, () => {
    m.blob([0, 0, 0], [0.84, 0, 0], [0, 0.58, 0], [0, 0, 0.8], 0.5);
    for (let i = 0; i < 4; i++) m.blob([0, 0.42 + 0.05 * i, -0.62 + 0.36 * i], [0.76 - 0.08 * i, 0, 0], [0, 0.15, 0], [0, 0, 0.32], 0.35); // overlapping back plates
    for (const sx of [-1, 1]) {
      m.blob([sx * 0.86, 0.22, 0.08], [0.3, 0, 0], [0, 0.3, 0], [0, 0, 0.56], 0.42);              // shoulder armour
      for (const sz of [-1, 1]) m.tube([[sx * 0.62, -0.3, sz * 0.55], [sx * 0.64, -0.5, sz * 0.57], [sx * 0.66, -0.72, sz * 0.6], [sx * 0.66, -0.8, sz * 0.6]], (k) => [0.18, 0.22, 0.2, 0.16][k], 14, false); // thrusters
    }
    m.blob([0, 0.34, 0.68], [0.5, 0, 0], [0, 0.14, 0], [0, 0, 0.3], 0.45);                        // brow
  });
  part(m, MEC, () => {
    for (let i = 0; i < 5; i++) { const z = -0.7 + i * 0.26, hgt = 0.3 + 0.12 * sin(i * 1.3 + 0.4); m.tube([[0, 0.55 + 0.03 * i, z], [0, 0.75 + hgt * 0.5, z - 0.1], [0, 0.72 + hgt, z - 0.24]], (k) => [0.06, 0.035, 0.008][k], 7, true); } // spines
    for (const sx of [-1, 1]) {
      m.bsweep([[sx * 0.32, -0.28, 0.6], [sx * 0.3, -0.42, 0.88], [sx * 0.16, -0.46, 1.08]], 0.09, 0.08, UPY, 0.015); // mandibles
      for (let i = 0; i < 3; i++) m.bsweep([[sx * 0.86, 0.02 - i * 0.12, -0.5], [sx * 0.86, 0.02 - i * 0.12, -0.15]], 0.06, 0.05, () => [sx, 0, 0], 0.008); // side vents
      m.tube([[sx * 0.9, 0.45, -0.2], [sx * 1.05, 0.7, -0.45], [sx * 1.1, 0.95, -0.7]], (k) => [0.05, 0.03, 0.006][k], 7, true); // horns
    }
    m.bsweep([[0, -0.5, 0.1], [0, -0.74, 0.25]], 0.26, 0.28, () => [0, 0, 1], 0.03);              // gun mount
  });
  part(m, GLO, () => {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) m.blob([sx * 0.66, -0.8, sz * 0.6], [0.15, 0, 0], [0, 0.03, 0], [0, 0, 0.15], 1, 12, 4); // thruster glow
      m.bsweep([[sx * 0.83, -0.12, -0.5], [sx * 0.83, -0.12, -0.15]], 0.02, 0.28, () => [sx, 0, 0], 0.004); // vent glow behind slats
    }
    for (let i = 0; i < 4; i++) m.bsweep([[-0.5 + 0.06 * i, 0.5 + 0.05 * i, -0.47 + 0.36 * i], [0.5 - 0.06 * i, 0.5 + 0.05 * i, -0.47 + 0.36 * i]], 0.02, 0.02, UPY, 0.004); // plate seams
  });
  socket(m, 0.29, 0.84);
  return m;
}
// Eco Corrompido: a cracked crystalline core bristling with shards, wrapped in tilted rings
function meshCorrupt() {
  const m = new Mesh(), hs = (i) => { const s = sin(i * 12.9898 + 4.1) * 43758.5453; return s - floor(s); };
  part(m, HUL, () => m.blob([0, 0, 0], [0.66, 0, 0], [0, 0.64, 0], [0, 0, 0.68], 0.85));
  const N = 26;
  for (let i = 0; i < N; i++) {
    const y = 1 - 2 * (i + 0.5) / N, r = sqrt(1 - y * y), a = i * 2.39996, d = [r * cos(a), y, r * sin(a)];
    if (d[2] > 0.55 && abs(d[1]) < 0.6) continue; // keep the eye clear
    const L = 0.35 + 0.55 * hs(i), w = 0.07 + 0.07 * hs(i + 50), b = [d[0] * 0.55, d[1] * 0.55, d[2] * 0.55];
    part(m, i % 4 === 0 ? GLO : i % 3 === 0 ? MEC : HUL, () => m.tube([b, [b[0] + d[0] * L * 0.55, b[1] + d[1] * L * 0.55, b[2] + d[2] * L * 0.55], [b[0] + d[0] * L, b[1] + d[1] * L, b[2] + d[2] * L]], (k) => [w, w * 0.75, 0][k], 5, false));
  }
  part(m, MEC, () => { ring(m, [0, 0, 0], [1, 0.25, 0], [0, 0.2, 1], 1.05, 0.03, 32, 6); ring(m, [0, 0, 0], [1, -0.3, 0.2], [0, 0.9, -0.4], 1.12, 0.025, 32, 6); });
  part(m, GLO, () => ring(m, [0, 0, 0], [0.98, 0, 0], [0, 0, 0.98], 0.71, 0.02, 32, 5));          // a burning crack round the core
  socket(m, 0.46, 0.74);
  return m;
}
// Rastreador: a sleek hunter missile with chines, canards, intakes and a glowing exhaust (scaled ×3.2 in play)
function meshHunter() {
  const m = new Mesh();
  part(m, HUL, () => {
    m.tube([[0, 0, -0.33], [0, 0, -0.3], [0, 0, -0.1], [0, 0, 0.14], [0, 0, 0.25], [0, 0, 0.32], [0, 0, 0.365]], (k) => [0.04, 0.058, 0.064, 0.06, 0.048, 0.03, 0.004][k], 14, true);
    for (const sx of [-1, 1]) m.blob([sx * 0.058, -0.004, -0.02], [0.026, 0, 0], [0, 0.012, 0], [0, 0, 0.24], 0.5); // chines
    for (let a = 0; a < 4; a++) { const c = cos(a * PI / 2 + PI / 4), s = sin(a * PI / 2 + PI / 4); m.bsweep([[c * 0.1, s * 0.1, -0.31], [c * 0.1, s * 0.1, -0.16]], 0.085, 0.007, () => [-s, c, 0], 0.003); } // tail fins
    for (const sx of [-1, 1]) m.bsweep([[sx * 0.075, 0, 0.12], [sx * 0.075, 0, 0.18]], 0.04, 0.005, () => [0, 1, 0], 0.002); // canards
  });
  part(m, MEC, () => {
    for (const sx of [-1, 1]) m.blob([sx * 0.045, -0.04, 0.02], [0.02, 0, 0], [0, 0.018, 0], [0, 0, 0.07], 0.6); // intakes
    ring(m, [0, 0, 0.29], [1, 0, 0], [0, 1, 0], 0.037, 0.006, 16, 5);                               // sensor ring
    ring(m, [0, 0, -0.3], [1, 0, 0], [0, 1, 0], 0.058, 0.006, 16, 5);
  });
  part(m, GLO, () => {
    m.blob([0, 0, -0.335], [0.036, 0, 0], [0, 0.036, 0], [0, 0, 0.012], 1, 12, 4);                  // exhaust
    m.bsweep([[0, 0.062, -0.2], [0, 0.064, 0.08]], 0.008, 0.006, () => [0, 1, 0], 0.002);             // spine light
  });
  return m;
}
// Desligador: a raider in fatigues with plate armour, helmet, respirator and a glowing visor (feet at 0, +z forward)
function meshRaider() {
  const m = new Mesh();
  part(m, CLO, () => {
    for (const sx of [-1, 1]) m.tube([[sx * 0.1, 0.98, 0], [sx * 0.11, 0.74, 0.02], [sx * 0.115, 0.5, 0.05], [sx * 0.11, 0.28, 0.0], [sx * 0.11, 0.1, -0.01]], (k) => [0.09, 0.08, 0.07, 0.062, 0.055][k], 10, false); // legs
    m.tube([[0, 0.92, 0], [0, 1.08, 0], [0, 1.25, 0.01], [0, 1.42, 0], [0, 1.5, 0]], (k) => [0.17, 0.165, 0.185, 0.2, 0.15][k], 12, false); // torso
    m.tube([[0.23, 1.38, 0], [0.22, 1.18, 0.16], [0.1, 1.24, 0.36]], (k) => 0.07 - k * 0.006, 9, false);   // right arm
    m.tube([[-0.23, 1.38, 0], [-0.17, 1.2, 0.24], [-0.03, 1.27, 0.55]], (k) => 0.07 - k * 0.006, 9, false); // left arm
    m.tube([[0, 1.5, 0], [0, 1.58, 0.01]], 0.06, 10, false);                                            // neck
  });
  part(m, HUL, () => {
    m.blob([0, 1.24, 0.06], [0.2, 0, 0], [0, 0.17, 0], [0, 0, 0.1], 0.45);                             // chest plate
    m.blob([0, 1.24, -0.08], [0.19, 0, 0], [0, 0.17, 0], [0, 0, 0.08], 0.45);                          // back plate
    for (const sx of [-1, 1]) { m.blob([sx * 0.25, 1.42, 0], [0.09, 0, 0], [0, 0.06, 0], [0, 0, 0.11], 0.6); m.blob([sx * 0.115, 0.5, 0.11], [0.06, 0, 0], [0, 0.06, 0], [0, 0, 0.035], 0.6); } // shoulder and knee pads
    m.blob([0, 1.7, -0.01], [0.135, 0, 0], [0, 0.125, 0], [0, 0, 0.155], 0.7);                         // helmet
  });
  part(m, MEC, () => {
    for (const sx of [-1, 1]) m.blob([sx * 0.11, 0.06, 0.04], [0.065, 0, 0], [0, 0.06, 0], [0, 0, 0.12], 0.6); // boots
    m.bsweep([[0, 1.1, -0.2], [0, 1.42, -0.2]], 0.28, 0.12, () => [0, 0, 1], 0.02);                     // backpack
    m.tube([[-0.2, 0.96, 0], [0, 0.94, 0.18], [0.2, 0.96, 0]], 0.03, 6, false);                          // belt
    for (const sx of [-0.08, 0, 0.08]) m.bsweep([[sx, 1.04, 0.16], [sx, 1.14, 0.16]], 0.06, 0.04, () => [0, 0, 1], 0.008); // magazine pouches
    m.blob([0, 1.6, 0.115], [0.06, 0, 0], [0, 0.045, 0], [0, 0, 0.05], 0.7);                           // respirator
    for (const sx of [-1, 1]) m.tube([[sx * 0.05, 1.6, 0.13], [sx * 0.07, 1.57, 0.15]], 0.02, 8, true); // filters
    m.blob([0.1, 1.24, 0.36], [0.04, 0, 0], [0, 0.04, 0], [0, 0, 0.04]); m.blob([-0.03, 1.27, 0.55], [0.04, 0, 0], [0, 0.04, 0], [0, 0, 0.04]); // gloves
  });
  part(m, CLO, () => {
    ring(m, [0, 1.52, 0.0], [1, 0, 0], [0, 0.2, 0.98], 0.105, 0.045, 16, 8);                                // scarf round the neck
    m.tube([[-0.06, 1.5, -0.09], [-0.1, 1.36, -0.15], [-0.11, 1.2, -0.17]], (k) => [0.045, 0.04, 0.02][k], 6, true); // its loose end
    for (const sx of [-1, 1]) m.tube([[sx * 0.1, 0.9, 0.0], [sx * 0.105, 0.82, 0.02]], 0.1, 10, false);      // rolled trouser tops under the belt
  });
  part(m, MEC, () => {
    m.tube([[0.22, 1.44, 0.04], [0.08, 1.3, 0.175], [-0.1, 1.08, 0.16], [-0.19, 0.96, 0.06]], 0.02, 6, false); // bandolier
    for (let k = 0; k < 4; k++) { const p = lp3([0.14, 1.37, 0.175], [-0.08, 1.11, 0.175], k / 3); m.blob([p[0], p[1], p[2] + 0.015], [0.013, 0, 0], [0, 0.02, 0], [0, 0, 0.011], 0.6, 8, 5); }
    m.tube([[0.12, 1.66, 0.13], [0.135, 1.62, 0.17]], 0.012, 6, true);                                       // radio antenna stub on the helmet
  });
  part(m, GLO, () => m.blob([0, 1.67, 0.12], [0.1, 0, 0], [0, 0.026, 0], [0, 0, 0.05], 0.5));        // visor
  return m;
}
// ECO: the player's companion, a little round robot. Pearl shell split by a lit seam, a dark visor with two eyes,
// side pods with swept fins, an antenna and a hover jet underneath. Unit radius, +z forward, material 14 with seed .95 (cyan light).
function meshEcoBot() {
  // an old field unit, not a toy: one recessed camera eye, thruster pods, riveted seam, back vents, a few small status lights
  const m = new Mesh(), arc = (r, y, a0, a1, n) => { const p = []; for (let k = 0; k <= n; k++) { const a = a0 + (a1 - a0) * k / n; p.push([sin(a) * r, y, cos(a) * r]); } return p; };
  const RS = (y) => 0.9 * sqrt(max(0, 1 - (y / 0.88) ** 2));   // shell radius at height y
  const dot3 = (c, r, nu = 8, nv = 4) => m.blob(c, [r, 0, 0], [0, r, 0], [0, 0, r], 1, nu, nv);
  part(m, HUL, () => {
    m.blob([0, 0, 0], [0.9, 0, 0], [0, 0.88, 0], [0, 0, 0.9], 1, 22, 14);                          // shell
    for (const sx of [-1, 1]) m.bsweep([[sx * 1.02, 0.14, -0.08], [sx * 1.1, 0.4, -0.3], [sx * 1.12, 0.56, -0.5]], 0.06, (k) => [0.2, 0.14, 0.05][k], (p) => [0, 0, 1], 0.01); // fins
  });
  part(m, MEC, () => {
    m.bsweep(arc(0.8, 0.34, -0.9, 0.9, 12), 0.3, 0.2, (p) => [0, 0.94, -0.34], 0.03);                             // sensor bezel
    for (const y of [-0.06, 0.06]) ring(m, [0, y, 0], [1, 0, 0], [0, 0, 1], 0.9, 0.028, 32, 5);  // seam lips
    for (let k = 0; k < 14; k++) { const a = (k + 0.5) / 14 * TAU; for (const y of [-0.1, 0.1]) dot3([sin(a) * 0.915, y, cos(a) * 0.915], 0.022, 6, 3); } // rivets
    // camera eye: a deep housing, a dark glass lens, an aperture ring
    m.tube([[0, 0.34, 0.74], [0, 0.34, 0.92], [0, 0.34, 1.0]], (k) => [0.25, 0.24, 0.215][k], 20, false);
    ring(m, [0, 0.34, 1.0], [1, 0, 0], [0, 1, 0], 0.205, 0.022, 24, 6);
    m.blob([0, 0.34, 0.96], [0.19, 0, 0], [0, 0.19, 0], [0, 0, 0.06], 1, 16, 8);
    ring(m, [0, 0.34, 1.012], [1, 0, 0], [0, 1, 0], 0.11, 0.014, 20, 5);
    for (const sx of [-1, 1]) { ring(m, [sx * 0.4, 0.45, 0.8], [0.9, 0, -0.44 * sx], [0, 1, 0], 0.045, 0.012, 12, 4); }   // rangefinder bezels
    // thruster pods: a collar, a flared nozzle with an open throat
    for (const sx of [-1, 1]) {
      m.tube([[sx * 0.78, 0.1, -0.05], [sx * 0.92, 0.1, -0.05], [sx * 0.98, 0.1, -0.05]], (k) => [0.27, 0.25, 0.25][k], 16, true);
      m.tube([[sx * 0.98, 0.1, -0.05], [sx * 1.04, 0.1, -0.05], [sx * 1.1, 0.1, -0.05]], (k) => [0.2, 0.18, 0.2][k], 16, false);
      ring(m, [sx * 1.1, 0.1, -0.05], [0, 1, 0], [0, 0, 1], 0.19, 0.018, 16, 5);
    }
    for (let k = 0; k < 4; k++) { const y = 0.12 + k * 0.1; m.bsweep(arc(RS(y) + 0.012, y, PI - 0.55, PI + 0.55, 8), 0.04, 0.035, (p) => [0, 1, 0], 0.008); } // back vents
    m.tube([[0.1, 0.8, -0.2], [0.13, 0.9, -0.25]], 0.05, 8, true);                                    // antenna collar
    m.tube([[0.13, 0.9, -0.25], [0.17, 1.1, -0.34], [0.2, 1.3, -0.42]], (k) => [0.02, 0.015, 0.01][k], 6, true); // antenna
    m.tube([[0, -0.7, 0], [0, -0.84, 0], [0, -0.96, 0]], (k) => [0.3, 0.25, 0.22][k], 16, false);    // hover nozzle
    ring(m, [0, -0.96, 0], [1, 0, 0], [0, 0, 1], 0.22, 0.02, 20, 5);
    for (let k = 0; k < 4; k++) { const a = k * PI / 2 + 0.4; m.bsweep([[0, -0.9, 0], [sin(a) * 0.2, -0.9, cos(a) * 0.2]], 0.02, 0.1, (p) => [0, 1, 0], 0.005, true); } // nozzle vanes
  });
  part(m, GLO, () => {
    m.blob([0, 0.34, 1.018], [0.05, 0, 0], [0, 0.05, 0], [0, 0, 0.012], 1, 12, 4);                   // eye pupil
    for (const sx of [-1, 1]) {
      dot3([sx * 0.4, 0.45, 0.81], 0.026, 8, 4);                                                    // rangefinders
      m.blob([sx * 0.99, 0.1, -0.05], [0, 0.09, 0], [0, 0, 0.09], [0.01, 0, 0], 1, 12, 4);            // thruster throat, deep in the nozzle
    }
    for (const a of [2.0, 2.2, 2.4]) dot3([sin(a) * 0.93, 0, cos(a) * 0.93], 0.02, 6, 3);           // status lights on the seam
    dot3([0.2, 1.31, -0.43], 0.03, 8, 4);                                                           // antenna tip
    m.blob([0, -0.86, 0], [0.18, 0, 0], [0, 0.01, 0], [0, 0, 0.18], 1, 12, 4);                      // jet glow, inside the nozzle
  });
  return m;
}
// a guided missile, nose at +z
function meshMissile() {
  const m = new Mesh();
  m.tube([[0, 0, -0.32], [0, 0, 0.2], [0, 0, 0.3], [0, 0, 0.36]], (k) => [0.05, 0.05, 0.035, 0.005][k], 10, true, (k) => (k >= 2 ? 0.5 : 1));
  for (let a = 0; a < 4; a++) { const c = cos(a * PI / 2), s = sin(a * PI / 2); m.sweep([[c * 0.08, s * 0.08, -0.3], [c * 0.08, s * 0.08, -0.18]], 0.07, 0.006, () => [-s, c, 0]); }
  return m;
}
function meshGrenade() { return icosphere(1, (x, y, z) => [x * 0.055, y * 0.055, z * 0.07]); }
// lumpy ball for fireballs and smoke, radius about 1
function meshBall() { return icosphere(2, (x, y, z) => { const r = 1 + 0.16 * sin(x * 5.1 + y * 2.3) * sin(z * 4.7 - x * 1.9) + 0.08 * sin(y * 9.3 + z * 7.1); return [x * r, y * r, z * r]; }); }
// beach obstacles: a Czech hedgehog (three crossed steel beams) and a wooden stake
function meshHedgehog() { const m = new Mesh(); for (const [a, b, u] of [[[-0.9, 0, 0], [0.9, 0, 0], [0, 1, 0]], [[0, -0.9, 0], [0, 0.9, 0], [1, 0, 0]], [[0, 0, -0.9], [0, 0, 0.9], [0, 1, 0]]]) m.sweep([a, b], 0.13, 0.13, () => u); return m; }
function meshStake() { const m = new Mesh(); m.tube([[0, 0, 0], [0.02, 0.8, 0], [0, 1.6, 0], [0, 1.66, 0]], (k) => (k === 3 ? 0.02 : 0.08), 7, true, () => 0.5); return m; }
// the sea surface: a flat grid 640 m across
function meshSea() {
  const m = new Mesh(), N = 16, S = 320;
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) m.v((i / N * 2 - 1) * S, 0, (j / N * 2 - 1) * S);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = i + j * (N + 1); m.tri(a, a + N + 1, a + 1); m.tri(a + 1, a + N + 1, a + N + 2); }
  return m;
}
// a server rack: a tall steel cabinet with rows of drive bays
function meshRack() { const m = new Mesh(); m.sweep([[0, 0, 0], [0, 2.1, 0]], 0.62, 0.9, () => [0, 0, 1]); for (let k = 0; k < 7; k++) m.sweep([[0, 0.25 + k * 0.26, 0.42], [0, 0.4 + k * 0.26, 0.42]], 0.54, 0.06, () => [0, 0, 1]); return m; }
function meshFlash() { return icosphere(1, (x, y, z) => [x * 0.55, y * 0.55, z * 1.7 + 0.6]); }
function meshTracer() { const m = new Mesh(); m.tube([[0, 0, -0.5], [0, 0, 0.5]], 0.0055, 4, false, () => 1); return m; }

// a bullet mark: a dark pit with a ragged ring of pale, chipped dust around it (unit radius, facing +Y; aux 0 = pit, 1 = rim)
function meshMark() {
  rseed(77);
  const m = new Mesh(), N = 11, c = m.v(0, -0.06, 0, 0), a = [], b = [];
  for (let k = 0; k < N; k++) { const t = k / N * TAU, r = rr(0.24, 0.36); a.push(m.v(cos(t) * r, -0.01, sin(t) * r, 0.12)); }
  for (let k = 0; k < N; k++) { const t = (k + 0.5) / N * TAU, r = rr(0.7, 1.15); b.push(m.v(cos(t) * r, 0, sin(t) * r, 1)); }
  for (let k = 0; k < N; k++) { const k2 = (k + 1) % N; m.tri(c, a[k2], a[k]); m.tri(a[k], a[k2], b[k]); m.tri(b[k], a[k2], b[k2]); }
  return m;
}

// ---------------------------------------------------------------- the solid props as colliders
// The instanced rocks, trunks, saguaros, beach obstacles and racks are not part of the rock density, so the walk and
// the bullets test them on the CPU: a 4 m grid over the map lists the props near each cell; a bullet meets their real
// triangles (only for the few props whose bounding sphere it crosses), the body a sphere or a capsule around their core.
const CGW = 4, CGN = 96, CGO = -192, CST = 22;
function buildCols(meshes, Wd) {
  const geo = {}, out = [];
  const shape = (id) => geo[id] ||= (() => {
    const M = meshes[id], f = new Float32Array(M.vb), n = M.nv, P = new Float32Array(n * 3), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let k = 0; k < n; k++) for (let j = 0; j < 3; j++) { const v = P[k * 3 + j] = f[k * 4 + j]; lo[j] = min(lo[j], v); hi[j] = max(hi[j], v); }
    const c = [0, 1, 2].map((j) => (lo[j] + hi[j]) / 2); let r = 0;
    for (let k = 0; k < n; k++) r = max(r, hypot(P[k * 3] - c[0], P[k * 3 + 1] - c[1], P[k * 3 + 2] - c[2]));
    // the body's core: rocks a sphere; trunks and saguaros their main column; anything else a capsule along its longest side
    let A, B, R;
    if (id < 4 || (id > 16 && id < 20)) { A = B = [0, 0, 0]; R = 0.72; }
    else if (id === 29) { A = [0, 0, 0]; B = [0.035, 1, 0]; R = 0.032; }
    else if (DESERT) { A = [0, 0, 0]; B = [0, 1, 0]; R = 0.055; }
    else {
      const e = [0, 1, 2].map((j) => (hi[j] - lo[j]) / 2), ax = e.indexOf(max(...e)), o = [0, 1, 2].filter((j) => j !== ax);
      R = (e[o[0]] + e[o[1]]) / 2; const h = max(0, e[ax] - R); A = [...c]; B = [...c]; A[ax] -= h; B[ax] += h;
    }
    return { P, I: M.ib, c, r, A, B, R };
  })();
  const add = (id, d, i) => {
    const s = d[i + 3], q = [d[i + 4], d[i + 5], d[i + 6], d[i + 7]], G = shape(id), bc = qVec(q, G.c), a = qVec(q, G.A), b = qVec(q, G.B);
    const x = d[i], y = d[i + 1], z = d[i + 2], r = id < 4 && s < 0.45 ? 0 : id === 29 ? clamp(G.R * s, 0.12, 0.45) : G.R * s;
    out.push(x, y, z, s, q[0], q[1], q[2], q[3], id, x + bc[0] * s, y + bc[1] * s, z + bc[2] * s, G.r * s, x + a[0] * s, y + a[1] * s, z + a[2] * s, x + b[0] * s, y + b[1] * s, z + b[2] * s, r, d[i + 11], d[i + 9]);
  };
  for (const m of [0, 1, 2, 3, 26, 27, 28, 29]) { const [s0, n] = Wd.solids.ranges[m]; for (let k = 0; k < n; k++) add(m, Wd.solids.data, (s0 + k) * 12); }
  for (let c = 3; c < 6; c++) { const C = Wd.chunks[c]; for (let k = 0; k < C.n; k++) add(14 + c, C.data, k * 12); }
  const D = new Float32Array(out), n = D.length / CST, cnt = new Uint32Array(CGN * CGN + 1);
  const span = (j, f) => {
    const o = j * CST, e = D[o + 12] + 0.6, x0 = max(0, floor((D[o + 9] - e - CGO) / CGW)), x1 = min(CGN - 1, floor((D[o + 9] + e - CGO) / CGW)), z0 = max(0, floor((D[o + 11] - e - CGO) / CGW)), z1 = min(CGN - 1, floor((D[o + 11] + e - CGO) / CGW));
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) f(x + z * CGN);
  };
  for (let j = 0; j < n; j++) span(j, (c) => cnt[c + 1]++);
  for (let c = 0; c < CGN * CGN; c++) cnt[c + 1] += cnt[c];
  const items = new Uint32Array(cnt[CGN * CGN]), fill = cnt.slice(0, CGN * CGN);
  for (let j = 0; j < n; j++) span(j, (c) => { items[fill[c]++] = j; });
  return { D, n, start: cnt, items, geo, stamp: new Uint32Array(n) };
}
