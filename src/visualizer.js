/* ORRERY — visualizer
 * A WebGL2 feedback field ("light that remembers") fed by a 2D emission layer.
 * Rule: nothing moves unless sound is playing. Every motion is scaled by the live output level,
 * so when the music stops the universe freezes in place.
 */
(function () {
  const D = window.ORRERY_DEFS;
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  const fifths = (pc) => (((pc * 7) % 12) + 12) % 12;
  const hexRGB = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  function hsl(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360; s /= 100; l /= 100;
    const f = (n) => { const k = (n + h * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    return [f(0) * 255, f(8) * 255, f(4) * 255];
  }
  const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${clamp(a, 0, 1).toFixed(3)})`;

  // seeded random for stable star positions
  let seed = 7; const srand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const STARS = Array.from({ length: 520 }, () => ({ x: srand(), y: srand(), p: srand() * TAU, s: 0.4 + srand() * 1.1, w: 0.6 + srand() * 2 }));

  /* ---------------- shaders ---------------- */
  const VS = `#version 300 es
  in vec2 p; out vec2 uv; void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

  const FS_FEEDBACK = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 o;
  uniform sampler2D prev; uniform sampler2D emis;
  uniform float aspect, decay, zoom, rot, turb, tt, ghost, gRot, gZoom, kick, kickPh, emisGain;
  float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
  vec2 xf(vec2 u, float z, float r){ vec2 c = u - 0.5; c.x *= aspect; float s = sin(r), k = cos(r);
    c = mat2(k, -s, s, k) * c; c /= z; c.x /= aspect; return c + 0.5; }
  void main(){
    vec2 c = uv - 0.5; c.x *= aspect; float d = length(c);
    vec2 flow = vec2(n2(uv * 4.0 + tt * 0.11) - 0.5, n2(uv * 4.0 + 19.7 - tt * 0.09) - 0.5);
    vec2 u = xf(uv, zoom, rot) + flow * turb;
    vec2 dir = c / max(d, 1e-4); dir.x /= aspect;
    u -= dir * kick * sin(d * 34.0 - kickPh) * smoothstep(0.75, 0.0, d);
    vec3 a = texture(prev, u).rgb;
    vec3 g = texture(prev, xf(uv, gZoom, gRot)).rgb;
    vec3 col = mix(a, g, ghost) * decay;
    col += texture(emis, uv).rgb * emisGain;
    o = vec4(min(col, vec3(6.0)), 1.0);
  }`;

  const FS_BLUR = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 o; uniform sampler2D src; uniform vec2 px;
  void main(){
    vec3 c = texture(src, uv).rgb * 4.0;
    c += texture(src, uv + px * vec2( 1.5,  1.5)).rgb * 2.0;
    c += texture(src, uv + px * vec2(-1.5,  1.5)).rgb * 2.0;
    c += texture(src, uv + px * vec2( 1.5, -1.5)).rgb * 2.0;
    c += texture(src, uv + px * vec2(-1.5, -1.5)).rgb * 2.0;
    c += texture(src, uv + px * vec2( 3.5,  0.0)).rgb;
    c += texture(src, uv + px * vec2(-3.5,  0.0)).rgb;
    c += texture(src, uv + px * vec2( 0.0,  3.5)).rgb;
    c += texture(src, uv + px * vec2( 0.0, -3.5)).rgb;
    o = vec4(c / 16.0, 1.0);
  }`;

  const FS_COMPOSITE = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 o;
  uniform sampler2D fb; uniform sampler2D b1; uniform sampler2D b2;
  uniform float aspect, exposure, bloom, ca, grain, seed;
  float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main(){
    vec2 c = uv - 0.5;
    vec3 col;
    col.r = texture(fb, uv - c * ca).r;
    col.g = texture(fb, uv).g;
    col.b = texture(fb, uv + c * ca).b;
    vec3 bl = texture(b1, uv).rgb * 0.55 + texture(b2, uv).rgb * 0.9;
    col += bl * bloom;
    col *= exposure;
    col = vec3(1.0) - exp(-col * 1.1);
    float v = length(c * vec2(aspect, 1.0));
    col *= mix(1.0, 0.5, smoothstep(0.4, 1.0, v));
    col += (h(gl_FragCoord.xy + seed) - 0.5) * grain;
    o = vec4(col, 1.0);
  }`;

  class OrreryVis {
    constructor(canvas, engine, getP) {
      this.cv = canvas; this.engine = engine; this.getP = getP;
      this.em = document.createElement('canvas');
      this.g = this.em.getContext('2d');
      this.reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
      if (this.gl) { try { this.initGL(); } catch (e) { console.warn('WebGL init failed', e); this.gl = null; } }
      if (!this.gl) this.c2 = canvas.getContext('2d');
      // state
      this.vt = 0; this.gate = 0; this.level = 0; this.beat = 0;
      this.chroma = new Float32Array(12); this.chromaS = new Float32Array(12);
      this.lv = new Float32Array(8);
      this.parts = []; this.sparks = []; this.ripples = []; this.waves = [];
      this.stepLit = new Float32Array(16); this.lastStep = 0;
      this.bass = { r: 0.32, target: 0.32, hit: 0, ph: 0, lobePh: 0 };
      this.drone = { env: 0, drift: [0, 1.3, 2.6, 3.9] };
      this.kick = 0; this.kickPh = 0;
      this.tones = []; this.chordFlash = 0;
      this.slotCut = [1, 1, 1, 1]; this.slotGain = [1, 1, 1, 1];
      this.slotHue = D.CHANNELS.slice(4).map((c) => hexRGB(c.hue));
      this.w = 0; this.h = 0;
    }

    /* ---------- GL plumbing ---------- */
    initGL() {
      const gl = this.gl;
      this.floatOK = !!gl.getExtension('EXT_color_buffer_float');
      gl.getExtension('OES_texture_float_linear');
      const mk = (fs) => {
        const p = gl.createProgram();
        for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
          const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
          if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
          gl.attachShader(p, sh);
        }
        gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
        const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
        for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
        return { p, u };
      };
      this.pFb = mk(FS_FEEDBACK); this.pBlur = mk(FS_BLUR); this.pComp = mk(FS_COMPOSITE);
      const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      this.emTex = this.tex(1, 1, false);
    }

    tex(w, h, render) {
      const gl = this.gl, t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      if (render && this.floatOK) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    }
    target(w, h) {
      const gl = this.gl, t = this.tex(w, h, true), f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      return { t, f, w, h };
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.max(2, this.cv.clientWidth), ch = Math.max(2, this.cv.clientHeight);
      const scale = Math.min(dpr, 1500 / Math.max(cw, ch)); // cap internal resolution
      const w = Math.round(cw * scale), h = Math.round(ch * scale);
      if (w === this.w && h === this.h) return;
      this.w = w; this.h = h; this.px = scale;
      this.cv.width = w; this.cv.height = h; this.em.width = w; this.em.height = h;
      if (this.gl) {
        const gl = this.gl;
        for (const r of [this.A, this.B, this.b1, this.b2]) if (r) { gl.deleteTexture(r.t); gl.deleteFramebuffer(r.f); }
        this.A = this.target(w, h); this.B = this.target(w, h);
        this.b1 = this.target(Math.max(1, w >> 2), Math.max(1, h >> 2));
        this.b2 = this.target(Math.max(1, w >> 4), Math.max(1, h >> 4));
      }
    }

    /* ---------- events from the engine (already due: audio is sounding now) ---------- */
    event(ev) {
      const P = this.getP();
      if (ev.type === 'note') {
        if (ev.voice === 1) { this.bass.hit = Math.max(this.bass.hit, ev.vel); this.bass.target = 0.4 - clamp((ev.midi - 21) / 43, 0, 1) * 0.14; this.kick = Math.max(this.kick, ev.vel); }
        else if (ev.voice === 2) this.spawnSpark(ev, P);
        else if (ev.voice === 3) this.spawnRipple(ev, P);
        else if (ev.voice >= 4 && ev.mode !== 'audition') this.spawnBurst(ev, P);
      } else if (ev.type === 'step') {
        const s = ev.step % 16; this.stepLit[s] = 1; this.lastStep = s;
      } else if (ev.type === 'chord') {
        this.tones = ev.tones.slice();
        if (this.engine.playing) {
          const ch = P.progress;
          this.waves.push({ r: 0.2, life: 1, str: 0.35 + (ch / 5) * 0.65, reach: 0.45 + ch * 0.1 });
          this.chordFlash = 1;
        }
      }
    }

    pcAngle(pc, P) { return (fifths(pc - P.root) / 12) * TAU - Math.PI / 2; }
    pcColor(pc, P, l = 62) {
      const base = fifths(P.root) * 30 + 200;
      const spread = 0.12 + P.color * 0.88;
      return hsl(base + fifths(pc - P.root) * 30 * spread, 42 + P.color * 50, l - 4);
    }

    spawnSpark(ev, P) {
      const pc = ((ev.midi % 12) + 12) % 12, range = Math.round(P.arpRange);
      const r = 0.47 + ((ev.oct || 0) / Math.max(1, range)) * 0.36;
      const rateIdx = P.arpRate;
      this.sparks.push({
        a: this.pcAngle(pc, P) + (Math.random() - 0.5) * P.humanize * 0.2, r: clamp(r + (P.arpOct || 0) * 0.07, 0.3, 1), life: 1, vel: ev.vel,
        speed: (0.18 + (4 - rateIdx) * 0.22) * [Math.random() < 0.5 ? 1 : -1, 1, -1, (this._bounce = -(this._bounce || 1)), Math.random() < 0.5 ? 1 : -1][P.arpDir || 0] * 0.6, col: this.pcColor(pc, P, 66),
      });
      if (this.sparks.length > 90) this.sparks.shift();
    }

    spawnRipple(ev, P) {
      const pc = ((ev.midi % 12) + 12) % 12;
      const a = this.pcAngle(pc, P) + (Math.random() - 0.5) * P.bellSpread * 0.8, r = 0.33 + ((Math.round(P.bellHeight) - 3) / 4) * 0.4;
      this.ripples.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, age: 0, vel: ev.vel, col: this.pcColor(pc, P, 74), ph: Math.random() * TAU });
      if (this.ripples.length > 40) this.ripples.shift();
    }

    spawnBurst(ev, P) {
      const i = ev.voice - 4;
      const ma = this.moonAngle(i), mr = this.moonR(i, ma);
      const mx = Math.cos(ma) * mr, my = Math.sin(ma) * mr;
      const grain = ev.grain;
      const n = grain ? 1 + (Math.random() < 0.4 ? 1 : 0)
        : Math.round((5 + P.smpChance * 18) * (0.4 + P.density * 1.2) * (0.5 + ev.vel * 0.5) * this.slotGain[i]);
      let col = this.slotHue[i];
      if (ev.midi !== undefined) col = this.pcColor(ev.midi % 12, P, 70);
      if (P.smpWobble > 0.02) { const j = P.smpWobble * 90; col = col.map((x) => clamp(x + (Math.random() - 0.5) * j, 0, 255)); }
      const size = clamp(Math.pow(2, -P.smpPitch / 18), 0.35, 3.2);
      for (let k = 0; k < n; k++) {
        const spread = (0.08 + P.smpScatter * 1.6) * Math.PI;
        const dirA = ma + (Math.random() - 0.5) * spread;
        const sp = grain ? 0.02 + Math.random() * 0.03 : 0.12 + Math.random() * 0.3;
        const jit = P.humanize * 0.03;
        const p = {
          x: mx + (Math.random() - 0.5) * jit, y: my + (Math.random() - 0.5) * jit,
          vx: Math.cos(dirA) * sp, vy: Math.sin(dirA) * sp, life: 1,
          span: grain ? 0.6 + Math.random() * 0.8 : 0.7 + Math.random() * 1.2,
          size: size * (0.6 + Math.random() * 0.8) * (grain ? 0.6 : 1), col, slot: i,
          curl: Math.random() < P.smpReverse * 0.6 ? (Math.random() < 0.5 ? -1 : 1) * 2.2 : 0,
        };
        if (ev.rev) { // implode: start outside, fly into the moon
          const t = 0.9; p.x = mx + p.vx * t; p.y = my + p.vy * t; p.vx = -p.vx; p.vy = -p.vy; p.span = t + 0.05;
        }
        this.parts.push(p);
      }
      if (this.parts.length > 1400) this.parts.splice(0, this.parts.length - 1400);
    }

    moonAngle(i) { return (this.beat / 16) * TAU + i * (TAU / 4) - Math.PI / 2; }
    moonR(i, a) { const e = this.getP().swing * 0.22; return 0.8 * (1 - e * e) / (1 + e * Math.cos(a * 2)); }

    /* ---------- per frame ---------- */
    frame(dt, data) {
      this.resize();
      const P = this.getP();
      // audio gate: how much is sounding right now
      const db = 20 * Math.log10(data.master + 1e-7);
      const gTarget = smooth(-58, -22, db);
      this.gate += (gTarget - this.gate) * (gTarget > this.gate ? 0.35 : 0.06);
      this.level = clamp((db + 40) / 40, 0, 1);
      const g = this.reduce ? this.gate * 0.35 : this.gate;
      const vdt = dt * g; // "audio time" — zero in silence
      this.vt += vdt;
      if (data.playing) this.beat += dt * (P.tempo / 60);
      for (let i = 0; i < 8; i++) this.lv[i] = data.levels ? data.levels[i] : 0;
      if (!this.bandS) this.bandS = new Float32Array(data.bands.length);
      for (let k = 0; k < data.bands.length; k++) {
        const v = Math.pow(clamp((data.bands[k] + 72) / 52, 0, 1), 1.6) * this.gate;
        this.bandS[k] += (v - this.bandS[k]) * (v > this.bandS[k] ? 0.6 : 0.12);
      }
      // chroma: normalize, smooth (fast attack, slow release)
      let mx = 1e-9; for (let k = 0; k < 12; k++) mx = Math.max(mx, data.chroma[k]);
      for (let k = 0; k < 12; k++) {
        const v = Math.sqrt(data.chroma[k] / mx) * this.gate;
        this.chromaS[k] += (v - this.chromaS[k]) * (v > this.chromaS[k] ? 0.5 : 0.08);
      }
      // drone envelope smoothing set by Swell
      const dTarget = clamp(this.lv[0] * 1.15, 0, 1);
      const sw = 0.04 + P.droneSwell * 1.6;
      this.drone.env += (dTarget - this.drone.env) * (1 - Math.exp(-dt / sw));
      for (let i = 0; i < 4; i++) this.drone.drift[i] += vdt * (0.02 + P.droneDrift * 0.35) * (i % 2 ? 1 : -1) * (1 + i * 0.2);

      this.drawEmission(dt, vdt, P);
      if (this.gl) this.renderGL(dt, P); else this.render2D();
    }

    drawEmission(dt, vdt, P) {
      const g = this.g, W = this.w, H = this.h, px = this.px;
      const cx = W / 2, cy = H / 2;
      const small = Math.min(this.cv.clientWidth, this.cv.clientHeight) < 600;
      const U = (Math.min(W, H) / 2) * ((small ? 0.56 : 0.72) + P.spread * (small ? 0.38 : 0.5));
      const X = (x) => cx + x * U, Y = (y) => cy + y * U;
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'lighter';
      g.lineCap = 'round'; g.lineJoin = 'round';
      const gate = this.gate, lvl = this.level;

      /* stars — Density sets count, Human sets twinkle irregularity */
      const nStars = Math.round(60 + P.density * 440);
      for (let i = 0; i < nStars; i++) {
        const s = STARS[i];
        const tw = 0.5 + 0.5 * Math.sin(s.p + this.vt * s.w * (0.6 + P.humanize * 3));
        const a = (0.05 + 0.25 * tw) * (0.35 + lvl * 0.9);
        const sz = s.s * px;
        g.fillStyle = `rgba(210,220,255,${a.toFixed(3)})`;
        g.fillRect(s.x * W, s.y * H, sz, sz);
      }

      /* nebula (Drone) — Tone = size, Drift = motion, Shimmer = dust */
      const tones = this.tones.length ? this.tones : [62, 65, 69, 72];
      const de = this.drone.env;
      if (de > 0.003) {
        for (let i = 0; i < Math.min(4, tones.length); i++) {
          const pc = tones[i] % 12;
          const a = this.pcAngle(pc, P) + this.drone.drift[i] * 0.6;
          const r = 0.42 + 0.06 * Math.sin(this.drone.drift[i] * 1.7);
          const x = X(Math.cos(a) * r), y = Y(Math.sin(a) * r);
          const rad = U * (0.22 + P.droneTone * 0.42);
          const c = this.pcColor(pc, P, 55);
          const gr = g.createRadialGradient(x, y, 0, x, y, rad);
          const edge = [0.45, 0.75, 0.35, 0.2][P.droneWave || 0];
          gr.addColorStop(0, rgba(c, 0.16 * de)); gr.addColorStop(edge, rgba(c, (0.04 + edge * 0.06) * de)); gr.addColorStop(1, rgba(c, 0));
          g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill();
        }
        const nDust = Math.round(P.droneShimmer * 70 * de);
        for (let k = 0; k < nDust; k++) {
          const i = k % Math.min(4, tones.length);
          const a = this.pcAngle(tones[i] % 12, P) + this.drone.drift[i] * 0.6 + Math.sin(k * 12.9898) * 0.5;
          const r = 0.42 + Math.sin(k * 78.233) * 0.16;
          const tw = Math.max(0, Math.sin(this.vt * (3 + (k % 7)) + k));
          g.fillStyle = `rgba(235,245,255,${(tw * 0.5 * de).toFixed(3)})`;
          const s = (1 + tw) * px;
          g.fillRect(X(Math.cos(a) * r), Y(Math.sin(a) * r), s, s);
        }
      }

      /* spectrum crown — the live spectrum, mirrored, colored by the palette */
      if (this.bandS) {
        const nb = this.bandS.length, r0 = 0.6, segs = nb * 2, spin = (this.beat / 32) * TAU;
        g.lineWidth = 1.1 * px;
        for (let k = 0; k < segs; k++) {
          const bi = k < nb ? k : segs - 1 - k;
          const v = this.bandS[bi]; if (v < 0.03) continue;
          const a = (k / segs) * TAU - Math.PI / 2 + spin;
          const c = this.pcColor(Math.floor((bi / nb) * 12), P, 62);
          const r1 = r0 + 0.01 + v * 0.16;
          g.strokeStyle = rgba(c, 0.04 + v * 0.3);
          g.beginPath(); g.moveTo(X(Math.cos(a) * r0), Y(Math.sin(a) * r0)); g.lineTo(X(Math.cos(a) * r1), Y(Math.sin(a) * r1)); g.stroke();
        }
      }
      /* corona — the star at the center breathes with the mix */
      {
        const rootPc = (tones[0] || 62) % 12, c = this.pcColor(rootPc, P, 60);
        const rad = U * (0.12 + lvl * 0.22);
        const gr = g.createRadialGradient(cx, cy, 0, cx, cy, rad);
        const home = this.engine.harm && this.engine.harm.degree === 0 ? 1 + P.gravity * 1.5 : 1;
        gr.addColorStop(0, rgba(c, 0.16 * lvl * home)); gr.addColorStop(1, rgba(c, 0));
        g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, rad, 0, TAU); g.fill();
      }

      /* step ring (Clock) — Swing shifts odd ticks, Tempo sets spin */
      const ringR = 0.97;
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * TAU - Math.PI / 2 + (k % 2 ? P.swing * 0.5 * (TAU / 16) : 0) + (this.beat / 64) * TAU;
        const lit = this.stepLit[k];
        const len = k % 4 === 0 ? 0.045 : 0.025;
        const acc = k % 4 === 0 ? 1 + P.accent : 1 - P.accent * 0.4;
        g.strokeStyle = `rgba(226,232,240,${Math.min(1, (0.1 + lit * 0.75) * acc).toFixed(3)})`;
        g.lineWidth = (k % 4 === 0 ? 2 : 1.2) * px;
        g.beginPath(); g.moveTo(X(Math.cos(a) * ringR), Y(Math.sin(a) * ringR));
        g.lineTo(X(Math.cos(a) * (ringR - len)), Y(Math.sin(a) * (ringR - len))); g.stroke();
        this.stepLit[k] = Math.max(0, lit - vdt * 4);
      }

      /* scale polygon + chord polygon (Harmony) */
      const sc = D.SCALES[P.scale].steps;
      const sr = 0.235;
      // scale dial: one lit segment per scale tone on the circle of fifths
      g.lineWidth = 2 * px;
      for (const st of sc) {
        const pc = (P.root + st) % 12, a = this.pcAngle(pc, P), on = this.chromaS[pc];
        g.strokeStyle = rgba(this.pcColor(pc, P, 70), 0.14 + on * 0.5);
        g.beginPath(); g.arc(cx, cy, U * sr, a - 0.2, a + 0.2); g.stroke();
      }
      g.strokeStyle = 'rgba(200,210,255,0.05)'; g.lineWidth = 1 * px;
      g.beginPath(); g.arc(cx, cy, U * (sr + 0.02), 0, TAU); g.stroke();

      const cr = 0.2;
      const chordA = [...new Set(tones.map((m) => m % 12))].map((pc) => ({ pc, a: this.pcAngle(pc, P) })).sort((p, q) => p.a - q.a);
      this.chordFlash = Math.max(0, this.chordFlash - vdt * 1.2);
      g.beginPath();
      chordA.forEach((c, k) => { const x = X(Math.cos(c.a) * cr), y = Y(Math.sin(c.a) * cr); k ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.closePath();
      g.strokeStyle = `rgba(248,250,252,${(0.08 + de * 0.35 + this.chordFlash * 0.4).toFixed(3)})`; g.lineWidth = 1.4 * px; g.stroke();

      /* chroma flower — the pitch classes actually sounding */
      for (let pc = 0; pc < 12; pc++) {
        const v = this.chromaS[pc];
        if (v < 0.02) continue;
        const a = this.pcAngle(pc, P), len = 0.04 + v * 0.2, wdt = 0.16 + v * 0.1;
        const c = this.pcColor(pc, P, 64);
        const tx = Math.cos(a) * len, ty = Math.sin(a) * len;
        const l1 = Math.cos(a - wdt) * len * 0.55, m1 = Math.sin(a - wdt) * len * 0.55;
        const l2 = Math.cos(a + wdt) * len * 0.55, m2 = Math.sin(a + wdt) * len * 0.55;
        g.fillStyle = rgba(c, 0.05 + v * 0.22);
        g.beginPath(); g.moveTo(cx, cy);
        g.quadraticCurveTo(X(l1), Y(m1), X(tx), Y(ty));
        g.quadraticCurveTo(X(l2), Y(m2), cx, cy); g.fill();
        g.fillStyle = rgba(c, 0.3 + v * 0.5);
        g.beginPath(); g.arc(X(tx), Y(ty), (1 + v * 2.2) * px, 0, TAU); g.fill();
      }
      // core
      const core = 0.012 + lvl * 0.02;
      const cg = g.createRadialGradient(cx, cy, 0, cx, cy, U * core * 3);
      cg.addColorStop(0, `rgba(255,255,255,${(0.25 + lvl * 0.5).toFixed(3)})`); cg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = cg; g.beginPath(); g.arc(cx, cy, U * core * 3, 0, TAU); g.fill();

      /* chord-change shockwaves — size from Changes */
      for (let i = this.waves.length - 1; i >= 0; i--) {
        const w = this.waves[i];
        w.life -= vdt * 0.7; w.r += vdt * 0.55 * w.reach;
        if (w.life <= 0) { this.waves.splice(i, 1); continue; }
        g.strokeStyle = `rgba(200,210,255,${(w.life * w.str * 0.45).toFixed(3)})`;
        g.lineWidth = (1 + w.life * 2) * px;
        g.beginPath(); g.arc(cx, cy, U * w.r, 0, TAU); g.stroke();
      }

      /* bass ring — Pattern = lobes, Cutoff = softness, Reso = ringing, Glide = slide */
      const B = this.bass;
      const glideK = 1 - Math.exp(-dt / (0.01 + Math.pow(P.bassGlide, 2) * 0.6));
      B.r += (B.target - B.r) * glideK;
      B.ph += vdt * (6 + P.bassReso * 30);
      B.hit = Math.max(0, B.hit - vdt * (3.2 - P.bassReso * 2.4));
      const lobes = Math.round(1 + P.bassPattern * 11);
      const bassLvl = this.lv[1];
      if (bassLvl > 0.002 || B.hit > 0.01) {
        const crisp = P.bassCutoff;
        const amp = B.hit * 0.035 * Math.cos(B.ph);
        g.beginPath();
        for (let k = 0; k <= 160; k++) {
          const a = (k / 160) * TAU;
          const r = B.r * (1 + amp * Math.sin(lobes * a + B.lobePh)) + (Math.random() - 0.5) * P.bassDrive * B.hit * 0.01 * this.gate;
          const x = X(Math.cos(a) * r), y = Y(Math.sin(a) * r);
          k ? g.lineTo(x, y) : g.moveTo(x, y);
        }
        const c = this.pcColor((tones[0] || 0) % 12, P, 64);
        const wdt = (1 + (1 - crisp) * 7) * px;
        g.lineWidth = wdt;
        g.strokeStyle = rgba(c, (0.05 + B.hit * 0.55 + bassLvl * 0.6) * (0.45 + crisp * 0.55));
        g.stroke();
        if (P.bassSub > 0.05) { g.lineWidth = wdt * 5; g.strokeStyle = rgba(c, (B.hit * 0.08 + bassLvl * 0.08) * P.bassSub); g.stroke(); }
      }
      this.kick = Math.max(0, this.kick - vdt * 4);
      this.kickPh += vdt * 18;

      /* bells — FM ripples: Ratio = petals, Index = wobble, Decay = travel, Chance = brightness */
      const ratio = D.FM_RATIOS[P.bellRatio];
      const k1 = Math.max(2, Math.round(ratio * 3)), k2 = Math.round(ratio * 7) + 1;
      const life = 0.6 + P.bellDecay * 4;
      for (let i = this.ripples.length - 1; i >= 0; i--) {
        const rp = this.ripples[i];
        rp.age += vdt;
        if (rp.age > life) { this.ripples.splice(i, 1); continue; }
        const t = rp.age / life, R = 0.01 + t * (0.06 + P.bellDecay * 0.22);
        const amp = P.bellIndex * 0.35 * (1 - t * 0.7);
        const alpha = (0.25 + P.bellChance * 0.75) * Math.pow(1 - t, 1.6) * rp.vel;
        g.beginPath();
        for (let k = 0; k <= 96; k++) {
          const a = (k / 96) * TAU;
          const r = R * (1 + amp * Math.sin(k1 * a + rp.ph + rp.age * 2) + amp * 0.4 * Math.sin(k2 * a - rp.age * 3));
          const x = X(rp.x + Math.cos(a) * r), y = Y(rp.y + Math.sin(a) * r);
          k ? g.lineTo(x, y) : g.moveTo(x, y);
        }
        g.strokeStyle = rgba(rp.col, alpha); g.lineWidth = 1.2 * px; g.stroke();
        if (rp.age < 0.15) { g.fillStyle = `rgba(255,255,255,${(0.6 * (1 - rp.age / 0.15) * rp.vel).toFixed(3)})`; g.beginPath(); g.arc(X(rp.x), Y(rp.y), 3 * px, 0, TAU); g.fill(); }
      }

      /* arp comets — Rate = speed, Chance = tail, Decay = life, Length = constellation */
      const span = 0.2 + Math.pow(P.arpDecay, 1.3) * 2.6;
      const tail = 0.05 + P.arpChance * 0.5;
      for (let i = this.sparks.length - 1; i >= 0; i--) {
        const s = this.sparks[i];
        s.life -= vdt / span; s.a += vdt * s.speed;
        if (s.life <= 0) { this.sparks.splice(i, 1); continue; }
      }
      const L = Math.round(P.arpLength);
      const recent = this.sparks.slice(-L);
      if (recent.length > 1) {
        g.lineWidth = 0.8 * px;
        for (let k = 1; k < recent.length; k++) {
          const p0 = recent[k - 1], p1 = recent[k];
          g.strokeStyle = `rgba(253,230,138,${(Math.min(p0.life, p1.life) * 0.22).toFixed(3)})`;
          g.beginPath(); g.moveTo(X(Math.cos(p0.a) * p0.r), Y(Math.sin(p0.a) * p0.r)); g.lineTo(X(Math.cos(p1.a) * p1.r), Y(Math.sin(p1.a) * p1.r)); g.stroke();
        }
      }
      for (const s of this.sparks) {
        const dir = Math.sign(s.speed);
        g.strokeStyle = rgba(s.col, s.life * 0.55 * s.vel);
        g.lineWidth = 2 * px * s.life;
        g.beginPath(); g.arc(cx, cy, U * s.r, s.a - (dir > 0 ? tail * s.life : 0), s.a + (dir < 0 ? tail * s.life : 0)); g.stroke();
        g.fillStyle = `rgba(255,250,235,${(s.life * 0.9).toFixed(3)})`;
        g.beginPath(); g.arc(X(Math.cos(s.a) * s.r), Y(Math.sin(s.a) * s.r), (1.2 + s.life * 1.8) * px, 0, TAU); g.fill();
      }

      /* sample moons + particle bursts — Scatter, Pitch (size), Grain (streak), Reverse (implode/swirl) */
      for (let i = 0; i < 4; i++) {
        const a = this.moonAngle(i), r = this.moonR(i, a), l = this.lv[4 + i];
        const mx = X(Math.cos(a) * r), my = Y(Math.sin(a) * r), rad = (6 + l * 26) * px;
        const mg = g.createRadialGradient(mx, my, 0, mx, my, rad);
        mg.addColorStop(0, rgba(this.slotHue[i], 0.25 + l * 0.6)); mg.addColorStop(0.25, rgba(this.slotHue[i], 0.08 + l * 0.2)); mg.addColorStop(1, rgba(this.slotHue[i], 0));
        g.fillStyle = mg; g.beginPath(); g.arc(mx, my, rad, 0, TAU); g.fill();
      }
      const streak = 0.02 + Math.pow(P.smpGrain, 1.4) * 0.5;
      for (let i = this.parts.length - 1; i >= 0; i--) {
        const p = this.parts[i];
        p.life -= vdt / p.span;
        if (p.life <= 0) { this.parts.splice(i, 1); continue; }
        if (p.curl) { const c = Math.cos(p.curl * vdt), s = Math.sin(p.curl * vdt); const vx = p.vx * c - p.vy * s; p.vy = p.vx * s + p.vy * c; p.vx = vx; }
        p.x += p.vx * vdt; p.y += p.vy * vdt;
        const drag = 1 - vdt * 0.6; p.vx *= drag; p.vy *= drag;
        const bright = (0.35 + this.slotCut[p.slot] * 0.65) * p.life;
        g.strokeStyle = rgba(p.col, bright);
        g.lineWidth = p.size * 2 * px;
        g.beginPath(); g.moveTo(X(p.x), Y(p.y)); g.lineTo(X(p.x - p.vx * streak), Y(p.y - p.vy * streak)); g.stroke();
      }
    }

    renderGL(dt, P) {
      const gl = this.gl, W = this.w, H = this.h, g = this.reduce ? this.gate * 0.35 : this.gate;
      const f60 = Math.min(3, dt * 60);
      const gEff = Math.max(g, 0.04);
      // upload emission
      gl.bindTexture(gl.TEXTURE_2D, this.emTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.em);
      gl.bindVertexArray(this.vao);
      // feedback pass: A (prev) -> B
      const decayBase = 0.84 + P.verbMix * 0.145;
      const u = this.pFb.u; gl.useProgram(this.pFb.p);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.B.f); gl.viewport(0, 0, W, H);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.A.t); gl.uniform1i(u.prev, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.emTex); gl.uniform1i(u.emis, 1);
      gl.uniform1f(u.aspect, W / H);
      gl.uniform1f(u.decay, Math.pow(decayBase, f60 * gEff));
      gl.uniform1f(u.zoom, 1 + ((0.0006 + P.verbSize * 0.0075) * (0.5 + this.level) + P.tape * 0.0012 * Math.sin(this.vt * 3.4)) * g * f60);
      gl.uniform1f(u.rot, (0.0004 + D.DELAY_TIMES[P.echoTime].steps * 0.00045) * g * f60);
      gl.uniform1f(u.turb, P.mutate * 0.006 * g);
      gl.uniform1f(u.tt, this.vt);
      gl.uniform1f(u.ghost, P.echoMix * 0.45 * g);
      gl.uniform1f(u.gRot, -(0.004 + D.DELAY_TIMES[P.echoTime].steps * 0.004));
      gl.uniform1f(u.gZoom, 1 / (1 + 0.012 + P.echoMix * 0.02));
      gl.uniform1f(u.kick, this.kick * P.bassDrive * 0.006 * g);
      gl.uniform1f(u.kickPh, this.kickPh);
      gl.uniform1f(u.emisGain, (0.3 + (1 - decayBase) * 5) * gEff);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      // bloom chain
      const blur = (src, dst, sw, sh) => {
        gl.useProgram(this.pBlur.p); gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f); gl.viewport(0, 0, dst.w, dst.h);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src); gl.uniform1i(this.pBlur.u.src, 0);
        gl.uniform2f(this.pBlur.u.px, 1 / sw, 1 / sh); gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      blur(this.B.t, this.b1, W, H);
      blur(this.b1.t, this.b2, this.b1.w, this.b1.h);
      // composite to screen
      const c = this.pComp.u; gl.useProgram(this.pComp.p);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.B.t); gl.uniform1i(c.fb, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.b1.t); gl.uniform1i(c.b1, 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.b2.t); gl.uniform1i(c.b2, 2);
      gl.uniform1f(c.aspect, W / H);
      gl.uniform1f(c.exposure, 0.35 + P.master * 1.5);
      gl.uniform1f(c.bloom, (0.35 + P.droneTone * 0.9) * (1 - P.verbDamp * 0.35));
      gl.uniform1f(c.grain, (1.5 + P.tape * 14 * this.gate) / 255);
      gl.uniform1f(c.seed, (this.vt * 60) % 97);
      gl.uniform1f(c.ca, P.droneDetune * this.drone.env * 0.02 * (this.reduce ? 0.3 : 1));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const t = this.A; this.A = this.B; this.B = t; // ping-pong
    }

    render2D() {
      const c = this.c2;
      c.globalCompositeOperation = 'source-over';
      c.fillStyle = `rgba(0,0,0,${0.12 + (1 - this.getP().verbMix) * 0.3})`; c.fillRect(0, 0, this.w, this.h);
      c.globalCompositeOperation = 'lighter'; c.drawImage(this.em, 0, 0);
    }

    snapshot() { return this.cv.toDataURL('image/png'); }
  }

  window.OrreryVis = OrreryVis;
})();
