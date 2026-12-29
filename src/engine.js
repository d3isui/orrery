/* ORRERY — generative audio engine (Web Audio API) */
(function () {
  const D = window.ORRERY_DEFS;
  const LOOKAHEAD = 0.14; // seconds scheduled ahead
  const TICK_MS = 25;

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const rand = Math.random;
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const expMap = (v, lo, hi) => lo * Math.pow(hi / lo, clamp(v, 0, 1));
  const euclid = (k, n, rot) => {
    const out = new Array(n).fill(false);
    if (k <= 0) return out;
    for (let i = 0; i < n; i++) out[(i + rot) % n] = ((i * k) % n) < k;
    return out;
  };
  const weighted = (weights) => {
    let sum = 0;
    for (const w of weights) sum += w;
    let r = rand() * sum;
    for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r <= 0) return i; }
    return weights.length - 1;
  };

  // default send levels per voice: Drone, Bass, Arp, Bells, A, B, C, D
  const REV = [0.75, 0.08, 0.45, 0.8, 0.25, 0.3, 0.6, 0.55];
  const DLY = [0.08, 0.0, 0.6, 0.55, 0.15, 0.3, 0.25, 0.5];
  const FTYPE = { lp: 'lowpass', bp: 'bandpass', hp: 'highpass' };
  const cutoffHz = (n) => 20 * Math.pow(1000, n);
  const filterQ = (vp) => (vp.ftype === 'bp' ? 0.6 + vp.reso * 12 : 0.5 + Math.pow(vp.reso, 1.5) * 18);
  // hold an AudioParam at its current curve value from time t (legato-safe)
  const hold = (p, t) => { if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(t); else p.cancelScheduledValues(t); };
  // one-shot ADSR on an AudioParam; gate = note length in seconds. Returns the time the release ends.
  const adsr = (p, t, peak, vp, gate) => {
    const A = Math.max(0.001, vp.attack), tau = Math.max(0.001, vp.decay / 3), S = vp.sustain, R = Math.max(0.004, vp.release);
    p.setValueAtTime(0, t);
    let lvl;
    if (gate <= A) { lvl = peak * (gate / A); p.linearRampToValueAtTime(lvl, t + gate); }
    else {
      p.linearRampToValueAtTime(peak, t + A);
      p.setTargetAtTime(peak * S, t + A, tau);
      lvl = peak * (S + (1 - S) * Math.exp(-(gate - A) / tau));
      p.setValueAtTime(lvl, t + gate);
    }
    p.linearRampToValueAtTime(0, t + gate + R);
    return t + gate + R;
  };
  const VOICE_PEAK = [0.22, 0.7, 0.5, 0.55]; // sample-source levels for synth voices

  const RECORDER_WORKLET = `
  class Rec extends AudioWorkletProcessor {
    constructor(){ super(); this.on=false; this.bufL=new Float32Array(8192); this.bufR=new Float32Array(8192); this.n=0;
      this.port.onmessage=(e)=>{ if(e.data==='start'){this.on=true;this.n=0;} else if(e.data==='stop'){ this.flush(); this.on=false; this.port.postMessage({done:true}); } }; }
    flush(){ if(this.n>0){ this.port.postMessage({l:this.bufL.slice(0,this.n), r:this.bufR.slice(0,this.n)}); this.n=0; } }
    process(inputs){ const inp=inputs[0]; if(this.on && inp && inp.length){ const l=inp[0], r=inp[1]||inp[0];
        for(let i=0;i<l.length;i++){ this.bufL[this.n]=l[i]; this.bufR[this.n]=r[i]; this.n++; if(this.n===this.bufL.length) this.flush(); } }
      return true; }
  }
  registerProcessor('orrery-rec', Rec);`;

  class Engine {
    constructor() {
      this.P = {};
      for (const m of D.MODULES) for (const k of m.knobs) this.P[k.id] = k.def;
      this.faders = D.FADER_DEFAULTS.slice();
      this.mutes = new Array(8).fill(false);
      this.slotModes = D.SLOT_DEFAULT_MODES.slice();
      this.smp = new Array(8).fill(null); // per-voice sample: {name, buf, rev, peaks, dur, user}
      this.vp = [0, 1, 2, 3, 4, 5, 6, 7].map((v) => Engine.voiceDefaults(v));
      this.droneSrc = [];
      this.playing = false;
      this.hold = false;
      this.listeners = [];
      this.step = 0;
      this.bar = 0;
      this.ctx = null;
      this.recording = false;
      this.harm = { degree: 0, tones: [], name: '' };
      this.patterns = {};
    }

    static voiceDefaults(v) {
      const base = {
        src: v < 4 ? 'synth' : 'sample', start: 0, end: 1, gain: 0, pan: 0, tune: 0, fine: 0,
        attack: 0.003, decay: 0.3, sustain: 1, release: 0.04,
        ftype: 'lp', cutoff: 1, reso: 0.1, drive: 0, crush: 0, chorus: 0, echo: DLY[v], verb: REV[v],
      };
      const over = [
        { attack: 1.2, decay: 1.5, sustain: 0.85, release: 2.5, chorus: 0.2 }, // drone
        { attack: 0.004, decay: 0.25, sustain: 0.7, release: 0.06 }, // bass
        { attack: 0.003, decay: 0.35, sustain: 0.4, release: 0.2 }, // arp
        { attack: 0.012, decay: 1.2, sustain: 0, release: 1.4, cutoff: 0.8 }, // bells (softened)
      ][v] || {};
      return { ...base, ...over };
    }
    // backwards-compatible view of the four sample slots
    get slots() { return this.smp.slice(4); }
    get slotP() { return this.vp.slice(4); }

    on(cb) { this.listeners.push(cb); }
    emit(ev) { for (const cb of this.listeners) cb(ev); }

    /* ---------- graph ---------- */
    init() {
      if (this.ctx) return;
      const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'balanced' }));
      const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };

      // master
      this.master = g(this.P.master * 1.333);
      // DC blocker on the master input
      this.dcBlock = ctx.createBiquadFilter(); this.dcBlock.type = 'highpass'; this.dcBlock.frequency.value = 18; this.dcBlock.Q.value = 0.5;
      this.comp = ctx.createDynamicsCompressor();
      Object.assign(this.comp, {});
      this.comp.threshold.value = -16; this.comp.knee.value = 12; this.comp.ratio.value = 3;
      this.comp.attack.value = 0.012; this.comp.release.value = 0.25;
      this.limiter = ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -1.5; this.limiter.knee.value = 0; this.limiter.ratio.value = 20;
      this.limiter.attack.value = 0.002; this.limiter.release.value = 0.08;
      this.outAnalyser = ctx.createAnalyser(); this.outAnalyser.fftSize = 2048;
      this.specAnalyser = ctx.createAnalyser(); this.specAnalyser.fftSize = 8192; this.specAnalyser.smoothingTimeConstant = 0.7;
      this.specBuf = new Float32Array(this.specAnalyser.frequencyBinCount);
      this.binPc = new Int8Array(this.specBuf.length).fill(-1);
      for (let b = 1; b < this.binPc.length; b++) {
        const f = (b * ctx.sampleRate) / this.specAnalyser.fftSize;
        if (f > 55 && f < 4200) this.binPc[b] = ((Math.round(12 * Math.log2(f / 440)) + 9) % 12 + 12) % 12;
      }
      // tape: wow + flutter (modulated short delay), gentle high cut, soft saturation
      this.tapeDelay = ctx.createDelay(0.05); this.tapeDelay.delayTime.value = 0.008;
      const wow = ctx.createOscillator(); wow.frequency.value = 0.55;
      const flut = ctx.createOscillator(); flut.frequency.value = 6.3;
      this.wowAmt = g(0); this.flutAmt = g(0);
      wow.connect(this.wowAmt); flut.connect(this.flutAmt); this.wowAmt.connect(this.tapeDelay.delayTime); this.flutAmt.connect(this.tapeDelay.delayTime);
      wow.start(); flut.start();
      this.tapeLP = ctx.createBiquadFilter(); this.tapeLP.type = 'lowpass'; this.tapeLP.frequency.value = 20000; this.tapeLP.Q.value = 0.5;
      this.tapeSat = ctx.createWaveShaper(); this.tapeSat.oversample = '2x';
      this.master.connect(this.tapeDelay); this.tapeDelay.connect(this.tapeLP); this.tapeLP.connect(this.tapeSat); this.tapeSat.connect(this.dcBlock);
      this.dcBlock.connect(this.comp); this.comp.connect(this.limiter);
      this.limiter.connect(this.outAnalyser); this.limiter.connect(this.specAnalyser); this.limiter.connect(ctx.destination);

      this.mixBus = g(0.9); this.mixBus.connect(this.master);

      // reverb
      this.revIn = g(1);
      const revHP = ctx.createBiquadFilter(); revHP.type = 'highpass'; revHP.frequency.value = 180;
      this.convolver = ctx.createConvolver();
      this.revOut = g(0);
      this.revDamp = ctx.createBiquadFilter(); this.revDamp.type = 'lowpass'; this.revDamp.Q.value = 0.4;
      this.revDuck = g(1);
      this.revIn.connect(revHP); revHP.connect(this.convolver); this.convolver.connect(this.revDamp); this.revDamp.connect(this.revOut); this.revOut.connect(this.revDuck); this.revDuck.connect(this.master);
      this.buildImpulse();

      // ping-pong delay
      this.dlyIn = g(1);
      this.dlyL = ctx.createDelay(4); this.dlyR = ctx.createDelay(4);
      this.dlyFb = g(0.4);
      this.dlyTone = ctx.createBiquadFilter(); this.dlyTone.type = 'lowpass'; this.dlyTone.frequency.value = 3200;
      const dlyHP = ctx.createBiquadFilter(); dlyHP.type = 'highpass'; dlyHP.frequency.value = 220;
      const merger = ctx.createChannelMerger(2);
      this.dlyOut = g(0);
      this.dlyIn.connect(dlyHP); dlyHP.connect(this.dlyL);
      this.dlyL.connect(this.dlyR); this.dlyR.connect(this.dlyTone); this.dlyTone.connect(this.dlyFb); this.dlyFb.connect(this.dlyL);
      this.dlyL.connect(merger, 0, 0); this.dlyR.connect(merger, 0, 1);
      merger.connect(this.dlyOut); this.dlyOut.connect(this.master); this.dlyOut.connect(this.revIn);

      // channels
      this.ch = D.CHANNELS.map((c, i) => {
        const input = g(1), fader = g(this.faderGain(this.faders[i])), mute = g(this.mutes[i] ? 0 : 1);
        const an = ctx.createAnalyser(); an.fftSize = 512;
        const rs = g(REV[i]), ds = g(DLY[i]);
        input.connect(fader); fader.connect(mute);
        mute.connect(this.mixBus); mute.connect(an); mute.connect(rs); mute.connect(ds);
        rs.connect(this.revIn); ds.connect(this.dlyIn);
        return { input, fader, mute, an, rs, ds, buf: new Float32Array(512) };
      });

      this.buildVoiceChains();
      this.buildDrone();
      this.buildBass();
      for (let v = 0; v < 8; v++) this.applyVoice(v);
      this.makeFactorySamples();
      this.initHarmony();
      this.initPatterns();
      this.applyAll();

      this.levels = new Float32Array(9);
    }

    faderGain(v) { return v <= 0.001 ? 0 : Math.pow(v, 2) * 1.6; }

    buildImpulse() {
      const ctx = this.ctx;
      const dur = 1 + this.P.verbSize * 9;
      const rate = ctx.sampleRate;
      const len = Math.floor(dur * rate);
      const ir = ctx.createBuffer(2, len, rate);
      for (let c = 0; c < 2; c++) {
        const d = ir.getChannelData(c);
        let lp = 0;
        for (let i = 0; i < len; i++) {
          const t = i / len;
          const env = Math.pow(1 - t, 2.2 + this.P.verbSize) * (i < rate * 0.01 ? i / (rate * 0.01) : 1);
          const damp = 0.35 + 0.6 * (1 - t); // darker as it decays
          lp += damp * ((rand() * 2 - 1) - lp);
          d[i] = lp * env;
        }
      }
      this.convolver.buffer = ir;
    }

    buildDrone() {
      const ctx = this.ctx;
      this.droneFilter = ctx.createBiquadFilter(); this.droneFilter.type = 'lowpass'; this.droneFilter.Q.value = 0.9;
      this.droneVCA = ctx.createGain(); this.droneVCA.gain.value = 0;
      this.droneMix = ctx.createGain(); this.droneMix.connect(this.droneFilter);
      this.breathG = ctx.createGain(); this.duckG = ctx.createGain();
      const breathLFO = ctx.createOscillator(); breathLFO.frequency.value = 0.11;
      this.breathAmt = ctx.createGain(); this.breathAmt.gain.value = 0;
      breathLFO.connect(this.breathAmt); this.breathAmt.connect(this.breathG.gain); breathLFO.start();
      this.droneFilter.connect(this.droneVCA); this.droneVCA.connect(this.breathG); this.breathG.connect(this.duckG); this.duckG.connect(this.vc[0].input);
      this.droneLFO = ctx.createOscillator(); this.droneLFO.frequency.value = 0.07;
      this.droneLFOAmt = ctx.createGain(); this.droneLFOAmt.gain.value = 0;
      this.droneLFO.connect(this.droneLFOAmt); this.droneLFOAmt.connect(this.droneFilter.detune);
      this.droneLFO.start();
      this.shimmerBus = ctx.createGain(); this.shimmerBus.gain.value = 0;
      const trem = ctx.createOscillator(); trem.frequency.value = 0.19;
      const tremAmt = ctx.createGain(); tremAmt.gain.value = 0.35;
      const shimVCA = ctx.createGain(); shimVCA.gain.value = 0.6;
      trem.connect(tremAmt); tremAmt.connect(shimVCA.gain); trem.start();
      this.shimmerBus.connect(shimVCA); shimVCA.connect(this.droneVCA);
      this.droneVoices = [];
      for (let i = 0; i < 4; i++) {
        const a = ctx.createOscillator(), b = ctx.createOscillator(), s = ctx.createOscillator();
        a.type = 'sawtooth'; b.type = 'sawtooth'; s.type = 'sine';
        const vg = ctx.createGain(); vg.gain.value = 0.11;
        const pan = ctx.createStereoPanner(); pan.pan.value = [-0.5, 0.5, -0.2, 0.25][i];
        a.connect(vg); b.connect(vg); vg.connect(pan); pan.connect(this.droneMix);
        const sg = ctx.createGain(); sg.gain.value = 0.12; s.connect(sg); sg.connect(this.shimmerBus);
        a.start(); b.start(); s.start();
        this.droneVoices.push({ a, b, s, vg, pan });
      }
    }

    buildBass() {
      const ctx = this.ctx;
      this.bassOsc = ctx.createOscillator(); this.bassOsc.type = 'sawtooth';
      this.bassSub = ctx.createOscillator(); this.bassSub.type = 'sine';
      const og = (this.bassOscG = ctx.createGain()); og.gain.value = 0.5;
      const sg = (this.bassSubG = ctx.createGain()); sg.gain.value = 0.7;
      this.bassFilter = ctx.createBiquadFilter(); this.bassFilter.type = 'lowpass';
      this.bassShaper = ctx.createWaveShaper(); this.bassShaper.oversample = '2x';
      this.bassVCA = ctx.createGain(); this.bassVCA.gain.value = 0;
      this.bassOsc.connect(og); og.connect(this.bassFilter);
      this.bassSub.connect(sg); sg.connect(this.bassVCA);
      this.bassFilter.connect(this.bassShaper); this.bassShaper.connect(this.bassVCA);
      this.bassVCA.connect(this.vc[1].input);
      this.bassOsc.start(); this.bassSub.start();
      this.bassOsc.frequency.value = 55; this.bassSub.frequency.value = 27.5;
    }

    setDriveCurve() {
      const k = 1 + this.P.bassDrive * 18;
      const n = 1024, c = new Float32Array(n), norm = Math.tanh(k);
      for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(k * x) / norm; }
      this.bassShaper.curve = c;
    }

    /* ---------- factory samples ---------- */
    makeFactorySamples() {
      const sr = this.ctx.sampleRate;
      const mk = (secs, fn, name, norm = 0.9) => {
        const len = Math.floor(secs * sr);
        const b = this.ctx.createBuffer(1, len, sr);
        const d = b.getChannelData(0);
        fn(d, len, sr);
        let peak = 0; for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(d[i]));
        if (peak > 0) for (let i = 0; i < len; i++) d[i] *= norm / peak;
        return { name, buf: b, user: false };
      };
      const thump = mk(0.7, (d, len, sr) => {
        let ph = 0;
        for (let i = 0; i < len; i++) { const t = i / sr; const f = 42 + 110 * Math.exp(-t * 28); ph += (2 * Math.PI * f) / sr; d[i] = Math.sin(ph) * Math.exp(-t * 6) + (i < 200 ? (rand() - 0.5) * 0.3 * (1 - i / 200) : 0); }
      }, 'Thump (factory)', 0.55);
      const tick = mk(0.16, (d, len, sr) => {
        let hp = 0, prev = 0;
        for (let i = 0; i < len; i++) { const t = i / sr; const n = rand() * 2 - 1; hp = 0.82 * (hp + n - prev); prev = n; d[i] = (hp * 0.8 + Math.sin(2 * Math.PI * 7400 * t) * 0.15 + Math.sin(2 * Math.PI * 10230 * t) * 0.1) * Math.exp(-t * 45); }
      }, 'Tick (factory)');
      const air = mk(4.0, (d, len, sr) => {
        // breathy formant noise: resonant bandpasses on noise, slowly sweeping
        const bp = (f, q) => { const w = (2 * Math.PI * f) / sr, al = Math.sin(w) / (2 * q); return { b0: al, b2: -al, a1: -2 * Math.cos(w), a2: 1 - al, a0: 1 + al, x1: 0, x2: 0, y1: 0, y2: 0 }; };
        const run = (s, x) => { const y = (s.b0 * x + s.b2 * s.x2 - s.a1 * s.y1 - s.a2 * s.y2) / s.a0; s.x2 = s.x1; s.x1 = x; s.y2 = s.y1; s.y1 = y; return y; };
        let f1 = bp(600, 8), f2 = bp(1150, 10), f3 = bp(2600, 12);
        for (let i = 0; i < len; i++) {
          const t = i / sr;
          if (i % 256 === 0) { f1 = Object.assign(bp(500 + 250 * Math.sin(t * 1.3), 9), { x1: f1.x1, x2: f1.x2, y1: f1.y1, y2: f1.y2 }); f2 = Object.assign(bp(1100 + 500 * Math.sin(t * 0.8 + 1), 11), { x1: f2.x1, x2: f2.x2, y1: f2.y1, y2: f2.y2 }); }
          const n = rand() * 2 - 1;
          const env = Math.min(1, t * 3) * Math.min(1, (4 - t) * 2) * (0.6 + 0.4 * Math.sin(t * 2.1));
          d[i] = (run(f1, n) + run(f2, n) * 0.8 + run(f3, n) * 0.4) * env;
        }
      }, 'Air (factory)');
      const glass = mk(2.5, (d, len, sr) => {
        const f = 261.63; const partials = [[1, 1, 1.6], [2.01, 0.5, 2.4], [3.98, 0.32, 3.5], [5.43, 0.2, 5], [7.12, 0.12, 7]];
        for (let i = 0; i < len; i++) { const t = i / sr; let s = 0; for (const [m, a, dc] of partials) s += Math.sin(2 * Math.PI * f * m * t) * a * Math.exp(-t * dc); d[i] = s * Math.min(1, i / 60); }
      }, 'Glass (factory)');
      // pitched factory sounds for the synth voices (root = C4)
      const C4 = 261.63;
      const pad = (() => {
        // perfectly periodic so it loops without a click
        const L = Math.floor(2 * sr), cycles = Math.round(C4 * 2), f0 = (cycles * sr) / L;
        const b = this.ctx.createBuffer(1, L, sr), d = b.getChannelData(0);
        const ph = Array.from({ length: 12 }, () => rand() * Math.PI * 2);
        for (let i = 0; i < L; i++) {
          const t = i / sr; let x = 0;
          for (let n = 1; n <= 12; n++) {
            const wob = 1 + 0.35 * Math.sin(2 * Math.PI * 0.5 * t * (n % 3 + 1) + ph[n - 1]); // 0.5 Hz multiples: periodic
            x += (Math.sin(2 * Math.PI * f0 * n * t + ph[n - 1]) / Math.pow(n, 1.35)) * wob;
          }
          d[i] = x;
        }
        let pk = 0; for (let i = 0; i < L; i++) pk = Math.max(pk, Math.abs(d[i])); for (let i = 0; i < L; i++) d[i] *= 0.8 / pk;
        return { name: 'Warm Pad (factory)', buf: b, user: false };
      })();
      const roundBass = mk(1.6, (d, len, sr) => {
        for (let i = 0; i < len; i++) {
          const t = i / sr; let x = 0;
          for (let n = 1; n <= 10; n++) x += (Math.sin(2 * Math.PI * C4 * n * t) / n) * Math.exp(-t * (1.5 + n * 0.9));
          d[i] = x * Math.min(1, i / 40);
        }
      }, 'Round Bass (factory)');
      const felt = mk(1.8, (d, len, sr) => {
        for (let i = 0; i < len; i++) {
          const t = i / sr;
          const x = Math.sin(2 * Math.PI * C4 * t) + 0.3 * Math.sin(2 * Math.PI * C4 * 2 * t) * Math.exp(-t * 3) + 0.08 * Math.sin(2 * Math.PI * C4 * 3 * t) * Math.exp(-t * 6);
          const hammer = i < 300 ? (rand() - 0.5) * 0.15 * (1 - i / 300) : 0;
          d[i] = (x * Math.exp(-t * 2.6) + hammer) * Math.min(1, i / (0.006 * sr));
        }
      }, 'Felt (factory)');
      const kalimba = mk(2.6, (d, len, sr) => {
        for (let i = 0; i < len; i++) {
          const t = i / sr;
          const x = Math.sin(2 * Math.PI * C4 * t) * Math.exp(-t * 1.6) + 0.18 * Math.sin(2 * Math.PI * C4 * 6.27 * t) * Math.exp(-t * 9) + 0.06 * Math.sin(2 * Math.PI * C4 * 2 * t) * Math.exp(-t * 4);
          d[i] = x * Math.min(1, i / (0.004 * sr));
        }
      }, 'Kalimba (factory)');
      this.factory = [pad, roundBass, felt, kalimba, thump, tick, air, glass];
      for (let v = 0; v < 8; v++) this.setSample(v, this.factory[v]);
    }

    setSample(v, s) {
      const ch = s.buf.numberOfChannels;
      const rev = this.ctx.createBuffer(ch, s.buf.length, s.buf.sampleRate);
      for (let c = 0; c < ch; c++) { const src = s.buf.getChannelData(c), dst = rev.getChannelData(c); for (let j = 0, n = src.length; j < n; j++) dst[j] = src[n - 1 - j]; }
      // peaks for waveform drawing
      const N = 1200, peaks = new Float32Array(N), d0 = s.buf.getChannelData(0), per = Math.max(1, Math.floor(d0.length / N));
      for (let p = 0; p < N; p++) { let m = 0; for (let j = p * per, e = Math.min(d0.length, j + per); j < e; j += Math.max(1, per >> 6)) m = Math.max(m, Math.abs(d0[j])); peaks[p] = m; }
      this.smp[v] = { ...s, rev, peaks, dur: s.buf.duration, grainPos: rand() };
      if (v === 0 && this.droneSrc.length) this.restartDroneSamples();
      this.emit({ type: 'sample', voice: v, info: this.smp[v] });
    }

    async loadSample(v, arrayBuffer, name) {
      this.init();
      const buf = await this.ctx.decodeAudioData(arrayBuffer);
      this.vp[v].start = 0; this.vp[v].end = 1;
      this.setSample(v, { name, buf, user: true });
      if (v < 4 && this.vp[v].src !== 'sample') this.setVoiceParam(v, 'src', 'sample');
      return this.smp[v];
    }
    resetSample(v) { this.init(); this.setSample(v, this.factory[v]); }
    setSlotMode(i, mode) { this.slotModes[i] = mode; this.emit({ type: 'mode', slot: i, mode }); }

    /* ---------- parameters ---------- */
    set(id, v) {
      this.P[id] = v;
      if (!this.ctx) return;
      const t = this.ctx.currentTime, P = this.P;
      switch (id) {
        case 'master': this.master.gain.setTargetAtTime(v * 1.333, t, 0.03); break;
        case 'verbMix': this.revOut.gain.setTargetAtTime(Math.pow(v, 1.5) * 1.1, t, 0.05); break;
        case 'verbSize': clearTimeout(this._irT); this._irT = setTimeout(() => this.buildImpulse(), 180); break;
        case 'echoMix': this.dlyOut.gain.setTargetAtTime(v * 0.7, t, 0.05); this.dlyFb.gain.setTargetAtTime(0.15 + v * 0.62, t, 0.05); break;
        case 'echoTime': case 'tempo': {
          const stepDur = 60 / P.tempo / 4, steps = D.DELAY_TIMES[P.echoTime].steps;
          this.dlyL.delayTime.setTargetAtTime(Math.min(3.9, stepDur * steps), t, 0.08);
          this.dlyR.delayTime.setTargetAtTime(Math.min(3.9, stepDur * steps), t, 0.08);
          break;
        }
        case 'droneTone': this.droneFilter.frequency.setTargetAtTime(expMap(v, 120, 7000), t, 0.08); this.droneFilter.Q.setTargetAtTime(0.7 + v * 2, t, 0.1); break;
        case 'droneDetune': {
          const c = 2 + v * 28;
          this.droneVoices.forEach((dv, i) => { dv.a.detune.setTargetAtTime(-c * (1 + i * 0.13), t, 0.1); dv.b.detune.setTargetAtTime(c * (1 + i * 0.11), t, 0.1); });
          break;
        }
        case 'droneDrift': this.droneLFOAmt.gain.setTargetAtTime(v * 1500, t, 0.1); this.droneLFO.frequency.setTargetAtTime(0.03 + v * 0.18, t, 0.1); break;
        case 'droneWave': {
          const type = ['sawtooth', 'square', 'triangle', 'sine'][v];
          this.droneVoices.forEach((dv) => { dv.a.type = type; dv.b.type = type; });
          this.droneMix.gain.setTargetAtTime([1, 0.62, 1.5, 1.9][v], t, 0.05);
          break;
        }
        case 'droneBreath': this.breathG.gain.setTargetAtTime(1 - v * 0.45, t, 0.1); this.breathAmt.gain.setTargetAtTime(v * 0.45, t, 0.1); break;
        case 'bassSub': this.bassSubG.gain.setTargetAtTime(this.vp[1].src === 'synth' ? v : 0, t, 0.03); break;
        case 'verbDamp': this.revDamp.frequency.setTargetAtTime(expMap(1 - v, 900, 18000), t, 0.05); break;
        case 'tape': {
          this.wowAmt.gain.setTargetAtTime(v * 0.0022, t, 0.1); this.flutAmt.gain.setTargetAtTime(v * 0.00022, t, 0.1);
          this.tapeLP.frequency.setTargetAtTime(20000 - v * 13000, t, 0.1);
          if (v < 0.01) this.tapeSat.curve = null;
          else { const k = 1 + v * 2.5, n = 1024, c = new Float32Array(n), nm = Math.tanh(k); for (let j = 0; j < n; j++) { const x = (j / (n - 1)) * 2 - 1; c[j] = Math.tanh(k * x) / nm; } this.tapeSat.curve = c; }
          break;
        }
        case 'arpDir': this.genArp(false); break;
        case 'transpose': this.updateChord(t + 0.02); break;
        case 'droneShimmer': this.shimmerBus.gain.setTargetAtTime(Math.pow(v, 1.4) * 0.9, t, 0.1); break;
        case 'bassCutoff': case 'bassReso': this.bassFilter.Q.setTargetAtTime(0.5 + Math.pow(P.bassReso, 1.6) * 20, t, 0.03); break;
        case 'bassDrive': this.setDriveCurve(); break;
        case 'bassPattern': this.genBass(); break;
        case 'arpLength': this.genArp(true); break;
        case 'scale': case 'root': this.harm.degree = 0; this.updateChord(t + 0.02); break;
        case 'spread': case 'color': this.updateChord(t + 0.02); break;
        default: break;
      }
    }

    applyAll() {
      for (const id of ['master', 'verbMix', 'echoMix', 'echoTime', 'droneTone', 'droneDetune', 'droneDrift', 'droneShimmer', 'bassReso', 'bassDrive', 'droneWave', 'droneBreath', 'bassSub', 'verbDamp', 'tape']) this.set(id, this.P[id]);
    }

    setFader(i, v) { this.faders[i] = v; if (this.ctx) this.ch[i].fader.gain.setTargetAtTime(this.faderGain(v), this.ctx.currentTime, 0.02); }
    setMute(i, m) { this.mutes[i] = m; if (this.ctx) this.ch[i].mute.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.015); }

    /* ---------- harmony ---------- */
    scale() { return D.SCALES[this.P.scale].steps; }
    initHarmony() { this.harm.degree = 0; this.updateChord(this.ctx.currentTime); }

    // MIDI note for scale degree (any integer) above base midi
    degToMidi(deg, base) {
      const sc = this.scale(), n = sc.length;
      const oct = Math.floor(deg / n), idx = ((deg % n) + n) % n;
      return base + this.P.root + (this.P.transpose || 0) + 12 * oct + sc[idx];
    }

    chordDegrees() {
      const d = this.harm.degree, c = this.P.color, n = this.scale().length;
      const degs = [d, d + 2, d + 4];
      if (n >= 6) {
        if (c > 0.3) degs.push(d + 6);
        if (c > 0.65) degs.push(d + 8);
        if (c > 0.85 && this._sus) degs[1] = d + 3; // sus4
      } else {
        if (c > 0.4) degs.push(d + 3);
        if (c > 0.75) degs.push(d + 5);
      }
      return degs;
    }

    updateChord(time) {
      if (!this.ctx) return;
      const degs = this.chordDegrees();
      const tones = degs.map((dg) => this.degToMidi(dg, 48));
      this.harm.tones = tones;
      this.harm.name = this.chordName(tones);
      // drone voicing
      const s = this.P.spread;
      const four = [tones[0], tones[1], tones[2], tones[3] !== undefined ? tones[3] : tones[0] + 12];
      if (tones.length > 4) four[3] = tones[4];
      const voiced = four.map((m, i) => m + 12 * Math.round(i * s * 0.8) - (i === 0 && s > 0.6 ? 12 : 0));
      const tau = 0.03 + Math.pow(this.P.droneSwell, 2) * 2.5;
      voiced.forEach((m, i) => {
        const v = this.droneVoices[i], f = mtof(m);
        v.a.frequency.setTargetAtTime(f, time, tau);
        v.b.frequency.setTargetAtTime(f, time, tau);
        v.s.frequency.setTargetAtTime(f * 3, time, tau * 1.3);
      });
      this.droneVoiced = voiced;
      this.droneSrc.forEach((d, i) => d.src.playbackRate.setTargetAtTime(this.droneRate(voiced[i]), time, tau));
      if (this.playing && this._chordKnown) this.droneEnv(time, true);
      this._chordKnown = true;
      this.emit({ type: 'chord', name: this.harm.name, time, tones });
    }

    chordName(tones) {
      const r = tones[0], pc = (m) => ((m % 12) + 12) % 12;
      const iv = tones.map((m) => pc(m - r));
      const has = (x) => iv.includes(x);
      let q = '';
      if (has(3) && has(6)) q = 'dim';
      else if (has(4) && has(8)) q = 'aug';
      else if (has(5) && !has(3) && !has(4)) q = 'sus4';
      else if (has(2) && !has(3) && !has(4)) q = 'sus2';
      else if (has(3)) q = 'm';
      let ext = '';
      if (has(11)) ext = q === 'm' ? 'maj7' : 'maj7';
      else if (has(10)) ext = '7';
      if (tones.length > 4 && has(2) && (has(3) || has(4))) ext = ext ? ext.replace('7', '9') : 'add9';
      if (q === 'dim' && has(10)) { q = 'm'; ext = '7♭5'; }
      return D.NOTE_NAMES[pc(r)] + q + ext;
    }

    nextChord() {
      const n = this.scale().length;
      let w;
      if (n === 7) w = [1.0, 0.45, 0.6, 1.2, 1.1, 1.15, 0.25];
      else w = new Array(n).fill(1).map((x, i) => (i === 0 ? 1.4 : 1));
      const gr = this.P.gravity;
      w[0] *= 0.25 + gr * 3.5; // pull toward home
      if (n === 7) w[4] *= 0.7 + gr;
      w[this.harm.degree % n] = 0.05;
      this.harm.degree = weighted(w);
      this._sus = rand() < 0.4;
    }

    /* ---------- patterns ---------- */
    initPatterns() {
      this.patterns.bassRot = 0;
      this.genBass();
      this.genArp(false);
      this.patterns.hits = [0, 1, 2, 3].map((i) => ({ rot: [0, 2, 4, 6][i], flips: new Set() }));
      this.patterns.chop = [0, 1, 2, 3].map(() => Array.from({ length: 16 }, () => Math.floor(rand() * 16)));
      this.arpIdx = 0;
    }

    genBass() {
      const k = Math.round(1 + this.P.bassPattern * 11);
      const pat = euclid(k, 16, this.patterns.bassRot || 0);
      pat[0] = true;
      if (!this.patterns.bassNotes) this.patterns.bassNotes = Array.from({ length: 16 }, () => this.randBassChoice());
      this.patterns.bass = pat;
    }
    randBassChoice() { return pick([0, 0, 0, 0, 'oct', 'fifth', 0, 'third', 'oct']); }

    genArp(keep) {
      const L = Math.round(this.P.arpLength);
      const old = keep && this.patterns.arp ? this.patterns.arp : [];
      const arr = [];
      const dir = this.P.arpDir || 0; // 0 walk, 1 up, 2 down, 3 bounce, 4 random
      let walk = 0;
      for (let i = 0; i < L; i++) {
        if (old[i] && dir === 0) { arr.push(old[i]); walk = old[i].deg; continue; }
        let deg;
        if (dir === 1) deg = i;
        else if (dir === 2) deg = L - 1 - i;
        else if (dir === 3) deg = i <= L / 2 ? i : L - i;
        else if (dir === 4) deg = Math.floor(rand() * 9);
        else { walk += pick([-2, -1, 1, 1, 2, 3, -3]); deg = walk; }
        arr.push({ deg, p: old[i] ? old[i].p : 0.35 + rand() * 0.65, acc: old[i] ? old[i].acc : rand() < 0.25 });
      }
      this.patterns.arp = arr;
    }

    mutate() {
      const P = this.patterns, amt = this.P.mutate;
      // arp: rewrite 1–3 steps
      const nA = 1 + Math.floor(rand() * 3 * amt + 0.3);
      for (let i = 0; i < nA; i++) {
        const j = Math.floor(rand() * P.arp.length);
        const keepShape = (this.P.arpDir || 0) !== 0 && (this.P.arpDir || 0) !== 4;
        P.arp[j] = { deg: keepShape ? P.arp[j].deg : P.arp[j].deg + pick([-2, -1, 1, 2]), p: 0.35 + rand() * 0.65, acc: rand() < 0.25 };
      }
      // bass: occasional rotation / note change
      if (rand() < 0.35 * amt + 0.1) { P.bassRot = (P.bassRot + pick([1, 2, 3])) % 16; this.genBass(); }
      P.bassNotes[Math.floor(rand() * 16)] = this.randBassChoice();
      // sample hits: flip a step
      const h = P.hits[Math.floor(rand() * 4)];
      const s = 1 + Math.floor(rand() * 15);
      if (h.flips.has(s)) h.flips.delete(s); else h.flips.add(s);
      if (h.flips.size > 3) h.flips.delete([...h.flips][0]);
      // chop map
      const c = P.chop[Math.floor(rand() * 4)];
      c[Math.floor(rand() * 16)] = Math.floor(rand() * 16);
    }

    /* ---------- transport ---------- */
    async play() {
      this.init();
      if (this.ctx.state !== 'running') await this.ctx.resume();
      if (this.playing) return;
      this.playing = true;
      this.step = 0; this.bar = 0; this.arpIdx = 0;
      const t = this.ctx.currentTime + 0.06;
      this.nextTime = t;
      this._chordKnown = false;
      this.updateChord(t);
      if (this.vp[0].src === 'sample') this.startDroneSamples(t);
      this.droneEnv(t, false);
      this.timer = setInterval(() => this.tick(), TICK_MS);
      this.tick();
      this.emit({ type: 'transport', playing: true });
    }

    stop() {
      if (!this.playing) return;
      this.playing = false;
      clearInterval(this.timer);
      const t = this.ctx.currentTime;
      const R = Math.max(0.05, this.vp[0].release);
      hold(this.droneVCA.gain, t); this.droneVCA.gain.setTargetAtTime(0, t, R / 3);
      this.stopDroneSamples(t + R * 2);
      hold(this.bassVCA.gain, t); this.bassVCA.gain.setTargetAtTime(0, t, Math.max(0.01, this.vp[1].release / 3));
      this.emit({ type: 'transport', playing: false });
    }

    tick() {
      const ctx = this.ctx;
      while (this.nextTime < ctx.currentTime + LOOKAHEAD) {
        const stepDur = 60 / this.P.tempo / 4;
        const swing = this.step % 2 === 1 ? this.P.swing * 0.5 * stepDur : 0;
        this.scheduleStep(this.step, this.nextTime + swing, stepDur);
        this.nextTime += stepDur;
        this.step++;
      }
    }

    jit() { return (rand() - 0.5) * this.P.humanize * 0.024; }
    vel(base = 1) { return clamp(base * (1 - rand() * this.P.humanize * 0.5) * (this.acc || 1), 0, 1.2); }

    scheduleStep(step, t, stepDur) {
      const P = this.P, s16 = step % 16;
      const dm = P.density * 2; // density multiplier, 1 at noon
      this.acc = s16 % 4 === 0 ? 1 + P.accent * 0.12 : s16 % 2 === 0 ? 1 - P.accent * 0.25 : 1 - P.accent * 0.5;

      if (s16 === 0) {
        this.bar = Math.floor(step / 16);
        const prog = D.PROGRESS[P.progress].bars;
        if (!this.hold && this.bar > 0 && prog > 0 && this.bar % prog === 0) { this.nextChord(); this.updateChord(t); }
        if (!this.hold && this.bar > 0 && rand() < P.mutate) this.mutate();
        // slow drone pitch wander
        const dr = P.droneDrift;
        if (this.vp[0].src === 'synth') this.droneVoices.forEach((v) => v.vg.gain.setTargetAtTime(0.09 + rand() * 0.04 * (1 + dr), t, 1.5));
        this.emit({ type: 'bar', bar: this.bar, time: t });
      }
      this.emit({ type: 'step', step, time: t });

      // BASS
      const bp = this.patterns.bass;
      if (bp[s16] && (s16 === 0 || rand() < Math.min(1, 0.85 * dm + 0.1))) {
        let next = 1; while (next < 16 && !bp[(s16 + next) % 16]) next++;
        this.playBass(t + this.jit() * 0.5, s16, Math.min(next, 4) * stepDur * 0.92);
      }

      // ARP (32nd resolution)
      const div = D.ARP_RATES[P.arpRate].div;
      for (let h = 0; h < 2; h++) {
        const i32 = step * 2 + h;
        if (i32 % div !== 0) continue;
        const st = this.patterns.arp[this.arpIdx % this.patterns.arp.length];
        this.arpIdx++;
        if (rand() < clamp(st.p * P.arpChance * 1.7 * dm, 0, 1)) {
          const tt = t + h * stepDur * 0.5 + this.jit();
          this.playArp(tt, st);
          if (rand() < P.ratchet * 0.5) { // roll: 2–4 quick repeats inside this note's slot
            const n = 2 + Math.floor(rand() * 3), span = (stepDur * div) / 2;
            for (let r = 1; r < n; r++) this.playArp(tt + (span * r) / n, st, 1 - r / (n + 1));
          }
        }
      }

      // BELLS
      const bw = s16 % 4 === 0 ? 1.6 : s16 % 2 === 0 ? 0.9 : 0.5;
      if (rand() < Math.pow(P.bellChance, 1.6) * 0.32 * bw * dm) this.playBell(t + this.jit());

      // SAMPLES
      for (let i = 0; i < 4; i++) this.scheduleSlot(i, step, s16, t, stepDur, dm);
    }

    /* ---------- voices ---------- */
    droneRate(m) { const vp = this.vp[0]; return Math.pow(2, (m - 60 + vp.tune + vp.fine / 100) / 12); }

    // continuous envelope on the drone VCA: attack/decay on play and on every chord change
    droneEnv(t, retrig) {
      const vp = this.vp[0], p = this.droneVCA.gain, peak = 0.95;
      hold(p, t);
      p.linearRampToValueAtTime(peak, t + Math.max(0.005, vp.attack));
      p.setTargetAtTime(peak * Math.max(0.0001, vp.sustain), t + Math.max(0.005, vp.attack), Math.max(0.01, vp.decay / 3));
    }

    startDroneSamples(t) {
      this.stopDroneSamples(t);
      const smp = this.smp[0]; if (!smp) return;
      const { rs, rd } = this.region(0);
      const voiced = this.droneVoiced || [50, 53, 57, 60];
      this.droneSrc = voiced.map((m, i) => {
        const src = this.ctx.createBufferSource();
        src.buffer = smp.buf; src.loop = true; src.loopStart = rs; src.loopEnd = rs + rd;
        src.playbackRate.value = this.droneRate(m);
        const g = this.ctx.createGain(); g.gain.value = VOICE_PEAK[0];
        const pan = this.ctx.createStereoPanner(); pan.pan.value = [-0.55, 0.55, -0.25, 0.3][i];
        src.connect(g); g.connect(pan); pan.connect(this.droneFilter);
        src.start(t, rs + (rd * i) / 4);
        return { src, g };
      });
      this.droneVoices.forEach((v) => v.vg.gain.setTargetAtTime(0, t, 0.05));
    }
    stopDroneSamples(t) {
      for (const d of this.droneSrc) { try { d.src.stop(t); } catch (e) { /* already stopped */ } }
      this.droneSrc = [];
    }
    restartDroneSamples() { if (this.playing && this.vp[0].src === 'sample') { const t = this.ctx.currentTime + 0.02; this.startDroneSamples(t); } }

    playBass(t, s16, gate) {
      const tones = this.harm.tones;
      const ch = this.patterns.bassNotes[s16];
      let m = tones[0] - 12;
      if (ch === 'oct') m += 12; else if (ch === 'fifth') m = this.degToMidi(this.harm.degree + 4, 36); else if (ch === 'third') m = this.degToMidi(this.harm.degree + 2, 36);
      while (m > 52) m -= 12; while (m < 33) m += 12;
      m += 12 * (this.P.bassOct || 0);
      this.duckAt(t);
      const v = this.vel(s16 === 0 ? 1 : 0.85);
      this.bassNote(t, m, gate, v);
      this.emit({ type: 'note', voice: 1, time: t, vel: v, midi: m });
    }

    // sidechain: bass (and slot A hits) push the drone and reverb out of the way
    duckAt(t) {
      const d = this.P.duck; if (d < 0.01) return;
      for (const p of [this.duckG.gain, this.revDuck.gain]) {
        hold(p, t); p.setTargetAtTime(1 - d * 0.8, t, 0.006); p.setTargetAtTime(1, t + 0.04, 0.08 + d * 0.2);
      }
    }

    bassNote(t, m, gate, v) {
      const P = this.P, vp = this.vp[1], f = mtof(m);
      if (vp.src === 'sample') this.playPitched(1, t, m, gate, 1, 0, { dest: this.bassFilter, noEnv: true });
      else {
        const glide = Math.pow(P.bassGlide, 2) * 0.25;
        if (glide < 0.003) { this.bassOsc.frequency.setValueAtTime(f, t); this.bassSub.frequency.setValueAtTime(f / 2, t); }
        else { this.bassOsc.frequency.setTargetAtTime(f, t, glide); this.bassSub.frequency.setTargetAtTime(f / 2, t, glide); }
      }
      const base = expMap(P.bassCutoff, 60, 2400), env = base * (1.5 + P.bassReso * 2) * v;
      const fq = this.bassFilter.frequency;
      fq.cancelScheduledValues(t); fq.setTargetAtTime(Math.min(16000, base + env), t, 0.004); fq.setTargetAtTime(base, t + 0.01, 0.06 + gate * 0.3);
      // legato ADSR on the mono VCA
      const g = this.bassVCA.gain, peak = 0.24 * v;
      const A = Math.max(0.002, vp.attack), tau = Math.max(0.002, vp.decay / 3), S = vp.sustain, R = Math.max(0.006, vp.release);
      hold(g, t);
      g.linearRampToValueAtTime(peak, t + A);
      g.setTargetAtTime(peak * S, t + A, tau);
      const lvl = gate <= A ? peak : peak * (S + (1 - S) * Math.exp(-(gate - A) / tau));
      g.setValueAtTime(lvl, t + Math.max(gate, A));
      g.linearRampToValueAtTime(0, t + Math.max(gate, A) + R);
    }

    playArp(t, st, velScale = 1) {
      const P = this.P, tones = this.harm.tones.slice(0, 4);
      const n = tones.length, range = Math.round(P.arpRange), span = n * range;
      const d = ((st.deg % span) + span) % span;
      const m = tones[d % n] + 12 + 12 * Math.floor(d / n) + 12 * (P.arpOct || 0);
      const v = this.vel(st.acc ? 1 : 0.7) * velScale;
      this.arpNote(t, m, v, (rand() - 0.5) * 0.8);
      this.emit({ type: 'note', voice: 2, time: t, vel: v, midi: m, oct: Math.floor(d / n) });
    }

    arpNote(t, m, v, panV) {
      const ctx = this.ctx, P = this.P, vp = this.vp[2];
      const gate = 0.06 + Math.pow(P.arpDecay, 2) * 1.6;
      if (vp.src === 'sample') { this.playPitched(2, t, m, gate, v, panV); return; }
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
      o1.type = 'triangle'; o2.type = 'square'; o1.frequency.value = mtof(m); o2.frequency.value = mtof(m); o2.detune.value = 6;
      const g2 = ctx.createGain(); g2.gain.value = 0.18;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 2;
      f.frequency.setValueAtTime(1800 + 3500 * v, t); f.frequency.exponentialRampToValueAtTime(500, t + gate + 0.05);
      const g = ctx.createGain();
      const end = adsr(g.gain, t, 0.42 * v, vp, gate);
      const pan = ctx.createStereoPanner(); pan.pan.value = panV;
      o1.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(pan); pan.connect(this.vc[2].input);
      o1.start(t); o2.start(t); o1.stop(end + 0.05); o2.stop(end + 0.05);
    }

    playBell(t) {
      const P = this.P;
      let m;
      if (rand() < 0.7) m = pick(this.harm.tones);
      else m = this.degToMidi(Math.floor(rand() * this.scale().length), 48);
      m = (m % 12) + 12 * (Math.round(P.bellHeight) + 1); // place in chosen octave
      const v = this.vel(0.6 + rand() * 0.4), sp = P.bellSpread * 2;
      this.bellNote(t, m, v, (rand() - 0.5) * sp);
      this.emit({ type: 'note', voice: 3, time: t, vel: v, midi: m });
      // cluster: strum 1–2 more chord tones just after
      if (rand() < P.bellCluster) {
        const extra = 1 + (rand() < 0.5 ? 1 : 0), base = m - (m % 12);
        for (let k = 1; k <= extra; k++) {
          let m2 = base + (pick(this.harm.tones) % 12); if (m2 <= m) m2 += 12;
          const t2 = t + k * (0.03 + rand() * 0.05), v2 = v * (0.85 - k * 0.12);
          this.bellNote(t2, m2, v2, (rand() - 0.5) * sp);
          this.emit({ type: 'note', voice: 3, time: t2, vel: v2, midi: m2 });
        }
      }
    }

    bellNote(t, m, v, panV) {
      const ctx = this.ctx, P = this.P, vp = this.vp[3];
      const gate = 0.05 + Math.pow(P.bellDecay, 1.5) * 2.5;
      if (vp.src === 'sample') { // Index becomes brightness when a sample plays the bells
        this.playPitched(3, t, m, gate, v, panV, { lp: 700 + Math.pow(P.bellIndex, 1.5) * 14000 });
        return;
      }
      const f = mtof(m), ratio = D.FM_RATIOS[P.bellRatio];
      const car = ctx.createOscillator(), mod = ctx.createOscillator();
      car.frequency.value = f; mod.frequency.value = f * ratio;
      const mg = ctx.createGain(); const idx = P.bellIndex * 9 * f;
      mg.gain.setValueAtTime(idx * v, t); mg.gain.setTargetAtTime(idx * 0.05, t, Math.max(0.05, (vp.attack + vp.decay) * 0.35));
      const g = ctx.createGain();
      const end = adsr(g.gain, t, 0.45 * v, vp, gate);
      const pan = ctx.createStereoPanner(); pan.pan.value = panV;
      mod.connect(mg); mg.connect(car.frequency); car.connect(g); g.connect(pan); pan.connect(this.vc[3].input);
      car.start(t); mod.start(t); car.stop(end + 0.1); mod.stop(end + 0.1);
    }

    // a sample played as a pitched note (root C4) on one of the synth voices
    playPitched(v, t, m, gate, vel, panV, opts = {}) {
      const ctx = this.ctx, smp = this.smp[v], vp = this.vp[v];
      if (!smp) return;
      const { rs, rd } = this.region(v);
      const rate = Math.pow(2, (m - 60 + vp.tune + vp.fine / 100) / 12);
      const wall = gate + Math.max(0.004, vp.release);
      const consumed = Math.min(rd, wall * rate);
      const src = ctx.createBufferSource(); src.buffer = smp.buf; src.playbackRate.value = rate;
      const g = ctx.createGain();
      let end;
      if (opts.noEnv) { g.gain.value = VOICE_PEAK[v] * vel; end = t + wall; }
      else end = adsr(g.gain, t, VOICE_PEAK[v] * vel, vp, gate);
      let node = src;
      if (opts.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = opts.lp; f.Q.value = 0.5; src.connect(f); node = f; }
      node.connect(g);
      if (opts.dest) g.connect(opts.dest);
      else { const pan = ctx.createStereoPanner(); pan.pan.value = clamp(panV, -1, 1); g.connect(pan); pan.connect(this.vc[v].input); }
      src.start(t, rs, consumed);
      src.stop(Math.min(end, t + consumed / rate) + 0.05);
      this.emit({ type: 'play', voice: v, time: t, a: rs / smp.dur, b: (rs + consumed) / smp.dur, wall: consumed / rate });
    }

    region(v) {
      const smp = this.smp[v], vp = this.vp[v];
      const rs = vp.start * smp.dur, rd = Math.max(0.005, (vp.end - vp.start) * smp.dur);
      return { rs, rd };
    }

    scheduleSlot(i, step, s16, t, stepDur, dm) {
      const v = 4 + i, slot = this.smp[v]; if (!slot) return;
      const P = this.P, mode = this.slotModes[i];
      const { rd } = this.region(v);
      const chance = P.smpChance;
      if (mode === 'hit') {
        const ranges = [[1, 5], [2, 11], [1, 7], [1, 7]][i];
        const k = Math.round(ranges[0] + (ranges[1] - ranges[0]) * clamp(chance * dm, 0, 1));
        const hp = this.patterns.hits[i];
        let on = euclid(k, 16, hp.rot)[s16];
        if (hp.flips.has(s16)) on = !on;
        if (on) {
          const len = Math.min(rd, 0.05 + Math.pow(P.smpGrain, 1.5) * 4);
          const off = rand() < P.smpScatter * 0.3 ? rand() * P.smpScatter * Math.max(0, rd - len) : 0;
          const vv = this.vel(s16 % 4 === 0 ? 1 : 0.8);
          this.playSample(i, t + this.jit(), off, len, 0, vv, 0);
          if (i === 0) this.duckAt(t);
          this.stutter(i, t, off, len, vv, 0, stepDur);
        }
      } else if (mode === 'chop') {
        if (rand() < clamp(chance * 0.9 * dm, 0, 1) && (s16 % 2 === 0 || rand() < 0.5)) {
          const sl = this.patterns.chop[i][s16];
          let off = (sl / 16) * rd;
          if (rand() < P.smpScatter) off = rand() * rd;
          const len = Math.min(rd - off, stepDur * (0.5 + Math.pow(P.smpGrain, 1.2) * 4));
          if (len > 0.01) {
            const vv = this.vel(0.9), pn = (rand() - 0.5) * 0.6;
            this.playSample(i, t + this.jit(), off, len, 0, vv, pn);
            this.stutter(i, t, off, len, vv, pn, stepDur);
          }
        }
      } else if (mode === 'grain') {
        const n = Math.round(clamp(chance * dm, 0, 1) * 5);
        slot.grainPos = (slot.grainPos + 0.0025 + rand() * 0.002) % 1;
        for (let g = 0; g < n; g++) {
          const len = Math.min(rd, 0.03 + Math.pow(P.smpGrain, 1.5) * 0.6);
          const pos = (slot.grainPos + (rand() - 0.5) * P.smpScatter) * rd;
          const off = clamp(pos, 0, Math.max(0, rd - len));
          const det = pick([0, 0, 0, 12, -12, 7]) * (rand() < 0.3 ? 1 : 0);
          this.playSample(i, t + rand() * stepDur, off, len, det, 0.5 + rand() * 0.4, (rand() - 0.5) * 1.6, { hann: true });
        }
      } else if (mode === 'tone') {
        const w = s16 % 4 === 0 ? 1.4 : s16 % 2 === 0 ? 0.8 : 0.35;
        if (rand() < clamp(chance * 0.3 * w * dm, 0, 1)) {
          const tm = pick(this.harm.tones.slice(0, 4)) + pick([0, 12, 12, 24]);
          const len = Math.min(rd, 0.15 + Math.pow(P.smpGrain, 1.3) * 3);
          this.playSample(i, t + this.jit(), 0, len, tm - 60, this.vel(0.8), (rand() - 0.5) * 0.9, { midi: tm });
        }
      }
    }

    // stutter / ratchet: machine-gun repeats of a slot trigger
    stutter(i, t, off, len, vel, pan, stepDur) {
      const P = this.P;
      const pr = P.smpStutter * 0.6 + P.ratchet * 0.25;
      if (rand() >= pr) return;
      const div = rand() < 0.5 ? 2 : 4, n = 1 + Math.floor(rand() * (div === 2 ? 2 : 4));
      const gap = stepDur / div;
      for (let r = 1; r <= n; r++) this.playSample(i, t + gap * r, off, Math.min(len, gap * 0.9), 0, vel * (1 - r * 0.12), pan);
    }

    // sample slots A–D. off/len are in sample-seconds relative to the trimmed region
    playSample(i, t, off, len, semis, vel, panV, opts = {}) {
      const v = 4 + i, ctx = this.ctx, slot = this.smp[v], P = this.P, sp = this.vp[v];
      const { rs, rd } = this.region(v);
      off = clamp(off, 0, Math.max(0, rd - 0.004));
      len = Math.max(0.004, Math.min(len, rd - off));
      const rev = opts.audition ? false : rand() < P.smpReverse;
      const wob = opts.audition ? 0 : (rand() - 0.5) * 2 * Math.pow(P.smpWobble, 1.5) * 1.2;
      const rate = Math.pow(2, (semis + wob + (opts.audition ? 0 : P.smpPitch) + sp.tune + sp.fine / 100) / 12);
      const real = len / rate;
      const rel = opts.hann ? 0 : Math.max(0.004, sp.release);
      const consumed = Math.min(rd - off, (real + rel) * rate);
      const wall = consumed / rate;
      const absStart = rs + off;
      const start = rev ? Math.max(0, slot.dur - absStart - consumed) : absStart;
      const src = ctx.createBufferSource();
      src.buffer = rev ? slot.rev : slot.buf;
      src.playbackRate.value = rate;
      const g = ctx.createGain();
      if (opts.hann) {
        const c = new Float32Array(16); for (let k = 0; k < 16; k++) c[k] = Math.sin((Math.PI * k) / 15) ** 2 * vel;
        g.gain.setValueAtTime(0, t); g.gain.setValueCurveAtTime(c, t, Math.max(0.01, wall));
      } else {
        const gg = g.gain, A = Math.max(0.001, Math.min(sp.attack, real * 0.95));
        const tau = Math.max(0.001, sp.decay / 3), S = sp.sustain;
        gg.setValueAtTime(0, t);
        let lvl;
        if (real <= A + 0.0005) { lvl = vel * (real / A); gg.linearRampToValueAtTime(lvl, t + real); }
        else {
          gg.linearRampToValueAtTime(vel, t + A);
          gg.setTargetAtTime(vel * S, t + A, tau);
          lvl = vel * (S + (1 - S) * Math.exp(-(real - A) / tau));
          gg.setValueAtTime(lvl, t + real);
        }
        gg.linearRampToValueAtTime(0, t + Math.min(wall, real + rel));
      }
      const pan = ctx.createStereoPanner(); pan.pan.value = clamp(panV, -1, 1);
      src.connect(g); g.connect(pan); pan.connect(this.vc[v].input);
      src.start(t, clamp(start, 0, slot.dur - 0.001), consumed);
      src.stop(t + wall + 0.05);
      this.emit({
        type: 'note', voice: v, time: t, vel, rev, mode: opts.audition ? 'audition' : this.slotModes[i], midi: opts.midi, touch: opts.touch,
        a: absStart / slot.dur, b: (absStart + consumed) / slot.dur, wall, grain: !!opts.hann,
      });
    }

    // play one note on any voice so it can be heard while editing
    audition(v) {
      this.init();
      if (this.ctx.state !== 'running') this.ctx.resume();
      const t = this.ctx.currentTime + 0.03, root = (this.harm.tones[0] || 62);
      if (v >= 4) { const { rd } = this.region(v); this.playSample(v - 4, t, 0, Math.min(rd, 12), 0, 0.9, 0, { audition: true }); return; }
      if (v === 1) { const m = ((root - 36) % 12) + 36; this.bassNote(t, m, 0.6, 1); if (!this.playing) { /* VCA env handles it */ } return; }
      if (v === 2) { this.arpNote(t, root + 12, 0.9, 0); return; }
      if (v === 3) { this.bellNote(t, (root % 12) + 12 * (Math.round(this.P.bellHeight) + 1), 0.9, 0); return; }
      if (v === 0) {
        if (this.playing) return; // already sounding
        if (this.vp[0].src === 'sample') this.startDroneSamples(t);
        const p = this.droneVCA.gain, end = adsr(p, t, 0.95, this.vp[0], 2.5);
        clearTimeout(this._audT);
        this._audT = setTimeout(() => { if (!this.playing) this.stopDroneSamples(this.ctx.currentTime); }, (end - t) * 1000 + 200);
      }
    }

    /* ---------- touch: playing the painting ----------
       Each call plays one voice right now (a few ms ahead) and emits the same note event a
       scheduled note would, plus `touch` so the painting can put the mark where the finger is. */
    touchReady() {
      this.init();
      if (this.ctx.state !== 'running') this.ctx.resume();
      if (!this.harm.tones.length) this.updateChord(this.ctx.currentTime);
      return this.ctx.currentTime + 0.012;
    }
    snap(m) { // nearest note of the current scale
      const sc = this.scale(), root = this.P.root + (this.P.transpose || 0);
      let best = m, bd = 99;
      for (let o = -1; o <= 1; o++) for (const s of sc) {
        const c = Math.floor((m - root) / 12) * 12 + root + s + 12 * o, d = Math.abs(c - m);
        if (d < bd) { bd = d; best = c; }
      }
      return best;
    }
    touchArp(u, x, touch) { // u: 0 bottom … 1 top of the arp band
      const t = this.touchReady();
      const m = this.snap(52 + u * 34) + 12 * (this.P.arpOct || 0);
      const v = 0.6 + u * 0.15 + rand() * 0.15;
      this.arpNote(t, m, v, (x - 0.5) * 1.2);
      this.emit({ type: 'note', voice: 2, time: t, vel: v, midi: m, touch });
      return m;
    }
    touchBass(u, touch) { // u: 0 bottom … 1 top of the bass band
      const t = this.touchReady();
      let m = this.snap(31 + u * 20) + 12 * (this.P.bassOct || 0);
      const v = 0.75 + u * 0.2;
      this.duckAt(t);
      this.bassNote(t, m, 0.32, v);
      this.emit({ type: 'note', voice: 1, time: t, vel: v, midi: m, touch });
      return m;
    }
    touchBell(j, n, touch) { // ring disc j of an n-disc mobile
      const t = this.touchReady(), P = this.P, root = P.root + (P.transpose || 0);
      const fifths = (pc) => (((pc * 7) % 12) + 12) % 12;
      const pcs = this.scale().map((s) => (root + s) % 12);
      const chord = this.harm.tones.map((m) => ((m % 12) + 12) % 12);
      const fit = (pc) => fifths(pc - P.root) % n === j;
      let pc = chord.find(fit); if (pc === undefined) pc = pcs.find(fit); if (pc === undefined) pc = pcs[j % pcs.length];
      const m = pc + 12 * (Math.round(P.bellHeight) + 1), v = 0.75 + rand() * 0.2;
      this.bellNote(t, m, v, (touch ? touch.x - 0.5 : 0) * P.bellSpread * 2);
      this.emit({ type: 'note', voice: 3, time: t, vel: v, midi: m, touch: Object.assign({ j }, touch) });
    }
    touchSample(i, touch) {
      const t = this.touchReady(), { rd } = this.region(4 + i);
      const len = this.slotModes[i] === 'Hit' || this.slotModes[i] === 'Tone' ? Math.min(rd, 4) : Math.min(rd, 0.9);
      if (i === 0) this.duckAt(t);
      this.playSample(i, t, 0, len, 0, 0.85, touch ? (touch.x - 0.5) * 1.4 : 0, { touch });
    }
    touchChord() { // move the harmony on, now
      const t = this.touchReady();
      this.nextChord(); this.updateChord(t);
    }
    swell(on) { // press and hold: the drone blooms and opens up
      const t = this.touchReady(), vp = this.vp[0], g = this.droneVCA.gain, f = this.droneFilter.frequency;
      const base = expMap(this.P.droneTone, 120, 7000);
      if (on) {
        if (this._swelling) return; this._swelling = true;
        clearTimeout(this._swellT);
        if (!this.playing && vp.src === 'sample' && !this.droneSrc.length) this.startDroneSamples(t);
        hold(g, t); g.setTargetAtTime(this.playing ? 1.1 : 0.95, t, Math.max(0.12, vp.attack / 2));
        f.setTargetAtTime(Math.min(12000, base * 2.4), t, 0.3);
      } else {
        if (!this._swelling) return; this._swelling = false;
        const R = Math.max(0.2, vp.release);
        hold(g, t); g.setTargetAtTime(this.playing ? 0.95 * Math.max(0.0001, vp.sustain) : 0, t, R / 3);
        f.setTargetAtTime(base, t, 0.5);
        if (!this.playing) this._swellT = setTimeout(() => { if (!this.playing && !this._swelling) this.stopDroneSamples(this.ctx.currentTime); }, R * 2500);
      }
      this.emit({ type: 'swell', on, time: t });
    }

    /* ---------- per-voice sound chain ----------
       notes → filter → drive → crush → chorus → gain → pan → channel (fader, reverb + echo sends) */
    buildVoiceChains() {
      const ctx = this.ctx;
      this.vc = [0, 1, 2, 3, 4, 5, 6, 7].map((v) => {
        const g = (x = 1) => { const n = ctx.createGain(); n.gain.value = x; return n; };
        const input = g(), filter = ctx.createBiquadFilter();
        const drive = ctx.createWaveShaper(); drive.oversample = '2x';
        const crush = ctx.createWaveShaper();
        // stereo chorus: two modulated delays, panned apart
        const chIn = g(), dry = g(1), wet = g(0), out = g();
        const dA = ctx.createDelay(0.05), dB = ctx.createDelay(0.05);
        dA.delayTime.value = 0.012; dB.delayTime.value = 0.019;
        const pA = ctx.createStereoPanner(), pB = ctx.createStereoPanner(); pA.pan.value = -0.8; pB.pan.value = 0.8;
        const lfo = ctx.createOscillator(); lfo.frequency.value = 0.35 + v * 0.07;
        const depA = g(0), depB = g(0);
        lfo.connect(depA); lfo.connect(depB); depA.connect(dA.delayTime); depB.connect(dB.delayTime); lfo.start();
        chIn.connect(dry); dry.connect(out);
        chIn.connect(dA); chIn.connect(dB); dA.connect(pA); dB.connect(pB); pA.connect(wet); pB.connect(wet); wet.connect(out);
        const gain = g(), pan = ctx.createStereoPanner();
        input.connect(filter); filter.connect(drive); drive.connect(crush); crush.connect(chIn); out.connect(gain); gain.connect(pan); pan.connect(this.ch[v].input);
        return { input, filter, drive, crush, dry, wet, depA, depB, gain, pan };
      });
    }

    applyVoice(v, key) {
      if (!this.ctx || !this.vc) return;
      const c = this.vc[v], vp = this.vp[v], t = this.ctx.currentTime;
      const all = !key;
      if (all || key === 'ftype') c.filter.type = FTYPE[vp.ftype];
      if (all || key === 'cutoff') c.filter.frequency.setTargetAtTime(cutoffHz(vp.cutoff), t, 0.02);
      if (all || key === 'reso' || key === 'ftype') c.filter.Q.setTargetAtTime(filterQ(vp), t, 0.02);
      if (all || key === 'drive') {
        if (vp.drive < 0.005) c.drive.curve = null;
        else {
          const k = 1 + vp.drive * 30, n = 1024, cv = new Float32Array(n), norm = Math.tanh(k);
          for (let j = 0; j < n; j++) { const x = (j / (n - 1)) * 2 - 1; cv[j] = Math.tanh(k * x) / norm; }
          c.drive.curve = cv;
        }
      }
      if (all || key === 'crush') {
        if (vp.crush < 0.005) c.crush.curve = null;
        else {
          const bits = 16 - vp.crush * 13, lv = Math.pow(2, bits - 1), n = 8192, cv = new Float32Array(n);
          for (let j = 0; j < n; j++) { const x = (j / (n - 1)) * 2 - 1; cv[j] = Math.round(x * lv) / lv; }
          c.crush.curve = cv;
        }
      }
      if (all || key === 'chorus') {
        const a = vp.chorus;
        c.wet.gain.setTargetAtTime(a * 0.75, t, 0.03); c.dry.gain.setTargetAtTime(1 - a * 0.35, t, 0.03);
        c.depA.gain.setTargetAtTime(0.0035 * a, t, 0.03); c.depB.gain.setTargetAtTime(-0.0035 * a, t, 0.03);
      }
      if (all || key === 'gain' || key === 'drive') c.gain.gain.setTargetAtTime(Math.pow(10, vp.gain / 20) * (1 - vp.drive * 0.45), t, 0.02);
      if (all || key === 'pan') c.pan.pan.setTargetAtTime(vp.pan, t, 0.02);
      if (all || key === 'verb') this.ch[v].rs.gain.setTargetAtTime(vp.verb, t, 0.03);
      if (all || key === 'echo') this.ch[v].ds.gain.setTargetAtTime(vp.echo, t, 0.03);
      if (v === 0 && (all || key === 'src')) {
        const now = this.ctx.currentTime;
        if (vp.src === 'sample') { if (this.playing) this.startDroneSamples(now + 0.02); else this.droneVoices.forEach((d) => d.vg.gain.setTargetAtTime(0, now, 0.05)); }
        else { this.stopDroneSamples(now + 0.3); this.droneVoices.forEach((d) => d.vg.gain.setTargetAtTime(0.11, now, 0.1)); }
      }
      if (v === 0 && this.droneSrc.length && (key === 'tune' || key === 'fine') && this.droneVoiced) this.droneSrc.forEach((d, i) => d.src.playbackRate.setTargetAtTime(this.droneRate(this.droneVoiced[i]), t, 0.03));
      if (v === 0 && this.droneSrc.length && (key === 'start' || key === 'end')) { const { rs, rd } = this.region(0); this.droneSrc.forEach((d) => { d.src.loopStart = rs; d.src.loopEnd = rs + rd; }); }
      if (v === 1 && (all || key === 'src')) {
        const on = vp.src === 'synth' ? 1 : 0;
        this.bassOscG.gain.setTargetAtTime(0.5 * on, t, 0.02); this.bassSubG.gain.setTargetAtTime(this.P.bassSub * on, t, 0.02);
      }
    }

    setVoiceParam(v, key, val) {
      const vp = this.vp[v];
      vp[key] = val;
      if (key === 'start' && val > vp.end - 0.002) vp.start = vp.end - 0.002;
      if (key === 'end' && val < vp.start + 0.002) vp.end = vp.start + 0.002;
      this.applyVoice(v, key);
      this.emit({ type: 'voiceparam', voice: v, key });
    }
    setSlotParam(i, key, val) { this.setVoiceParam(4 + i, key, val); }

    // magnitude response of a voice filter (for drawing)
    voiceResponse(v, freqs) {
      const out = new Float32Array(freqs.length), ph = new Float32Array(freqs.length);
      if (!this.ctx) return out;
      if (!this._scratchF) this._scratchF = this.ctx.createBiquadFilter();
      const vp = this.vp[v], f = this._scratchF;
      f.type = FTYPE[vp.ftype]; f.frequency.value = cutoffHz(vp.cutoff); f.Q.value = filterQ(vp);
      f.getFrequencyResponse(freqs, out, ph);
      return out;
    }

    /* ---------- meters & recording ---------- */
    readLevels() {
      if (!this.ctx) return null;
      for (let i = 0; i < 8; i++) {
        const c = this.ch[i]; c.an.getFloatTimeDomainData(c.buf);
        let s = 0; for (let j = 0; j < c.buf.length; j++) s += c.buf[j] * c.buf[j];
        this.levels[i] = Math.sqrt(s / c.buf.length);
      }
      return this.levels;
    }
    readScope(arr) { if (this.ctx) this.outAnalyser.getFloatTimeDomainData(arr); }
    // 12-bin pitch-class energy of what is actually sounding, plus a coarse 32-band spectrum
    readChroma(chroma, bands) {
      if (!this.ctx) return;
      const sb = this.specBuf; this.specAnalyser.getFloatFrequencyData(sb);
      chroma.fill(0); if (bands) bands.fill(0);
      const nb = sb.length, nB = bands ? bands.length : 0;
      for (let b = 1; b < nb; b++) {
        const db = sb[b]; if (db < -100) continue;
        const mag = Math.pow(10, db / 20);
        const pc = this.binPc[b]; if (pc >= 0) chroma[pc] += mag * mag;
        if (nB) { const k = Math.min(nB - 1, Math.floor((Math.log2(b) / Math.log2(nb)) * nB)); bands[k] = Math.max(bands[k], db); }
      }
    }

    async startRecording() {
      this.init();
      if (this.ctx.state !== 'running') await this.ctx.resume();
      if (!this.recNode) {
        const onMsg = (data) => {
          if (data.done) { this._recDone && this._recDone(); return; }
          this.recChunks.push(data);
        };
        let ok = false;
        // 1) worklet from file (Electron), 2) worklet from blob (web), 3) ScriptProcessor fallback
        const blobUrl = URL.createObjectURL(new Blob([RECORDER_WORKLET], { type: 'application/javascript' }));
        for (const url of ['recorder-worklet.js', blobUrl]) {
          try { await this.ctx.audioWorklet.addModule(url); ok = true; break; } catch (e) { /* try next */ }
        }
        if (ok) {
          const node = new AudioWorkletNode(this.ctx, 'orrery-rec', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' });
          this.limiter.connect(node);
          node.port.onmessage = (e) => onMsg(e.data);
          this.recNode = { send: (m) => node.port.postMessage(m) };
        } else {
          const sp = this.ctx.createScriptProcessor(4096, 2, 2);
          const sink = this.ctx.createGain(); sink.gain.value = 0;
          let on = false;
          sp.onaudioprocess = (e) => {
            if (!on) return;
            const ib = e.inputBuffer;
            onMsg({ l: ib.getChannelData(0).slice(), r: ib.getChannelData(ib.numberOfChannels > 1 ? 1 : 0).slice() });
          };
          this.limiter.connect(sp); sp.connect(sink); sink.connect(this.ctx.destination);
          this.recNode = { send: (m) => { if (m === 'start') on = true; else { on = false; onMsg({ done: true }); } } };
        }
      }
      this.recChunks = [];
      this.recNode.send('start');
      this.recording = true;
    }

    stopRecording() {
      return new Promise((resolve) => {
        this._recDone = () => { this.recording = false; resolve(this.encodeWav(this.recChunks, this.ctx.sampleRate)); };
        this.recNode.send('stop');
      });
    }

    encodeWav(chunks, sr) {
      let frames = 0; for (const c of chunks) frames += c.l.length;
      const buf = new ArrayBuffer(44 + frames * 4), v = new DataView(buf);
      const ws = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
      ws(0, 'RIFF'); v.setUint32(4, 36 + frames * 4, true); ws(8, 'WAVE'); ws(12, 'fmt ');
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, sr, true);
      v.setUint32(28, sr * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); ws(36, 'data'); v.setUint32(40, frames * 4, true);
      let o = 44;
      for (const c of chunks) for (let i = 0; i < c.l.length; i++) {
        v.setInt16(o, clamp(c.l[i], -1, 1) * 32767, true); v.setInt16(o + 2, clamp(c.r[i], -1, 1) * 32767, true); o += 4;
      }
      return new Blob([buf], { type: 'audio/wav' });
    }
  }

  window.OrreryEngine = Engine;
})();
