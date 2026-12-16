// ============================================================================
// audio: procedural desert ambience (no sample files)
// ============================================================================
// A fixed Web Audio graph, built on the first click / key / touch and driven by a 10 Hz timer, not the frame loop.
// Layers: gusting wind, a whistle through the canyon, sand hiss, air rush (follows camera speed), drone, wind chimes
// and distant hawk cries.
let AC, OUT, muted = false, SFX = null;
function bang(v, pan) { if (SFX && v > 0.02) SFX(0, v, pan); }
function click(v) { if (SFX) SFX(1, v, 0.3); }
function ouch() { if (SFX) SFX(2, 1, 0); }
function boomS(v, pan) { if (SFX && v > 0.02) SFX(3, min(v, 1), pan); }
function whoosh(v, pan) { if (SFX && v > 0.02) SFX(4, min(v, 1), pan); }
// more effects, all synthesised: fx(kind, strength, pan)
const HITM = 5, KILLC = 6, ZAP = 7, CHIME = 8, PZT = 9, STING = 10, ALARM = 11, STEP = 12, BEAT = 13, RELOAD = 14, CHOICE = 15, DEATH = 16, CHIRP = 17, CLEAR = 18, CHARGE = 19, PICK = 20, DASH = 21;
function fx(k, v = 1, pan = 0) { if (SFX) SFX(k, v, pan); }
// narration: one voice file per story line (vo/<hash>.ogg, hash = FNV-1a of "speaker|text"); a new line cuts the old one,
// and the rest of the sound ducks while someone speaks
let VBUS = null, vSrc = null, vTok = 0;
const vCache = new Map();
const voKey = (s, x) => { let h = 0x811c9dc5; const t = s + '|' + x; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); };
async function voice(s, x) {
  if (!AC || !VBUS) return;
  const tok = ++vTok, k = voKey(s, x);
  if (vSrc) { try { vSrc.stop(); } catch { } vSrc = null; }
  let b = vCache.get(k);
  if (b === null) return;
  if (!b) {
    try { const r = await fetch(`vo/${k}.ogg?v=1`); if (!r.ok) throw 0; b = await AC.decodeAudioData(await r.arrayBuffer()); vCache.set(k, b); }
    catch { vCache.set(k, null); return; }
  }
  if (tok !== vTok) return; // a newer line started while this one loaded
  const t = AC.currentTime, src = vSrc = new AudioBufferSourceNode(AC, { buffer: b });
  src.connect(VBUS); src.start(t + 0.02);
  if (!muted) OUT.gain.setTargetAtTime(VOL * 0.55, t, 0.12);
  src.onended = () => { if (vSrc === src) { vSrc = null; if (!muted) OUT.gain.setTargetAtTime(VOL, AC.currentTime, 0.4); } };
}
const VOL = 0.78; // master level: about -18.5 LUFS, peaks near -5.5 dBFS
function mkSound(ac) {
  const sr = ac.sampleRate;
  // node of class C with options o, connected to every node / param in `to`; sources start at once
  const N = (C, o, ...to) => { const n = new C(ac, o); for (const d of to) n.connect(d); if (n.start) n.start(); return n; };
  const G = (gain, ...to) => N(GainNode, { gain }, ...to);
  const BQ = (type, frequency, Q, ...to) => N(BiquadFilterNode, { type, frequency, Q }, ...to);
  const lfo = (frequency, depth, to) => N(OscillatorNode, { frequency }, G(depth, to));
  const noise = (secs, f) => { const n = sr * secs | 0, b = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: sr }); f(b.getChannelData(0), n); f(b.getChannelData(1), n); return b; };
  // seamless brown noise loop (the end cross-fades into the start)
  const nb = noise(11, (d, n) => { for (let i = 0, b = 0; i < n + 4096; i++) { b = (b + 0.02 * (rnd() * 2 - 1)) / 1.02; if (i < n) d[i] = b * 3.5; else { const k = (i - n) / 4096; d[i - n] = d[i - n] * k + b * 3.5 * (1 - k); } } });
  // reverb impulse: 5 s of noise that fades out and gets darker
  const ir = noise(5, (d, n) => { for (let i = 0, b = 0; i < n; i++) { const t = i / sr; b += (rnd() * 2 - 1 - b) * (0.04 + 0.5 * exp(-t * 2)); d[i] = b * (1 - exp(-t * 30)) * exp(-t * 1.5) * (1 - i / n); } });

  const lim = N(DynamicsCompressorNode, { threshold: -6, knee: 6, ratio: 20, attack: 0.003, release: 0.3 }, ac.destination);
  const out = OUT = G(0, lim), wet = N(ConvolverNode, { buffer: ir }, out);
  VBUS = G(muted ? 0 : 1.05, lim);
  const src = (playbackRate, ...to) => N(AudioBufferSourceNode, { buffer: nb, loop: true, playbackRate }, ...to);
  // wind: low body that swells in slow gusts
  const wind = G(0.3, out), gust = G(1, wind); src(1, BQ('lowpass', 320, 0.6, gust)); lfo(0.05, 0.35, gust.gain); lfo(0.083, 0.25, gust.gain); lfo(0.031, 0.2, gust.gain);
  // whistle: narrow band of noise whose pitch wanders, as the wind finds the rock
  const wh = G(0.05, out, G(0.6, wet)), whF = BQ('bandpass', 760, 14, wh); src(0.81, whF);
  lfo(0.043, 180, whF.frequency); lfo(0.11, 60, whF.frequency); lfo(0.061, 0.045, wh.gain);
  // sand hiss + air rush: the same noise played at other speeds, so the loops never line up
  const wash = G(0.06, out), wave = G(1, wash), rush = G(0, out), rushF = BQ('bandpass', 300, 0.9, rush);
  src(1.7, BQ('highpass', 2600, 0.5, wave)); src(0.63, rushF); lfo(0.05, 0.6, wave.gain); lfo(0.083, 0.4, wave.gain);
  // the beach: surf rolling in and drawing back
  if (BEACH) { const surf = G(0.2, out, G(0.4, wet)); src(0.45, BQ('lowpass', 650, 0.5, surf)); src(1.3, BQ('bandpass', 1700, 0.7, surf)); lfo(0.085, 0.17, surf.gain); lfo(0.031, 0.05, surf.gain); }
  // drone: stacked fifths on D, each note a pair of slightly detuned sines that slowly beat
  const pad = G(1, out, G(1.5, wet));
  [73.42, 110, 146.83, 220, 329.63].forEach((f, i) => { const g = G(0.018 - i * 0.0025, pad); N(OscillatorNode, { frequency: f }, g); N(OscillatorNode, { frequency: f + rr(0.03, 0.11) }, g); });
  // pooled voices: oscillator -> envelope -> pan -> dry + reverb
  const pool = (n, send, type) => Array.from({ length: n }, () => { const p = N(StereoPannerNode, {}, out, G(send, wet)), g = G(0, p); return { p, g, o: N(OscillatorNode, { type }, g) }; });
  const chime = pool(4, 1.2), hawk = pool(2, 2.2, 'sawtooth');
  for (const v of hawk) v.o.connect(v.f = N(BiquadFilterNode, { type: 'lowpass', frequency: 2600 })), v.o.disconnect(v.g), v.f.connect(v.g);
  // one note: pitch glides f0 -> f1 over dur, level rises to vol in att then dies away
  const play = (vs, t, f0, f1, dur, vol, att) => {
    const v = vs.shift(), f = v.o.frequency, g = v.g.gain; vs.push(v);
    v.p.pan.setValueAtTime(rr(-0.7, 0.7), t);
    f.setValueAtTime(f0, t); f.exponentialRampToValueAtTime(f1, t + dur);
    g.setValueAtTime(0, t); g.linearRampToValueAtTime(vol, t + att); g.setTargetAtTime(0, t + att, (dur - att) / 5);
  };
  const NOTES = [0, 1, 5, 7, 8, 12, 13, 17, 19]; // a Phrygian-tinged scale, in semitones above A4
  let lt = ac.currentTime, tC = lt + 4, tW = lt + 9, lx = F[CX], ly = F[CY], lz = F[CZ];
  out.gain.setTargetAtTime(VOL, lt, 1);
  // gunshot: a crack of bright noise, a low thump and a reverb tail; quieter, darker and panned when far away
  const shotB = noise(0.6, (d, n) => { for (let i = 0; i < n; i++) { const t = i / sr; d[i] = (rnd() * 2 - 1) * (exp(-t * 28) + 0.25 * exp(-t * 5)); } });
  // one oscillator note (pitch glide f0 -> f1) and one burst of filtered noise, starting at t0
  const tone = (to, type, f0, f1, t0, dur, vol, att = 0.005) => {
    const g = G(0, to), o = N(OscillatorNode, { type, frequency: f0 }, g);
    if (f1 !== f0) { o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f1, t0 + dur); }
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + att); g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur); o.stop(t0 + dur + 0.05);
  };
  const nz = (to, type, f, Q, rate, t0, dur, vol) => {
    const g = G(0, BQ(type, f, Q, to)), b = new AudioBufferSourceNode(ac, { buffer: shotB, playbackRate: rate });
    b.connect(g); b.start(t0); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur); b.stop(t0 + dur + 0.05);
  };
  const MORE = (kind, v, pan, t) => {
    const send = [0, 0.1, 0.4, 1, 1, 1.5, 0.8, 0.15, 0, 0.3, 1.2, 1, 0.6, 1, 0.3, 0.4, 0.2][kind - 5];
    const p = N(StereoPannerNode, { pan: clamp(pan, -1, 1) }, out, G(send, wet));
    switch (kind) {
      case HITM: tone(p, 'triangle', 2100 * v, 1700 * v, t, 0.06, 0.1); break; // v 1 body, 1.35 head
      case KILLC: tone(p, 'triangle', 880, 880, t, 0.16, 0.1); tone(p, 'triangle', 1320, 1320, t + 0.07, 0.22, 0.1); break;
      case ZAP: { // EMP: a falling electric buzz, a crackle and a thump
        const lp = BQ('lowpass', 4000, 2, p); lp.frequency.setValueAtTime(4000, t); lp.frequency.exponentialRampToValueAtTime(300, t + 0.5);
        tone(lp, 'sawtooth', 1500, 70, t, 0.55, 0.15 * v); tone(lp, 'square', 1900, 90, t, 0.4, 0.08 * v);
        nz(p, 'bandpass', 3200, 2, 1, t, 0.35, 0.35 * v); tone(p, 'sine', 90, 35, t, 0.4, 0.5 * v); break;
      }
      case CHIME: [660, 880, 1320].forEach((f, i) => tone(p, 'sine', f, f, t + i * 0.09, 0.9, 0.07, 0.01)); break; // objective done
      case PZT: { const f = 440 * pow(2, [0, 3, 7, 10, 12, 15][v % 6] / 12); tone(p, 'sine', f, f, t, 0.55, 0.12, 0.01); tone(p, 'triangle', f * 2, f * 2, t, 0.3, 0.03); break; }
      case STING: { // new chapter: a slow low swell and a bell
        const lp = BQ('lowpass', 700, 0.7, p);
        for (const f of [73.42, 110, 146.83]) { tone(lp, 'sawtooth', f, f, t, 4.5, 0.05, 1.4); tone(lp, 'sawtooth', f * 1.004, f * 1.004, t, 4.5, 0.04, 1.4); }
        tone(p, 'sine', 587.3, 587.3, t + 0.15, 3.2, 0.09, 0.005); tone(p, 'sine', 880, 880, t + 0.5, 2.6, 0.05, 0.005); break;
      }
      case ALARM: { const lp = BQ('lowpass', 1800, 0.8, p); for (let i = 0; i < 6; i++) tone(lp, 'square', i % 2 ? 460 : 620, i % 2 ? 460 : 620, t + i * 0.22, 0.21, 0.05, 0.01); break; }
      case STEP: nz(p, 'lowpass', rr(380, 700), 0.8, rr(0.24, 0.34), t, 0.09, 0.22 * v); break;
      case BEAT: tone(p, 'sine', 60, 38, t, 0.16, 0.4 * v, 0.01); tone(p, 'sine', 55, 36, t + 0.2, 0.14, 0.28 * v, 0.01); break;
      case RELOAD:
        if (v < 0.5) { nz(p, 'bandpass', 2400, 3, 1.6, t, 0.05, 0.35); nz(p, 'bandpass', 1300, 2, 1.2, t + 0.14, 0.08, 0.3); } // magazine out
        else { nz(p, 'bandpass', 1500, 2, 1.3, t, 0.06, 0.35); nz(p, 'bandpass', 3300, 3, 1.8, t + 0.09, 0.05, 0.35); tone(p, 'square', 900, 900, t + 0.09, 0.03, 0.03); } // in, bolt
        break;
      case CHOICE: tone(p, 'sine', 523.3, 523.3, t, 0.7, 0.07, 0.01); tone(p, 'sine', 784, 784, t + 0.12, 0.8, 0.07, 0.01); break;
      case DEATH: tone(p, 'sine', 320, 45, t, 1.3, 0.25, 0.01); tone(p, 'triangle', 160, 30, t, 1.2, 0.1, 0.01); nz(p, 'lowpass', 500, 0.5, 0.3, t, 0.9, 0.4); break;
      case CLEAR: [523.3, 659.3, 784, 1046.5].forEach((f, i) => { tone(p, 'sine', f, f, t + i * 0.08, 1.1, 0.06, 0.008); tone(p, 'triangle', f * 2, f * 2, t + i * 0.08, 0.4, 0.015); }); break; // area clear
      case CHARGE: { const bp = BQ('bandpass', 1400, 3, p); tone(bp, 'sawtooth', 380 * v, 1500 * v, t, 0.36, 0.09); tone(p, 'sine', 760 * v, 2200 * v, t, 0.34, 0.025, 0.2); break; } // an enemy charging a shot
      case PICK: tone(p, 'triangle', v ? 988 : 660, v ? 988 : 660, t, 0.1, 0.09); tone(p, 'triangle', v ? 1480 : 990, v ? 1480 : 990, t + 0.07, 0.18, 0.09); break;
      case DASH: nz(p, 'bandpass', 900, 1.2, 0.7, t, 0.28, 0.55); tone(p, 'sine', 220, 90, t, 0.2, 0.12, 0.01); break;
      case CHIRP: { const lp = BQ('lowpass', 3200, 1, p); tone(lp, 'square', 600, 1800, t, 0.12, 0.05 * v); tone(lp, 'square', 1200, 2400, t + 0.13, 0.14, 0.05 * v); break; }
    }
  };
  SFX = (kind, v, pan) => {
    if (kind >= 5) return MORE(kind, v, pan, ac.currentTime);
    const t = ac.currentTime, p = N(StereoPannerNode, { pan: clamp(pan, -1, 1) }, out, G(0.5 + (1 - v) * 1.5, wet));
    if (kind === 0) {
      const f = N(BiquadFilterNode, { type: 'lowpass', frequency: 1200 + 7000 * v, Q: 0.5 }, p), g = G(0.9 * v, f);
      N(AudioBufferSourceNode, { buffer: shotB, playbackRate: rr(0.9, 1.1) }, g);
      const tg = G(0, p), o = N(OscillatorNode, { frequency: 120 }, tg);
      o.frequency.exponentialRampToValueAtTime(40, t + 0.15); tg.gain.setValueAtTime(0.7 * v, t); tg.gain.exponentialRampToValueAtTime(0.001, t + 0.2); o.stop(t + 0.25);
    } else if (kind === 3) { // explosion: a long low roar and a deep thump
      const f = N(BiquadFilterNode, { type: 'lowpass', frequency: 300 + 1400 * v, Q: 0.3 }, p), g = G(0, f);
      g.gain.setValueAtTime(1.6 * v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
      N(AudioBufferSourceNode, { buffer: shotB, playbackRate: 0.22 }, g);
      N(AudioBufferSourceNode, { buffer: shotB, playbackRate: 0.13 }, g);
      const tg = G(0, p), o = N(OscillatorNode, { frequency: 70 }, tg);
      o.frequency.exponentialRampToValueAtTime(22, t + 0.9); tg.gain.setValueAtTime(1.1 * v, t); tg.gain.exponentialRampToValueAtTime(0.001, t + 1); o.stop(t + 1.1);
    } else if (kind === 4) { // missile launch: a hissing whoosh
      const f = N(BiquadFilterNode, { type: 'bandpass', frequency: 500, Q: 1.2 }, p), g = G(0, f);
      f.frequency.exponentialRampToValueAtTime(2600, t + 0.5); g.gain.setValueAtTime(1.4 * v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
      N(AudioBufferSourceNode, { buffer: shotB, playbackRate: 0.5 }, g);
      N(AudioBufferSourceNode, { buffer: shotB, playbackRate: 0.35 }, g);
    } else { // 1 reload click, 2 hurt thud
      const g = G(0, p), o = N(OscillatorNode, { type: kind === 1 ? 'square' : 'sine', frequency: kind === 1 ? 1800 * v : 90 }, g);
      g.gain.setValueAtTime(kind === 1 ? 0.05 : 0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + (kind === 1 ? 0.04 : 0.3)); o.stop(t + 0.35);
    }
  };
  return () => {
    const now = ac.currentTime, t = now + 0.05, dt = now - lt;
    if (dt <= 0) return;
    let v = hypot(F[CX] - lx, F[CY] - ly, F[CZ] - lz) / dt; if (v > 60) v = 0; // ignore jumps to a viewpoint
    lt = now; lx = F[CX]; ly = F[CY]; lz = F[CZ];
    rush.gain.setTargetAtTime(0.5 * pow(min(v / 26, 1), 1.2), t, 0.3); rushF.frequency.setTargetAtTime(220 + v * 14, t, 0.3);
    const s = clamp(1 + ly / 30, 0, 1); wind.gain.setTargetAtTime(0.22 + 0.25 * s, t, 0.5); // more wind higher up
    if (!MAP && t > tC) { // wind chimes: a few notes in a quick cluster
      let tt = t;
      for (let n = 1 + rnd() * 3 | 0; n--;) { const f = 880 * pow(2, NOTES[rnd() * 9 | 0] / 12); play(chime, tt, f, f, 4, rr(0.012, 0.03), 0.004); tt += rr(0.08, 0.35); }
      tC = tt + rr(3, 11);
    }
    if (!MAP && t > tW) { // a distant hawk: 1-2 falling screeches
      let tt = t;
      for (let n = 1 + (rnd() < 0.5); n--;) { const f = rr(1900, 2500), d = rr(0.7, 1.2); play(hawk, tt, f, f * rr(0.55, 0.7), d, 0.022, 0.06); tt += d + rr(0.2, 0.5); }
      tW = tt + rr(18, 45);
    }
  };
}
// called on every click / key / touch: builds the graph once and resumes it when the browser allows
function sound() {
  if (!AC) { AC = new AudioContext({ latencyHint: 'playback' }); setInterval(mkSound(AC), 100); }
  if (AC.state === 'suspended' && !document.hidden) AC.resume();
}
const mute = () => { muted = !muted; OUT.gain.setTargetAtTime(muted ? 0 : vSrc ? VOL * 0.55 : VOL, AC.currentTime, 0.08); VBUS.gain.setTargetAtTime(muted ? 0 : 1.05, AC.currentTime, 0.08); };
document.addEventListener('visibilitychange', () => { if (AC) document.hidden ? AC.suspend() : AC.resume(); });
