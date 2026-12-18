// ============================================================================
// Nova Aurora: the co-op campaign, client side. The server runs the story and the enemies (campaign.mjs, story.mjs);
// this draws them, shows objectives, subtitles, trust, choices and endings, and sends hits, EMP pulses and votes.
// ============================================================================
// enemy looks: hit radius, flying, hull size, eye size, cannon size, missile-shaped body
const EKC = [
  { r: 0.6, fly: 1, body: 0.42, eye: 0.15 },
  { r: 1.2, fly: 1, body: 1, eye: 0.3, gun: 2.2 },
  { r: 0.9, fly: 1, mis: 3.2, eye: 0.17 },
  { r: 3.7, fly: 1, body: 3.6, eye: 1.05, gun: 6.5 },
  { r: 0.45 },
  { r: 3.1, fly: 1, body: 2.7, eye: 1.25, gun: 4.5 },
  { r: 0.45, npc: 1 },
];
const ENAME = ['Enxame', 'Sentinela', 'Rastreador', 'Colosso', 'Desligador', 'Eco Corrompido', 'Iara Voss'];
const SPC = { ECO: '#6fe3ff', SOL: '#ffcf5a', 'MARÉ': '#5aa8ff', 'MEMÓRIA': '#c58bff', VOSS: '#ff6b5a', 'RÁDIO': '#c9c9c9', GAIA: '#8fe36a' };
const ROLE_TXT = [
  'Técnico: religa nós e reprograma drones 2× mais rápido; EMP recarrega em 10 s.',
  'Sentinela: 150 de vida, recebe 20% menos dano e causa 25% mais.',
  'Intérprete: as IAs ganham confiança 50% mais rápido; você lê a sequência dos enigmas.',
  'Batedor: 15% mais rápido e enxerga os inimigos através das rochas.',
];
const EN = new Map();
const BO = new Float64Array(NBO * 10); let nBo = 0; // bolts: origin, direction, length, start time, hue, speed
const PZF = new Float64Array(NND * 2).fill(-9);     // puzzle flashes per node: start time, result (-1 shown, 0 wrong, 1 right)
let drops = [], warns = [], clrT = 0, sumT = 0, chgS = 0;
let roleV = 0, trustV = 50, objS = null, empT = 0, subT = 0, ttlT = 0, chS = null, myVote = -1, pzSeq = [], empAt = [0, 0, 0, -9, 0.5, 15];
try { roleV = clamp(+localStorage.miragemRole || 0, 0, 3) | 0; } catch {}
const subEl = $('sub'), obEl = $('ob'), trEl = $('trb'), prEl = $('pr'), chEl = $('chc'), bbEl = $('bb'), ttlEl = $('ttl'), mkEl = $('mk');
const clrEl = $('clr'), sumEl = $('sum'), dmgEl = $('dmg'), fadeEl = $('fade');
const dmgA = Array.from({ length: 4 }, () => dmgEl.appendChild(document.createElement('i'))); let dmgN = 0;
const marks = Array.from({ length: 40 }, () => mkEl.appendChild(document.createElement('p')));
if (CAMP) { $('m').classList.add('camp'); hudEl.classList.add('camp'); bDive.textContent = 'Iniciar campanha'; }

// ---------------------------------------------------------------- messages from the server
function campMsg(m) {
  switch (m.t) {
    case 'en': {
      const seen = new Set();
      for (const r of m.l) {
        seen.add(r[0]); let e = EN.get(r[0]);
        if (!e) { e = { id: r[0], k: r[1], x: r[2], y: r[3], z: r[4], yaw: r[5] }; EN.set(r[0], e); }
        if (e.st === 1 && r[7] === 2) { const d = hypot(e.x - F[CX], e.z - F[CZ]); fx(CHIRP, min(1, 14 / (d + 6)), ((e.x - F[CX]) * F[RX] + (e.z - F[CZ]) * F[RZ]) / (d + 1)); }
        if (e.st === undefined && (r[1] === 3 || r[1] === 5)) fx(ALARM);
        if (r[9] && !e.chg && r[7] === 0 && F[TIME] - chgS > 0.25) { // a shot being charged: a rising whine when it is close
          const d = hypot(r[2] - F[CX], r[4] - F[CZ]); if (d < 30) { chgS = F[TIME]; fx(CHARGE, EKC[r[1]].body > 2 ? 0.6 : 1, ((r[2] - F[CX]) * F[RX] + (r[4] - F[CZ]) * F[RZ]) / (d + 1)); }
        }
        e.chg = r[9] | 0; e.tx = r[2]; e.ty = r[3]; e.tz = r[4]; e.tyaw = r[5]; e.hp = r[6]; e.st = r[7]; e.cv = r[8];
      }
      for (const id of EN.keys()) if (!seen.has(id)) EN.delete(id);
      drops = m.d || [];
      break;
    }
    case 'ef': bolt(m); break;
    case 'ek': {
      EN.delete(m.id);
      if (m.p && m.k !== 4) blast(m.p[0], m.p[1], m.p[2]);
      if (m.by === myId) { hitT = 0.4; hmEl.className = 'k'; fx(KILLC); }
      break;
    }
    case 'say': subEl.innerHTML = `<b style="color:${SPC[m.s] || '#fff'}">${esc(m.s)}</b>${esc(m.x)}`; subEl.className = 'on'; subT = m.d; click(0.12); voice(m.s, m.x); break;
    case 'obj': objS = m; objText(); break;
    case 'tr':
      trustV = m.v; $('trv').textContent = m.v; trEl.style.setProperty('--tr', m.v / 100);
      if (m.dv > 0 && !/reprogramou/.test(m.x || '')) fx(CHIME); else if (m.dv < 0) fx(PZT, 1);
      if (m.dv) feed(`<i>${m.dv > 0 ? '+' : ''}${m.dv} confiança</i>${m.x ? ' · ' + esc(m.x) : ''}`);
      break;
    case 'ch': chS = { q: m.q, a: m.a, b: m.b, t: m.s, n: 0 }; myVote = -1; chText(); chEl.className = 'on'; fx(CHOICE); break;
    case 'chv': if (chS) { chS.n = m.n; chText(); } break;
    case 'chr': chS = null; chEl.className = ''; feed(`Decisão do grupo: <b>${esc(m.x)}</b> <i>(${m.a} × ${m.b})</i>`); break;
    case 'pz':
      if (m.r) { pzSeq = []; objText(); break; }
      if (m.i >= 0 && m.i < NND) { PZF[m.i * 2] = F[TIME]; PZF[m.i * 2 + 1] = m.ok ?? -1; }
      if (m.ok == null) { pzSeq.push(m.i + 1); fx(PZT, max(0, m.i)); } else if (!m.ok) ouch(); else fx(PZT, max(0, m.i));
      objText(); break;
    case 'emp': {
      empAt = [m.p[0], m.p[1], m.p[2], F[TIME], m.c ?? 0.5, m.r || 15];
      const d = hypot(m.p[0] - F[CX], m.p[2] - F[CZ]); fx(ZAP, min(1, 14 / (d + 6)), ((m.p[0] - F[CX]) * F[RX] + (m.p[2] - F[CZ]) * F[RZ]) / (d + 1)); break;
    }
    case 'chap':
      trustV = m.tr; $('trv').textContent = m.tr; trEl.style.setProperty('--tr', m.tr / 100); EN.clear(); pzSeq = [];
      $('tta').textContent = m.act; $('ttn').textContent = `${m.n + 1}. ${m.name}`;
      if (!m.quiet) { ttlEl.className = 'on'; ttlT = 5; fx(STING); fadeEl.className = ''; void fadeEl.offsetWidth; fadeEl.className = 'in'; }
      drops = []; warns = [];
      if ($('cn').options[m.n]) $('cn').value = m.n;
      break;
    case 'end':
      $('fti').textContent = m.ti; $('fx').textContent = m.x; $('ftr').textContent = `Confiança final das IAs: ${m.tr}`;
      $('fim').className = 'on'; EN.clear(); document.exitPointerLock?.(); break;
    case 'feed': feed(m.x); break;
    case 'pk':
      if (m.k) { nades = NADES; ammoW = WPN.map((w) => w.mag); reloadT = 0; feed('<b>+ Suprimentos</b> <i>granadas e munição</i>'); }
      else feed('<b>+30 vida</b>');
      fx(PICK, m.k); hudText(); break;
    case 'wr': { // an area attack is coming: a marker on the spot until it lands
      warns.push({ x: m.p[0], y: m.p[1], z: m.p[2], r: m.r, end: F[TIME] + m.s }); if (warns.length > 8) warns.shift();
      const d = hypot(m.p[0] - F[CX], m.p[2] - F[CZ]); if (d < m.r + 12) fx(CHARGE, 1.4, ((m.p[0] - F[CX]) * F[RX] + (m.p[2] - F[CZ]) * F[RZ]) / (d + 1));
      break;
    }
    case 'clr': banner(m.x, ''); fx(CLEAR); break;
    case 'boss2': banner('Fase 2', 'b2'); fx(ALARM); break;
    case 'sum': summary(m); break;
    case 'hmq': sendHM(); break;
    case 'dbg': window.__step = m.s; break;
  }
}
// the terrain for the server's enemies: the lowest ground every 2 m (decimetres)
function sendHM() {
  const G = 161, low = [];
  for (let iz = 0; iz < G; iz++) for (let ix = 0; ix < G; ix++) { const f = Wd.floorsAt(-160 + ix * 2, -160 + iz * 2); low.push(f.length ? round(f[f.length - 2] * 10) : -450); }
  send({ t: 'hm', m: MAP, low });
}
// an enemy (or ally) bolt; one aimed at me hurts only if the rock does not stop it
function bolt(m) {
  const [ox, oy, oz] = m.o, dx = m.e[0] - ox, dy = m.e[1] - oy, dz = m.e[2] - oz, l = hypot(dx, dy, dz) || 1, a = (nBo++ % NBO) * 10, sp = (m.big ? 34 : 70) * slowK;
  BO[a] = ox; BO[a + 1] = oy; BO[a + 2] = oz; BO[a + 3] = dx / l; BO[a + 4] = dy / l; BO[a + 5] = dz / l; BO[a + 6] = l; BO[a + 7] = F[TIME];
  BO[a + 8] = m.c ? 0.33 : m.k === 5 ? 0.8 : m.big ? 0.07 : 0.99; BO[a + 9] = sp;
  const d = hypot(ox - F[CX], oy - F[CY], oz - F[CZ]), v = min(1, 10 / (d + 5)), pan = ((ox - F[CX]) * F[RX] + (oz - F[CZ]) * F[RZ]) / (d + 1);
  if (m.big) whoosh(v * 0.7, pan); else bang(v * 0.4, pan);
  // it hurts only if, when it arrives, I am not mid-dodge and the rock does not stand between us (cover taken in time counts)
  if (m.v === myId && alive && m.d) setTimeout(() => {
    if (!alive) return;
    if (iframeT > 0) { feed('<i>Esquivou</i>'); return; }
    const tx = F[CX] - ox, ty = F[CY] - 0.5 - oy, tz = F[CZ] - oz, tl = hypot(tx, ty, tz) || 1;
    if (rayRock(ox, oy, oz, tx / tl, ty / tl, tz / tl, tl) >= tl - 0.8 && rayProps(ox, oy, oz, tx / tl, ty / tl, tz / tl, tl) >= tl - 0.8) { send({ t: 'eh', d: m.d, k: m.k }); dmgDir(ox, oz); }
  }, min(700, l / sp * 1000));
}

// a red arc on the screen edge toward whoever hit me
function dmgDir(x, z) {
  const dx = x - F[CX], dz = z - F[CZ], a = atan2(dx * F[RX] + dz * F[RZ], dx * F[FX] + dz * F[FZ]), el = dmgA[dmgN++ % 4];
  el.style.setProperty('--a', a.toFixed(3) + 'rad'); el.className = ''; void el.offsetWidth; el.className = 'on';
}
function banner(x, cls) { clrEl.textContent = x; clrEl.className = ''; void clrEl.offsetWidth; clrEl.className = 'on ' + cls; clrT = 2.6; }
// the end-of-chapter card: time, trust gained or lost, and each player's kills, weak-spot kills and falls
function summary(m) {
  const mm = (m.s / 60) | 0, ss = String(m.s % 60).padStart(2, '0'), dt = m.tr - m.tr0, l = m.l.slice().sort((a, b) => b[1] + b[2] * 0.5 - b[3] * 2 - (a[1] + a[2] * 0.5 - a[3] * 2));
  sumEl.innerHTML = `<small>${esc(m.act)} · capítulo concluído</small><h3>${esc(m.name)}</h3>` +
    `<p class=st><span>Tempo<b>${mm}:${ss}</b></span><span>Confiança<b>${m.tr0} → ${m.tr} <em class=${dt >= 0 ? 'up' : 'dn'}>${dt >= 0 ? '+' : ''}${dt}</em></b></span></p>` +
    `<table><tr><th>Jogador</th><th>Abates</th><th>Críticos</th><th>Quedas</th></tr>` +
    l.map((r, i) => `<tr${r[0] === myName ? ' class=me' : ''}><td>${i === 0 && l.length > 1 ? '★ ' : ''}${esc(r[0])}</td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td></tr>`).join('') + '</table>';
  sumEl.className = 'on'; sumT = 9;
}

// ---------------------------------------------------------------- my shots against the enemies
function enemyRay(ox, oy, oz, dx, dy, dz, tmax) {
  let best = null;
  for (const e of EN.values()) {
    const K = EKC[e.k]; if (K.npc || e.st === 2) continue;
    if (K.fly) {
      const wx = e.x - ox, wy = e.y - oy, wz = e.z - oz, tc = wx * dx + wy * dy + wz * dz; if (tc < 0) continue;
      const d2 = wx * wx + wy * wy + wz * wz - tc * tc; if (d2 > K.r * K.r) continue;
      const th = tc - sqrt(K.r * K.r - d2); if (!(th < tmax && (!best || th < best[0]))) continue;
      // the glowing eye is the weak spot
      const f = K.mis ? K.mis * 0.3 : K.body * 0.8, qx = e.x + sin(e.yaw) * f - ox, qy = e.y + (K.body ? K.body * 0.12 : 0.05) - oy, qz = e.z - cos(e.yaw) * f - oz;
      const qc = qx * dx + qy * dy + qz * dz, re = max(K.eye * 1.5, 0.22), q2 = qx * qx + qy * qy + qz * qz - qc * qc;
      best = [th, e.id, q2 < re * re && qc > 0 && qc - sqrt(re * re - q2) < th + K.r * 0.6 ? 1 : 0];
    } else {
      const fy = e.y - (e.st === 3 ? 0.5 : 0), hb = rayCap(ox, oy, oz, dx, dy, dz, e.x, fy + 1.62, fy + 1.76, e.z, 0.2), bb = rayCap(ox, oy, oz, dx, dy, dz, e.x, fy + 0.3, fy + 1.45, e.z, 0.42);
      if (hb >= 0 && hb < tmax && (!best || hb < best[0])) best = [hb, e.id, 1];
      if (bb >= 0 && bb < tmax && (!best || bb < best[0])) best = [bb, e.id, 0];
    }
  }
  return best;
}
function enemyNear(x, y, z) {
  for (const e of EN.values()) {
    const K = EKC[e.k]; if (K.npc || e.st === 2) continue;
    if (K.fly ? hypot(x - e.x, y - e.y, z - e.z) < K.r + 0.5 : hypot(x - e.x, z - e.z) < 0.9 && y > e.y - 0.2 && y < e.y + 2) return true;
  }
  return false;
}
function campEmp() {
  if (!CAMP || !online || !alive) return;
  if (empT > 0) { click(0.2); return; }
  send({ t: 'emp' }); empT = roleV === 0 ? 10 : 18; hudText();
}
// 1 / 2 vote while a choice is open (otherwise they pick weapons)
function campKey(i) {
  if (!CAMP || !chS || i > 1) return false;
  myVote = i; send({ t: 'vote', c: i }); chText(); click(0.4); return true;
}

// ---------------------------------------------------------------- HUD
function objText() {
  if (!objS) return;
  let sub = objS.sub || '';
  if (roleV === 2 && objS.nk === 2 && pzSeq.length) sub += ` · Intérprete: ${pzSeq.join(' → ')}`;
  const h = objS.x ? `<b>${esc(objS.x)}</b><small>${esc(sub)}</small>` : '';
  if (obEl.innerHTML !== h) obEl.innerHTML = h;
}
function chText() {
  if (!chS) return;
  $('chq').textContent = chS.q;
  $('cha').innerHTML = `<b>1</b>${esc(chS.a)}`; $('chb').innerHTML = `<b>2</b>${esc(chS.b)}`;
  $('cha').className = myVote === 0 ? 'me' : ''; $('chb').className = myVote === 1 ? 'me' : '';
  $('cht').textContent = `${max(0, Math.ceil(chS.t))} s · ${chS.n} voto(s)${myVote < 0 ? ' · aperte 1 ou 2' : ''}`;
}
// world point to screen pixels, or null when behind the camera / off screen
function proj(x, y, z) {
  const m = UB, cw = m[3] * x + m[7] * y + m[11] * z + m[15]; if (cw < 0.1) return null;
  const w = canvas.clientWidth, h = canvas.clientHeight, sx = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / cw * 0.5 + 0.5) * w, sy = (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / cw * 0.5) * h;
  return sx > -40 && sx < w + 40 && sy > -20 && sy < h + 20 ? [sx, sy] : null;
}
function markers() {
  let i = 0;
  const mark = (x, y, z, txt, cls) => {
    if (i >= marks.length) return; const s = proj(x, y, z); if (!s) return;
    const el = marks[i++]; el.hidden = false; el.className = cls;
    el.style.transform = `translate(${s[0] | 0}px,${s[1] | 0}px) translate(-50%,-100%)`;
    if (el.textContent !== txt) el.textContent = txt;
  };
  const dist = (x, z) => hypot(x - F[CX], z - F[CZ]) | 0;
  for (const w of warns) if (w.end > F[TIME] && dist(w.x, w.z) < w.r + 30) mark(w.x, w.y + 0.6, w.z, `⚠ ${dist(w.x, w.z)} m`, dist(w.x, w.z) < w.r ? 'wr in' : 'wr');
  if (objS && objS.x) {
    if (objS.mk) mark(objS.mk[0], objS.mk[1] + 2, objS.mk[2], `◆ ${dist(objS.mk[0], objS.mk[2])} m`, 'ob');
    if (objS.n) objS.n.forEach((n, j) => { if (n[3] !== 2) mark(n[0], n[1] + 2.2, n[2], objS.nk === 2 ? `${j + 1}` : `◇ ${dist(n[0], n[2])} m`, 'ob'); });
  }
  for (const e of EN.values()) {
    if (e.k === 6) mark(e.x, e.y + 2.1, e.z, 'Iara Voss', '');
    else if (e.st === 3) mark(e.x, e.y + 1.8, e.z, 'Rendido', '');
    else if (roleV === 3 && e.st === 0 && hypot(e.x - F[CX], e.z - F[CZ]) < 140) mark(e.x, e.y + (EKC[e.k].fly ? EKC[e.k].r + 0.6 : 2.1), e.z, '▼', 'en');
    // a health bar over what I have just hit (bosses have theirs at the top)
    if (e.st === 0 && e.hT && F[TIME] - e.hT < 3 && e.k !== 3 && e.k !== 5) { const n = i; mark(e.x, e.y + (EKC[e.k].fly ? EKC[e.k].r + 0.35 : 2.25), e.z, '', 'hpb'); if (i > n) marks[n].style.setProperty('--v', e.hp / 100); }
  }
  for (const d of drops) if (dist(d[2], d[4]) < 45) mark(d[2], d[3] + 0.7, d[4], d[1] ? '✚ Suprimentos' : '✚ Vida', d[1] ? 'dp' : 'dp hl');
  for (; i < marks.length; i++) if (!marks[i].hidden) marks[i].hidden = true;
}
function interactPrompt() {
  let t = '', p = -1;
  if (alive && walk) {
    let bd = 3.8, be = null;
    for (const e of EN.values()) {
      const K = EKC[e.k], d = hypot(e.x - F[CX], e.z - F[CZ]);
      if (d < bd && abs(e.y + (K.fly ? 0 : 1) - (F[CY] - 0.6)) < 4 && ((e.st === 1 && K.fly && e.k !== 3 && e.k !== 5) || e.st === 3)) { bd = d; be = e; }
    }
    if (be) { t = be.st === 3 ? 'Poupar o Desligador' : `Reprogramar ${ENAME[be.k]}`; if (be.st === 1) p = be.cv || 0; }
    else if (objS && objS.n && objS.x) for (const n of objS.n) if (n[3] !== 2 && hypot(n[0] - F[CX], n[2] - F[CZ]) < 4 && abs(F[CY] - 1.6 - n[1]) < 5) { t = ['', 'Religar nó', 'Ativar pilar', 'Segurar terminal'][objS.nk]; if (objS.nk === 1) p = n[5] * 100; break; }
  }
  const h = t ? `<b>E</b>${t}${p >= 0 ? `<i style="--p:${p | 0}%"></i>` : ''}` : '';
  if (prEl.innerHTML !== h) prEl.innerHTML = h;
}
let chTick = 0;
function campTick(dt) {
  const k = 1 - exp(-dt * 8);
  for (const e of EN.values()) {
    e.x += (e.tx - e.x) * k; e.y += (e.ty - e.y) * k; e.z += (e.tz - e.z) * k;
    let dy = e.tyaw - e.yaw; dy -= floor((dy + PI) / TAU) * TAU; e.yaw += dy * k;
  }
  if (empT > 0) empT -= dt;
  if (subT > 0 && (subT -= dt) <= 0) subEl.className = '';
  if (ttlT > 0 && (ttlT -= dt) <= 0) ttlEl.className = '';
  if (clrT > 0 && (clrT -= dt) <= 0) clrEl.className = '';
  if (sumT > 0 && (sumT -= dt) <= 0) sumEl.className = '';
  if (warns.length && warns[0].end < F[TIME] - 0.2) warns = warns.filter((w) => w.end > F[TIME] - 0.2);
  if (chS) { chS.t -= dt; if ((chTick -= dt) < 0) { chTick = 0.25; chText(); } }
  const ea = F[TIME] - empAt[3], near = hypot(empAt[0] - F[CX], empAt[1] - F[CY], empAt[2] - F[CZ]) < empAt[5] + 1;
  hudEl.style.setProperty('--emp', ea < 0.6 && near && empAt[4] === 0.5 ? ((0.6 - ea) * 0.7).toFixed(3) : 0);
  let boss = null; for (const e of EN.values()) if ((e.k === 3 || e.k === 5) && e.st === 0) boss = e;
  if (boss) { if (bbEl.className !== 'on') bbEl.className = 'on'; $('bn').textContent = ENAME[boss.k]; bbEl.style.setProperty('--b', boss.hp / 100); } else if (bbEl.className) bbEl.className = '';
  interactPrompt(); markers(); compass(dt);
}

// ---------------------------------------------------------------- compass: headings, the objective and every teammate, always on screen
// Bearing 0 is north (-z), east is +x. Things behind you stick to the edge with an arrow, so a teammate is never lost.
const cmpEl = $('cmt'), cmpS = Array.from({ length: 10 + MAXP }, () => cmpEl.appendChild(document.createElement('span'))), CARD = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'];
const rgnEl = $('rgn'); let rgnN = '', rgnT = 0;
function compass(dt) {
  const HALF = 1.75, yaw = F[YAW]; let i = 0;
  const put = (b, txt, cls, edge) => {
    let r = b - yaw; r -= floor((r + PI) / TAU) * TAU;
    const out = abs(r) > HALF; if (out && !edge) return;
    const el = cmpS[i++]; el.hidden = false; el.className = cls + (out ? ' ed' : '');
    const t = out ? (r < 0 ? `◀ ${txt}` : `${txt} ▶`) : txt;
    if (el.textContent !== t) el.textContent = t;
    el.style.left = `${(out ? (r < 0 ? 12 : 88) : 50 + r / HALF * 50).toFixed(2)}%`;
  };
  for (let k = 0; k < 8; k++) put(k * PI / 4, CARD[k], k % 2 ? 'c2' : 'c1', false);
  const to = (x, z) => atan2(x - F[CX], -(z - F[CZ])), dist = (x, z) => hypot(x - F[CX], z - F[CZ]) | 0;
  if (objS && objS.x) {
    let t = objS.mk; if (!t && objS.n) for (const n of objS.n) if (n[3] !== 2) { t = n; break; }
    if (t) put(to(t[0], t[2]), `◆ ${dist(t[0], t[2])} m`, 'ob', true);
  }
  // teammates: name, distance and, once far away on Terra Firme, the region they are in
  for (const p of players.values()) if (p.alive) { const d = dist(p.x, p.z); put(to(p.x, p.z), `${p.name || '?'} · ${d} m${DESERT && d > 50 ? ` · ${bioName(p.x, p.z)}` : ''}`, 'pl', true); }
  for (; i < cmpS.length; i++) if (!cmpS[i].hidden) cmpS[i].hidden = true;
  // the region you are in, announced when you cross into another
  const n = bioName(F[CX], F[CZ], rgnN);
  if (n !== rgnN) { if (rgnN) { rgnEl.textContent = n; rgnEl.className = 'on'; rgnT = 4; } rgnN = n; }
  if (rgnT > 0 && (rgnT -= dt) <= 0) rgnEl.className = '';
}

// ---------------------------------------------------------------- drawing: enemies, nodes and light pillars, bolts, ECO
const hideI = (i) => put(i, 0, 0, 0, 0, 7, 0);
// orient instance o so the model's +z points along f and its +y leans toward u (rotation matrix to quaternion)
function qBasis(o, f, u) {
  let zl = hypot(f[0], f[1], f[2]) || 1; const Z = [f[0] / zl, f[1] / zl, f[2] / zl];
  let X = [u[1] * Z[2] - u[2] * Z[1], u[2] * Z[0] - u[0] * Z[2], u[0] * Z[1] - u[1] * Z[0]]; const xl = hypot(X[0], X[1], X[2]) || 1; X = X.map((v) => v / xl);
  const Y = [Z[1] * X[2] - Z[2] * X[1], Z[2] * X[0] - Z[0] * X[2], Z[0] * X[1] - Z[1] * X[0]];
  const m00 = X[0], m11 = Y[1], m22 = Z[2], tr = m00 + m11 + m22; let qx, qy, qz, qw;
  if (tr > 0) { const s = sqrt(tr + 1) * 2; qw = s / 4; qx = (Y[2] - Z[1]) / s; qy = (Z[0] - X[2]) / s; qz = (X[1] - Y[0]) / s; }
  else if (m00 > m11 && m00 > m22) { const s = sqrt(1 + m00 - m11 - m22) * 2; qw = (Y[2] - Z[1]) / s; qx = s / 4; qy = (Y[0] + X[1]) / s; qz = (Z[0] + X[2]) / s; }
  else if (m11 > m22) { const s = sqrt(1 + m11 - m00 - m22) * 2; qw = (Z[0] - X[2]) / s; qx = (Y[0] + X[1]) / s; qy = s / 4; qz = (Z[1] + Y[2]) / s; }
  else { const s = sqrt(1 + m22 - m00 - m11) * 2; qw = (X[1] - Y[0]) / s; qx = (Z[0] + X[2]) / s; qy = (Z[1] + Y[2]) / s; qz = s / 4; }
  DYN[o + 4] = qx; DYN[o + 5] = qy; DYN[o + 6] = qz; DYN[o + 7] = qw;
}
// my ECO's motion state
const EB = { t: 0, next: 4, side: 1, hop: -9, scan: -9, glance: -9, sx: 0, sy: 0, p: [0, 0, 0], v: [0, 0, 0], l: [0, 0, -1], cx: 0, cy: 0, cz: 0 };
// one model per enemy kind, packed per kind from CB + NEN * 6 so each draw covers only the enemies of its kind
const VILM = [meshes[46], meshes[47], meshes[48], meshes[49], meshes[50], meshes[51]], VB = CB + NEN * 6, VN = [0, 0, 0, 0, 0, 0], ECOB = meshes[52], IARA = meshes[54];
function campPut(t) {
  let j = 0, o; VN.fill(0);   // o: declared here, an undeclared one clashed with a minified name and threw every frame
  for (const e of EN.values()) {
    if (j >= NEN) break;
    const K = EKC[e.k], fx = sin(e.yaw), fz = -cos(e.yaw), sy = sin(e.yaw), cw = cos(e.yaw);
    const hue = e.st === 2 ? 0.33 : e.st === 1 ? ((t * 5) % 1 < 0.5 ? 0.16 : 0.02) : e.st === 3 ? 0.15 : e.k === 5 ? 0.8 : 0.99;
    const y = e.y + (K.fly ? sin(t * 2.1 + e.id) * 0.15 : 0), kneel = e.st === 3 ? 0.5 : 0;
    const paint = e.st === 2 ? 0.75 : e.k === 5 ? 0.35 : 0.12;
    if (e.k < 6) { const vi = VB + NEN * e.k + VN[e.k]++; if (e.k === 4) qyp(put(vi, e.x, e.y - kneel, e.z, 1, 14, paint), e.yaw, 0); else qyp(put(vi, e.x, y, e.z, K.body || K.mis, 14, paint), e.yaw + (K.body ? t * (e.st === 1 ? 3 : 0) : 0), K.body && e.st === 1 ? 0.4 : 0); }
    if (e.k === 6) qyp(put(CB + NEN + j, e.x, e.y - kneel, e.z, 1, 8, 0.05), e.yaw, 0); else hideI(CB + NEN + j);
    let ex, ey, ez, es;
    if (K.fly) { const f = K.mis ? K.mis * 0.3 : K.body * 0.8; ex = e.x + fx * f; ey = y + (K.body ? K.body * 0.12 : 0.05); ez = e.z + fz * f; es = K.eye; }
    else { ex = e.x + fx * 0.14; ey = e.y + 1.66 - kneel; ez = e.z + fz * 0.14; es = e.k === 6 ? 0 : 0.05; }
    const ch = e.chg && e.st === 0; // charging a shot: the eye swells and burns brighter
    let o = put(CB + NEN * 3 + j, ex, ey, ez, es * (e.st === 1 ? 0.75 + 0.25 * sin(t * 30) : ch ? 1.7 + 0.25 * sin(t * 38) : 1), 13, ch ? 0.04 : hue); DYN[o + 10] = e.st === 1 ? 1 : ch ? 5.5 : 2.2;
    if (e.k === 4 && e.st !== 3) qyp(put(CB + NEN * 4 + j, e.x + cw * 0.12 + sy * 0.38, e.y + 1.3, e.z + sy * 0.12 - cw * 0.38, 1, 7, 0), e.yaw, 0); else hideI(CB + NEN * 4 + j);
    if (K.gun) qyp(put(CB + NEN * 5 + j, e.x + fx * K.body * 0.25, y - K.body * 0.72, e.z + fz * K.body * 0.25, K.gun, 7, 0), e.yaw, 0); else hideI(CB + NEN * 5 + j);
    j++;
  }
  for (; j < NEN; j++) for (let s = 0; s < 6; s++) hideI(CB + s * NEN + j);
  // objective nodes: a relay housing with a glowing core; restored ones send a pillar of light into the sky
  const N = [];
  if (objS) {
    if (objS.n && objS.x) objS.n.forEach((n, j2) => N.push({ x: n[0], y: n[1], z: n[2], st: n[3], h: n[4], pr: n[5], f: j2 }));
    for (const l of objS.l || []) N.push({ x: l[0], y: l[1], z: l[2], st: 2, h: l[3], pr: 1, f: -1 });
  }
  for (let i = 0; i < NND; i++) {
    const n = N[i];
    if (!n) { hideI(ND0 + i); hideI(ND0 + NND + i); hideI(ND0 + NND * 2 + i); continue; }
    qyp(put(ND0 + i, n.x, n.y + 0.3, n.z, 0.62, 14, 0.5), i * 1.3, 0);
    const fa = n.f >= 0 ? t - PZF[n.f * 2] : 9, fl = fa < 0.7, ok = n.f >= 0 ? PZF[n.f * 2 + 1] : -1, act = n.st === 3, lit = n.st === 2;
    const hue = fl ? (ok === 0 ? 0.99 : ok === 1 ? 0.33 : n.h) : n.h;
    o = put(ND0 + NND + i, n.x, n.y + 1.35 + sin(t * 1.3 + i) * 0.08, n.z, 0.24 + (fl ? 0.3 * (1 - fa / 0.7) : 0) + (act ? 0.05 * sin(t * 14) : 0), 13, hue);
    DYN[o + 10] = fl ? 4 : lit ? 3 : act ? 1 + n.pr * 2.5 : 0.35;
    if (lit) { o = put(ND0 + NND * 2 + i, n.x, n.y + 45, n.z, 80, 13, n.h); qyp(o, 0, PI / 2); DYN[o + 10] = 0.22; } else hideI(ND0 + NND * 2 + i);
  }
  // bolts: a glowing streak flying along each enemy (red) or ally (green) shot
  for (let i = 0; i < NBO; i++) {
    const a = i * 10, s = (t - BO[a + 7]) * BO[a + 9], L = BO[a + 6], big = BO[a + 9] < 50, len = big ? 3 : 4, vis = L > 0 && s > 0 && s - len < L, d = min(s, L) - len / 2;
    o = put(BO0 + i, BO[a] + BO[a + 3] * d, BO[a + 1] + BO[a + 4] * d, BO[a + 2] + BO[a + 5] * d, vis ? (big ? 7 : 4) : 0, 13, BO[a + 8]);
    DYN[o + 10] = 2.5; qyp(o, atan2(BO[a + 3], -BO[a + 5]), Math.asin(clamp(BO[a + 4], -1, 1)));
  }
  // ECO: a small cyan light hovering at my shoulder and at every teammate's (gone if ECO was handed over)
  const eco = !objS || objS.eco;
  // mine: a spring pulls it toward a spot ahead at my side that drifts about; it lags on turns, banks into its moves,
  // swaps sides or bobs up now and then, watches where I look, scans around, and glances back at me
  hideI(EC0);
  const on0 = eco && alive && walk, sc0 = 0.045, dt = clamp(t - EB.t, 0, 0.05); EB.t = t;
  if (t > EB.next) {
    const r = Math.random(); EB.next = t + 6 + Math.random() * 6;
    if (r < 0.3) EB.side = -EB.side; else if (r < 0.55) EB.hop = t; else if (r < 0.85) { EB.scan = t; EB.sx = Math.random() * 2 - 1; EB.sy = Math.random() * 0.6 - 0.2; } else EB.glance = t;
  }
  const aimO = adsK * 0.25, sd0 = EB.side * (0.55 + aimO), hop = t - EB.hop < 1.2 ? sin((t - EB.hop) / 1.2 * PI) * 0.22 : 0;
  const wr = sin(t * 0.71) * 0.12 + sin(t * 1.9) * 0.03, wu = sin(t * 1.13 + 1) * 0.06 + hop + aimO * 0.3, wf = sin(t * 0.53 + 2) * 0.1;
  const tx = F[CX] + F[RX] * (sd0 + wr) + F[FX] * (0.95 + wf), ty = F[CY] + 0.24 + wu, tz = F[CZ] + F[RZ] * (sd0 + wr) + F[FZ] * (0.95 + wf);
  const cvx = (F[CX] - EB.cx) / (dt || 1), cvy = (F[CY] - EB.cy) / (dt || 1), cvz = (F[CZ] - EB.cz) / (dt || 1); EB.cx = F[CX]; EB.cy = F[CY]; EB.cz = F[CZ];
  const P = EB.p, V = EB.v;
  if (!on0 || (P[0] - tx) ** 2 + (P[1] - ty) ** 2 + (P[2] - tz) ** 2 > 9) { P[0] = tx; P[1] = ty; P[2] = tz; V[0] = cvx; V[1] = cvy; V[2] = cvz; }
  const acc = [0, 0, 0], tg = [tx, ty, tz], cv = [cvx, cvy, cvz];
  for (let c = 0; c < 3; c++) { acc[c] = (tg[c] - P[c]) * 30 + (cv[c] - V[c]) * 7; V[c] += acc[c] * dt; P[c] += V[c] * dt; }
  // where it looks: my aim, a scan target, or me; eased so it turns its head instead of snapping
  const sk = t - EB.scan < 2.2 ? sin((t - EB.scan) / 2.2 * PI) : 0, gk = t - EB.glance < 1.6 ? sin((t - EB.glance) / 1.6 * PI) : (t % 11 > 9.6 ? sin((t % 11 - 9.6) / 1.4 * PI) : 0);
  let lx = F[FX] * 30 + (F[RX] * EB.sx * 18) * sk, ly = F[FY] * 30 + EB.sy * 12 * sk, lz = F[FZ] * 30 + (F[RZ] * EB.sx * 18) * sk;
  const fk = firing ? 0 : gk, mx = F[CX] - P[0], my = F[CY] - P[1], mz = F[CZ] - P[2], ml = hypot(mx, my, mz) || 1, ll = hypot(lx, ly, lz) || 1;
  lx = lx / ll * (1 - fk) + mx / ml * fk; ly = ly / ll * (1 - fk) + my / ml * fk; lz = lz / ll * (1 - fk) + mz / ml * fk;
  const ke = 1 - exp(-dt * 7), L = EB.l; L[0] += (lx - L[0]) * ke; L[1] += (ly - L[1]) * ke; L[2] += (lz - L[2]) * ke;
  const up = [clamp(acc[0] * 0.012, -0.6, 0.6) + sin(t * 2.3) * 0.04, 1, clamp(acc[2] * 0.012, -0.6, 0.6) + cos(t * 1.7) * 0.04];
  o = put(ER0, P[0], P[1] + sin(t * 2) * 0.012, P[2], on0 ? sc0 : 0, 14, 0.95); qBasis(o, L, up); DYN[o + 10] = 1 / sc0;
  for (let s = 0; s < MAXP; s++) {
    const p = slots[s] >= 0 ? players.get(slots[s]) : null, on = eco && p && p.alive;
    const sy = p ? sin(p.yaw) : 0, cw = p ? cos(p.yaw) : 0;
    hideI(EC0 + 1 + s);
    const ws = sin(t * 0.7 + s * 2) * 0.18, wy = sin(t * 1.1 + s) * 0.08 + sin(t * 2 + s) * 0.03, yw = p ? p.yaw - 0.2 + sin(t * 0.43 + s) * 0.5 : 0;
    o = put(ER0 + 1 + s, p ? p.x + cw * (0.45 + ws) + sy * ws * 0.6 : 0, p ? p.y + 0.25 + wy : 0, p ? p.z + sy * (0.45 + ws) - cw * ws * 0.6 : 0, on ? 0.13 : 0, 14, 0.95);
    qBasis(o, [sin(yw), sin(t * 0.9 + s) * 0.15, -cos(yw)], [cos(t * 0.7 + s * 2) * 0.12, 1, sin(t * 1.3 + s) * 0.08]); DYN[o + 10] = 1 / 0.13;
  }
  // the EMP pulse: a sphere of light that swells to its reach (15 m; 28 m in the desert, where drones keep their distance)
  const ea = t - empAt[3];
  o = put(EC0 + MAXP + 1, empAt[0], empAt[1], empAt[2], ea < 0.45 ? empAt[5] * ea / 0.45 : 0, 13, empAt[4]); DYN[o + 10] = 0.5 * (1 - ea / 0.45);
  // supplies dropped by fallen enemies: green for health, amber for grenades and ammo, bobbing and pulsing
  for (let i = 0; i < NDR; i++) {
    const d = drops[i];
    o = put(DR0 + i, d ? d[2] : 0, d ? d[3] + 0.25 + sin(t * 3 + i) * 0.12 : 0, d ? d[4] : 0, d ? 0.26 + 0.04 * sin(t * 6 + i) : 0, 13, d && d[1] ? 0.1 : 0.33); DYN[o + 10] = 3;
  }
}
function campShadow(dr) {
  for (let k = 0; k < 6; k++) if (VN[k]) dr(VILM[k], VN[k], VB + NEN * k);
  dr(IARA, NEN, CB + NEN); dr(GUNM, NEN, CB + NEN * 4); dr(LAUN, NEN, CB + NEN * 5); dr(ECOB, MAXP + 1, ER0);
}
function campDraw(dr) {
  for (let k = 0; k < 6; k++) if (VN[k]) dr(VILM[k], VN[k], VB + NEN * k);
  dr(IARA, NEN, CB + NEN); dr(BALL, NEN, CB + NEN * 3); dr(GUNM, NEN, CB + NEN * 4); dr(LAUN, NEN, CB + NEN * 5);
  dr(BALL, NND * 2, ND0); dr(TRC, NND, ND0 + NND * 2); dr(TRC, NBO, BO0); dr(BALL, MAXP + 2, EC0); dr(BALL, NDR, DR0); dr(ECOB, MAXP + 1, ER0);
}

// ---------------------------------------------------------------- menu: mode, role, chapter
// actions before joining open a short connection just to tell the server
function menuSend(m, reload) {
  if (online) { send(m); return; }
  if (!/^https?:$/.test(location.protocol)) return;
  const t = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  t.onopen = () => { t.send(JSON.stringify(m)); setTimeout(() => { t.close(); if (reload) location.reload(); }, 500); };
}
if (!SRVI) $('md').hidden = true; // opened as a file: no server, no campaign
$('md').querySelectorAll('button').forEach((b, i) => { if (i === MODE) b.className = 'on'; else b.onclick = () => menuSend({ t: 'mode', m: i }, true); });
const rlB = $('rl').querySelectorAll('button');
function setRole(i) {
  roleV = i; keep('miragemRole', i); rlB.forEach((b, j) => { b.className = j === i ? 'on' : ''; }); $('rd').textContent = ROLE_TXT[i];
  if (online) send({ t: 'role', r: i });
}
rlB.forEach((b, i) => { b.onclick = () => setRole(i); }); setRole(roleV);
if (SRVI && SRVI.chs) {
  const sel = $('cn');
  SRVI.chs.forEach((n, i) => { const op = document.createElement('option'); op.value = i; op.textContent = `${i + 1}. ${n}`; op.disabled = i > SRVI.max; sel.append(op); });
  sel.value = SRVI.ch;
  sel.onchange = () => { const n = +sel.value; menuSend({ t: 'chap', n }, !online && SRVI.chm[n] !== MAP); sel.blur(); };
  sel.addEventListener('keydown', (e) => e.stopPropagation());
}
$('fag').onclick = () => { $('fim').className = ''; menuSend({ t: 'chap', n: 0 }, !online && MAP !== 0); };
$('fok').onclick = () => { $('fim').className = ''; };

// draw the first frame and wait for the GPU to finish it (pipelines get compiled on first use) before the reveal
lookAt(...POSES[0]);
await say(ABYSS ? 'Acendendo as luzes do fundo…' : 'Deixando o sol entrar…', 1, 400);
render(); await Q.onSubmittedWorkDone();
setTimeout(keep, 15e3, 'miragemLoad', ''); // the load counts as survived after 15 s of frames
ui(true);
requestAnimationFrame((t) => { F[LAST] = t; requestAnimationFrame(frame); });
