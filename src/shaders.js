// ============================================================================
// WGSL sources
// ============================================================================

const W_NOISE = /*wgsl*/`
fn ss(a: f32, b: f32, x: f32) -> f32 { let t = clamp((x - a) / (b - a), 0., 1.); return t * t * (3. - 2. * t); }
fn h31(p: vec3f) -> f32 { var q = fract(p * vec3f(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn h33(p: vec3f) -> vec3f { var q = fract(p * vec3f(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yxx) * q.zyx); }
fn vn(p: vec3f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3. - 2. * f);
  return mix(mix(mix(h31(i), h31(i + vec3f(1., 0., 0.)), u.x), mix(h31(i + vec3f(0., 1., 0.)), h31(i + vec3f(1., 1., 0.)), u.x), u.y),
             mix(mix(h31(i + vec3f(0., 0., 1.)), h31(i + vec3f(1., 0., 1.)), u.x), mix(h31(i + vec3f(0., 1., 1.)), h31(i + vec3f(1., 1., 1.)), u.x), u.y), u.z);
}
fn fbm(p: vec3f, n: i32) -> f32 {
  var a = .5; var s = 0.; var q = p;
  for (var i = 0; i < n; i++) { s += a * vn(q); q = q * 2.03 + vec3f(17.1, 31.7, 5.3); a *= .5; }
  return s / (1. - 2. * a);
}
fn wor(p: vec3f) -> f32 {
  let i = floor(p); let f = fract(p); var d = 9.;
  for (var x = -1; x <= 1; x++) { for (var y = -1; y <= 1; y++) { for (var z = -1; z <= 1; z++) {
    let o = vec3f(f32(x), f32(y), f32(z)); let r = o + h33(i + o) - f; d = min(d, dot(r, r));
  } } }
  return sqrt(d);
}
`;

// ---------------------------------------------------------------- terrain density (compute)
const W_DENS = W_NOISE + /*wgsl*/`
struct U { n: vec4u, o: vec4f, c: vec4u };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read_write> D: array<f32>;
@group(0) @binding(2) var<storage, read> P: array<vec4f>;
${W_BIO}fn smax(a: f32, b: f32, k: f32) -> f32 { let h = max(k - abs(a - b), 0.) / k; return max(a, b) + h * h * k * .25; }
fn smin(a: f32, b: f32, k: f32) -> f32 { return -smax(-a, -b, k); }
fn seg2(p: vec2f, a: vec2f, b: vec2f) -> f32 { let pa = p - a; let ba = b - a; let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0., 1.); return length(pa - ba * h); }
fn seg3(p: vec3f, a: vec3f, b: vec3f) -> f32 { let pa = p - a; let ba = b - a; let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0., 1.); return length(pa - ba * h); }
${W_BLD}fn densD(p: vec3f) -> f32 {
  let w = vec3f(fbm(p * .04 + 11., 3), fbm(p * .04 + 47., 3), fbm(p * .04 + 83., 3)) - .5;
  let q = p + w * vec3f(15., 6., 15.);
  let bi = bio(p.xz);
  // farmland, city and mangrove are flat; the mangrove sits lower, wet mud cut by shallow channels
  let flat = min(1., bi.r + bi.c + bi.g); let nomesa = min(1., flat + bi.f);
  let g0r = -45.5 + 7. * (fbm(vec3f(q.xz * .011, 3.), 4) - .5) + 1.6 * (fbm(vec3f(q.xz * .07, 9.), 3) - .5);
  let gfl = -45.3 + .5 * (fbm(vec3f(q.xz * .05, 21.), 2) - .5) - bi.g * (1.1 + 1.1 * ss(.5, .62, fbm(vec3f(q.xz * .045, 23.), 3)));
  let g0 = mix(g0r, gfl, flat);
  let tn = 3. * (fbm(vec3f(q.xz * .09, 2.), 3) - .5);
  var dm = -1e3; var de = 1e3;
  var k = 0u;
  for (var i = 0u; i < u.c.x; i++) {
    let a = P[k]; let b = P[k + 1u]; k += 2u;
    let yr = clamp((p.y - g0) / (b.y - g0), 0., 1.3);
    var e = seg2(q.xz, a.xy, a.zw) - b.x;
    e -= b.z * ss(.3, .92, yr) + 3. * (1. - yr) * (1. - yr) - b.w * ss(.0, .5, yr) * (1. - ss(.5, 1., yr));
    dm = smax(dm, smin(-e, b.y + tn - p.y, 3.), 2.5);
    de = min(de, e);
  }
  dm -= 90. * nomesa; de += 90. * nomesa;
  var clr = 0.;
  let kc = (u.c.x + u.c.y + u.c.z) * 2u;
  for (var i = 0u; i < u.c.w; i++) {
    let a = P[kc + i * 2u]; let b = P[kc + i * 2u + 1u];
    clr = max(clr, 1. - ss(0., b.y, seg2(q.xz, a.xy, a.zw) - b.x));
  }
  let rad = length(p.xz) + w.x * 14.;
  let n = fbm(vec3f(q.xz * .0125, 1.7), 4);
  let ring = ss(156., 172., rad);
  let sv = bi.s;
  let plat = max(ss(.5, .565, n) * (1. - clr) * (1. - sv) * (1. - nomesa) * (1. - bi.m), ring);
  let th = g0 + plat * mix(26. + 17. * fbm(vec3f(q.xz * .03, 5.), 2), 60., ring);
  var d = smax(g0 + 4.5 * ss(10., 0., de) + sv * 2.2 * (fbm(vec3f(q.xz * .025, 13.), 2) - .5) - p.y, dm, 3.);
  d = smax(d, (th - p.y) * .7, 3.);
  if (bi.m > .001) {
    // Serra do Cume: a ridge of peaks around a flat summit where the antenna stands
    let mt = ss(64., 13., bi.md);
    let mh = 33. * mt * sqrt(mt) + 9. * ss(62., 22., bi.md) * (fbm(vec3f(q.xz * .03, 31.), 3) - .5) * ss(13., 22., bi.md);
    d = smax(d, (g0 + mh * min(1., bi.m * 1.6) - p.y) * .75, 4.);
  }
  k = u.c.x * 2u;
  for (var i = 0u; i < u.c.y; i++) {
    let a = P[k]; let b = P[k + 1u]; k += 2u;
    var r = p + w * 3. - a.xyz;
    let cs = cos(a.w); let sn = sin(a.w);
    r = vec3f(cs * r.x + sn * r.z, r.y / b.z, -sn * r.x + cs * r.z);
    d = smax(d, b.y - length(vec2f(length(r.xy) - b.x, r.z)), 1.5);
  }
  let hg = p.y - g0;
  let rk = mix(.25, 1., ss(.5, 5., hg)) * (1. - .85 * flat);
  d += rk * ((.5 - wor(p * .17 + w * 2.)) * 3.4 + (.5 - wor(p * .41 + 7.)) * 1.3 + (fbm(p * .3, 3) - .5) * 2.2);
  d += rk * 2.2 * (abs(fract(p.y * .21 + w.y * 2.2) - .5) - .25);
  for (var i = 0u; i < u.c.z; i++) {
    let a = P[k]; let b = P[k + 1u]; k += 2u;
    d = smin(d, seg3(p + w * 2., a.xyz, b.xyz) - a.w, 2.);
  }
${DESERT ? `  if (bi.r > .01 && p.y < -30.) { d = max(d, -rural(p)); }
  if (bi.c > .01 && p.y < -12.) {
    // rubble heaps along the streets, then the buildings
    d = max(d, (-45.6 + 1.8 * ss(.55, .8, fbm(vec3f(p.xz * .08, 41.), 3)) * bi.c - p.y) * .8);
    d = max(d, -city(p));
  }` : ''}
  return min(d, 3. - p.y);
}
${BEACH ? W_BEACH + `
// the beach height at (x, z): sea floor, sand rising to a shingle bank, then the bluffs (lower ramps in the draws)
fn gnd(x: f32, z: f32, n1: f32, n2: f32) -> f32 {
  let sea = -51.7 + .4 * n2;
  let beach = -51.1 + (z + 55.) * .055 + .35 * n2 + 1.1 * ss(32., 38., z) * ss(46., 40., z);
  var g = mix(sea, beach, ss(-80., -55., z));
  let s = mix(ss(60., 80., z + n1 * 10.), ss(54., 125., z), drawF(x));
  var fl = 0.;
${BUNK.map((b) => `  fl = max(fl, ss(13., 8., length(vec2f(x - ${wf(b[0])}, z - ${wf(b[1])}))));`).join('\n')}
  let top = mix(-27.5 + 3.5 * n1 + 2. * n2, -27., fl);
  return max(g, mix(-60., mix(-45.6, top, s), ss(40., 52., z)));
}
fn densB(p: vec3f) -> f32 {
  let w = vec3f(fbm(p * .03 + 11., 3), fbm(p * .03 + 47., 3), 0.) - .5;
  let qx = p.x + w.x * 6.; let qz = p.z + w.y * 6.;
  let n1 = fbm(vec3f(qx * .02, 3., qz * .02), 3) - .5; let n2 = fbm(vec3f(qx * .09, 7., qz * .09), 3) - .5;
  let rad = length(p.xz);
  let gh = max(gnd(qx, qz, n1, n2), mix(-60., -8. + 6. * n1, ss(146., 162., rad) * ss(-40., -15., p.z)));
  var d = gh - p.y;
  // broken rock on the bluff faces and the side walls
  let rk = ss(-45.5, -43., p.y) * max(ss(56., 68., qz) * (1. - drawF(qx) * .7), ss(140., 152., rad) * ss(-40., -15., p.z));
  d += rk * ((.5 - wor(p * .2 + w * 2.)) * 2.6 + (fbm(p * .35, 3) - .5) * 1.8);
  // sea wall with gaps at the draws, casemates (hollow, a firing slit toward the sea, a door at the back),
  // landing craft (open top, ramp down toward the beach) and shell craters
  d = max(d, -(bxd(p - vec3f(0., -45.2, 50.), vec3f(140., 1.3, .7)) + drawF(p.x) * 10.));
  var hole = 1e3;
${BUNK.map((b) => `  { let r = rotY(p - vec3f(${wf(b[0])}, -25.1, ${wf(b[1])}), ${wf(b[2])}); d = max(d, -bxd(r, vec3f(4.6, 2.4, 4.)));
    hole = min(hole, min(bxd(r - vec3f(0., -.4, 0.), vec3f(3.4, 1.4, 2.8)), min(bxd(r - vec3f(0., .1, -3.6), vec3f(2.6, .45, 1.)), bxd(r - vec3f(2., -.75, 3.6), vec3f(.8, 1.05, .9))))); }`).join('\n')}
${CRAFT.map((b) => `  { let r = rotY(p - vec3f(${wf(b[0])}, -49.9, ${wf(b[1])}), ${wf(b[2])}); d = max(d, -bxd(r, vec3f(1.9, 1.2, 5.4)));
    hole = min(hole, min(bxd(r - vec3f(0., .55, -.3), vec3f(1.1, 1.2, 4.6)), bxd(r - vec3f(0., .5, 5.3), vec3f(1.1, 1.2, .5)))); }`).join('\n')}
${CRAT.map((c) => `  hole = min(hole, length(p - vec3f(${wf(c[0])}, gnd(${wf(c[0])}, ${wf(c[1])}, 0., 0.) + ${wf(c[2] * 0.3)}, ${wf(c[1])})) - ${wf(c[2])});`).join('\n')}
  d = min(d, hole) + P[0].x * 0.;
  return min(d, 3. - p.y);
}
` : ''}
@compute @workgroup_size(4, 4, 4) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= u.n.xyz)) { return; }
  var d = ${BEACH ? 'densB' : 'densD'}(u.o.xyz + vec3f(id) * u.o.w);
  if (id.x == 0u || id.z == 0u || id.x == u.n.x - 1u || id.z == u.n.z - 1u || id.y == u.n.y - 1u) { d = -1.; }
  D[id.x + u.n.x * (id.y + u.n.y * id.z)] = d;
}
`;

// ---------------------------------------------------------------- fullscreen helpers
const W_FS = /*wgsl*/`
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i32(i & 1u) * 4 - 1), f32(i32(i >> 1u) * 4 - 1), 0., 1.); }
`;

// rock detail texture (tileable): rg = slope, b = height, a = mottling
const W_DETAIL = W_NOISE + W_FS + /*wgsl*/`
fn hp(p: vec2f, per: f32) -> f32 { return h31(vec3f(p - per * floor(p / per), per)); }
fn tn(p: vec2f, per: f32) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3. - 2. * f);
  return mix(mix(hp(i, per), hp(i + vec2f(1., 0.), per), u.x), mix(hp(i + vec2f(0., 1.), per), hp(i + vec2f(1., 1.), per), u.x), u.y);
}
fn tf(uv: vec2f, per: f32, n: i32) -> f32 { var a = .5; var s = 0.; var pr = per; for (var i = 0; i < n; i++) { s += a * tn(uv * pr + f32(i) * 7.3, pr); pr *= 2.; a *= .5; } return s / (1. - 2. * a); }
fn tw(p: vec2f, per: f32) -> vec3f {
  let i = floor(p); let f = fract(p); var d = vec2f(9.); var id = 0.;
  for (var x = -1; x <= 1; x++) { for (var y = -1; y <= 1; y++) {
    let o = vec2f(f32(x), f32(y)); let c = i + o; let cw = c - per * floor(c / per);
    let hh = h33(vec3f(cw, per)); let r = o + hh.xy - f; let l = dot(r, r);
    if (l < d.x) { d.y = d.x; d.x = l; id = hh.z; } else if (l < d.y) { d.y = l; }
  } }
  return vec3f(sqrt(d), id);
}
fn H(uv: vec2f) -> f32 {
  let wq = uv + .11 * (vec2f(tf(uv, 3., 4), tf(uv + .5, 3., 4)) - .5);
  let f = tf(wq, 3., 8);
  let r1 = 1. - abs(tf(wq + 1.7, 5., 6) * 2. - 1.);
  let cr = min(abs(tf(wq + 4.1, 4., 5) * 2. - 1.) * 7., 1.);
  let cr2 = min(abs(tf(wq.yx + 2.3, 9., 4) * 2. - 1.) * 9., 1.);
  let pt = tw(wq * 29., 29.);
  let pit = (1. - ss(.0, .34, pt.x)) * step(.62, pt.z);
  return f * .50 + r1 * r1 * .24 + cr * cr2 * .26 - pit * .07;
}
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let uv = fc.xy / 1024.; let e = 1. / 1024.;
  let h = H(uv);
  let gx = H(uv + vec2f(e, 0.)) - H(uv - vec2f(e, 0.)); let gy = H(uv + vec2f(0., e)) - H(uv - vec2f(0., e));
  let s = clamp(vec2f(gx, gy) * 1024. * .5 * .075, vec2f(-1.), vec2f(1.));
  return vec4f(-s * .5 + .5, h, tf(uv + 3.7, 3., 5));
}
`;

// blit / mip / bloom chain
const W_BLIT = W_FS + /*wgsl*/`
@group(0) @binding(0) var t: texture_2d<f32>;
@group(0) @binding(1) var s: sampler;
fn uvOf(fc: vec4f, k: f32) -> vec2f { return fc.xy * k / vec2f(textureDimensions(t)); }
@fragment fn fsMip(@builtin(position) fc: vec4f) -> @location(0) vec4f { return textureSampleLevel(t, s, uvOf(fc, 2.), 0.); }
fn kar(c: vec3f) -> vec4f { let w = 1. / (1. + max(c.r, max(c.g, c.b))); return vec4f(c * w, w); }
@fragment fn fsDown0(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let uv = uvOf(fc, 2.); let e = 1. / vec2f(textureDimensions(t));
  let a = kar(min(textureSampleLevel(t, s, uv + e * vec2f(-1., -1.), 0.).rgb, vec3f(24.)));
  let b = kar(min(textureSampleLevel(t, s, uv + e * vec2f(1., -1.), 0.).rgb, vec3f(24.)));
  let c = kar(min(textureSampleLevel(t, s, uv + e * vec2f(-1., 1.), 0.).rgb, vec3f(24.)));
  let d = kar(min(textureSampleLevel(t, s, uv + e * vec2f(1., 1.), 0.).rgb, vec3f(24.)));
  let m = a + b + c + d;
  return vec4f(m.rgb / m.a, 1.);
}
@fragment fn fsDown(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let uv = uvOf(fc, 2.); let e = 1. / vec2f(textureDimensions(t));
  return (textureSampleLevel(t, s, uv + e * vec2f(-1., -1.), 0.) + textureSampleLevel(t, s, uv + e * vec2f(1., -1.), 0.)
        + textureSampleLevel(t, s, uv + e * vec2f(-1., 1.), 0.) + textureSampleLevel(t, s, uv + e * vec2f(1., 1.), 0.)) * .25;
}
@fragment fn fsUp(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let uv = uvOf(fc, .5); let e = .75 / vec2f(textureDimensions(t));
  return (textureSampleLevel(t, s, uv + e * vec2f(-1., -1.), 0.) + textureSampleLevel(t, s, uv + e * vec2f(1., -1.), 0.)
        + textureSampleLevel(t, s, uv + e * vec2f(-1., 1.), 0.) + textureSampleLevel(t, s, uv + e * vec2f(1., 1.), 0.)) * .25;
}
`;

// animated water texture: r = caustic, ba = surface slope
const W_WATER = W_FS + /*wgsl*/`
@group(0) @binding(0) var<uniform> tm: vec4f;
fn caus(uv: vec2f, t: f32) -> f32 {
  let p = uv * 6.2831853;
  var i = p; var c = 0.;
  for (var n = 1; n <= 5; n++) {
    let tt = t * (1. - 3.5 / f32(n));
    i = p + vec2f(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    let s = sin(i.x + tt); let k = cos(i.y + tt);
    c += abs(s * k) / (1.25 * sqrt(s * s + k * k) + 1e-4);
  }
  c = 1.17 - pow(c / 5., 1.4);
  return pow(abs(c), 8.);
}
const WK = array<vec3f, 10>(vec3f(1., 2., 1.), vec3f(-2., 1., .9), vec3f(3., 1., .6), vec3f(1., -4., .5), vec3f(4., 3., .4),
  vec3f(-3., 5., .32), vec3f(6., -2., .28), vec3f(5., 7., .2), vec3f(-8., 3., .18), vec3f(2., 11., .14));
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let uv = fc.xy / ${WATER}.; let t = tm.x;
  let c = caus(uv, t * .45 + 23.);
  let wu = uv + .02 * vec2f(sin(6.2831853 * (uv.y * 2. + .1 * t)), cos(6.2831853 * (uv.x * 3. - .07 * t)));
  var s = vec2f(0.);
  for (var i = 0; i < 10; i++) {
    let k = WK[i];
    s += k.xy * k.z * cos(dot(k.xy, wu) * 6.2831853 + t * (.5 + .35 * sqrt(length(k.xy))) * select(-1., 1., (i & 1) == 0) + f32(i) * 1.7);
  }
  return vec4f(c, c, s * .06);
}
`;

// ---------------------------------------------------------------- shared scene code
const S_G = /*wgsl*/`
struct G { vp: mat4x4f, sm: mat4x4f, cam: vec4f, right: vec4f, up: vec4f, fwd: vec4f, sun: vec4f, res: vec4f, mis: vec4f, dm: mat4x4f };
// desert air: a warm dust haze that pools in the canyon floor, a low late-afternoon sun
// (the beach: a grey sea haze under an overcast morning sky)
const SIG = ${M3('vec3f(.0042, .0052, .0066)', 'vec3f(.0036, .0038, .0041)', 'vec3f(.0100, .0064, .0049)')};
const HAZE = ${M3('vec3f(1.05, .74, .50)', 'vec3f(.46, .50, .55)', 'vec3f(.05, .24, .34)')};
const ZEN = ${M3('vec3f(.09, .24, .62)', 'vec3f(.26, .32, .40)', 'vec3f(.16, .55, .68)')};
const PCOL = ${M3('vec3f(.62, .46, .86)', 'vec3f(.46, .50, .55)', 'vec3f(.30, .14, .46)')};
const SUNC = ${M3('vec3f(2.9, 2.25, 1.55)', 'vec3f(1.7, 1.6, 1.42)', 'vec3f(1.4, 1.95, 2.1)')};
const TAU = 6.2831853;
const LOW = ${LV > 1};
fn sat(x: f32) -> f32 { return clamp(x, 0., 1.); }
fn ss(a: f32, b: f32, x: f32) -> f32 { let t = clamp((x - a) / (b - a), 0., 1.); return t * t * (3. - 2. * t); }
${W_BIO}fn ign(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(p, vec2f(.06711056, .00583715)))); }
fn hs(x: f32) -> f32 { return fract(sin(x * 127.1) * 43758.5453); }
fn sg(z: f32) -> vec3f { return mix(SIG, vec3f(.0085, .0080, .0072), z); }
fn fin(c: vec3f) -> vec4f { return vec4f(min(max(c, vec3f(0.)), vec3f(40.)), 1.); }
// transmittance along a ray: denser dust low in the canyon
fn trn(ro: vec3f, rd: vec3f, d: f32, z: f32) -> vec3f {
  let ym = ro.y + rd.y * min(d, 240.) * .5;
  return exp(-sg(z) * d * mix(1.5, .6, ss(-48., -6., ym)));
}
// colour of the haze looking along rd: brighter and more golden toward the sun
fn hazeC(rd: vec3f, z: f32, sun: vec3f) -> vec3f {
  let mu = max(dot(rd, sun), 0.);
  let h = HAZE * (.82 + .1 * sat(rd.y * 3.)) + SUNC * (pow(mu, 6.) * .11 + pow(mu, 40.) * .22);
  return mix(h, PCOL * (.75 + .35 * pow(mu, 4.)), z);
}
fn fogIn(ro: vec3f, rd: vec3f, d: f32, z: f32, sun: vec3f) -> vec3f { return hazeC(rd, z, sun) * (1. - trn(ro, rd, d, z)); }
// what lies past the drawn terrain (~240 m): more canyon wall, almost lost in the haze
fn farC(ro: vec3f, rd: vec3f, z: f32, sun: vec3f) -> vec3f {
  let T = trn(ro, rd, 240., z);
  return hazeC(rd, z, sun) * (1. - T) + mix(${M3('vec3f(.36, .19, .11)', 'vec3f(.30, .33, .34)', 'vec3f(.02, .09, .13)')}, vec3f(.26, .17, .30), z) * T;
}
`;

const S_B = S_G + /*wgsl*/`
@group(0) @binding(0) var<uniform> g: G;
@group(0) @binding(1) var sR: sampler;
@group(0) @binding(2) var sC: sampler;
@group(0) @binding(3) var sS: sampler_comparison;
@group(0) @binding(4) var tSh: texture_depth_2d;
@group(0) @binding(5) var tW: texture_2d<f32>;
@group(0) @binding(6) var tD: texture_2d<f32>;
@group(0) @binding(7) var tV: texture_3d<f32>;
@group(0) @binding(8) var tM: texture_2d<f32>;
@group(0) @binding(9) var tShD: texture_depth_2d;
fn shUV(p: vec3f) -> vec3f { let s = g.sm * vec4f(p, 1.); return vec3f(s.x * .5 + .5, .5 - s.y * .5, s.z - .0007); }
fn shadow1(p: vec3f) -> f32 { let s = shUV(p); return textureSampleCompareLevel(tSh, sS, s.xy, s.z); }
fn shadow4(p: vec3f) -> f32 {
  let s = shUV(p); let e = 1.8 / ${SHADOW}.;
  return (textureSampleCompareLevel(tSh, sS, s.xy + vec2f(-e, -e), s.z) + textureSampleCompareLevel(tSh, sS, s.xy + vec2f(e, -e), s.z)
        + textureSampleCompareLevel(tSh, sS, s.xy + vec2f(-e, e), s.z) + textureSampleCompareLevel(tSh, sS, s.xy + vec2f(e, e), s.z)) * .25;
}
fn shadow9(p: vec3f) -> f32 {
  if (LOW) { return shadow1(p); }
  let s = shUV(p); let e = 2.1 / ${SHADOW}.; var a = 0.;
  for (var x = -1; x <= 1; x++) { for (var y = -1; y <= 1; y++) { a += textureSampleCompareLevel(tSh, sS, s.xy + vec2f(f32(x), f32(y)) * e, s.z); } }
  return a / 9.;
}
// moving things (players, weapons, villains, ECO): 4 taps in the camera-following map, faded out at its rim
fn shadowD(p: vec3f) -> f32 {
  if (LOW) { return 1.; }
  let s = g.dm * vec4f(p, 1.); let u = vec2f(s.x * .5 + .5, .5 - s.y * .5); let z = min(s.z - .0005, 1.); let e = 1.4 / ${DSH}.;
  let a = (textureSampleCompareLevel(tShD, sS, u + vec2f(-e, -e), z) + textureSampleCompareLevel(tShD, sS, u + vec2f(e, -e), z)
         + textureSampleCompareLevel(tShD, sS, u + vec2f(-e, e), z) + textureSampleCompareLevel(tShD, sS, u + vec2f(e, e), z)) * .25;
  return mix(a, 1., ss(.85, .98, max(abs(s.x), abs(s.y))));
}
// drifting cloud shadows (the detail texture's mottling, projected along the sun)
fn cld(p: vec3f) -> f32 {
  let q = p.xz - g.sun.xz * (p.y / g.sun.y);
  let c = textureSampleLevel(tD, sR, q / 340. + g.cam.w * vec2f(.0011, .0006), 0.).a;
  return mix(.42, 1., ss(.34, .54, c));
}
fn sunE(y: f32, z: f32) -> vec3f { return mix(SUNC, SUNC * vec3f(.78, .62, .86), z); }
fn vol(p: vec3f) -> vec4f { return textureSampleLevel(tV, sC, (p - vec3f(-192., -56., -192.)) / vec3f(384., 60., 384.), 0.); }
// sky light from above, warm light bounced off the sand from below
fn amb(p: vec3f, n: vec3f, sky: f32, z: f32) -> vec3f {
  let up = n.y * .5 + .5;
  let sk = mix(${M3('vec3f(.30, .42, .66)', 'vec3f(.42, .47, .54)', 'vec3f(.18, .44, .58)')}, vec3f(.42, .34, .70), z);
  let gr = mix(${M3('vec3f(.46, .27, .14)', 'vec3f(.34, .32, .27)', 'vec3f(.10, .17, .21)')}, vec3f(.36, .22, .30), z);
  let bi = bio(p.xz);
  let gr2 = mix(gr, vec3f(.30, .29, .15), bi.s) * (1. - bi.r - bi.m - bi.f - bi.g - bi.c) + vec3f(.24, .26, .12) * (bi.r + bi.f) + vec3f(.30, .30, .30) * (bi.m + bi.c) + vec3f(.14, .15, .10) * bi.g;
  return mix(gr2, sk, up) * (.28 + .72 * sky) * (.55 + .45 * up) + vec3f(.012, .008, .006);
}
fn zone(p: vec3f) -> f32 { return mix(g.sun.w, textureSampleLevel(tM, sC, p.xz / 384. + .5, 0.).b, .2); }
fn side(p: vec3f, n: vec3f, open: f32, z: f32) -> vec3f { return mix(HAZE, PCOL, z) * open * (1. - abs(n.y)) * .22; }
// aerial perspective; past ~185 m everything fades into the far haze the background (vsB) also shows
fn fog(c: vec3f, wp: vec3f, z: f32) -> vec3f {
  let v = wp - g.cam.xyz; let d = length(v); let rd = v / d;
  let T = trn(g.cam.xyz, rd, d, z);
  let f = c * T + hazeC(rd, z, g.sun.xyz) * (1. - T) * (.78 + .22 * vol(g.cam.xyz + rd * min(d, 150.)).g);
  return mix(f, farC(g.cam.xyz, rd, z, g.sun.xyz), ss(185., 232., d));
}
fn sky(rd: vec3f) -> vec3f {
  let y = max(rd.y, 0.); let L = g.sun.xyz;
  let mu = dot(rd, L); let m = max(mu, 0.);
  var c = mix(HAZE * .95, ZEN, pow(y, .55)) + SUNC * (pow(m, 6.) * .14 + pow(m, 60.) * .4);
  // high wispy clouds, lit pink-gold, brightest toward the sun
  let uv = rd.xz / (y + .06) * .055 + g.cam.w * vec2f(.0016, .0009);
  let n = textureSampleLevel(tD, sR, uv, 0.).a * .62 + textureSampleLevel(tD, sR, uv * vec2f(2.9, 1.3) + .31, 0.).a * .38;
  let cl = ss(${M3('.50, .78', '.28, .62', '.98, .99')}, n) * ss(.015, .2, y);
  let cc = ${BEACH ? 'mix(vec3f(.52, .55, .60), vec3f(1.5, 1.45, 1.35), pow(m, 4.)) * (.75 + .4 * ss(.4, .9, n))' : 'mix(vec3f(1.0, .58, .52), vec3f(2.4, 1.75, 1.15), pow(m, 4.)) * (.7 + .5 * ss(.5, .9, n))'};
  c = mix(c, cc, cl * ${BEACH ? '.92' : '.8'});
  c += SUNC * ${M3('18.', '3.', '1.5')} * ss(.99955, .9998, mu);
  return c;
}
fn qrot(q: vec4f, v: vec3f) -> vec3f { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
${BEACH ? W_BEACH : ''}`;

// ---------------------------------------------------------------- solid meshes (terrain, rocks, set pieces, sponges, coral)
const W_SOLID = S_B + /*wgsl*/`
struct VI { @location(0) p: vec3f, @location(1) n: vec4f, @location(2) a: vec4f, @location(3) b: vec4f, @location(4) c: vec4f };
struct VO { @builtin(position) cp: vec4f, @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) op: vec3f, @location(3) on: vec3f,
  @location(4) @interpolate(flat) m: vec4f, @location(5) @interpolate(flat) q: vec4f, @location(6) ao: f32 };
@vertex fn vs(i: VI) -> VO {
  var o: VO;
  var sc = i.a.w;
  if (i.c.x < 1.5 && i.c.z > 1.5 && g.res.x > 0.) { sc *= 1. - ss(i.c.z * .7, i.c.z, distance(i.a.xyz, g.cam.xyz) / g.mis.z); }
  var w = i.a.xyz + qrot(i.b, i.p * sc);
  w.y += sin(g.cam.w * .3 + i.c.y * 40.) * i.c.w;
  o.cp = g.vp * vec4f(w, 1.); o.wp = w; o.n = qrot(i.b, i.n.xyz); o.op = i.p * i.a.w + i.c.y * 37.; o.on = i.n.xyz;
  o.m = i.c; o.q = i.b; o.ao = i.n.w;
  return o;
}
struct TP { h: f32, c: f32, n: vec3f };
fn tri(p: vec3f, n: vec3f, s: f32) -> TP {
  var w = pow(abs(n), vec3f(4.)); w /= (w.x + w.y + w.z);
  let x = textureSample(tD, sR, p.zy * s); let y = textureSample(tD, sR, p.xz * s); let z = textureSample(tD, sR, p.xy * s);
  var o: TP;
  o.h = x.b * w.x + y.b * w.y + z.b * w.z;
  o.c = x.a * w.x + y.a * w.y + z.a * w.z;
  let a = x.rg * 2. - 1.; let b = y.rg * 2. - 1.; let c = z.rg * 2. - 1.;
  o.n = vec3f(0., a.y, a.x) * w.x + vec3f(b.x, 0., b.y) * w.y + vec3f(c.x, c.y, 0.) * w.z;
  return o;
}
@fragment fn fs(i: VO, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  let mat = i32(i.m.x + .5); let sd = i.m.y; let fl_ = select(-1., 1., ff);
  let on = normalize(i.on) * fl_; let n0 = normalize(i.n) * fl_;
  let dist = length(i.wp - g.cam.xyz);
  let ts = select(1., i.m.z, mat >= 2);
  let A = tri(i.op, on, .1 * ts); let B = tri(i.op, on, .43 * ts); let C = tri(i.op, on, 1.9 * ts); let F = tri(i.op, on, 6.7 * ts); let fk = ss(10., 1.5, dist) * f32(mat <= 1);
  let Wd = textureSample(tD, sR, vec2f(i.op.x * .06, (i.op.y + i.op.z) * .7));
  let big = textureSample(tD, sR, i.op.xz * .013 + i.op.y * .021).a;
  let big2 = textureSample(tD, sR, i.op.zx * .031 + i.op.y * .043 + .37).a;
  var sgro = 0.;
  let sk = textureSample(tD, sR, vec2f((i.op.x + i.op.z) * .33, i.op.y * .035));
  let sk2 = textureSample(tD, sR, vec2f((i.op.x - i.op.z) * 1.1, i.op.y * .11));
  let gm = textureSample(tM, sC, i.wp.xz / 384. + .5);
  let hgt = A.h * .5 + B.h * .35 + C.h * .15;
  var bump = 1.7; var gloss = .1; var alb = vec3f(0.); var emi = vec3f(0.); var vao = 1.; var flu = 0.;
  let flt = ss(.72, .93, n0.y);
  var sand = 0.;
  if (mat <= 1) {
    // sandstone: red / orange / cream beds, dark desert varnish streaking down the steep faces
    let st = i.op.y * .55 + A.h * 1.6 + big * 5. + big2 * 3.;
    let bed = hs(floor(st)); let sf = fract(st);
    alb = mix(vec3f(.50, .20, .09), vec3f(.70, .36, .16), bed);
    alb = mix(alb, vec3f(.80, .62, .44), step(.8, bed));
    alb = mix(alb, vec3f(.36, .14, .08), step(bed, .14));
    alb *= mix(.82, 1.12, A.c) * (1. - .38 * ss(.12, .0, sf) * (1. - abs(on.y)));
    let vn = ss(.55, .78, sk.a * .7 + sk2.b * .5) * (1. - abs(n0.y));
    alb = mix(alb, vec3f(.15, .08, .05), vn * .6);
    alb = mix(alb, vec3f(.86, .70, .52) * (.6 + .5 * C.h), ss(.60, .70, B.c * .6 + C.c * .5) * .3);
    alb *= (.42 + 1.05 * hgt) * mix(1., .7 + .6 * F.h, fk);
    sgro = -ss(.14, .0, sf) * (1. - abs(on.y)) * 1.2;
    if (mat == 0) {
      // wind-blown sand settles on everything flat
      sand = flt * sat(.45 + gm.a * .7 + (B.c - .5) * 1.2);
      let sc = mix(vec3f(.80, .54, .31), vec3f(.90, .66, .41), B.h) * (.84 + .26 * C.h);
      alb = mix(alb, sc, sand);
      // sand verbena: glowing violet flowers carpeting the low ground
      let mg = flt * sat(gm.r * 1.5 - .45 + (B.c - .5) * 1.6) * ss(.35, .6, A.h) * ss(-34., -40., i.wp.y);
      alb = mix(alb, vec3f(.30, .06, .32) * (.4 + .9 * B.h), mg * .7);
      flu = mg * .3;
      alb = mix(alb, alb * vec3f(.85, .8, 1.25) + vec3f(.01, .0, .03), gm.b * .6);
      bump = mix(1.7, .5, sand);
${DESERT ? `      {
        // the savanna: past the west canyon the sand gives way to dry grass
        let bi = bio(i.wp.xz);
        let sv = bi.s;
        let gk = sv * ss(.45, .8, n0.y) * sat(.75 + (B.c - .5) * 1.4);
        let gc = mix(mix(vec3f(.40, .33, .14), vec3f(.50, .42, .18), B.h), vec3f(.22, .26, .10), ss(.55, .8, A.c)) * (.72 + .38 * C.h);
        alb = mix(alb, gc, gk); alb = mix(alb, alb * vec3f(.88, .94, .9), sv * (1. - gk) * .6);
        flu *= 1. - sv; bump = mix(bump, 1.1, gk);
        let ob = bi.r + bi.m + bi.f + bi.g + bi.c;
        if (ob > .002) {
          let y = i.wp.y; let up = ss(.5, .8, n0.y);
          let bld = ss(-44.7, -44.2, y) * (1. - ss(.9, .97, n0.y) * ss(-43., -44., y));
          let tex = (.78 + .3 * B.h) * (.9 + .2 * C.h);
          // Vale da Colheita: crop strips, green and ripe gold, dirt lanes between; whitewashed walls, terracotta roofs
          let sc = (i.wp.x * .8 + i.wp.z * .6) * .085;
          let rowv = abs(fract((i.wp.x * .6 - i.wp.z * .8) * 1.4) - .5);
          var fld = mix(vec3f(.15, .25, .06), vec3f(.52, .41, .15), step(.45, fract(floor(sc) * .618 + .2))) * (.75 + .4 * ss(.1, .35, rowv)) * tex;
          fld = mix(fld, vec3f(.36, .26, .16) * tex, ss(.08, .0, abs(fract(sc) - .02)) + (1. - up) * .6);
          var wal = mix(vec3f(.80, .76, .68), vec3f(.52, .46, .38), ss(-44., -45., y) * .7) * (.85 + .2 * B.h);
          wal = mix(wal, vec3f(.58, .24, .12) * (.8 + .3 * B.h) * (.85 + .25 * step(.5, fract(y * 3.3))), step(.42, on.y) * ss(-42.6, -42.2, y));
          let cR = mix(fld, wal, bld);
          // Serra do Cume: grey granite, thin grass in the hollows, snow on the flat high ground
          var cM = mix(vec3f(.32, .31, .30), vec3f(.50, .49, .47), A.c) * (.5 + .8 * hgt) * (1. - .35 * ss(.55, .78, sk.a * .7 + sk2.b * .5) * (1. - abs(n0.y)));
          cM = mix(cM, mix(vec3f(.17, .22, .09), vec3f(.30, .30, .14), B.h) * tex, flt * ss(-30., -36., y) * ss(.4, .6, B.c + .2));
          let snow = flt * ss(-29. + 3. * (B.c - .5), -27. + 3. * (B.c - .5), y);
          cM = mix(cM, vec3f(.86, .89, .94) * (.9 + .12 * C.h), snow);
          // Mata Fechada: leaf litter and moss on everything
          var cF = mix(vec3f(.16, .11, .06), vec3f(.07, .13, .04), ss(.4, .65, B.c + A.h * .4)) * tex;
          cF = mix(cF, mix(vec3f(.20, .20, .18), vec3f(.09, .15, .05), ss(.3, .6, sk.a)) * (.5 + .8 * hgt), (1. - up) * .8);
          // Manguezal: dark mud, glossy where water stands
          let pud = ss(-46.6, -47.1, y) * up;
          let cG = mix(mix(vec3f(.15, .12, .08), vec3f(.09, .08, .06), B.h) * tex, vec3f(.04, .055, .05), pud);
          // Cidade em Ruínas: cracked asphalt, lane marks, soot-streaked concrete, rust on the wrecks
          var asf = mix(vec3f(.10, .10, .11), vec3f(.19, .18, .17), ss(.4, .7, B.c)) * tex;
          asf = mix(asf, vec3f(.05), ss(.66, .7, sk2.a) * .8);
          asf = mix(asf, vec3f(.62, .55, .30) * .7, ss(.06, .0, abs(fract(i.wp.x * .05) - .5)) * step(.5, fract(i.wp.z * .25)) * .7);
          var con = mix(vec3f(.46, .45, .42), vec3f(.32, .31, .29), ss(.4, .7, big2)) * (.75 + .35 * B.h);
          con = mix(con, vec3f(.07, .06, .06), ss(.45, .75, sk.a * .6 + sk2.b * .5) * ss(.4, 0., abs(n0.y)) * .7);
          con = mix(con, vec3f(.34, .17, .08) * (.7 + .4 * B.h), ss(-44.3, -44.6, y) * ss(.6, .75, C.c));
          let cC = mix(asf, con, bld);
          let bc = (cR * bi.r + cM * bi.m + cF * bi.f + cG * bi.g + cC * bi.c) / ob;
          let ow = min(1., ob * 1.15);
          alb = mix(alb, bc, ow);
          sand *= 1. - ow; flu *= 1. - ow; sgro *= 1. - ow * (1. - bi.m);
          bump = mix(bump, mix(1.2, .55, bld * (bi.r + bi.c) / ob), ow);
          gloss = mix(gloss, .1 + .65 * pud * bi.g / ob + .25 * snow * bi.m / ob, ow);
        }
      }` : ''}
    }
${BEACH ? `    {
      // the beach: grey chalky rock, pale sand darkened where wet, rough grass on the bluffs, concrete
      let cn = conc(i.wp);
      let rock = mix(vec3f(.30, .29, .26), vec3f(.44, .42, .37), A.c) * (.5 + .8 * hgt);
      let sd2 = mix(vec3f(.46, .41, .32), vec3f(.54, .48, .37), B.h) * (.82 + .25 * C.h);
      let wet = ss(WL + 1.6, WL + .2, i.wp.y);
      let grass = flt * ss(-38., -33., i.wp.y) * ss(.35, .55, B.c * .8 + .25);
      sand = select(0., ss(.5, .8, n0.y) * (1. - grass), mat == 0);
      alb = mix(rock, sd2 * mix(1., .5, wet), sand);
      alb = mix(alb, mix(vec3f(.15, .21, .08), vec3f(.30, .31, .14), B.h) * (.6 + .5 * C.h), grass);
      alb = mix(alb, vec3f(.50, .49, .46) * (.75 + .3 * B.h) * (1. - .3 * ss(.6, .8, sk.a)), cn);
      bump = mix(mix(1.4, .45, sand), .3, cn); gloss = mix(.1, .5, wet * sand); sgro *= 1. - cn; flu = 0.;
    }` : ''}
${ABYSS ? `    { let gy = dot(alb, vec3f(.3, .5, .2)); alb = mix(vec3f(gy), alb, .45) * vec3f(.72, .9, 1.05); }` : ''}
  } else if (mat == 2) {
    // the stone whale tail: pale limestone, streaked along its length
    alb = mix(vec3f(.80, .73, .60), vec3f(.46, .38, .30), ss(.40, .62, sk.a * .6 + sk2.b * .5)) * (.75 + .3 * B.h);
    alb = mix(alb, vec3f(.92, .86, .74), ss(.62, .75, sk2.a) * .5);
    gloss = .35; bump = .4;
  } else if (mat == 3) {
    // stranded ship: sun-bleached planks, sand drifted onto everything facing up
    alb = mix(vec3f(.26, .19, .13), vec3f(.62, .52, .40), Wd.b) * (.6 + .5 * B.h);
    let pk = fract(atan2(i.op.z, 2. - i.op.y) * 7.);
    alb *= .4 + .6 * ss(0., .12, min(pk, 1. - pk));
    alb = mix(alb, vec3f(.82, .60, .38) * (.8 + .3 * B.h), ss(.55, .9, n0.y) * ss(.35, .6, A.c) * .8);
    gloss = .12; bump = .7;
  } else if (mat == 4) {
    // cactus: ribbed green flesh, pale spines, a crown of flowers on some
    let hue = fract(sd * 7.31);
    alb = mix(vec3f(.08, .20, .07), vec3f(.22, .34, .12), fract(hue * 3.)) * (.55 + .7 * B.h);
    alb = mix(alb, vec3f(.30, .32, .18), ss(.55, .9, hue) * .5);
    alb += vec3f(.55, .50, .36) * ss(.62, .78, F.h) * .35;
    let fw = ss(.88, .97, on.y) * step(.5, hue);
    let fc = select(vec3f(.95, .30, .45), vec3f(.98, .72, .12), hue > .78);
    alb = mix(alb, fc, fw);
    emi = fc * fw * .04;
    vao = .35 + .65 * i.ao; gloss = .35; bump = .6; flu = .15;
${ABYSS ? `    alb = mix(vec3f(.62, .28, .12), vec3f(.42, .16, .48), fract(hue * 3.)) * (.45 + .7 * B.h); emi += alb * fw * .2;` : ''}
  } else if (mat == 6) {
    // palm trunk: overlapping leaf-base rings, grey-brown and fibrous
    let rg = fract(i.op.y * 3.1 + A.h * .6);
    alb = mix(vec3f(.20, .14, .09), vec3f(.42, .34, .24), ss(.0, .55, rg)) * (.6 + .5 * B.h);
    sgro = -ss(.18, .0, rg) * 1.4;
    gloss = .05; bump = 1.2;
  } else if (mat == 7) {
    // rifle: blued steel and oiled walnut
    // weapons: aux 1 dark steel, .88 black polymer, .5 walnut, .3 sand-coloured polymer
    // first-person arms: aux .18 coyote-brown gloves with darker knuckle grain, .04 olive sleeves
    let st = step(.95, i.ao); let pl = step(.8, i.ao) * (1. - st); let wd = step(.4, i.ao) * (1. - step(.8, i.ao)); let tn = step(.25, i.ao) * (1. - step(.4, i.ao));
    let gv = step(.1, i.ao) * (1. - step(.25, i.ao)); let sv = 1. - step(.1, i.ao);
    let wear = ss(.62, .9, F.h) * .5;
    alb = vec3f(.055, .057, .062) * (.8 + .4 * C.h) + vec3f(.10, .10, .10) * wear * st;
    alb = mix(alb, vec3f(.028, .028, .03) * (.85 + .3 * F.h), pl);
    alb = mix(alb, vec3f(.30, .15, .07) * (.7 + .5 * Wd.b), wd);
    alb = mix(alb, vec3f(.62, .48, .30) * (.85 + .3 * C.h) - vec3f(.05, .04, .03) * F.h, tn);
    alb = mix(alb, vec3f(.27, .19, .11) * (.8 + .35 * C.h) - vec3f(.04, .03, .02) * F.h, gv);
    alb = mix(alb, vec3f(.25, .26, .16) * (.8 + .3 * Wd.b + .15 * C.h), sv);
    // chamfered edges (aux .025 lower) show worn bare metal / rubbed polymer; .135 = moulded knuckle and cuff pads
    let est = st * ss(.99, .98, i.ao); let epl = pl * ss(.872, .865, i.ao); let ewd = wd * ss(.49, .48, i.ao); let etn = tn * ss(.29, .282, i.ao);
    let kp = gv * ss(.165, .145, i.ao);
    alb += vec3f(.16, .16, .165) * est * (.6 + .4 * F.h) + vec3f(.05) * epl + vec3f(.06, .04, .02) * ewd + vec3f(.08, .07, .05) * etn;
    alb = mix(alb, vec3f(.12, .10, .08) * (.85 + .3 * C.h), kp);
    gloss = .72 * st * (.85 + .3 * F.h) + .2 * est + .22 * pl + .1 * epl + .35 * wd + .28 * tn + .18 * gv + .1 * kp + .04 * sv; bump = .12 + .2 * (pl + tn) + .45 * gv + .3 * kp + .6 * sv; vao = 1.;
  } else if (mat == 8) {
    // travellers (players, Iara Voss): aux .95 dyed cloth in the player's colour, .83 skin, .7 linen, .53 leather,
    // .35 scavenged metal, .18 canvas, below .1 rubber and lenses. Everything sun-faded on top, dusty toward the feet.
    let h = sd * 6.;
    var rc = vec3f(.42, .10, .08);
    if (h > 1.) { rc = vec3f(.12, .16, .40); } if (h > 2.) { rc = vec3f(.10, .34, .30); }
    if (h > 3.) { rc = vec3f(.45, .32, .08); } if (h > 4.) { rc = vec3f(.32, .12, .36); } if (h > 5.) { rc = vec3f(.20, .26, .10); }
    let lw = i.op - sd * 37.;
    let tC = step(.88, i.ao); let tS = step(.78, i.ao) * (1. - tC); let tL = step(.62, i.ao) * (1. - step(.78, i.ao));
    let tE = step(.44, i.ao) * (1. - step(.62, i.ao)); let tM = step(.26, i.ao) * (1. - step(.44, i.ao));
    let tV = step(.1, i.ao) * (1. - step(.26, i.ao)); let tK = 1. - step(.1, i.ao);
    let fab = tC + tL + tV;
    let wvv = mix(1., .9 + .1 * sin(lw.x * 310. + lw.z * 310.) * sin(lw.y * 310. - lw.z * 120.), ss(6., 1.5, dist) * fab);
    let sun = ss(.1, .9, on.y);
    let cloth = mix(rc * (.7 + .45 * Wd.b), vec3f(.52, .45, .36), .18 + sun * .3) * (.8 + .35 * C.h);
    let skin = vec3f(.50, .33, .23) * (.88 + .2 * C.h);
    let lin = vec3f(.64, .56, .43) * (.78 + .32 * C.h);
    let lea = vec3f(.23, .135, .075) * (.7 + .55 * C.h) + vec3f(.13, .1, .07) * ss(.62, .82, F.h);
    let rst = ss(.5, .72, B.h * .6 + F.h * .4);
    let met = mix(vec3f(.2, .2, .21) * (.7 + .5 * F.h), vec3f(.3, .14, .06) * (.7 + .5 * C.h), rst * .8) + vec3f(.18) * ss(.8, .92, F.h) * (1. - rst);
    let cnv = vec3f(.27, .26, .18) * (.72 + .45 * B.h) * (.85 + .2 * C.h);
    alb = (cloth * tC + skin * tS + lin * tL + lea * tE + met * tM + cnv * tV + vec3f(.025, .025, .028) * tK) * wvv;
    // dust kicked up from the ground, stains and sweat marks, frayed darker hems
    let dst = ss(1.1, .05, lw.y) * (.45 + .55 * B.h) * (1. - tS) * (1. - tK * .6);
    let stn = ss(.55, .8, textureSampleLevel(tD, sR, vec2f(lw.x * 2.1 + lw.z * 1.7, lw.y * .6), 0.).b) * (fab + tE) * .3;
    alb *= 1. - stn;
    alb = mix(alb, vec3f(.5, .42, .31) * (.85 + .25 * F.h), dst * .6 + ss(.55, .95, on.y) * .2 * (fab + tE));
    gloss = (.05 * fab + .28 * tS + .32 * tE + .55 * tM * (1. - rst) + .12 * tM * rst + .75 * tK) * (1. - dst * .7);
    bump = .55 * fab + .15 * tS + .55 * tE + .35 * tM + .1 * tK; vao = 1.; flu = .15 * (tC + tL) + .25 * tS;
  } else if (mat == 9) {
    // muzzle flash and tracers: pure light
    alb = vec3f(0.); emi = mix(vec3f(14., 8., 2.6), vec3f(9., 5.5, 2.), sd); bump = 0.;
  } else if (mat == 13) {
    // campaign glow (enemy eyes, allies, ECO, light pillars, bolts): seed = hue, ts = brightness
    let hc = clamp(abs(fract(sd + vec3f(1., .6667, .3333)) * 6. - 3.) - 1., vec3f(0.), vec3f(1.));
    alb = vec3f(0.); emi = (hc * 5. + .5) * i.m.z; bump = 0.;
  } else if (mat == 14) {
    // drone hulls and relay housings: painted gunmetal with worn edges, seed = paint lightness
    // enemy models: aux 1 paint (chamfers .975 worn to bare metal), .5 dark machinery, .3 cloth and cables, .08 glowing
    let hl = step(.75, i.ao); let mk = step(.4, i.ao) * (1. - hl); let cl = step(.15, i.ao) * (1. - step(.4, i.ao)); let gl = 1. - step(.15, i.ao);
    let eg = hl * ss(.99, .98, i.ao);
    alb = mix(vec3f(.05, .055, .06), vec3f(.62, .58, .52), sd) * (.7 + .5 * C.h) + vec3f(.08, .07, .06) * ss(.6, .9, F.h);
    alb += vec3f(.2, .19, .18) * eg * (.6 + .4 * F.h);
    alb = mix(alb, vec3f(.032, .034, .038) * (.8 + .4 * C.h), mk);
    alb = mix(alb, vec3f(.11, .1, .085) * (.75 + .5 * Wd.b), cl);
    // ECO (seed > .9): an old field unit. Chipped paint down to bare metal, fine scratches, dust settled on top,
    // grime streaked down from the seam and dark underneath; instance ts = 1 / scale, so lp is the model's own space
    let ec = step(.9, sd); let lp = (i.op - sd * 37.) * ts;
    let chip = ss(.56, .66, C.h * .55 + F.h * .45 + eg * .5 + ss(.6, 1., abs(lp.x)) * .12) * hl * ec;
    let scr = ss(.9, .96, textureSampleLevel(tD, sR, vec2f(lp.x * 2.2 + lp.y * 1.1, lp.z * .35 - lp.y * .3), 1.).b) * hl * ec;
    let stk = textureSampleLevel(tD, sR, vec2f(lp.x * 1.4 + lp.z * 1.1, lp.y * .16), 1.).b;
    let grime = (ss(.15, -.75, lp.y) * .55 + ss(.45, .75, stk) * ss(.05, -.55, lp.y) * .45 + (1. - hl - gl) * .25) * ec;
    let dust = ss(.35, .9, on.y) * ss(.35, .7, B.h * .6 + C.h * .4) * .6 * ec;
    // a faded unit stripe over the crown, panel seams cut into the shell
    let stp = ss(.1, .08, abs(lp.x)) * ss(.5, .6, lp.y) * ss(.25, .55, C.h * .6 + B.h * .4 + .2) * hl * ec;
    alb = mix(alb, vec3f(.52, .27, .07) * (.8 + .3 * F.h), stp * .85);
    let pan = max(ss(.016, .006, abs(abs(lp.y) - .5)), ss(.016, .006, abs(abs(lp.x) - .42)) * step(.2, lp.y) * step(lp.z, .45)) * hl * ec;
    alb *= 1. - pan * .75;
    alb = mix(alb, vec3f(.36, .36, .38) * (.75 + .5 * F.h), chip);
    alb = mix(alb, vec3f(.5, .5, .5), scr * .5 * (1. - chip));
    alb *= 1. - grime * .6;
    alb = mix(alb, vec3f(.5, .42, .3) * (.8 + .3 * C.h), dust);
    let gc = select(select(select(vec3f(1., .3, .07), vec3f(.75, .25, 1.), sd > .25), vec3f(.3, 1., .6), sd > .5), vec3f(.35, .9, 1.), sd > .9);
    let flk = 1. - ec * .55 * step(.93, fract(sin(floor(g.cam.w * 14.) * 91.7) * 437.6));   // ECO's worn light stutters now and then
    // every enemy but ECO: a scavenged war machine. Rust blooms in the hollows, paint chipped at the edges, oil and grime
    // streaked downward, sand settled on top, plate seams; cloth (the raiders' fatigues) in faded desert camouflage
    let ne = 1. - ec; let lw = i.op - sd * 37.;
    let rs = ss(.56, .74, B.h * .45 + C.h * .35 + F.h * .2 + (1. - on.y) * .08) * (hl + mk) * ne;
    let ch2 = ss(.62, .72, C.h * .45 + F.h * .55 + eg * .6) * hl * ne * (1. - rs);
    let sq2 = textureSampleLevel(tD, sR, vec2f(lw.x * 1.7 + lw.z * 1.3, lw.y * .22), 0.).b;
    let gk2 = ss(.5, .78, sq2) * (.35 + .65 * ss(.5, -.3, on.y)) * ne;
    let sc2 = ss(.9, .965, textureSampleLevel(tD, sR, vec2f(lw.x * 3.1 + lw.y * 1.7, lw.z * .6 - lw.y * .5), 0.).b) * hl * ne;
    let pg = abs(fract(lw * vec3f(2.3, 2.7, 1.9)) - .5);
    let sm2 = max(ss(.475, .493, pg.x) * (1. - abs(on.x)), ss(.475, .493, pg.z) * (1. - abs(on.z))) * hl * ne;
    let ds2 = ss(.3, .85, on.y) * ss(.3, .7, B.h * .6 + C.h * .4) * .55 * ne;
    alb = mix(alb, vec3f(.30, .13, .055) * (.6 + .6 * F.h) * (.8 + .3 * C.h), rs * .85);
    alb = mix(alb, vec3f(.40, .39, .38) * (.75 + .45 * F.h), ch2);
    alb = mix(alb, vec3f(.55), sc2 * .35 * (1. - rs));
    alb *= (1. - gk2 * .45) * (1. - sm2 * .6);
    let cmo = mix(mix(vec3f(.36, .30, .21), vec3f(.20, .21, .13), ss(.45, .55, B.h)), vec3f(.12, .09, .06), ss(.55, .62, C.h * .7 + B.h * .3)) * (.75 + .4 * F.h);
    alb = mix(alb, cmo, cl * ne);
    alb = mix(alb, vec3f(.5, .42, .3) * (.8 + .3 * C.h), ds2 * (1. - gl));
    alb = mix(alb, vec3f(.02), gl); emi = gc * gl * 4. * (.75 + .25 * sin(g.cam.w * 4. + i.wp.y * 3.)) * flk;
    gloss = (.55 * hl + .25 * eg + .7 * mk + .12 * cl) * (1. - grime * .6 - dust * .8 - pan * .5) * (1. - rs * .8 - ds2 * .8 - gk2 * .3) + chip * .35 + scr * .2 + ch2 * .3 + sc2 * .2; bump = (.35 + .5 * rs) * hl + (.2 + .4 * rs) * mk + .8 * cl; vao = 1.;
  } else if (mat == 12) {
    // the sea: grey-green water, reflecting the overcast sky, foam rolling in toward the shore
    let s1 = textureSampleLevel(tW, sR, i.wp.xz * .045 + g.cam.w * vec2f(.004, .002), 0.).ba;
    let s2 = textureSampleLevel(tW, sR, i.wp.xz * .013 - g.cam.w * vec2f(.002, .003), 0.).ba;
    let wn = normalize(vec3f((s1.x + s2.x * 1.5) * .6, 1., (s1.y + s2.y * 1.5) * .6));
    let Vw = normalize(g.cam.xyz - i.wp);
    let fr = .02 + .98 * pow(1. - sat(dot(wn, Vw)), 5.);
    let fo = ss(-48., -30., i.wp.z) * ss(.5, .8, textureSampleLevel(tD, sR, i.wp.xz * .07 + vec2f(0., g.cam.w * .04), 0.).a + .3 * sin(i.wp.z * .8 - g.cam.w * 1.2 + sin(i.wp.x * .07) * 2.));
    alb = mix(vec3f(.02, .045, .045), vec3f(.72, .75, .74), fo);
    emi = sky(reflect(-Vw, wn)) * fr * (1. - fo) * .8 + vec3f(.006, .016, .016);
    gloss = .9; bump = 0.; vao = 1.;
  } else if (mat == 10) {
    // explosion fireball: seed = heat, from white-yellow down to a dull red
    alb = vec3f(.04); emi = mix(vec3f(3., .7, .15), vec3f(18., 9., 2.8), sd * sd) * (.3 + sd) * (.8 + .4 * B.h); bump = .6; vao = 1.;
  } else if (mat == 11) {
    // explosion smoke and dust
    alb = vec3f(.62, .54, .42) * (.75 + .4 * B.h); emi = vec3f(.5, .3, .12) * sd * sd; bump = 1.4; vao = 1.; gloss = 0.; flu = .4;
  } else if (mat == 15) {
    // bullet mark: a sooty pit, then a ring of pale chipped dust that thins out at the edge
    let rim = ss(.1, .9, i.ao);
    alb = mix(vec3f(.018, .016, .014), vec3f(.36, .31, .25) * (.75 + .5 * F.h), rim * .8) * (.85 + .3 * hs(sd * 91.7));
    gloss = .03; bump = .9; vao = 1.;
  } else {
    // desert shrubs: dusty olive stems, red-orange blossoms at the tips of some
    let hue = fract(sd * 5.73);
    alb = mix(vec3f(.22, .20, .12), vec3f(.20, .28, .12), fract(hue * 4.)) * (.5 + .7 * B.h);
    let tip = ss(.7, 1., i.ao);
    let bl = select(vec3f(.30, .36, .14), select(vec3f(.95, .26, .10), vec3f(.95, .55, .75), hue > .85), hue > .45);
    alb = mix(alb, bl * (.6 + .5 * C.h), tip * .9);
    emi = bl * tip * .02; flu = .3; gloss = .15; bump = 1.3;
  }
  let rip = select(0., sand * cos((i.wp.x * .8 + i.wp.z * .35) * 4.2 + A.c * 7. + big * 6.) * .5, mat == 0);
  let N = normalize(qrot(i.q, normalize(on + (A.n * .85 + B.n * .65 + C.n * .45 * ss(60., 12., dist) + F.n * .5 * fk) * bump + vec3f(.8, sgro, .35) * vec3f(rip, 1., rip))));
  let L = g.sun.xyz; let V = normalize(g.cam.xyz - i.wp);
  let v1 = vol(i.wp + n0 * 1.5); let v2 = vol(i.wp + n0 * 4.5);
  // moving bodies get a sky-from-above falloff (darker undersides) and a faint rim, so they read as solid
  let dyn = f32(mat == 7 || mat == 8 || mat == 14);
  let ao = (sat((v1.r - .5) * 8.) * .55 + sat((v2.r - .5) * 2.7) * .45) * vao * ss(.12, .6, hgt) * mix(1., .42 + .58 * sat(N.y * .5 + .55), dyn);
  let z = zone(i.wp);
  let E = sunE(i.wp.y, z) * shadow9(i.wp + n0 * .35) * cld(i.wp) * mix(1., shadowD(i.wp + n0 * .06), ss(.8, 1.4, dist));
  let ndl = sat(dot(N, L));
  let am = (amb(i.wp, N, v1.g, z) + side(i.wp, N, sat((v2.r - .5) * 2.7), z)) * ao;
  let dl = E * ndl;
  var c = alb * (dl + am) + emi + alb * flu * dot(dl + am, vec3f(.1, .5, .5));
  let H = normalize(V + L);
  c += E * pow(sat(dot(N, H)), mix(10., 70., gloss)) * gloss * ndl * .5;
  // sand glitter: tiny quartz grains catching the sun
  c += E * sand * step(.985, hs(dot(floor(i.wp * 14.), vec3f(1., 57., 113.)))) * pow(sat(dot(N, H)), 4.) * 2.5 * ss(14., 3., dist);
  c += (amb(i.wp, reflect(-V, N), v1.g, z) + side(i.wp, reflect(-V, N), sat((v2.r - .5) * 2.7), z)) * ao * (.06 + gloss) * .5 * pow(1. - sat(dot(N, V)), 2.5);
  c += dyn * pow(1. - sat(dot(N, V)), 3.) * (am * .5 + E * .1 * sat(.4 - dot(V, L))) * (alb * .7 + .05);
  return fin(fog(c, i.wp, z));
}
`;

// ---------------------------------------------------------------- leaves (kelp, grasses, ground cover)
const W_LEAF = S_B + /*wgsl*/`
override ROWS: f32 = 7.;
override FAR: f32 = 150.;
struct LI { @location(0) a: vec4f, @location(1) b: vec4f, @location(2) c: vec4f };
struct LO { @builtin(position) cp: vec4f, @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f,
  @location(3) @interpolate(flat) col: vec3f, @location(4) @interpolate(flat) pr: vec4f,
  @location(5) @interpolate(flat) sd: vec2f, @location(6) @interpolate(flat) spc: vec3f };
fn sway(p: vec2f, h: f32, t: f32) -> vec2f {
  let ph = dot(p, vec2f(.031, .017));
  let a = .05 * pow(max(h, 0.), 1.1) * (.7 + .3 * sin(t * .23 + ph * .5));
  return a * (vec2f(.9 + .5 * sin(t * 1.1 + ph + h * .3), .45 + .3 * cos(t * .83 + ph * 1.3 + h * .2)) + .35 * vec2f(sin(t * 3.1 + ph * 3. + h * .9), cos(t * 2.7 + ph * 2. + h * .7)));
}
fn shape2(v: f32) -> f32 { return sin(3.14159 * sat(v)); }
fn pal(h: f32) -> vec3f {
  if (h < .45) { return vec3f(1., .72, .25); }
  if (h < .7) { return vec3f(1., .9, .6); }
  if (h < .82) { return vec3f(.9, 1., .5); }
  return vec3f(1., .4, .85);
}
@vertex fn vs(@builtin(vertex_index) vi: u32, i: LI) -> LO {
  var o: LO;
  let u = f32(vi & 1u) * 2. - 1.; let v = sin(f32(vi >> 1u) / (ROWS - 1.) * 1.5708);
  let ty = i32(i.c.x * 255. + .5); let s1 = i.c.y; let s2 = i.c.z;
  let t = g.cam.w;
  let len = i.a.w; let hA = i.b.w;
  let cy = cos(i.b.x); let sy = sin(i.b.x); let ct = cos(i.b.y); let st = sin(i.b.y);
  let d = vec3f(st * cy, ct, st * sy); let pe = vec3f(ct * cy, -st, ct * sy); let sd = vec3f(-sy, 0., cy);
  // per type: x sparkle prob, y translucency, z iridescence, w emissive
  var col = vec3f(0.); var pr = vec4f(0.); var spc = vec3f(0.); var shp = vec2f(.75, .7); var wav = 1.; var fls = 1.;
  let hsel = hs(s1 * 13.7 + s2 * 71.3);
  switch ty {
    case 0 { col = mix(vec3f(.10, .20, .05), vec3f(.17, .25, .06), s1); col = mix(col, vec3f(.34, .25, .09), step(.8, s2)); pr = vec4f(0., .9, 0., 0.); shp = vec2f(.35, .25); wav = .9; fls = 1.6; }
    case 1 { col = vec3f(.22, .16, .09); pr = vec4f(0., .2, 0., 0.); shp = vec2f(.05, .1); wav = .3; fls = .3; }
    case 2 { col = mix(vec3f(.46, .34, .15), vec3f(.60, .46, .22), s1); col = mix(col, vec3f(.30, .32, .12), step(.8, s2)); pr = vec4f(.04, 1.0, 0., 0.); spc = vec3f(1., .9, .6); shp = vec2f(.45, .35); wav = 1.4; fls = 1.8; }
    case 3 { col = mix(vec3f(.16, .12, .26), vec3f(.30, .18, .34), s1); col = mix(col, vec3f(.45, .30, .45), step(.8, s2)); pr = vec4f(.15, .85, .45, .02); spc = mix(vec3f(.8, .5, 1.), vec3f(1., .8, .5), step(.6, hsel)); shp = vec2f(.7, .6); wav = 1.6; fls = 1.6; }
    case 4 { col = mix(vec3f(.52, .32, .10), vec3f(.66, .46, .18), s1); pr = vec4f(.12, 1., .05, 0.); spc = vec3f(1., .85, .5); shp = vec2f(.5, .4); wav = 1.4; fls = 1.8; }
    case 5 { col = mix(vec3f(.80, .10, .55), vec3f(.55, .16, .85), step(.6, s1)); col = mix(col, vec3f(.98, .45, .80), step(.75, s2)); pr = vec4f(.18, .8, 0., .22); spc = vec3f(1., .5, .9); shp = vec2f(.6, .6); fls = 2.; }
    case 6 { col = mix(vec3f(.18, .30, .10), vec3f(.85, .20, .45), step(.55, s1)); pr = vec4f(.04, 1., 0., .06); spc = vec3f(1., .6, .7); shp = vec2f(.4, .3); wav = 1.5; }
    default { col = mix(vec3f(.28, .34, .20), vec3f(.40, .44, .30), s1); pr = vec4f(.03, .7, 0., 0.); spc = vec3f(1., .95, .7); shp = vec2f(.6, .5); fls = 1.5; }
  }
  pr.x = step(hs(s1 * 91.7 + s2 * 37.1 + i.b.x), pr.x);
  let k = (i.c.w - .3) * 2.0 + sin(t * (.8 + s1) * fls + s2 * 40. + hA * .25) * .10 * fls;
  let wph = v * (3. + 5. * s2) + s1 * 30. + t * 1.1;
  let wv = sin(wph) * .12 * wav;
  let kq = k * 1.7; let ka = select(kq, .06, abs(kq) < .06);
  let sK = sin(ka * v); let cK = cos(ka * v);
  let c = i.a.xyz + len * (d * (sK / ka) + pe * ((1. - cK) / ka + wv * v));
  let sl = sK + wv + cos(wph) * .10 * wav * v * (3. + 5. * s2);
  let N = normalize(pe * cK - d * sl); let T0 = normalize(d * cK + pe * sl);
  let tw = (s1 - .5) * 2.4 * v + sin(t * .9 + s2 * 20.) * .25 * v;
  let S = sd * cos(tw) + N * sin(tw); let N2 = N * cos(tw) - sd * sin(tw);
  let shape = pow(max(sin(3.14159 * pow(v, shp.x)), 0.), shp.y);
  let shp_ = g.res.x == 0.;
  let cd = distance(i.a.xyz, g.cam.xyz); let far = FAR * g.mis.z;
  let nearK = select(1. - ss(26., 40., cd), 0., shp_);
  let farK = select((1. - ss(far * .8, far, cd)) * ss(.6, 2.2, distance(c, g.cam.xyz)) * ss(len * 1.1 + .5, len * 2.2 + 1.2, distance(i.a.xyz + d * (len * .5), g.cam.xyz)), 1., shp_);
  let ruf = sin(v * 10. + s2 * 30. + t * .6) * i.b.z * .36 * u * shape2(v) * nearK;
  var p = c + S * (u * farK * select(i.b.z * .5 * shape, select(max(i.b.z * .5, .09) * shape, 0., ty == 1), shp_));
  p += N2 * ruf;
  let sw = sway(i.a.xz, hA + (p.y - i.a.y), t);
  p.x += sw.x; p.z += sw.y;
  o.cp = g.vp * vec4f(p, 1.); o.wp = p; o.n = normalize(N2 + S * u * .55 - T0 * cos(v * 10. + s2 * 30. + t * .6) * u * .7 * nearK); o.uv = vec2f(u, v);
  o.col = col; o.pr = pr; o.sd = vec2f(s1, s2); o.spc = spc;
  return o;
}
struct GO { @builtin(position) cp: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) col: vec3f };
@vertex fn vsGl(@builtin(vertex_index) vi: u32, @location(0) a: vec4f, @location(1) b: vec4f) -> GO {
  var o: GO; let q = vec2f(f32(vi & 1u), f32(vi >> 1u)) * 2. - 1.; let t = g.cam.w;
  var p = a.xyz; let sw = sway(a.xz, a.w, t); p.x += sw.x; p.z += sw.y;
  p += .1 * vec3f(sin(t * .7 + b.x * 50.), sin(t * .9 + b.x * 70.), cos(t * .8 + b.x * 90.));
  let d = length(p - g.cam.xyz);
  if (d > 120. || dot(p - g.cam.xyz, g.fwd.xyz) < -1.) { o.cp = vec4f(0., 0., 2., 1.); return o; }
  let tw = pow(.5 + .5 * sin(t * (.35 + .9 * hs(b.x)) + b.x * 100.), 4.);
  let sz = min(max(b.z, d * .0026), d * .0045);
  let w = p + (g.right.xyz * q.x + g.up.xyz * q.y) * sz;
  o.cp = g.vp * vec4f(w, 1.); o.uv = q;
  let z = zone(p);
  let lit = .25 + .8 * shadow1(p) * sunE(p.y, z).g;
  let e = b.z / sz;
  o.col = pal(b.y) * (.08 + tw * 1.4) * lit * e * e * exp(-SIG.g * d * 1.5) * ss(.4, 1.5, d) * 12.;
  return o;
}
@fragment fn fsGl(i: GO) -> @location(0) vec4f {
  let r = dot(i.uv, i.uv);
  return vec4f(min(i.col * exp(-r * 7.) * (1. - ss(.7, 1., r)), vec3f(10.)), 0.);
}
@fragment fn fs(i: LO, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  let dist = length(i.wp - g.cam.xyz);
  var n = normalize(i.n); if (!ff) { n = -n; }
  let V = normalize(g.cam.xyz - i.wp); let L = g.sun.xyz;
  let z = zone(i.wp);
  let lt = textureSample(tD, sR, vec2f(i.uv.x * .13 + i.sd.x * 3.7, i.uv.y * .8 + i.sd.y * 5.3));
  let vv = vol(i.wp + vec3f(0., .8, 0.));
  let E = sunE(i.wp.y, z) * shadow1(i.wp + L * .3) * cld(i.wp);
  let ndl = dot(n, L);
  var alb = i.col * (.72 + .28 * ss(0., .25, abs(i.uv.x))) * mix(.5, 1.12, i.uv.y) * (1. - .45 * ss(30., 8., dist) * ss(.6, 1., sin(i.uv.y * 40. - abs(i.uv.x) * 7. + i.sd.x * 40.))) * (.58 + .42 * ss(0., .13, abs(i.uv.x))) * (.5 + 1.0 * lt.b) * (.65 + .7 * lt.a);
  let ndv = sat(dot(n, V));
  let ir = .5 + .5 * cos(TAU * (vec3f(0., .33, .67) + ndv * 1.1 + i.sd.x * .22 + i.uv.y * .5 + .55));
  alb = mix(alb, alb * .5 + ir * vec3f(.15, .13, .30), i.pr.z * (1. - ndv) * .8);
  let tr = (max(-ndl, 0.) * .85 + .15) * i.pr.y;
  let trc = alb * mix(vec3f(1.), vec3f(1.5, 1.4, .75), sat(i.pr.y) * (1. - i.pr.z));
  let aov = sat((vv.r - .5) * 6.) * mix(.4, 1., i.uv.y);
  let am = (amb(i.wp, n, vv.g, z) + amb(i.wp, -n, vv.g, z) * i.pr.y * .55 * vec3f(1.1, 1.15, .7) + side(i.wp, n, sat((vv.r - .5) * 4.), z) * .6) * (.3 + .7 * aov);
  var c = E * .9 * (alb * max(ndl, 0.) + trc * tr * .8) + alb * am;
  let H = normalize(V + L);
  c += E * (pow(sat(dot(n, H)), 40.) * (.18 + ir * i.pr.z) + pow(sat(dot(n, H)), 9.) * .03) + am * ir * i.pr.z * pow(1. - ndv, 3.) * 1.2;
  c += E * trc * i.pr.y * pow(sat(dot(-V, L)), 4.) * .9;
  c += alb * i.pr.w * (.5 + 3. * dot(am + E * .3, vec3f(.1, .5, .5)));
  // sparkle: whole-leaf glints that twinkle slowly
  let tw = pow(.5 + .5 * sin(g.cam.w * (.5 + i.sd.y * 1.4) + i.sd.x * 90.), 5.);
  let m = ss(.2, .0, abs(i.uv.y - (.35 + .45 * i.sd.y))) * (1. - i.uv.x * i.uv.x);
  let lit = .2 + E.g * .5;
  c += i.spc * i.pr.x * (.1 + tw) * m * lit * .5;
  return fin(fog(c, i.wp, z));
}
`;

// ---------------------------------------------------------------- fish + mantas
const W_ANIM = S_B + /*wgsl*/`
struct VI { @location(0) p: vec3f, @location(1) n: vec4f, @location(2) a: vec4f, @location(3) b: vec4f };
struct VO { @builtin(position) cp: vec4f, @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) op: vec3f, @location(3) @interpolate(flat) sd: f32, @location(4) lt: f32 };
@vertex fn vsFish(i: VI) -> VO {
  var o: VO;
  let s = i.b.x; let h = vec3f(hs(s), hs(s + .37), hs(s + .71));
  let R = i.a.w; let t = g.cam.w;
  let ta = t * i.b.y + i.b.w * 6.3 + (h.x - .5) * (26. / R);
  let ph = i.b.w * 17.;
  let P = i.a.xyz + vec3f(R * cos(ta), 2.2 * sin(3. * ta + ph), R * .6 * sin(ta));
  let T = normalize(vec3f(-R * sin(ta), 6.6 * cos(3. * ta + ph), R * .6 * cos(ta))) * sign(i.b.y);
  let S = normalize(cross(vec3f(0., 1., 0.), T)); let Up = cross(T, S);
  let off = S * ((h.y - .5) * 5. + sin(t * .6 + s * 40.) * .5) + Up * ((h.z - .5) * 3.2 + cos(t * .5 + s * 31.) * .4);
  var l = i.p * i.b.z * (.75 + .5 * h.z);
  let fb = ss(-.2, .4, sin(t * .9 + s * 23.));
  l.y += (sin(t * 15. + s * 50.) * fb + .25 * (1. - fb)) * abs(l.z) * .8;
  let w = P + off + T * l.x + Up * l.y + S * l.z;
  o.cp = g.vp * vec4f(w, 1.); o.wp = w; o.n = T * i.n.x + Up * i.n.y + S * i.n.z; o.op = i.p; o.sd = s;
  o.lt = shadow1(w);
  return o;
}
@fragment fn fsFish(i: VO) -> @location(0) vec4f {
  let n = normalize(i.n); let L = g.sun.xyz; let V = normalize(g.cam.xyz - i.wp);
  let z = zone(i.wp); let vv = vol(i.wp);
  var alb = mix(vec3f(.42, .34, .26), vec3f(.07, .06, .06), ss(-.05, .1, i.op.y));
  alb = mix(alb, vec3f(.55, .22, .10), step(.86, fract(i.sd * 7.7)) * .5);
  let E = sunE(i.wp.y, z) * i.lt;
  var c = alb * (E * (.25 + .75 * sat(dot(n, L))) + amb(i.wp, n, vv.g, z));
  c += E * pow(sat(dot(n, normalize(V + L))), 24.) * .3 + E * alb * pow(sat(dot(-V, L)), 6.) * .6;
  return fin(fog(c, i.wp, z));
}
@vertex fn vsManta(i: VI) -> VO {
  var o: VO;
  let t = g.cam.w; let R = i.a.w; let sz = i.b.z;
  let ta = t * i.b.y + i.b.x;
  let P = i.a.xyz + vec3f(R * cos(ta), 2.5 * sin(2. * ta + i.b.w), R * .75 * sin(ta));
  let T = normalize(vec3f(-R * sin(ta), 5. * cos(2. * ta + i.b.w) * 1., R * .75 * cos(ta))) * sign(i.b.y);
  var S = normalize(cross(vec3f(0., 1., 0.), T)); var Up = cross(T, S);
  let bank = -.28 * sign(i.b.y);
  let S2 = S * cos(bank) + Up * sin(bank); Up = Up * cos(bank) - S * sin(bank); S = S2;
  let u = i.n.w; let au = abs(u);
  let fk = ss(.55, .9, sin(t * .21 + i.b.w * 9.));
  let fp = t * 2.4 + i.b.w * 5. - au * 1.0;
  let amp = (.30 * fk + .02) * pow(au, 1.5);
  var l = i.p;
  l.y += amp * sin(fp) + .06 * au * au * (1. - fk) - .05 * fk * sin(t * 2.4 + i.b.w * 5.);
  let sl = (.45 * pow(au, .5) * sin(fp) * fk - .3 * pow(au, 1.5) * cos(fp) * fk) * sign(u);
  let ln = normalize(vec3f(i.n.x - sl * i.n.y, i.n.y + sl * i.n.x, i.n.z));
  let w = P + (S * l.x + Up * l.y + T * l.z) * sz;
  o.cp = g.vp * vec4f(w, 1.); o.wp = w; o.n = S * ln.x + Up * ln.y + T * ln.z; o.op = i.p; o.sd = i.b.w;
  o.lt = 1.;
  return o;
}
@fragment fn fsManta(i: VO) -> @location(0) vec4f {
  let tx = textureSample(tD, sR, i.op.xz * .9 + i.sd);
  let n = normalize(i.n + (vec3f(tx.r, 0., tx.g) - vec3f(.5, 0., .5)) * .5); let L = g.sun.xyz; let V = normalize(g.cam.xyz - i.wp);
  let z = zone(i.wp); let vv = vol(i.wp);
  let top = ss(-.2, .25, normalize(i.n).y);
  let au = abs(i.op.x);
  // plumage: pale barred underside, dark tips, a white head on some
  let bar = ss(.3, .7, sin(i.op.z * 60. + tx.a * 4.)) * .25;
  var belly = mix(vec3f(.52, .40, .27), vec3f(.30, .20, .12), bar) * (.7 + .5 * tx.b);
  var back = mix(vec3f(.17, .10, .06), vec3f(.32, .22, .13), ss(.4, .75, tx.a));
  var alb = mix(belly, back, top);
  alb = mix(alb, vec3f(.05, .04, .04), ss(.72, .92, au));
  alb = mix(alb, vec3f(.85, .80, .72), ss(.33, .40, i.op.z) * step(au, .1) * step(.5, fract(i.sd * 3.3)));
  let E = sunE(i.wp.y, z) * shadow4(i.wp + n * .3);
  let ndv = sat(dot(n, V));
  let fillN = vec3f(n.x, abs(n.y) * .55 + .25, n.z);
  var c = alb * (E * sat(dot(n, L)) + amb(i.wp, fillN, vv.g, z) + side(i.wp, n, 1., z) * .8);
  // sun through the flight feathers
  c += E * alb * pow(sat(dot(-V, L)), 5.) * ss(.4, .9, au) * 1.2;
  c += E * pow(sat(dot(n, normalize(V + L))), 30.) * .12;
  c += amb(i.wp, vec3f(0., 1., 0.), vv.g, z) * pow(1. - ndv, 3.) * .2;
  return fin(fog(c, i.wp, z));
}
`;

// ---------------------------------------------------------------- water surface seen from below
const W_SURF = S_B + /*wgsl*/`
struct VO { @builtin(position) cp: vec4f, @location(0) wp: vec3f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> VO {
  var o: VO;
  let p = vec2f(f32(i & 1u), f32(i >> 1u)) * 2. - 1.;
  o.wp = vec3f(g.cam.x + p.x * 900., 0., g.cam.z + p.y * 900.);
  o.cp = g.vp * vec4f(o.wp, 1.);
  return o;
}
@fragment fn fs(i: VO) -> @location(0) vec4f {
  let v = i.wp - g.cam.xyz; let d = length(v); let V = v / d;
  let fl = ss(260., 60., d);
  let s = (textureSample(tW, sR, i.wp.xz / 13.).ba + textureSample(tW, sR, i.wp.zx / 4.7 + .2).ba * .7 + textureSample(tW, sR, i.wp.xz / 37. + .6).ba * .8) * fl;
  let n = normalize(vec3f(-s.x * .8, -1., -s.y * .8));
  let ci = sat(dot(V, -n));
  let k = 1. - 1.769 * (1. - ci * ci);
  let win = ss(0., .22, k);
  let rr = refract(V, n, 1.33);
  let sd = max(dot(rr, g.sun.xyz), 0.);
  let fr = pow(1. - sqrt(max(k, 0.)), 5.);
  let sky = (vec3f(.30, .78, 1.) * 1.3 * clamp(1. + 3.8 * (s.x * .6 - s.y * .8), .25, 3.) + vec3f(1., .95, .85) * (pow(sd, 60.) * 1.3 + pow(sd, 500.) * 12.)) * (1. - fr);
  let z = zone(i.wp);
  let R = reflect(V, n);
  let refl = fogIn(i.wp, R, 300., z, g.sun.xyz) * 1.15;
  let c = mix(refl, sky, win);
  return fin(fog(c, i.wp, z));
}
// behind everything: where no terrain is drawn (it stops at ~240 m) the water looks as it does at that distance
@vertex fn vsB(@builtin(vertex_index) i: u32) -> VO {
  var o: VO;
  let p = vec2f(f32(i & 1u), f32(i >> 1u)) * 2. - 1.;
  o.wp = g.cam.xyz + g.fwd.xyz + g.right.xyz * (p.x * g.right.w) + g.up.xyz * (p.y * g.up.w);
  o.cp = vec4f(p, 1e-7, 1.);
  return o;
}
// behind everything: the sky above, the far hazy canyon toward the horizon
@fragment fn fsB(i: VO) -> @location(0) vec4f {
  let rd = normalize(i.wp - g.cam.xyz); let z = zone(g.cam.xyz + rd * 240.);
  return fin(mix(farC(g.cam.xyz, rd, z, g.sun.xyz), mix(sky(rd), PCOL * 1.1 + sky(rd) * .3, z * .5), ss(-.03, .16, rd.y)));
}
`;

// ---------------------------------------------------------------- sprites: bubbles (alpha) and drifting particles (additive)
const W_SPR = S_B + /*wgsl*/`
struct VO { @builtin(position) cp: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) pr: vec4f, @location(2) wp: vec3f };
fn quad(i: u32) -> vec2f { return vec2f(f32(i & 1u), f32(i >> 1u)) * 2. - 1.; }
@vertex fn vsBub(@builtin(vertex_index) vi: u32, @location(0) a: vec4f, @location(1) b: vec4f) -> VO {
  var o: VO; let q = quad(vi); let t = g.cam.w;
  let life = fract(t * b.y / b.z + b.x);
  let h = life * b.z;
  let c = a.xyz + vec3f(sin(t * .11 + a.x) * 6. + sin(h * .15 + t * .7) * .6, 0., cos(t * .09 + a.z) * 6. + cos(h * .13 + t * .6) * .6);
  let rad = .25 + h * (.10 + b.w * 1.1) + b.w * 2.;
  let an = t * (2.6 - h * .05) + b.x * 80. - h * .35;
  var p = c + vec3f(cos(an) * rad, h, sin(an) * rad);
  let sz = a.w * (.6 + 1.2 * life) * ss(0., .05, life) * ss(1., .7, life) * ss(0., -1.2, p.y);
  let w = p + (g.right.xyz * q.x + g.up.xyz * q.y) * sz;
  o.cp = g.vp * vec4f(w, 1.); o.uv = q; o.wp = p;
  o.pr = vec4f(b.x, sz, shadow1(p), 0.);
  return o;
}
@fragment fn fsBub(i: VO) -> @location(0) vec4f {
  let r = dot(i.uv, i.uv);
  let z = zone(i.wp);
  let v = i.wp - g.cam.xyz; let d = length(v); let rd = v / d;
  let E = sunE(i.wp.y, z) * (.3 + .7 * i.pr.z);
  // sunlit dust, glowing when the sun is behind it
  // (on the beach: dark smoke from burning wrecks)
  var c = ${M3('vec3f(.72, .52, .34)', 'vec3f(.13, .12, .11)', 'vec3f(.62, .82, .92)')} * (E * (.35 + 1.4 * pow(max(dot(rd, g.sun.xyz), 0.), 4.)) + amb(i.wp, vec3f(0., 1., 0.), 1., z) * .8);
  var al = exp(-r * 3.) * (1. - ss(.6, 1., r)) * ${M3('.22', '.34', '.2')} * ss(.8, 3., d);
  let T = trn(g.cam.xyz, rd, d, z);
  c = c * T + hazeC(rd, z, g.sun.xyz) * (1. - T);
  return vec4f(min(max(c * al, vec3f(0.)), vec3f(20.)), al);
}
@vertex fn vsSnow(@builtin(vertex_index) vi: u32, @location(0) a: vec4f) -> VO {
  var o: VO; let q = quad(vi); let t = g.cam.w;
  let B = 44.;
  var p = a.xyz * B + vec3f(t * 1.3, t * .04, t * .55) + .7 * vec3f(sin(t * .9 + a.x * 60.), sin(t * .53 + a.y * 50.), cos(t * .77 + a.z * 70.));
  p = g.cam.xyz + (fract((p - g.cam.xyz) / B + .5) - .5) * B;
  let d = length(p - g.cam.xyz);
  let sz = (.012 + .045 * a.w * a.w * a.w);
  let w = p + (g.right.xyz * q.x + g.up.xyz * q.y) * max(sz, d * .0011);
  o.cp = g.vp * vec4f(w, 1.); o.uv = q; o.wp = p;
  let fade = ss(B * .5, B * .32, d) * ss(.6, 2.5, d) * min(1., sz / (d * .0011)) * ss(-.3, -1.5, p.y);
  let tw = .6 + .4 * sin(t * (1. + a.w * 2.) + a.x * 100.);
  o.pr = vec4f(fade * tw, shadow1(p), a.w, d);
  return o;
}
@fragment fn fsSnow(i: VO) -> @location(0) vec4f {
  let r = length(i.uv);
  let m = ss(1., .2, r);
  let z = zone(i.wp);
  let fw = pow(max(dot(normalize(i.wp - g.cam.xyz), g.sun.xyz), 0.), 6.);
  let c = (sunE(i.wp.y, z) * i.pr.y * (.25 + 1.6 * fw) + amb(i.wp, vec3f(0., 1., 0.), 1., z) * .15) * mix(vec3f(1., .85, .65), vec3f(1., .95, .85), i.pr.z);
  return vec4f(min(max(c * m * m * i.pr.x * exp(-SIG.g * i.pr.w * 2.), vec3f(0.)), vec3f(8.)), 0.);
}
`;

// ---------------------------------------------------------------- volumetric light shafts (half res)
const W_RAYS = S_G + W_FS + /*wgsl*/`
@group(0) @binding(0) var<uniform> g: G;
@group(0) @binding(1) var sR: sampler;
@group(0) @binding(2) var sS: sampler_comparison;
@group(0) @binding(3) var tSh: texture_depth_2d;
@group(0) @binding(4) var tW: texture_2d<f32>;
@group(0) @binding(5) var tDp: texture_depth${AA > 1 ? '_multisampled' : ''}_2d;
@group(0) @binding(6) var tV: texture_3d<f32>;
@group(0) @binding(7) var sC: sampler;
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let dp = textureLoad(tDp, vec2i(fc.xy) * 2, 0);
  let uv = fc.xy * 2. * g.res.zw;
  let nd = vec2f(uv.x * 2. - 1., 1. - uv.y * 2.);
  let rv = g.fwd.xyz + g.right.xyz * (nd.x * g.right.w) + g.up.xyz * (nd.y * g.up.w);
  let rl = length(rv); let rd = rv / rl;
  let zl = g.fwd.w / max(dp, 1e-6);
  var tm = min(zl * rl, 120.);
  if (rd.y > 1e-4) { tm = min(tm, -g.cam.y / rd.y); }
  let ro = g.cam.xyz; let sx = g.sun.xyz; let sgz = sg(g.sun.w);
  let dt = tm / ${RAYN}.;
  let j = ign(fc.xy);
  var acc = vec3f(0.);
  for (var n = 0; n < ${RAYN}; n++) {
    let t = (f32(n) + j) * dt;
    let p = ro + rd * t;
    let s = g.sm * vec4f(p, 1.);
    let vis = textureSampleCompareLevel(tSh, sS, vec2f(s.x * .5 + .5, .5 - s.y * .5), s.z - .0006);
    let o = textureSampleLevel(tV, sC, (p - vec3f(-192., -56., -192.)) / vec3f(384., 60., 384.), 0.).r;
    let mist = sat(1. - (o - .5) * 3.4);
    let dn = mix(1.9, .6, ss(-48., -6., p.y));
    let dust = .75 + .5 * ss(.2, .8, textureSampleLevel(tW, sR, (p.xz + p.y * .7) / 60. + g.cam.w * .004, 3.).r);
    acc += exp(-sgz * t * 1.3) * vis * dn * dust * (1. + 1.5 * mist * mist);
  }
  let mu = max(dot(rd, sx), 0.);
  let ph = mix(.12 + 1.8 * pow(mu, 6.) + .4 * mu * mu, .6, g.sun.w);
  let wc = mix(vec3f(1., .80, .58), PCOL, g.sun.w);
  return vec4f(min(acc * dt * sgz * wc * SUNC * ph * g.mis.y * (1. - .5 * g.sun.w), vec3f(20.)), zl);
}
`;
// depth-aware 3x3 blur of the half-res shafts (hides the sampling dither)
const W_RBLUR = W_FS + /*wgsl*/`
@group(0) @binding(0) var tR: texture_2d<f32>;
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let p = vec2i(fc.xy); let mx = vec2i(textureDimensions(tR)) - 1;
  let c = textureLoad(tR, p, 0);
  var acc = vec3f(0.); var ws = 0.;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let r = textureLoad(tR, clamp(p + vec2i(x, y) , vec2i(0), mx), 0);
    let w = 1. / (.03 + abs(r.a - c.a) / c.a);
    acc += r.rgb * w; ws += w;
  } }
  return vec4f(acc / ws, c.a);
}
`;

// ---------------------------------------------------------------- final composite
const W_POST = S_G + W_FS + /*wgsl*/`
@group(0) @binding(0) var<uniform> g: G;
@group(0) @binding(1) var sC: sampler;
@group(0) @binding(2) var tS: texture_2d<f32>;
@group(0) @binding(3) var tR: texture_2d<f32>;
@group(0) @binding(4) var tB: texture_2d<f32>;
@group(0) @binding(5) var tDp: texture_depth${AA > 1 ? '_multisampled' : ''}_2d;
fn tmap(x: vec3f) -> vec3f { return sat3((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14)); }
fn sat3(x: vec3f) -> vec3f { return clamp(x, vec3f(0.), vec3f(1.)); }
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let px = vec2i(fc.xy);
  let uv = fc.xy * g.res.zw;
  let zf = g.fwd.w / max(textureLoad(tDp, px, 0), 1e-6);
  // depth-aware upsample of the half-res shafts
  let h = fc.xy * .5 - .5; let b = floor(h); let f = h - b; let bi = vec2i(b);
  let mx = vec2i(textureDimensions(tR)) - 1;
  var acc = vec3f(0.); var ws = 0.;
  for (var k = 0; k < 4; k++) {
    let o = vec2i(k & 1, k >> 1);
    let r = textureLoad(tR, clamp(bi + o, vec2i(0), mx), 0);
    let bw = mix(1. - f.x, f.x, f32(o.x)) * mix(1. - f.y, f.y, f32(o.y));
    let w = (bw + .02) / (.02 + abs(r.a - zf) / zf);
    acc += r.rgb * w; ws += w;
  }
  var c = textureLoad(tS, px, 0).rgb + acc / ws;
  let bl = textureSampleLevel(tB, sC, uv, 0.).rgb;
  c = mix(c, bl, .06) + bl * .03;
  c *= g.mis.x;
  let q = uv - .5;
  c *= 1. - dot(q, q) * .55;
  c = tmap(c);
  let l0 = dot(c, vec3f(.2126, .7152, .0722));
  let l = mix(l0, l0 * l0 * (3. - 2. * l0), .55);
  c *= l / max(l0, 1e-4);
  c = mix(c, vec3f(l), ss(.55, 1., l) * .1);
  c = mix(vec3f(l), c, 1.06) + vec3f(.010, .004, 0.);
  c = pow(max(c, vec3f(0.)), vec3f(1. / 2.2));
  let n = ign(fc.xy) + ign(fc.xy + 37.) - 1.;
  return vec4f(c + n / 255., 1.);
}
`;
