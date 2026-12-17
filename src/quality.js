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
const THIN = 1 << LV, SHADOW = LV ? 2048 : 4096, DSH = LV > 1 ? 1 : LV ? 1024 : 2048, AA = LV > 1 ? 1 : 4, WATER = LV > 1 ? 256 : 512, RAYN = LV > 1 ? 12 : 34;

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

// ---------------------------------------------------------------- Terra Firme (map 0): the biomes around the desert
// [x, z, full radius, edge radius, name]: rural valley, mountains, forest, mangrove, ruined city. The savanna is the
// band west of the canyon; whatever is left is the Silicon Desert. Borders are warped so they never look like circles.
// KEEP IN SYNC with BIO in story.mjs (the server uses it for roaming patrols).
const BIO = DESERT ? [[76, -88, 34, 60, 'Vale da Colheita'], [-12, -124, 36, 62, 'Serra do Cume'], [-92, -80, 34, 58, 'Mata Fechada'],
  [-90, 84, 34, 58, 'Manguezal'], [55, 98, 36, 62, 'Cidade em Ruínas']] : [];
const BIOV = new Float32Array(8); // r m f g c s d md: rural, mountain, forest, mangrove, city, savanna, desert, mountain distance
function bioJS(x, z) {
  const B = BIOV; B.fill(0); B[6] = 1; B[7] = 1e3;
  if (!DESERT) return B;
  const wx = x + 8 * Math.sin(z * 0.05) + 5 * Math.sin(z * 0.13 + 1), wz = z + 8 * Math.sin(x * 0.05 + 2) + 5 * Math.sin(x * 0.11);
  let t = 0;
  for (let i = 0; i < 5; i++) { const b = BIO[i], d = Math.hypot(wx - b[0], wz - b[1]); B[i] = sstep(b[3], b[2], d); t += B[i]; if (i === 1) B[7] = d; }
  if (t > 1) { for (let i = 0; i < 5; i++) B[i] /= t; t = 1; }
  B[5] = sstep(-70, -102, wx) * sstep(64, 40, Math.abs(z)) * (1 - t);
  B[6] = Math.max(0, 1 - t - B[5]);
  return B;
}
const bioName = (x, z, prev) => {
  if (BEACH) return 'Costa Partida';
  if (ABYSS) return 'O Abismo';
  const B = bioJS(x, z); let k = 6, v = B[6];
  for (let i = 0; i < 6; i++) if (B[i] > v) { v = B[i]; k = i; }
  const nm = (i) => (i < 5 ? BIO[i][4] : i === 5 ? 'Savana Dourada' : 'Deserto de Silício');
  // a little hysteresis so walking along a border does not flicker the name
  if (prev && prev !== nm(k)) for (let i = 0; i < 7; i++) if (nm(i) === prev && B[i] > v - 0.2) return prev;
  return nm(k);
};
// rural valley buildings: houses [x, z, yaw, half width, half depth, wall top], silos [x, z, radius, top]
const HOUSES = [[56, -80, 0.1, 3, 4, -42.1], [66, -69, 0.15, 3, 4.2, -42.1], [88, -69, -0.2, 3.2, 4, -42], [99, -93, 1.4, 3, 4, -42.2],
  [71, -117, 0.35, 3, 4, -42.1], [101, -106, 1.2, 3.2, 4.4, -42], [51, -94, 1.6, 3, 4, -42.1], [62, -125, 0.3, 4.6, 6.6, -40.2]];
const SILOS = [[106, -80, 2.6, -33.5], [110, -87, 2.2, -35.5]];
// ruined city: towers [x, z, half x, half z, top, yaw], wrecked cars [x, z, yaw]
const TOWERS = [[30, 74, 5, 6, -22, 0.05], [30, 92, 5, 5, -30, 0], [28, 112, 6, 5, -18, -0.05], [40, 128, 5, 5, -26, 0.1], [64, 120, 6, 5, -20, 0],
  [78, 110, 5, 6, -34, 0.05], [84, 88, 6, 5, -24, 0], [80, 68, 5, 6, -16, -0.1], [64, 60, 6, 5, -28, 0], [44, 56, 5, 5, -20, 0.05],
  [94, 100, 4, 6, -30, 0], [14, 98, 4, 5, -25, 0.08]];
const CARS = [[46, 84, 0.3], [60, 108, 1.9], [38, 100, 1.5], [70, 80, 2.6], [52, 72, 0.1], [22, 84, 1.7], [72, 96, 0.9], [48, 116, 2.2], [88, 76, 1.2], [36, 66, 2.9]];
// WGSL: the biome weights, shared by the terrain density and the terrain shading
const W_BIO = `
struct Bio { r: f32, m: f32, f: f32, g: f32, c: f32, s: f32, d: f32, md: f32 };
fn bio(p: vec2f) -> Bio {
${DESERT ? `  let wx = p.x + 8. * sin(p.y * .05) + 5. * sin(p.y * .13 + 1.); let wz = p.y + 8. * sin(p.x * .05 + 2.) + 5. * sin(p.x * .11);
  let md = length(vec2f(wx - ${wf(BIO[1][0])}, wz - ${wf(BIO[1][1])}));
  var b = Bio(${BIO.map((b, i) => i === 1 ? `ss(${wf(b[3])}, ${wf(b[2])}, md)` : `ss(${wf(b[3])}, ${wf(b[2])}, length(vec2f(wx - ${wf(b[0])}, wz - ${wf(b[1])})))`).join(', ')}, 0., 0., md);
  var t = b.r + b.m + b.f + b.g + b.c;
  if (t > 1.) { b.r /= t; b.m /= t; b.f /= t; b.g /= t; b.c /= t; t = 1.; }
  b.s = ss(-70., -102., wx) * ss(64., 40., abs(p.y)) * (1. - t);
  b.d = max(0., 1. - t - b.s);
  return b;` : '  return Bio(0., 0., 0., 0., 0., 0., 1., 1e3);'}
}
`;
// WGSL: the buildings, as distances (negative inside), only on Terra Firme
const W_BLD = !DESERT ? '' : `
fn bxB(p: vec3f, h: vec3f) -> f32 { let q = abs(p) - h; return length(max(q, vec3f(0.))) + min(max(q.x, max(q.y, q.z)), 0.); }
fn rotB(p: vec3f, a: f32) -> vec3f { let c = cos(a); let s = sin(a); return vec3f(c * p.x - s * p.z, p.y, s * p.x + c * p.z); }
// whitewashed farmhouse with a gable roof (the barn is a big one)
fn house(r: vec3f, hw: f32, hd: f32, top: f32) -> f32 {
  let roof = (r.y - top - .7 * (hw + .4 - abs(r.x))) * .82;
  return max(max(abs(r.x) - hw, abs(r.z) - hd - .3 * step(top, r.y)), max(-49. - r.y, roof));
}
fn rural(p: vec3f) -> f32 {
  var o = 1e3;
${HOUSES.map((h) => `  o = min(o, house(rotB(p - vec3f(${wf(h[0])}, 0., ${wf(h[1])}), ${wf(h[2])}), ${wf(h[3])}, ${wf(h[4])}, ${wf(h[5])}));`).join('\n')}
${SILOS.map((s) => `  { let r = p - vec3f(${wf(s[0])}, 0., ${wf(s[1])}); o = min(o, min(max(length(r.xz) - ${wf(s[2])}, max(-49. - r.y, r.y - ${wf(s[3])})), length(r - vec3f(0., ${wf(s[3])}, 0.)) - ${wf(s[2])})); }`).join('\n')}
  return o;
}
// concrete towers with rows of windows and broken tops, burnt-out cars in the streets
fn tower(r: vec3f, h: vec3f, top: f32, s: f32) -> f32 {
  var f = bxB(r - vec3f(0., -49. + h.y, 0.), h);
  f = max(f, r.y - (top - 6. * vn(vec3f(r.xz * .32, s)) - 2. * ss(.3, 1., r.x / h.x + .4 * sin(s * 3.))));
  let wv = max(abs(fract(r.y / 3.3) - .5) * 3.3 - .75, abs(fract((r.x + r.z) / 2.6 + .5) - .5) * 2.6 - .62);
  return max(f, min(-wv, f + .8));
}
fn city(p: vec3f) -> f32 {
  var o = 1e3;
${TOWERS.map((t, i) => `  o = min(o, tower(rotB(p - vec3f(${wf(t[0])}, 0., ${wf(t[1])}), ${wf(t[5])}), vec3f(${wf(t[2])}, ${wf((t[4] + 49) / 2)}, ${wf(t[3])}), ${wf(t[4])}, ${i}.));`).join('\n')}
${CARS.map((c) => `  { let r = rotB(p - vec3f(${wf(c[0])}, -45.3, ${wf(c[1])}), ${wf(c[2])}); o = min(o, min(bxB(r - vec3f(0., .25, 0.), vec3f(.95, .55, 2.1)), bxB(r - vec3f(0., .95, -.2), vec3f(.8, .4, 1.)))); }`).join('\n')}
  return o;
}
`;
