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
  SFX = (kind, v, pan) => {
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
const mute = () => { muted = !muted; OUT.gain.setTargetAtTime(muted ? 0 : VOL, AC.currentTime, 0.08); };
document.addEventListener('visibilitychange', () => { if (AC) document.hidden ? AC.suspend() : AC.resume(); });
