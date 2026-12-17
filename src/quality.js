// ============================================================================
// quality level, chosen before anything is built
// ============================================================================
// LV: 0 High, 1 Medium, 2 Low. Medium and Low keep every 2nd / 4th leaf, glint and pebble and bake fewer shadows;
// Low also drops anti-aliasing and uses coarser meshes, cheaper filtering and fewer light shaft steps.
// localStorage.miragem = "level,pixels,detail". abyssalLoad is set while the world is built: still set on the next
// visit means that load crashed the tab, so this one runs a level lower.
const mob = matchMedia('(pointer:coarse)').matches, mem = navigator.deviceMemory;
const keep = (k, v) => { try { localStorage[k] = v; } catch {} };
let SV = [], LV, bad;
try { SV = (localStorage.miragem || '').split(','); bad = localStorage.miragemLoad; } catch {}
LV = SV[0] ? +SV[0] : mob ? (mem > 7 ? 1 : 2) : mem <= 4 ? 2 : 0;
if (bad && LV < 2) { SV = [++LV]; keep('miragem', LV); }
const THIN = 1 << LV, SHADOW = LV ? 2048 : 4096, AA = LV > 1 ? 1 : 4, WATER = LV > 1 ? 256 : 512, RAYN = LV > 1 ? 12 : 34;

// map: 0 desert, 1 D-Day beach, 2 the abyss (the canyons under the sea). MODE: 0 arena (versus), 1 campaign (co-op).
// Served by server.mjs, the server decides (/mapa) so every player gets the same; opened as a file, ?mapa=praia|abismo
let SRVI = null; // what the server said: map, mode, campaign chapters
const [MAP, MODE] = await (async () => {
  if (/^https?:$/.test(location.protocol)) try { const r = await fetch('/mapa', { cache: 'no-store' }); if (r.ok) { const j = await r.json(); SRVI = j; return [j.m | 0, j.mode | 0]; } } catch {}
  const q = new URLSearchParams(location.search).get('mapa');
  return [q === 'praia' ? 1 : q === 'abismo' ? 2 : 0, 0];
})();
const BEACH = MAP === 1, ABYSS = MAP === 2, CAMP = MODE === 1, DESERT = MAP === 0;
const M3 = (desert, beach, abyss) => (ABYSS ? abyss : BEACH ? beach : desert);
// the beach, sea toward -z and bluffs toward +z: sea level, the two draws (valleys up the bluff), casemates on the bluff
// edge (x, z, yaw), landing craft at the waterline (x, z, yaw), shell craters (x, z, radius)
const WL = -49.5;
const DRAWS = [[-58, 15], [48, 15]];
const BUNK = [[-25, 84, 0], [18, 86, 0.12], [72, 83, -0.15], [-92, 85, 0.1]];
const CRAFT = [[-72, -38, 0.25], [-18, -47, -0.12], [30, -36, 0.08], [95, -44, -0.3], [-118, -32, 0.4]];
const CRAT = [];
{ let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 22; i++) { const top = i > 13; CRAT.push([(r() * 2 - 1) * 125, top ? 95 + r() * 40 : -18 + r() * 52, 2.2 + r() * 2.2]); } }
const wf = (v) => (+v).toFixed(3);
// WGSL shared by the terrain density and the terrain shading
const W_BEACH = `
const WL = ${wf(WL)};
fn bxd(p: vec3f, h: vec3f) -> f32 { let q = abs(p) - h; return length(max(q, vec3f(0.))) + min(max(q.x, max(q.y, q.z)), 0.); }
fn rotY(p: vec3f, a: f32) -> vec3f { let c = cos(a); let s = sin(a); return vec3f(c * p.x - s * p.z, p.y, s * p.x + c * p.z); }
fn drawF(x: f32) -> f32 { return max(${DRAWS.map((d) => `ss(${wf(d[1])}, ${wf(d[1] * 0.45)}, abs(x - ${wf(d[0])}))`).join(', ')}); }
// 1 inside poured concrete or steel (casemates, sea wall, landing craft), for the shading
fn conc(p: vec3f) -> f32 {
  var o = bxd(p - vec3f(0., -45.2, 50.), vec3f(140., 1.3, .7)) + drawF(p.x) * 10.;
${BUNK.map((b) => `  o = min(o, bxd(rotY(p - vec3f(${wf(b[0])}, -25.1, ${wf(b[1])}), ${wf(b[2])}), vec3f(4.6, 2.4, 4.)));`).join('\n')}
${CRAFT.map((b) => `  o = min(o, bxd(rotY(p - vec3f(${wf(b[0])}, -49.9, ${wf(b[1])}), ${wf(b[2])}), vec3f(1.9, 1.2, 5.4)));`).join('\n')}
  return ss(.9, .25, o);
}
`;
