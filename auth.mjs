// Contas: entrar com Google (OAuth 2.0 + PKCE) ou jogar como convidado, só com um nome.
// Ligado quando GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET existem; sem eles o jogo segue como antes (só nome).
//   GOOGLE_REDIRECT_URI  endereço de retorno cadastrado no Google (padrão: https://<host>/auth/google/callback)
//   DADOS                pasta das contas e da chave de sessão (padrão: a pasta do servidor)
// Guarda por conta só o identificador do Google, o nome de jogo, o e-mail verificado e as datas.
import crypto from 'node:crypto';
import path from 'node:path';
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth', TOKEN = 'https://oauth2.googleapis.com/token', INFO = 'https://openidconnect.googleapis.com/v1/userinfo';
const DAY = 86400, SESS = 180 * DAY, FLOW = 900;
const b64 = (b) => Buffer.from(b).toString('base64url');
export const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16).trim();

export function makeAuth({ here, log }) {
  const dir = process.env.DADOS || here;
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'contas.json'), keyFile = path.join(dir, '.segredo');
  const CID = process.env.GOOGLE_CLIENT_ID || '', CSEC = process.env.GOOGLE_CLIENT_SECRET || '', RURI = process.env.GOOGLE_REDIRECT_URI || '';
  const enabled = !!(CID && CSEC);
  // chave das sessões: criada uma vez e guardada junto das contas, assim os logins sobrevivem a atualizações
  let key = process.env.MIRAGEM_SECRET || '';
  if (!key) {
    if (!existsSync(keyFile)) writeFileSync(keyFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
    key = readFileSync(keyFile, 'utf8').trim();
  }
  let acc = {};
  try { if (existsSync(file)) acc = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { log('! contas.json ilegível, nada foi sobrescrito: ' + e.message); throw e; }
  const save = () => { const t = file + '.tmp'; writeFileSync(t, JSON.stringify(acc, null, 1), { mode: 0o600 }); renameSync(t, file); };

  const mac = (v) => crypto.createHmac('sha256', key).update(v).digest('base64url');
  const sign = (v) => b64(v) + '.' + mac(v);
  const unsign = (s) => {
    const [a, m] = String(s || '').split('.'); if (!a || !m) return null;
    const v = Buffer.from(a, 'base64url').toString('utf8'), e = Buffer.from(mac(v)), g = Buffer.from(m);
    return e.length === g.length && crypto.timingSafeEqual(e, g) ? v : null;
  };
  const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p.length >= 2).map(([k, ...v]) => [k, v.join('=')]));
  const cookie = (n, v, age, p = '/') => `${n}=${v}; Path=${p}; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;
  const now = () => Math.floor(Date.now() / 1000);

  // a conta da sessão (cookie assinado "sub|expira"), ou null
  function user(req) {
    const v = unsign(cookies(req).mg_s); if (!v) return null;
    const [sub, exp] = v.split('|'); if (!(+exp > now())) return null;
    return acc[sub] ? { sub, ...acc[sub] } : null;
  }
  // nomes de contas não podem ser usados por convidados
  const taken = (name, sub) => { const n = name.toLowerCase(); return Object.entries(acc).some(([s, a]) => s !== sub && a.nome.toLowerCase() === n); };
  const sameSite = (req) => { const o = req.headers.origin; try { return !o || new URL(o).host === req.headers.host; } catch { return false; } };
  const json = (res, code, o, extra = {}) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra }); res.end(JSON.stringify(o)); };
  const go = (res, to, set) => { res.writeHead(302, { location: to, 'cache-control': 'no-store', ...(set ? { 'set-cookie': set } : {}) }); res.end(); };
  const body = (req) => new Promise((ok) => { let s = ''; req.on('data', (c) => { s += c; if (s.length > 2048) req.destroy(); }); req.on('end', () => { try { ok(JSON.parse(s)); } catch { ok(null); } }); req.on('error', () => ok(null)); });
  const redirectUri = (req) => RURI || `https://${req.headers.host}/auth/google/callback`;

  async function callback(req, res, q) {
    const fail = (why) => { log('! login Google recusado: ' + why); go(res, '/?login=erro', cookie('mg_oa', '', 0, '/auth')); };
    const fl = unsign(cookies(req).mg_oa); if (!fl) return fail('sem estado (cookie expirou ou foi bloqueado)');
    let f; try { f = JSON.parse(fl); } catch { return fail('estado inválido'); }
    if (q.get('error')) return go(res, '/?login=cancelado', cookie('mg_oa', '', 0, '/auth'));
    const st = Buffer.from(q.get('state') || ''), fs = Buffer.from(f.s);
    if (f.e < now() || st.length !== fs.length || !crypto.timingSafeEqual(st, fs) || !q.get('code')) return fail('estado não confere');
    try {
      const tr = await fetch(TOKEN, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(10000),
        body: new URLSearchParams({ code: q.get('code'), client_id: CID, client_secret: CSEC, redirect_uri: redirectUri(req), grant_type: 'authorization_code', code_verifier: f.v }) });
      const tk = await tr.json(); if (!tr.ok || !tk.access_token) return fail('troca do código: ' + (tk.error || tr.status));
      const ir = await fetch(INFO, { headers: { authorization: 'Bearer ' + tk.access_token }, signal: AbortSignal.timeout(10000) });
      const info = await ir.json(); if (!ir.ok || !info.sub) return fail('perfil: ' + ir.status);
      const sub = String(info.sub), ok = info.email_verified === true || info.email_verified === 'true';
      const a = acc[sub];
      if (a) { a.ultimo = new Date().toISOString(); if (ok && info.email) a.email = String(info.email).slice(0, 254); }
      else {
        let nome = cleanName(info.given_name || info.name || (info.email || '').split('@')[0]) || 'Viajante';
        if (taken(nome, sub)) nome = cleanName(nome.slice(0, 12) + ' ' + (Object.keys(acc).length + 1));
        acc[sub] = { nome, email: ok && info.email ? String(info.email).slice(0, 254) : '', criado: new Date().toISOString(), ultimo: new Date().toISOString() };
        log(`* conta nova: ${nome}`);
      }
      save();
      const exp = now() + SESS;
      go(res, f.n || '/', [cookie('mg_s', sign(`${sub}|${exp}`), SESS), cookie('mg_oa', '', 0, '/auth')]);
    } catch (e) { fail(e.name === 'TimeoutError' ? 'Google não respondeu' : e.message); }
  }

  // true quando o pedido era de /auth/...
  function handle(req, res) {
    const u = new URL(req.url, 'https://x'), p = u.pathname;
    if (!p.startsWith('/auth/')) return false;
    if (p === '/auth/me' && req.method === 'GET') { const a = user(req); json(res, 200, { google: enabled, conta: a ? { nome: a.nome } : null }); return true; }
    if (p === '/auth/google' && req.method === 'GET') {
      if (!enabled) { go(res, '/?login=indisponivel'); return true; }
      const s = b64(crypto.randomBytes(24)), v = b64(crypto.randomBytes(48));
      const q = new URLSearchParams({ client_id: CID, redirect_uri: redirectUri(req), response_type: 'code', scope: 'openid email profile', state: s,
        code_challenge: crypto.createHash('sha256').update(v).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account' });
      go(res, AUTH + '?' + q, cookie('mg_oa', sign(JSON.stringify({ s, v, e: now() + FLOW, n: '/' })), FLOW, '/auth'));
      return true;
    }
    if (p === '/auth/google/callback' && req.method === 'GET') { callback(req, res, u.searchParams); return true; }
    if (p === '/auth/sair' && req.method === 'POST') {
      if (!sameSite(req)) { json(res, 403, { erro: 'origem' }); return true; }
      json(res, 200, { ok: 1 }, { 'set-cookie': cookie('mg_s', '', 0) }); return true;
    }
    if (p === '/auth/nome' && req.method === 'POST') {
      const a = user(req);
      if (!a || !sameSite(req)) { json(res, 403, { erro: 'Entre com a conta Google para mudar o nome.' }); return true; }
      body(req).then((b) => {
        const n = cleanName(b && b.nome);
        if (!n) return json(res, 400, { erro: 'Nome vazio.' });
        if (taken(n, a.sub)) return json(res, 409, { erro: 'Esse nome já é de outra conta.' });
        if (acc[a.sub].nome !== n) { log(`* ${acc[a.sub].nome} agora se chama ${n}`); acc[a.sub].nome = n; save(); }
        json(res, 200, { nome: n });
      });
      return true;
    }
    json(res, 404, { erro: 'não encontrado' }); return true;
  }
  if (enabled) log('Login com Google ligado'); 
  return { handle, user, taken, enabled };
}
