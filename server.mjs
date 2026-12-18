// Miragem LAN server: serves the game page and runs the match over WebSocket.
//   npm start            -> https://<this computer's IP>:8787 for everyone on the same network
// HTTPS because browsers only offer WebGPU to secure pages (localhost counts, http://192.168.x.x does not).
// The certificate is self-signed and made here (cert/), so each player accepts the browser's warning once.
//   PORT=9000 npm start  -> another port
// The server keeps health, kills, deaths and respawns. Each client checks its own shots and reports hits;
// the server only accepts a hit from a living player, on a living player, at a plausible distance and rate.
import https from 'node:https';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { readFileSync, existsSync, writeFileSync, mkdirSync, appendFileSync, statSync, createReadStream } from 'node:fs';
import selfsigned from 'selfsigned';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { makeCampaign, ROLES } from './campaign.mjs';
import { makeAuth, cleanName } from './auth.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// MODO=campanha npm start: the co-op story (up to 8 players); otherwise the arena (versus, up to 16)
const PORT = +process.env.PORT || 8787, RESPAWN = 3500;
let MODE = process.env.MODO === 'campanha' ? 1 : 0;
const maxP = () => (MODE ? 8 : 16);
// bullet damage [body, head] and the fastest rate (ms) a hit is accepted, per weapon: 0 rifle, 1 pistol
const GUNS = [{ body: 25, head: 80, rate: 70 }, { body: 34, head: 90, rate: 140 }];
// explosions: 0 guided missile, 1 grenade. Radius (m), damage at the centre, and the fastest rate (ms) one is accepted
const BOOMS = [{ r: 6, dmg: 150, rate: 900 }, { r: 7, dmg: 110, rate: 500 }];
const WNAME = ['rifle', 'pistola', 'míssil', 'granada'];
// everything printed also goes to server.log, with the time
const log = (...a) => { const s = a.join(' '); console.log(s); try { appendFileSync(path.join(here, 'server.log'), new Date().toISOString().slice(11, 19) + ' ' + s.trim() + '\n'); } catch {} };
const auth = makeAuth({ here, log });
const PAGES = { '/': 'index.html', '/index.html': 'index.html', '/dev.html': 'dev.html' };

// self-signed certificate for localhost and every local IPv4 address; made again when the addresses change
const ips = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4').map((a) => a.address).sort();
const cdir = path.join(here, 'cert'), cKey = path.join(cdir, 'key.pem'), cCrt = path.join(cdir, 'cert.pem'), cIps = path.join(cdir, 'ips.txt');
if (!existsSync(cCrt) || !existsSync(cKey) || !existsSync(cIps) || readFileSync(cIps, 'utf8') !== ips.join(',')) {
  const end = new Date(); end.setFullYear(end.getFullYear() + 5);
  const pems = await selfsigned.generate([{ name: 'commonName', value: 'Miragem LAN' }], { keySize: 2048, notAfterDate: end, extensions: [
    { name: 'basicConstraints', cA: false }, { name: 'keyUsage', digitalSignature: true, keyEncipherment: true }, { name: 'extKeyUsage', serverAuth: true },
    { name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, ...ips.map((ip) => ({ type: 7, ip }))] }] });
  mkdirSync(cdir, { recursive: true }); writeFileSync(cKey, pems.private); writeFileSync(cCrt, pems.cert); writeFileSync(cIps, ips.join(','));
  log('Certificado novo gerado em cert/');
}

// PLAIN=1: plain http on this computer only (localhost is a secure page too), for testing
const PLAIN = !!process.env.PLAIN, HOST = PLAIN ? '127.0.0.1' : '0.0.0.0';
const handler = (req, res) => {
  if (auth.handle(req, res)) return;
  if (req.url === '/mapa') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify({ m: MAPA, mode: MODE, ...camp.info() })); return; }
  const vo = /^\/vo\/([0-9a-f]{8})\.ogg$/.exec(req.url.split('?')[0]), vf = vo && path.join(here, 'vo', vo[1] + '.ogg');
  if (vf && existsSync(vf)) { res.writeHead(200, { 'content-type': 'audio/ogg', 'cache-control': 'public, max-age=604800' }); res.end(readFileSync(vf)); return; }
  // the opening video: streamed in pieces (Range), so it starts playing before it has all arrived
  if (req.url.split('?')[0] === '/abertura.mp4') {
    const mf = path.join(here, 'media', 'abertura.mp4');
    if (!existsSync(mf)) { res.writeHead(404); res.end(); return; }
    const size = statSync(mf).size, h = { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'cache-control': 'public, max-age=604800' };
    const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    let a = 0, b = size - 1;
    if (r) { a = r[1] ? +r[1] : size - +r[2]; if (r[1] && r[2]) b = Math.min(+r[2], size - 1); }
    if (r && (a < 0 || a > b || a >= size)) { res.writeHead(416, { 'content-range': `bytes */${size}` }); res.end(); return; }
    res.writeHead(r ? 206 : 200, { ...h, 'content-length': b - a + 1, ...(r ? { 'content-range': `bytes ${a}-${b}/${size}` } : {}) });
    if (req.method === 'HEAD') { res.end(); return; }
    createReadStream(mf, { start: a, end: b }).pipe(res);
    return;
  }
  const f = PAGES[req.url.split('?')[0]], file = f && path.join(here, f);
  if (!file || !existsSync(file)) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end(f ? `${f} não existe: rode "npm run build" primeiro.` : 'Não encontrado'); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(readFileSync(file));
};
const server = PLAIN ? http.createServer(handler) : https.createServer({ key: readFileSync(cKey), cert: readFileSync(cCrt) }, handler);

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 256 * 1024 });
const players = new Map();
let nextId = 1;
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const vec = (a) => Array.isArray(a) && a.length === 3 && a.every(fin) && a.every((v) => Math.abs(v) < 1e4);
const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
const raw = (s, except) => { for (const p of players.values()) if (p !== except && p.ready && p.ws.readyState === 1) p.ws.send(s); };
const all = (m, except) => raw(JSON.stringify(m), except);
// the map everyone plays (0 desert, 1 D-Day beach): MAPA=praia npm start, or the menu buttons switch it for all
let MAPA = { praia: 1, abismo: 2 }[process.env.MAPA] || 0;
const MAPNAME = ['Deserto', 'Praia (Dia D)', 'Abismo'];
const POSE_XZS = [[[10, 7], [50, 34], [-26, -100], [-55, -18], [10, -62], [3, 62]], [[0, -12], [-62, -4], [52, 2], [-25, 101], [20, 104], [76, 101]], [[10, 7], [50, 34], [-26, -100], [-55, -18], [10, -62], [3, 62]]];
function spawnAt(self) {
  const others = [...players.values()].filter((o) => o !== self && o.ready && o.alive);
  if (!others.length) return Math.random() * 6 | 0;
  const score = POSE_XZS[MAPA].map((q, i) => { const d = Math.min(...others.map((o) => Math.hypot(o.pos[0] - q[0], o.pos[2] - q[1]))); return [d < 14 ? 1e3 + d : d + Math.random() * 25, i]; });
  return score.sort((a, b) => a[0] - b[0])[0][1];
}

// p hurts v; a kill by your own explosion counts as a death without a point
function hurt(p, v, dmg, w, head) {
  v.hp = Math.max(0, v.hp - dmg);
  all({ t: 'hp', id: v.id, hp: v.hp });
  if (v.hp) return;
  v.alive = false; v.d++; if (v !== p) p.k++;
  all({ t: 'kill', k: p.id, v: v.id, head, w });
  log(v === p ? `  ${v.name} se explodiu` : `  ${p.name} abateu ${v.name} (${WNAME[w]}${head ? ', na cabeça' : ''})`);
  setTimeout(() => { if (players.get(v.id) === v) spawn(v); }, RESPAWN);
}

function spawn(p, at) {
  p.hp = p.mx; p.alive = true;
  all({ t: 'spawn', id: p.id, ...(at || (MODE ? camp.spawnFor(p) : { s: spawnAt(p) })) });
}
const setMap = (m) => { if (m === MAPA) return; MAPA = m; all({ t: 'map', m }); log(`Mapa trocado para ${MAPNAME[MAPA]}`); };
// enemies hurt players (campaign); the Sentinel role takes a fifth less
function damage(v, dmg, src) {
  if (!v.alive) return;
  v.hurtAt = Date.now();
  v.hp = Math.max(0, v.hp - Math.round(dmg * (v.role === 1 ? 0.8 : 1) * camp.dmgMul()));
  all({ t: 'hp', id: v.id, hp: v.hp });
  if (v.hp) return;
  v.alive = false; v.d++;
  all({ t: 'kill', k: 0, v: v.id, w: 4, en: src });
  log(`  ${v.name} caiu (${src})`);
  setTimeout(() => { if (players.get(v.id) === v && !v.alive) spawn(v); }, 6000);
}
const camp = makeCampaign({ players, all, raw, send, log, here, map: () => MAPA, setMap, damage, respawnAt: (p, at) => spawn(p, at) });
if (MODE) MAPA = camp.mapFor();

wss.on('connection', (ws, req) => {
  if (players.size >= maxP()) { send(ws, { t: 'full', n: maxP() }); ws.close(); return; }
  ws.isAlive = true; ws.on('pong', () => { ws.isAlive = true; });
  const acc = auth.user(req);
  const p = { id: nextId++, ws, name: 'Viajante', acc: acc && acc.sub, ready: false, pos: [0, -40, 0], yaw: 0, pitch: 0, hp: 100, alive: false, k: 0, d: 0, lastHit: 0, lastBoom: [0, 0], w: 0, pj: [], role: 0, mx: 100, u: 0 };
  players.set(p.id, p);
  ws.on('message', (data) => {
    let m; try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m !== 'object') return;
    // from the menu, also before joining: switch arena / campaign, pick a chapter
    if (m.t === 'mode' && (m.m === 0 || m.m === 1)) {
      if (m.m === MODE) return;
      MODE = m.m; log(`Modo trocado para ${MODE ? 'Campanha' : 'Arena'} por ${p.name}`);
      if (MODE && camp.mapFor() !== MAPA) MAPA = camp.mapFor();
      all({ t: 'map', m: MAPA }); return;
    }
    if (m.t === 'chap' && MODE) { camp.select(m.n); log(`Capítulo escolhido por ${p.name}: ${(m.n | 0) + 1}`); return; }
    if (m.t === 'hello' && !p.ready) {
      // conta Google: o nome dela; convidado: o nome digitado, que não pode ser o de uma conta
      if (acc) p.name = acc.nome;
      else { p.name = cleanName(m.name) || `Viajante ${p.id}`; if (auth.taken(p.name)) p.name = cleanName(p.name.slice(0, 15)) + '*'; }
      p.role = [0, 1, 2, 3].includes(m.role) ? m.role : 0; p.mx = MODE && p.role === 1 ? 150 : 100;
      p.ready = true; p.alive = true; p.hp = p.mx;
      const at = MODE ? camp.spawnFor(p) : { s: spawnAt(p) };
      send(ws, { t: 'welcome', id: p.id, name: p.name, conta: acc ? 1 : 0, ...at, mx: p.mx, m: MAPA, mode: MODE, l: [...players.values()].filter((o) => o !== p && o.ready).map((o) => [o.id, o.name]) });
      if (MODE) camp.welcome(p);
      all({ t: 'join', id: p.id, name: p.name }, p);
      log(`+ ${p.name} entrou ${acc ? '[Google]' : '[convidado]'} (${req.socket.remoteAddress})${MODE ? ' como ' + ROLES[p.role] : ''} · ${players.size} jogador(es)`);
    } else if (!p.ready) return;
    else if (m.t === 's' && vec(m.p) && fin(m.y) && fin(m.pi)) {
      p.pos = m.p; p.yaw = m.y; p.pitch = m.pi; p.w = m.w === 1 || m.w === 2 ? m.w : 0; p.u = m.u ? 1 : 0; p.ad = m.a ? 1 : 0;
      // missiles and grenades in flight: [kind, x, y, z, vx, vy, vz], at most 6
      p.pj = Array.isArray(m.pj) ? m.pj.slice(0, 6).filter((q) => Array.isArray(q) && q.length === 7 && q.every(fin) && (q[0] === 0 || q[0] === 1)) : [];
    }
    else if (m.t === 'shot' && p.alive && vec(m.o) && vec(m.e)) all({ t: 'shot', id: p.id, o: m.o, e: m.e, w: m.w === 1 || m.w === 2 ? m.w : 0 }, p);
    else if (m.t === 'ehit' && p.alive && MODE) {
      const now = Date.now(), w = m.w === 1 ? 1 : 0, g = GUNS[w];
      if (now - p.lastHit < g.rate) return;
      p.lastHit = now; camp.hit(p, m, g.body);
    }
    else if (m.t === 'eh' && p.alive && MODE && fin(m.d) && m.d > 0 && m.d <= 20) {
      const now = Date.now(); if (now - (p.lastEh || 0) < 90) return;
      p.lastEh = now; damage(p, m.d, ['Enxame', 'Sentinela', 'Rastreador', 'Colosso', 'Desligador', 'Eco Corrompido'][m.k] || 'inimigo');
    }
    else if (m.t === 'hm' && MODE) camp.setHM(m);
    else if (m.t === 'dbg' && PLAIN && MODE) { if (m.skip) camp.skip(); send(ws, { t: 'dbg', s: camp.step() }); }
    else if (m.t === 'emp' && MODE) camp.emp(p);
    else if (m.t === 'vote' && MODE) camp.vote(p, m.c);
    else if (m.t === 'role' && [0, 1, 2, 3].includes(m.r)) { p.role = m.r; p.mx = MODE && p.role === 1 ? 150 : 100; if (p.hp > p.mx) p.hp = p.mx; send(ws, { t: 'mx', mx: p.mx }); }
    else if (m.t === 'hit' && p.alive && !MODE) {
      const v = players.get(m.id), now = Date.now(), w = m.w === 1 ? 1 : 0, g = GUNS[w];
      if (!v || v === p || !v.alive || now - p.lastHit < g.rate) return;
      if (Math.hypot(v.pos[0] - p.pos[0], v.pos[1] - p.pos[1], v.pos[2] - p.pos[2]) > 240) return;
      p.lastHit = now;
      hurt(p, v, m.head ? g.head : g.body, w, m.head ? 1 : 0);
    }
    else if (m.t === 'map' && !MODE && (m.m === 0 || m.m === 1 || m.m === 2) && m.m !== MAPA) {
      // everyone reloads into the new map; the scores start over
      MAPA = m.m; all({ t: 'map', m: MAPA }); log(`Mapa trocado para ${MAPNAME[MAPA]} por ${p.name}`);
    }
    else if (m.t === 'boom' && vec(m.p) && (m.k === 0 || m.k === 1)) {
      // a grenade thrown just before dying still goes off, so the thrower need not be alive
      const b = BOOMS[m.k], now = Date.now();
      if (now - p.lastBoom[m.k] < b.rate || Math.hypot(m.p[0] - p.pos[0], m.p[1] - p.pos[1], m.p[2] - p.pos[2]) > 330) return;
      p.lastBoom[m.k] = now;
      all({ t: 'boom', id: p.id, k: m.k, p: m.p }, p);
      if (MODE) camp.boom(p, b, m.p);
      for (const v of players.values()) {
        if (!v.ready || !v.alive || (MODE && v !== p)) continue;
        const d = Math.hypot(v.pos[0] - m.p[0], v.pos[1] - 0.8 - m.p[1], v.pos[2] - m.p[2]);
        if (d >= b.r) continue;
        const dmg = Math.round(b.dmg * (1 - d / b.r) * (v === p ? 0.5 : 1));
        if (dmg > 0) hurt(p, v, dmg, 2 + m.k, 0);
      }
    }
  });
  ws.on('error', (e) => log(`! erro na conexão de ${p.name}: ${e.message}`));
  ws.on('close', (code) => {
    players.delete(p.id);
    if (p.ready) { all({ t: 'leave', id: p.id }); log(`- ${p.name} saiu (código ${code}) · ${players.size} jogador(es)`); }
  });
});

// every 10 s: drop connections that stopped answering (a closed laptop, a lost Wi-Fi)
setInterval(() => { for (const c of wss.clients) { if (!c.isAlive) { c.terminate(); continue; } c.isAlive = false; c.ping(); } }, 10000);

// 20 times a second: everyone's position, health and score
// 10 times a second: the campaign (enemies, objectives)
// focus: while every living player in the campaign aims, the fight runs at half speed (eased so it never snaps)
let TS = 1;
setInterval(() => { if (MODE) try { const ps = [...players.values()].filter((p) => p.ready && p.alive); const tg = ps.length && ps.every((p) => p.ad) ? 0.5 : 1; TS += (tg - TS) * 0.4; if (Math.abs(TS - 1) < 0.01) TS = 1; camp.tick(0.1 * TS); } catch (e) { log('! erro na campanha: ' + e.stack); } }, 100);

setInterval(() => {
  if (!players.size) return;
  all({ t: 'st', ts: Math.round(TS * 100) / 100, l: [...players.values()].filter((p) => p.ready).map((p) => [p.id, p.pos[0], p.pos[1], p.pos[2], p.yaw, p.pitch, p.hp, p.alive ? 1 : 0, p.k, p.d, p.name, p.w, p.pj]) });
}, 50);

server.listen(PORT, HOST, () => {
  if (PLAIN) { log(`Modo de teste: http://localhost:${PORT} (só neste computador) · ${MODE ? 'campanha' : 'arena'}`); return; }
  log(`\nModo: ${MODE ? 'Campanha Nova Aurora (até 8 jogadores)' : 'Arena (até 16 jogadores)'} · Mapa: ${MAPNAME[MAPA]}`);
  log(`\nMiragem rodando na porta ${PORT}. Endereços para os jogadores da rede local:\n`);
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) log(`   https://${a.address}:${PORT}`);
  log(`   https://localhost:${PORT}   (neste computador)\n`);
  log('Na primeira vez o navegador avisa que a conexão não é particular: clique em Avançado e depois em Continuar.\n');
});
