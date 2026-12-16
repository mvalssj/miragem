// ============================================================================
// development tools: only in dev.html (npm run build:dev), never in index.html
// ============================================================================
//   F    fly the camera along the scripted path (FLY in main.js), one minute through the whole world
//   B    the same flight as a benchmark: the resolution stays fixed, every frame is timed, the result is shown at the end
//   F, B or 1-6 during a flight stop it
{
  const LOGN = 1 << 16, logFrame = new Float32Array(LOGN), logGpu = new Float32Array(LOGN);
  let flying = false, bench = false, last = 0, nFrame = 0, nGpu = 0;
  const stop = () => { flying = bench = false; dynT = 0; };
  const report = () => {
    const st = (a, n) => { const s = Array.from(a.subarray(0, n)).sort((x, y) => x - y); let sum = 0; for (const v of s) sum += v; return { n, avg: sum / n, p99: s[min(n - 1, floor(n * 0.99))], max: s[n - 1] }; };
    const fm = (o) => `avg ${o.avg.toFixed(2)}  p99 ${o.p99.toFixed(2)}  max ${o.max.toFixed(2)} ms`;
    const f = st(logFrame, nFrame);
    info.textContent = `Fly-through ${W}x${H}, ${f.n} frames\nframe  ${fm(f)}\nGPU    ${nGpu ? fm(st(logGpu, nGpu)) : 'timestamp-query unavailable'}`;
  };
  // frame() moves the free camera and then calls render(): step in between and put the camera on the path instead
  const draw = render;
  render = () => {
    if (flying) {
      const dtr = F[LAST] - last; last = F[LAST];
      F[FLT] += min(dtr / 1000, 0.1); flyAt();
      if (bench) { if (nFrame < LOGN) logFrame[nFrame++] = dtr; if (F[GPU] > 0 && nGpu < LOGN) logGpu[nGpu++] = F[GPU]; }
      if (F[FLT] >= FLYT) { if (bench) report(); stop(); }
    }
    draw();
  };
  addEventListener('keydown', (e) => {
    if (menu || e.repeat) return;
    if (e.code === 'KeyF' || e.code === 'KeyB') {
      if (flying) stop();
      else {
        flying = true; bench = e.code === 'KeyB'; F[FLT] = 0; last = F[LAST]; nFrame = nGpu = 0;
        // a benchmark hides the stats line and holds the resolution: dynT at -Infinity keeps frame() from tuning it
        if (bench) { hud = false; info.textContent = ''; dynT = -Infinity; }
      }
    } else if (/Digit[1-6]/.test(e.code)) stop();
  });
}
window.__pose = (i) => { lookAt(...POSES[i]); ui(false); };
window.__ui = (v) => ui(v);
window.__dbg = { aim: (x, y, z) => { P6[0] = F[CX]; P6[1] = F[CY]; P6[2] = F[CZ]; P6[3] = x; P6[4] = y; P6[5] = z; aim(); }, fire: () => { render(); shoot(); }, pick: (i) => pickW(i), nade: () => throwNade(), trig: (v) => { firing = v; }, tp: (x, z) => { const f = Wd.floorsAt(x, z); F[CX] = x; F[CZ] = z; F[CY] = f[f.length - 2] + EYE + 0.3; F[VY] = 0; }, use: (v) => { ku = v; }, skip: (k = 1) => send({ t: 'dbg', skip: k }), step: () => send({ t: 'dbg' }), emp: () => campEmp(), vote: (i) => campKey(i), camp: () => ({ trustV, obj: objS, en: [...EN.values()].map((e) => [e.id, e.k, +e.x.toFixed(1), +e.y.toFixed(1), +e.z.toFixed(1), e.hp, e.st]), roleV, MXHP, chS, pz: pzSeq.slice() }), fl: (x, z) => [...Wd.floorsAt(x, z)], st: () => ({ hp, wpn, ammoW, nades, pj: PJ.length, alive, online, myId, walk, grounded, pos: [F[CX], F[CY], F[CZ]], players: [...players.values()].map((p) => [p.id, p.name, p.x, p.y, p.z, p.hp, p.alive]) }) };
