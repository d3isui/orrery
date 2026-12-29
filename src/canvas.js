/* ORRERY — "The Canvas" (visualizer, v2.2)
 * A modern painting that composes itself from the music. Each voice paints in the manner of
 * the artist its stave is hung after:
 *   Time  — Agnes Martin: a ruled pencil grid, the step column shaded as it passes
 *   Key   — Josef Albers: nested squares in the chord's colours
 *   Drone — Mark Rothko: two soft, breathing colour fields
 *   Bass  — Kazimir Malevich: tilted blocks falling along a diagonal
 *   Arp   — Wassily Kandinsky: circles joined into a constellation
 *   Bells — Alexander Calder: a hanging mobile that swings when struck
 *   Samples — Henri Matisse: paper cut-outs scattered from four corners
 *   Space — James Turrell: the light falling on the whole room
 * Marks are stamped into a slowly fading paint layer, so the canvas remembers the last few bars.
 * Rule kept from v1: nothing moves unless sound is playing. All motion runs on "audio time".
 */
(function () {
  const D = window.ORRERY_DEFS;
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  const fifths = (pc) => (((pc * 7) % 12) + 12) % 12;
  const hexRGB = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  function hsl(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360; s = clamp(s, 0, 100) / 100; l = clamp(l, 0, 100) / 100;
    const f = (n) => { const k = (n + h * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    return [f(0) * 255, f(8) * 255, f(4) * 255];
  }
  const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${clamp(a, 0, 1).toFixed(3)})`;
  const mixC = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

  const RED = [210, 58, 38], BLUE = [42, 75, 215], YELLOW = [228, 172, 36];
  const GROUND = { day: [242, 239, 232], night: [15, 14, 13] };
  const INK = { day: [22, 21, 20], night: [234, 229, 218] };
  const ANCHORS = [[0.09, 0.44], [0.91, 0.76], [0.55, 0.95], [0.1, 0.1]]; // sample slots A–D
  const ARP_STYLE = ['zig', 'line', 'dash', 'arc', 'ray']; // Walk, Up, Down, Bounce, Random

  /* ---------------- shaders ---------------- */
  const VS = `#version 300 es
  in vec2 p; out vec2 uv; void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

  const NOISE = `
  float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p){ float a = 0.5, r = 0.0; for (int i = 0; i < 4; i++) { r += a * n2(p); p = p * 2.03 + 17.1; a *= 0.5; } return r; }`;

  // paint layer: last frame, slowly fading and creeping, with this frame's stamps laid on top
  const FS_PAINT = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 o;
  uniform sampler2D prev; uniform sampler2D stamp;
  uniform float keep, flow, tt, stampOn; uniform vec2 res;
  ${NOISE}
  void main(){
    vec2 d = vec2(n2(uv * 3.0 + vec2(tt * 0.05, 0.0)), n2(uv * 3.0 + vec2(5.2, tt * 0.05))) - 0.5;
    vec4 p = (flow > 1e-6 ? texture(prev, gl_FragCoord.xy / res + d * flow) : texelFetch(prev, ivec2(gl_FragCoord.xy), 0)) * keep;
    if (stampOn > 0.5) { vec4 s = texture(stamp, uv); s.rgb *= s.a; p = s + p * (1.0 - s.a); }
    o = p;
  }`;

  const FS_NOISE = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 o;
  uniform vec2 res; uniform float s;
  ${NOISE}
  void main(){
    vec2 pq = vec2(uv.x * res.x, (1.0 - uv.y) * res.y) * (1000.0 / s);
    o = vec4(n2(pq * 0.9), fbm(pq * vec2(0.5, 0.04)), fbm(pq * 0.012), fbm(vec2(pq.x * 0.002, pq.y * 0.09)));
  }`;

  const FS_COMP = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 o;
  uniform sampler2D paint; uniform sampler2D live; uniform sampler2D noiseT;
  uniform vec2 res; uniform float night, tt, seed, s;
  uniform vec3 ground;
  uniform vec4 fRect[2]; uniform vec3 fCol[2]; uniform float fA, fSoft, fStreak, fDetune, fShimmer, fDrift;
  uniform vec4 aRect[4]; uniform vec3 aCol[4]; uniform float aA; uniform int aN;
  uniform vec4 gBox; uniform float gSpace, gA, gWob, gBreak, gStep, gFlash, gSwing, gDouble;
  uniform vec4 lBox; uniform vec3 lCol; uniform float lA, lSoft;
  uniform vec2 eOff; uniform float eA;
  uniform float expo, grain, tape, wob;
  ${NOISE}
  float sdBox(vec2 p, vec2 b){ vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
  vec3 lay(vec3 base, vec3 pig, float a){
    a = clamp(a, 0.0, 1.0);
    vec3 over = mix(base, pig, a);
    vec3 dayc = mix(over, base * pig * 1.06, a * 0.3);   // glaze: overlaps deepen like pigment
    vec3 nightc = over + pig * a * 0.16;                // pigment that holds light
    return mix(dayc, nightc, night);
  }
  void main(){
    vec2 q = vec2(uv.x * res.x, (1.0 - uv.y) * res.y);   // y-down pixels, as drawn in JS
    vec2 pq = q * (1000.0 / s);                           // resolution-independent texture space
    vec2 uw = uv + vec2(sin(uv.y * 37.0 + tt * 2.7) * wob, 0.0);

    // ground: gessoed paper by day, black canvas by night
    vec4 NZ = texture(noiseT, uv);
    float tooth = NZ.r, fiber = NZ.g;
    vec3 base = ground + (tooth - 0.5) * mix(0.045, 0.014, night) + (fiber - 0.5) * mix(0.03, 0.01, night);
    base *= mix(vec3(1.0), vec3(1.0, 0.965, 0.88), tape * 0.8 * (1.0 - night));
    base += vec3(0.02, 0.012, 0.0) * tape * night;

    // Turrell: the light in the room
    float ld = sdBox(q - lBox.xy, lBox.zw) - s * 0.04;
    float light = ((1.0 - smoothstep(-lSoft, lSoft, ld)) * 0.6 + exp(-max(ld, 0.0) / (lSoft * 3.0)) * 0.4) * lA;
    base = mix(mix(base, lCol, light * 0.24), base + lCol * light * 0.34, night);

    // Rothko: two soft colour fields
    for (int i = 0; i < 2; i++) {
      vec4 R = fRect[i]; vec2 p = q - R.xy; float fi = float(i);
      float en = (texture(noiseT, uv + vec2(tt * fDrift * 0.08, fi * 0.37)).b - 0.5) * s * 0.05;
      float sn = (texture(noiseT, uv + vec2(tt * fDrift * 0.02, fi * 0.29)).a - 0.5) * s * 0.05 * fStreak;
      float v = texture(noiseT, uv * 0.5 + vec2(fi * 0.31 + tt * fDrift * 0.03, 0.13)).b;
      vec3 col = fCol[i] * (0.9 + 0.22 * v);
      if (fDetune > 0.02) {
        float d2 = sdBox(p - vec2(fDetune, -fDetune * 0.5) * s * 0.014, R.zw) + en;
        base = lay(base, col * mix(0.94, 1.1, night), (1.0 - smoothstep(-fSoft, fSoft, d2)) * fA * 0.4 * fDetune);
      }
      float d = sdBox(p, R.zw) + en + sn;
      float a = 1.0 - smoothstep(-fSoft, fSoft, d);
      float sp = step(1.0 - fShimmer * 0.025, h(floor(q / 2.0) + floor(tt * 10.0)));
      col += sp * mix(0.08, 0.35, night);
      base = lay(base, col, a * fA);
    }

    // Albers: nested squares
    float ae = (tooth - 0.5) * 1.2;
    for (int k = 0; k < 4; k++) {
      if (k >= aN) break;
      float d = sdBox(q - aRect[k].xy, aRect[k].zw) + ae;
      base = lay(base, aCol[k], (1.0 - smoothstep(-0.8, 0.8, d)) * aA);
    }

    // Agnes Martin: a ruled pencil grid
    vec2 g = q - gBox.xy;
    float inside = step(0.0, g.x) * step(g.x, gBox.z) * step(0.0, g.y) * step(g.y, gBox.w);
    float yy = g.y + (n2(vec2(g.x * 0.01, floor(g.y / gSpace))) - 0.5) * gWob;
    float row = floor(yy / gSpace + 0.5);
    float dl = abs(yy - row * gSpace);
    float line = 1.0 - smoothstep(0.35, 1.1, dl);
    if (h(vec2(row, 3.1)) < gDouble) line = max(line, 1.0 - smoothstep(0.3, 1.0, abs(dl - 2.6)));
    line *= (0.5 + 0.5 * n2(vec2(g.x * 0.35, row * 13.0))) * step(gBreak, n2(vec2(g.x * 0.012, row * 5.3)));
    float cw = gBox.z / 16.0, ci = floor(g.x / cw + 0.5);
    float cx = ci * cw + (mod(ci, 2.0) > 0.5 ? gSwing * cw * 0.5 : 0.0);
    float colL = (1.0 - smoothstep(0.3, 1.0, abs(g.x - cx))) * 0.4;
    float sx = gStep * cw + (mod(gStep, 2.0) > 0.5 ? gSwing * cw * 0.5 : 0.0);
    float band = step(sx, g.x) * step(g.x, sx + cw) * gFlash;
    vec3 pencil = mix(vec3(0.09, 0.085, 0.08), vec3(0.9, 0.88, 0.84), night);
    base = mix(base, pencil, clamp((line + colL) * gA * inside + band * inside * 0.07, 0.0, 1.0));

    // the paint: a misregistered echo print, then the paint itself
    if (eA > 0.001) { vec4 e = texture(paint, uw + eOff); base = lay(base, e.rgb / max(e.a, 1e-3), e.a * eA); }
    vec4 P = texture(paint, uw);
    vec3 pig = P.rgb / max(P.a, 1e-3);
    vec2 tx = 1.5 / res;
    float an = (texture(paint, uw + vec2(tx.x, 0.0)).a + texture(paint, uw - vec2(tx.x, 0.0)).a + texture(paint, uw + vec2(0.0, tx.y)).a + texture(paint, uw - vec2(0.0, tx.y)).a) * 0.25;
    pig *= 1.0 - clamp((P.a - an) * 3.0, 0.0, 1.0) * 0.4 * (1.0 - night);   // wet edges dry darker
    base = lay(base, pig, P.a * expo);
    if (night > 0.5) {
      vec4 gs = vec4(0.0); float r = s * 0.014;
      for (int k = 0; k < 8; k++) { float a = float(k) * 0.785398; gs += texture(paint, uw + vec2(cos(a), sin(a)) * r / res); }
      base += gs.rgb * 0.028 * expo;
    }

    // the wet layer: marks still landing, and the mobile
    vec4 L = texture(live, uv);
    base = lay(base, L.rgb, L.a);

    float vg = smoothstep(1.25, 0.35, length(uv - 0.5) * 1.4);
    base *= mix(mix(0.93, 0.72, night), 1.0, vg);
    base += (h(q + seed) - 0.5) * grain;
    o = vec4(base, 1.0);
  }`;

  class OrreryCanvas {
    constructor(canvas, engine, getP) {
      this.name = 'canvas';
      this.cv = canvas; this.engine = engine; this.getP = getP;
      this.reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
      if (!this.gl) throw new Error('WebGL2 unavailable');
      this.initGL();
      this.stampCv = document.createElement('canvas'); this.sg = this.stampCv.getContext('2d');
      this.liveCv = document.createElement('canvas'); this.lg = this.liveCv.getContext('2d');
      this.vt = 0; this.gate = 0; this.level = 0; this.w = 0; this.h = 0; this.s = 1;
      this.lv = new Float32Array(8);
      this.slotCut = [1, 1, 1, 1]; this.slotGain = [1, 1, 1, 1];
      this.slotHue = D.CHANNELS.slice(4).map((c) => hexRGB(c.hue));
      this.marks = []; this.dirty = false; this.wipe = true; this.theme = null;
      this.step = 0; this.stepFlash = 0; this.accented = false;
      this.chordPcs = [0, 4, 7]; this.tones = [];
      this.fieldCol = [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5]]; this.albCol = [0, 1, 2, 3].map(() => [0.5, 0.5, 0.5]);
      this.colInit = false;
      this.droneEnv = 0; this.lightEnv = 0; this.presence = 0; this.bassHit = 0;
      this.prevArp = null; this.arpGroup = []; this.prevBass = null;
      this.mob = { phi: 0.6, th: new Float32Array(8), om: new Float32Array(8), flash: new Float32Array(8), pos: [] };
    }

    /* ---------- GL plumbing ---------- */
    initGL() {
      const gl = this.gl;
      this.floatOK = !!gl.getExtension('EXT_color_buffer_float');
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
        for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, a.name); }
        return { p, u };
      };
      this.pPaint = mk(FS_PAINT); this.pComp = mk(FS_COMP);
      const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      this.pNoise = mk(FS_NOISE);
      this.liveTex = this.tex(1, 1, false); this.stampTex = this.tex(1, 1, false);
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
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      return { t, f, w, h };
    }
    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.max(2, this.cv.clientWidth), ch = Math.max(2, this.cv.clientHeight);
      const scale = Math.min(dpr, 1500 / Math.max(cw, ch));
      const w = Math.round(cw * scale), h = Math.round(ch * scale);
      if (w === this.w && h === this.h && this.A) return;
      const old = this.w ? { w: this.w, h: this.h } : null;
      this.w = w; this.h = h; this.px = scale; this.s = Math.min(w, h);
      if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; }
      this.stampCv.width = w; this.stampCv.height = h; this.liveCv.width = w; this.liveCv.height = h;
      const gl = this.gl;
      for (const r of [this.A, this.B]) if (r) { gl.deleteTexture(r.t); gl.deleteFramebuffer(r.f); }
      this.A = this.target(w, h); this.B = this.target(w, h);
      // bake the static noise once per size
      if (this.N) { gl.deleteTexture(this.N.t); gl.deleteFramebuffer(this.N.f); }
      const nt = this.tex(w, h, false), nf = gl.createFramebuffer();
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
      gl.bindFramebuffer(gl.FRAMEBUFFER, nf); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, nt, 0);
      gl.viewport(0, 0, w, h); gl.useProgram(this.pNoise.p); gl.bindVertexArray(this.vao);
      gl.uniform2f(this.pNoise.u.res, w, h); gl.uniform1f(this.pNoise.u.s, Math.min(w, h));
      gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.N = { t: nt, f: nf };
      if (old) { this.prevArp = null; this.prevBass = null; this.arpGroup = []; }
    }

    /* ---------- colour ---------- */
    pcColor(pc, P, lift = 0, hueOff = 0) {
      const base = fifths(P.root) * 30 + 200 + (P.transpose || 0) * 6 + hueOff;
      const hue = base + fifths(pc - P.root) * 30 * (0.12 + P.color * 0.88);
      return this.night ? hsl(hue, 40 + P.color * 45, 58 + lift) : hsl(hue, 36 + P.color * 44, 50 + lift);
    }
    ground() { return GROUND[this.night ? 'night' : 'day']; }
    ink() { return INK[this.night ? 'night' : 'day']; }

    /* ---------- events (already due: the audio is sounding now) ---------- */
    event(ev) {
      const P = this.getP();
      if (ev.type === 'note') {
        if (ev.voice === 1) this.spawnBlock(ev, P);
        else if (ev.voice === 2) this.spawnCircle(ev, P);
        else if (ev.voice === 3) this.strike(ev, P);
        else if (ev.voice >= 4) this.spawnCut(ev, P);
      } else if (ev.type === 'step') {
        this.step = ev.step; this.accented = ev.step % 4 === 0;
        this.stepFlash = this.accented ? 0.5 + P.accent : 0.5;
      } else if (ev.type === 'chord') {
        this.tones = ev.tones.slice();
        const pcs = [...new Set(ev.tones.map((m) => ((m % 12) + 12) % 12))];
        if (pcs.length) this.chordPcs = pcs;
      }
    }

    addMark(m) {
      m.age = 0; m.dur = (m.dur || 0.22) * (this.reduce ? 0.5 : 1);
      this.marks.push(m);
      if (this.marks.length > 160) this.stamp(this.marks.shift());
    }
    stamp(m) { this.drawMark(this.sg, m, 1); this.dirty = true; }

    spawnBlock(ev, P) {
      const { w: W, h: H, s } = this, r = Math.random;
      const st = ((this.step % 16) + 0.5) / 16, oy = -(P.bassOct || 0) * H * 0.07;
      const ax = W * 0.3, ay = H * 0.9 + oy, bx = W * 0.84, by = H * 0.5 + oy;
      const diag = Math.atan2(by - ay, bx - ax);
      const sw = (this.step % 2 ? P.swing * W * 0.03 : 0);
      const perp = (r() - 0.5) * s * (0.03 + P.mutate * 0.12);
      let x = lerp(ax, bx, st) + Math.cos(diag) * sw - Math.sin(diag) * perp;
      let y = lerp(ay, by, st) + Math.sin(diag) * sw + Math.cos(diag) * perp;
      if (ev.touch) { x = ev.touch.x * W; y = ev.touch.y * H; }
      const t = clamp(((ev.midi || 36) - 24) / 36, 0, 1);
      const acc = this.accented ? 1 + P.accent * 0.5 : 1;
      const w = s * (0.035 + ev.vel * 0.075) * (1.25 - P.bassPattern * 0.6) * acc;
      const h = w * (0.28 + r() * 0.85);
      const red = r() < 0.18 + P.bassDrive * 0.6;
      const col = mixC(red ? RED : this.ink(), this.ground(), (1 - P.bassCutoff) * 0.45);
      const rough = (0.5 + P.bassDrive * 3.5) * this.px;
      const m = {
        kind: 'block', x, y, w, h, ang: diag + (t - 0.5) * 0.9 + (r() - 0.5) * P.mutate * 0.6, col, dur: 0.18,
        rough: Array.from({ length: 8 }, () => (r() - 0.5) * 2 * rough),
        ol: P.bassReso > 0.12 ? (2 + P.bassReso * 10) * this.px : 0, ink: this.ink(),
      };
      if (P.bassSub > 0.05) m.shadow = { w: w * 1.8, a: P.bassSub * 0.2, col: this.night ? [36, 34, 32] : [230, 225, 214] };
      const pb = this.prevBass;
      if (pb && P.bassGlide > 0.04 && Math.hypot(pb.x - x, pb.y - y) < s * 0.5) m.drag = { x0: pb.x, y0: pb.y, w0: pb.h * 0.5, w1: h * 0.5, a: P.bassGlide * 0.5, col };
      this.prevBass = { x, y, h };
      this.bassHit = Math.max(this.bassHit, ev.vel);
      this.addMark(m);
    }

    spawnCircle(ev, P) {
      const { w: W, h: H, s } = this, r = Math.random;
      const pc = (((ev.midi || 60) % 12) + 12) % 12;
      const mL = W * 0.08;
      let x = mL + (((this.step % 16) + 0.5) / 16) * (W - 2 * mL) + (r() - 0.5) * P.humanize * s * 0.04;
      let y = H * (0.6 - clamp(((ev.midi || 60) - 48) / 48, 0, 1) * 0.5) + (r() - 0.5) * P.humanize * s * 0.03;
      if (ev.touch) { x = ev.touch.x * W; y = ev.touch.y * H; }
      const rad = s * (0.01 + ev.vel * 0.022) * clamp(1.35 - P.arpRate * 0.17, 0.5, 1.4);
      const col = this.pcColor(pc, P, 4);
      const m = {
        kind: 'circle', x, y, r: rad, col, ink: this.ink(), dur: 0.2,
        halo: 1.5 + P.arpDecay * 3, haloA: 0.35 + P.arpDecay * 0.9,
        ring2: r() < P.ratchet * 1.5, core: mixC(col, this.ink(), 0.45),
      };
      const pa = this.prevArp;
      if (pa && x > pa.x - W * 0.2 && Math.hypot(pa.x - x, pa.y - y) < s * 0.38) m.link = { x0: pa.x, y0: pa.y, style: ARP_STYLE[P.arpDir || 0] };
      this.prevArp = { x, y };
      this.arpGroup.push({ x, y });
      if (this.arpGroup.length >= Math.max(2, Math.round(P.arpLength))) {
        m.close = this.arpGroup.slice(); this.arpGroup = [];
      }
      this.addMark(m);
    }

    strike(ev, P) {
      const mob = this.mob, n = this.mobN(P);
      const pc = (((ev.midi || 72) % 12) + 12) % 12;
      const idx = ev.touch && ev.touch.j !== undefined ? Math.min(n - 1, ev.touch.j) : fifths(pc - P.root) % n;
      const push = (i, amt) => {
        if (i < 0 || i >= n) return;
        mob.flash[i] = Math.max(mob.flash[i], amt);
        const bar = Math.min(i, n - 2);
        mob.om[bar] += (i === bar ? 1 : -1) * amt * 2.4;
        if (bar > 0) mob.om[bar - 1] += amt * 0.6 * (bar % 2 ? 1 : -1);
      };
      push(idx, ev.vel);
      if (P.bellCluster > 0.02) { push(idx - 1, ev.vel * P.bellCluster); push(idx + 1, ev.vel * P.bellCluster); }
      const p = mob.pos[idx];
      if (p) this.addMark({ kind: 'ghost', x: p.x, y: p.y, rx: p.rx, ry: p.ry, rot: p.rot, col: p.col, a: 0.1 + ev.vel * 0.08, dur: 0.05 });
    }

    spawnCut(ev, P) {
      const { w: W, h: H, s } = this, r = Math.random;
      const i = ev.voice - 4, an = ev.touch ? [ev.touch.x, ev.touch.y] : ANCHORS[i];
      const grain = !!ev.grain || ev.mode === 'Grain';
      if (grain && r() > 0.3) return;
      const n = grain ? 1 : 1 + (r() < P.smpChance * 0.6 ? 1 : 0) + (r() < P.density * 0.3 ? 1 : 0);
      const size = clamp(Math.pow(2, -P.smpPitch / 18), 0.4, 2.5) * clamp(this.slotGain[i], 0.4, 1.8) * (0.6 + ev.vel * 0.5);
      let col = this.slotHue[i];
      if (ev.midi !== undefined && ev.mode === 'Tone') col = mixC(col, this.pcColor(ev.midi % 12, P), 0.5);
      col = mixC(col, this.ground(), (1 - this.slotCut[i]) * 0.5);
      for (let k = 0; k < n; k++) {
        const rad = s * (grain ? 0.006 + r() * 0.009 : 0.02 + r() * 0.03) * size;
        const a = r() * TAU, dist = s * (0.01 + P.smpScatter * 0.24) * Math.sqrt(r());
        const K = 3 + Math.floor(r() * 5), N = 44;
        const a1 = 0.16 + r() * 0.3, a2 = r() * 0.1, f1 = r() * TAU, f2 = r() * TAU, elong = 1 + r() * 0.8;
        const pts = [];
        for (let j = 0; j < N; j++) {
          const th = (j / N) * TAU;
          let rr = 1 + a1 * Math.sin(K * th + f1) + a2 * Math.sin((2 * K + 1) * th + f2) + (r() - 0.5) * P.smpWobble * 0.5;
          rr = Math.max(0.25, rr);
          pts.push([Math.cos(th) * rr * elong, Math.sin(th) * rr]);
        }
        const m = {
          kind: 'cut', x: an[0] * W + Math.cos(a) * dist, y: an[1] * H + Math.sin(a) * dist, r: rad, pts,
          rot: r() * TAU, spin: (r() - 0.5) * (0.4 + P.smpWobble * 2), col: ev.rev ? this.ground() : col, dur: 0.3,
        };
        if (r() < P.smpStutter * 2.5) { const d = rad * 1.6, da = r() * TAU; m.copies = [[Math.cos(da) * d, Math.sin(da) * d], [Math.cos(da) * d * 2, Math.sin(da) * d * 2]]; }
        this.addMark(m);
      }
    }

    /* ---------- drawing marks (Canvas 2D, y-down pixels) ---------- */
    drawMark(g, m, k) {
      const px = this.px;
      g.save();
      if (m.kind === 'block') {
        g.globalAlpha = k;
        if (m.shadow) {
          g.save(); g.translate(m.x + m.w * 0.15, m.y + m.w * 0.1); g.rotate(m.ang * 0.5);
          g.fillStyle = rgba(m.shadow.col, m.shadow.a); g.fillRect(-m.shadow.w / 2, -m.shadow.w / 2, m.shadow.w, m.shadow.w); g.restore();
        }
        if (m.drag) {
          const d = m.drag, ang = Math.atan2(m.y - d.y0, m.x - d.x0) + Math.PI / 2;
          const cx = Math.cos(ang), cy = Math.sin(ang), ex = lerp(d.x0, m.x, k), ey = lerp(d.y0, m.y, k);
          g.fillStyle = rgba(d.col, d.a); g.beginPath();
          g.moveTo(d.x0 + cx * d.w0, d.y0 + cy * d.w0); g.lineTo(ex + cx * d.w1 * 0.3, ey + cy * d.w1 * 0.3);
          g.lineTo(ex - cx * d.w1 * 0.3, ey - cy * d.w1 * 0.3); g.lineTo(d.x0 - cx * d.w0, d.y0 - cy * d.w0); g.fill();
        }
        g.translate(m.x, m.y); g.rotate(m.ang); const sc = 0.82 + 0.18 * k; g.scale(sc, sc);
        const hw = m.w / 2, hh = m.h / 2, j = m.rough;
        g.fillStyle = rgba(m.col, 0.95); g.beginPath();
        g.moveTo(-hw + j[0], -hh + j[1]); g.lineTo(hw + j[2], -hh + j[3]); g.lineTo(hw + j[4], hh + j[5]); g.lineTo(-hw + j[6], hh + j[7]); g.closePath(); g.fill();
        if (m.ol) { g.fillStyle = rgba(m.ink, 0.85); g.fillRect(-hw * 1.15, hh + m.ol, m.w * 1.15, Math.max(1.2 * px, m.h * 0.06)); } // a resonant stripe beside the block
      } else if (m.kind === 'circle') {
        if (m.link) {
          const L = m.link, ex = lerp(L.x0, m.x, k), ey = lerp(L.y0, m.y, k);
          g.strokeStyle = rgba(m.ink, 0.7); g.lineWidth = 0.9 * px; g.beginPath();
          if (L.style === 'dash') { g.setLineDash([4 * px, 4 * px]); g.moveTo(L.x0, L.y0); g.lineTo(ex, ey); }
          else if (L.style === 'arc') { const mx = (L.x0 + ex) / 2, my = Math.min(L.y0, ey) - Math.hypot(ex - L.x0, ey - L.y0) * 0.45; g.moveTo(L.x0, L.y0); g.quadraticCurveTo(mx, my, ex, ey); }
          else if (L.style === 'zig') { const mx = (L.x0 + ex) / 2 + (ey - L.y0) * 0.25, my = (L.y0 + ey) / 2 - (ex - L.x0) * 0.25; g.moveTo(L.x0, L.y0); g.lineTo(mx, my); g.lineTo(ex, ey); }
          else if (L.style === 'ray') { const a = Math.atan2(m.y - L.y0, m.x - L.x0); g.moveTo(m.x, m.y); g.lineTo(m.x + Math.cos(a) * m.r * 4 * k, m.y + Math.sin(a) * m.r * 4 * k); }
          else { g.moveTo(L.x0, L.y0); g.lineTo(ex, ey); }
          g.stroke(); g.setLineDash([]);
        }
        if (m.close && k >= 1) {
          g.beginPath(); m.close.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath();
          g.fillStyle = rgba(m.col, 0.07); g.fill(); g.strokeStyle = rgba(m.ink, 0.35); g.lineWidth = 0.8 * px; g.stroke();
        }
        const R = m.r * (0.6 + 0.4 * k);
        g.globalAlpha = k;
        g.fillStyle = rgba(m.col, 0.1 * m.haloA); g.beginPath(); g.arc(m.x, m.y, R * m.halo, 0, TAU); g.fill();
        g.fillStyle = rgba(m.col, 0.8); g.beginPath(); g.arc(m.x, m.y, R, 0, TAU); g.fill();
        g.fillStyle = rgba(m.core, 0.85); g.beginPath(); g.arc(m.x + R * 0.25, m.y - R * 0.2, R * 0.38, 0, TAU); g.fill();
        g.strokeStyle = rgba(m.ink, 0.7); g.lineWidth = px; g.beginPath(); g.arc(m.x, m.y, R, 0, TAU); g.stroke();
        if (m.ring2) { g.lineWidth = 0.7 * px; g.beginPath(); g.arc(m.x, m.y, R * 1.3, 0, TAU); g.stroke(); }
      } else if (m.kind === 'cut') {
        const copies = [[0, 0]].concat(m.copies || []);
        copies.forEach((c, ci) => {
          g.save(); g.translate(m.x + c[0], m.y + c[1]); g.rotate(m.rot + m.spin * (1 - k));
          const sc = m.r * (0.7 + 0.3 * k); g.scale(sc, sc);
          g.fillStyle = rgba(m.col, k * [0.95, 0.55, 0.3][ci]); g.beginPath();
          m.pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fill();
          g.restore();
        });
      } else if (m.kind === 'ghost') {
        g.translate(m.x, m.y); g.rotate(m.rot); g.fillStyle = rgba(m.col, m.a * k);
        g.beginPath(); g.ellipse(0, 0, Math.max(0.5, m.rx), Math.max(0.5, m.ry), 0, 0, TAU); g.fill();
      }
      g.restore();
    }

    /* ---------- Calder's mobile (live) ---------- */
    mobN(P) { return 4 + Math.round(P.bellChance * 4); }
    stepMobile(vdt, P) {
      const mob = this.mob, n = this.mobN(P), zeta = 0.12 + (1 - P.bellDecay) * 1.6, kSp = 9;
      const sub = 3, h = vdt / sub;
      for (let s = 0; s < sub; s++) for (let j = 0; j < n - 1; j++) {
        mob.om[j] += (-kSp * mob.th[j] - zeta * mob.om[j]) * h;
        mob.th[j] = clamp(mob.th[j] + mob.om[j] * h, -1.1, 1.1);
      }
      for (let j = 0; j < 8; j++) mob.flash[j] *= Math.exp(-vdt * 2.5);
      mob.phi += vdt * (0.12 + this.lv[3] * 0.5);
    }
    drawMobile(g, P) {
      const { w: W, s } = this, mob = this.mob, n = this.mobN(P), px = this.px, ink = this.ink();
      const ratio = D.FM_RATIOS[P.bellRatio] || 2, leaf = Math.abs(ratio - Math.round(ratio)) > 0.01;
      const hang = (Math.round(P.bellHeight) - 3) / 4;
      let x = W * (this.w > this.h ? 0.8 : 0.7), y = 0, ny = s * (0.05 + hang * 0.09);
      g.lineCap = 'round';
      const wire = (x0, y0, x1, y1) => { g.strokeStyle = rgba(ink, 0.7); g.lineWidth = 0.8 * px; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
      wire(x, y, x, ny); y = ny;
      mob.pos = [];
      const disc = (j, dx, dy) => {
        const t = j / Math.max(1, n - 1), r = s * (0.034 - 0.02 * t);
        const colored = hash(j + 0.5) < 0.2 + P.bellIndex * 0.8;
        const col = colored ? [RED, BLUE, YELLOW][j % 3] : ink;
        const turn = Math.cos(mob.phi * 1.3 + j * 1.7), fx = Math.sign(turn || 1) * Math.max(0.15, Math.abs(turn));
        const rx = r * (leaf ? 1.4 : 1) * Math.abs(fx), ry = r * (leaf ? 0.72 : 1), rot = leaf ? 0.5 + j * 0.9 + mob.th[Math.min(j, n - 2)] * 0.5 : 0;
        const cy = dy + s * 0.02 + ry;
        wire(dx, dy, dx, cy - ry);
        g.save(); g.translate(dx, cy); g.rotate(rot);
        if (mob.flash[j] > 0.02) { g.fillStyle = rgba(col, mob.flash[j] * 0.22); g.beginPath(); g.ellipse(0, 0, rx * 1.6 + 2, ry * 1.6 + 2, 0, 0, TAU); g.fill(); }
        g.fillStyle = rgba(col, 0.94); g.beginPath(); g.ellipse(0, 0, Math.max(0.6, rx), ry, 0, 0, TAU); g.fill();
        g.restore();
        mob.pos[j] = { x: dx, y: cy, rx: Math.max(0.6, rx), ry, rot, col };
      };
      for (let j = 0; j < n - 1; j++) {
        const sign = j % 2 ? -1 : 1;
        const la = s * (0.06 + P.bellSpread * 0.11) * Math.pow(0.84, j), rb = la * 0.8;
        const c = Math.cos(mob.phi + j * 0.9), fc = Math.sign(c || 1) * Math.max(0.25, Math.abs(c)) * sign;
        const th = mob.th[j] + 0.06 * sign;
        const dx = Math.cos(th) * fc, dy = Math.sin(th);
        const lx = x - la * dx, ly = y - la * dy * sign, rx = x + rb * dx, ry = y + rb * dy * sign;
        g.strokeStyle = rgba(ink, 0.92); g.lineWidth = 1.5 * px; g.beginPath(); g.moveTo(lx, ly); g.lineTo(rx, ry); g.stroke();
        disc(j, lx, ly);
        const nyy = ry + s * (0.035 + hang * 0.03);
        if (j === n - 2) disc(n - 1, rx, ry);
        else { wire(rx, ry, rx, nyy); x = rx; y = nyy; }
      }
    }

    /* ---------- per frame ---------- */
    frame(dt, data) {
      const P = this.getP();
      this.resize();
      const night = document.documentElement.dataset.theme === 'night';
      if (night !== this.theme) { this.theme = night; this.night = night; this.wipe = true; this.colInit = false; }
      const db = 20 * Math.log10(data.master + 1e-7);
      const gTarget = smooth(-58, -22, db);
      this.gate += (gTarget - this.gate) * (1 - Math.exp(-dt * (gTarget > this.gate ? 26 : 3.7))); // same feel at any frame rate
      this.level = clamp((db + 40) / 40, 0, 1);
      const g = this.reduce ? this.gate * 0.35 : this.gate;
      const vdt = dt * g; // audio time: zero in silence, so everything freezes
      this.vt += vdt;
      for (let i = 0; i < 8; i++) this.lv[i] = data.levels ? data.levels[i] : 0;
      const ease = (cur, tgt, tau) => cur + (tgt - cur) * (1 - Math.exp(-vdt / tau));
      this.presence = ease(this.presence, clamp(this.level * 1.3, 0, 1), 0.6);
      this.droneEnv = ease(this.droneEnv, clamp(this.lv[0] * 1.15, 0, 1), 0.04 + P.droneSwell * 1.6);
      this.lightEnv = ease(this.lightEnv, clamp(this.level * 1.2, 0, 1), 0.5);
      this.bassHit *= Math.exp(-vdt * 6);
      this.stepFlash *= Math.exp(-vdt * 4);

      // colours follow the chord, blending more slowly when Changes is slower
      const tau = 0.3 + (P.progress || 0) * 0.35;
      const tone = (i) => this.chordPcs[i % this.chordPcs.length];
      const gr = this.ground();
      const fieldT = [0, 1].map((i) => {
        let c = this.pcColor(tone(i === 0 ? 0 : 2), P, i ? -10 : 6, i ? 38 + P.color * 40 : 0); // Rothko pairs: a lighter field over a deeper, shifted one
        c = this.night ? c.map((x) => x * (0.42 + P.droneTone * 0.6)) : mixC(c, gr, 0.5 - P.droneTone * 0.36);
        return c.map((x) => x / 255);
      });
      const albT = [0, 1, 2, 3].map((k) => this.pcColor(tone(k), P, k % 2 ? 8 : -4).map((x) => x / 255));
      const blendC = (cur, tgt) => { for (let j = 0; j < 3; j++) cur[j] = this.colInit ? ease(cur[j], tgt[j], tau) : tgt[j]; };
      fieldT.forEach((c, i) => blendC(this.fieldCol[i], c)); albT.forEach((c, i) => blendC(this.albCol[i], c));
      this.colInit = true;

      this.stepMobile(vdt, P);
      // marks: wet while landing, then stamped into the paint
      const lg = this.lg; lg.clearRect(0, 0, this.w, this.h);
      for (let i = 0; i < this.marks.length; ) {
        const m = this.marks[i]; m.age += vdt;
        if (m.age >= m.dur) { this.stamp(m); this.marks.splice(i, 1); continue; }
        this.drawMark(lg, m, smooth(0, 1, m.age / m.dur)); i++;
      }
      this.drawMobile(lg, P);
      this.drawTouch(lg, dt);
      this.render(dt, vdt, g, P);
    }

    render(dt, vdt, g, P) {
      const gl = this.gl, W = this.w, H = this.h, s = this.s;
      gl.bindVertexArray(this.vao); gl.disable(gl.BLEND);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.bindTexture(gl.TEXTURE_2D, this.liveTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.liveCv);
      const stampOn = this.dirty;
      if (stampOn) { gl.bindTexture(gl.TEXTURE_2D, this.stampTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.stampCv); }

      // paint layer
      const half = (0.6 + P.verbSize * 4.4) * 4 * 60 / Math.max(30, P.tempo); // the canvas remembers about 1–5 bars
      const keep = this.wipe ? 0 : Math.pow(0.5, vdt / half);
      this.wipe = false;
      const pp = this.pPaint, u = pp.u;
      if (g > 1e-4 || stampOn || keep === 0) { // in silence the paint is left exactly as it is
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.B.f); gl.viewport(0, 0, W, H); gl.useProgram(pp.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.A.t); gl.uniform1i(u.prev, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.stampTex); gl.uniform1i(u.stamp, 1);
      gl.uniform1f(u.keep, keep);
      gl.uniform1f(u.flow, g > 0.01 ? P.mutate * 0.00022 * g * Math.min(3, dt * 60) : 0);
      gl.uniform1f(u.tt, this.vt); gl.uniform1f(u.stampOn, stampOn ? 1 : 0); gl.uniform2f(u.res, W, H);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      [this.A, this.B] = [this.B, this.A];
      }
      if (stampOn) { this.sg.clearRect(0, 0, W, H); this.dirty = false; }

      // composite
      const c = this.pComp.u;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.useProgram(this.pComp.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.A.t); gl.uniform1i(c.paint, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.liveTex); gl.uniform1i(c.live, 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.N.t); gl.uniform1i(c.noiseT, 2);
      gl.uniform2f(c.res, W, H); gl.uniform1f(c.s, s); gl.uniform1f(c.night, this.night ? 1 : 0);
      gl.uniform1f(c.tt, this.vt); gl.uniform1f(c.seed, (this.vt * 60) % 97);
      gl.uniform3fv(c.ground, this.ground().map((x) => x / 255));

      // Rothko
      const split = H * (0.5 + P.droneBreath * 0.05 * Math.sin(this.vt * 0.9)), gap = H * 0.025;
      this.split = split;
      const t0 = H * 0.07, b1 = H * 0.93;
      gl.uniform4fv(c.fRect, [W / 2, (t0 + split - gap) / 2, W * 0.4, (split - gap - t0) / 2, W / 2, (split + gap + b1) / 2, W * 0.4, (b1 - split - gap) / 2]);
      gl.uniform3fv(c.fCol, [...this.fieldCol[0], ...this.fieldCol[1]]);
      const wave = P.droneWave || 0;
      gl.uniform1f(c.fA, clamp(this.droneEnv * 1.1, 0, 0.95));
      gl.uniform1f(c.fSoft, [0.022, 0.005, 0.035, 0.065][wave] * s);
      gl.uniform1f(c.fStreak, [1, 0.15, 0.4, 0][wave]);
      gl.uniform1f(c.fDetune, P.droneDetune);
      gl.uniform1f(c.fShimmer, P.droneShimmer * this.droneEnv);
      gl.uniform1f(c.fDrift, 0.02 + P.droneDrift * 0.3);

      // Albers
      const aN = 2 + (P.scale % 3), S = s * 0.13;
      const acx = W * 0.22, acy = H * 0.72 + P.gravity * H * 0.07 - (P.transpose || 0) * H * 0.004;
      const ar = [];
      for (let k = 0; k < 4; k++) { const hs = S * (1 - k * 0.21); ar.push(acx, acy + k * S * 0.07 * (0.3 + P.spread * 1.7), hs, hs); }
      gl.uniform4fv(c.aRect, ar); this.albersRect = ar.slice(0, 4);
      gl.uniform3fv(c.aCol, this.albCol.flat());
      gl.uniform1f(c.aA, this.presence * 0.9); gl.uniform1i(c.aN, aN);

      // Agnes Martin
      gl.uniform4f(c.gBox, W * 0.06, H * 0.06, W * 0.88, H * 0.88);
      gl.uniform1f(c.gSpace, lerp(30, 8, P.density) * (s / 800));
      gl.uniform1f(c.gA, this.night ? 0.11 : 0.15);
      gl.uniform1f(c.gWob, P.humanize * 7 * (s / 800));
      gl.uniform1f(c.gBreak, P.mutate * 0.5);
      gl.uniform1f(c.gStep, this.step % 16); gl.uniform1f(c.gFlash, this.stepFlash);
      gl.uniform1f(c.gSwing, P.swing); gl.uniform1f(c.gDouble, P.ratchet * 0.6);

      // Turrell
      const rootHue = fifths(P.root) * 30 + 200 + (P.transpose || 0) * 6;
      let lc = hsl(rootHue, 25 + P.color * 30, this.night ? 62 : 82).map((x) => x / 255);
      lc = mixC(lc, [1, 0.84, 0.62], P.verbDamp * 0.5);
      gl.uniform4f(c.lBox, W / 2, H / 2, W * (0.16 + P.verbSize * 0.24), H * (0.16 + P.verbSize * 0.24));
      gl.uniform3fv(c.lCol, lc);
      gl.uniform1f(c.lA, P.verbMix * this.lightEnv * (1 - P.duck * this.bassHit * 0.85) * 1.3);
      gl.uniform1f(c.lSoft, s * (0.03 + P.verbDamp * 0.12));

      const steps = (D.DELAY_TIMES[P.echoTime] || { steps: 3 }).steps;
      gl.uniform2f(c.eOff, steps * 0.0022, -steps * 0.0016);
      gl.uniform1f(c.eA, P.echoMix * 0.3);
      gl.uniform1f(c.expo, 0.55 + P.master * 0.6);
      gl.uniform1f(c.grain, (2 + P.tape * 10 * this.gate) / 255);
      gl.uniform1f(c.tape, P.tape);
      gl.uniform1f(c.wob, P.tape * 0.0012 * g);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.activeTexture(gl.TEXTURE0);
    }

    /* ---------- playing the painting ----------
       Tap the top half for arp notes (higher is higher), the bottom half for bass, a mobile disc to
       ring its bell, a corner for its sample slot, the squares for the next chord. Drag to play runs
       and strum the mobile; hold still to swell the drone. */
    local(e) { const r = this.cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * this.w / r.width, y: (e.clientY - r.top) * this.h / r.height }; }
    hit(x, y) {
      const { w: W, h: H, s } = this;
      for (let j = 0; j < this.mob.pos.length; j++) {
        const p = this.mob.pos[j];
        if (p && Math.hypot(x - p.x, y - p.y) < Math.max(p.rx, p.ry) * 1.3 + s * 0.022) return { zone: 'bells', j };
      }
      for (let i = 0; i < 4; i++) { const a = ANCHORS[i]; if (Math.hypot(x - a[0] * W, y - a[1] * H) < s * 0.1) return { zone: 'sample', i }; }
      const R = this.albersRect;
      if (R && Math.abs(x - R[0]) < R[2] && Math.abs(y - R[1]) < R[3]) return { zone: 'key' };
      return y < (this.split || H / 2) ? { zone: 'arp' } : { zone: 'bass' };
    }
    bandU(zone, y) {
      const H = this.h, sp = this.split || H / 2;
      return zone === 'arp' ? clamp((sp - y) / (sp - H * 0.05), 0, 1) : clamp((H * 0.96 - y) / (H * 0.96 - sp), 0, 1);
    }
    hover(e) { if (!this.w) return null; const p = this.local(e); return this.hit(p.x, p.y); }
    playAt(h, p, st) {
      const eng = this.engine, P = this.getP(), touch = { x: p.x / this.w, y: p.y / this.h };
      if (h.zone === 'arp') st.lastM = eng.touchArp(this.bandU('arp', p.y), touch.x, touch);
      else if (h.zone === 'bass') st.lastM = eng.touchBass(this.bandU('bass', p.y), touch);
      else if (h.zone === 'bells') eng.touchBell(h.j, this.mobN(P), touch);
      else if (h.zone === 'sample') eng.touchSample(h.i, touch);
      else if (h.zone === 'key') eng.touchChord();
      st.last = performance.now();
      this.rings.push({ x: p.x, y: p.y, age: 0, zone: h.zone });
      if (this.rings.length > 24) this.rings.shift();
    }
    pointer(type, e) {
      const eng = this.engine, id = e.pointerId;
      if (!this.ptrs) this.ptrs = new Map();
      if (type === 'down') {
        const p = this.local(e), h = this.hit(p.x, p.y);
        const st = { h, x0: p.x, y0: p.y, last: 0, lastM: null, moved: false, disc: h.zone === 'bells' ? h.j : -1 };
        this.ptrs.set(id, st);
        this.playAt(h, p, st);
        if (h.zone === 'arp' || h.zone === 'bass') {
          st.holdT = setTimeout(() => {
            if (st.moved || !this.ptrs.has(id)) return;
            st.swell = true; this.swellN = (this.swellN || 0) + 1; this.swellAt = { x: p.x, y: p.y, t: 0 };
            if (this.swellN === 1) eng.swell(true);
          }, 380);
        }
        return;
      }
      const st = this.ptrs.get(id);
      if (!st) return;
      if (type === 'move') {
        const p = this.local(e);
        if (Math.hypot(p.x - st.x0, p.y - st.y0) > 9 * this.px) st.moved = true;
        if (st.swell && this.swellAt) { this.swellAt.x = p.x; this.swellAt.y = p.y; } // the bloom follows; runs still play
        if (!st.moved) return;
        const h = this.hit(p.x, p.y), now = performance.now();
        if (h.zone === 'bells') { if (h.j !== st.disc) this.playAt(h, p, st); st.disc = h.j; return; } // strum
        st.disc = -1;
        if (st.h.zone === 'arp' || st.h.zone === 'bass') {
          const zone = p.y < (this.split || this.h / 2) ? 'arp' : 'bass', P = this.getP(), u = this.bandU(zone, p.y);
          const m = zone === 'arp' ? eng.snap(52 + u * 34) + 12 * (P.arpOct || 0) : eng.snap(31 + u * 20) + 12 * (P.bassOct || 0);
          if (m !== st.lastM && now - st.last > (zone === 'arp' ? 70 : 130)) this.playAt({ zone }, p, st);
        }
        return;
      }
      // up / cancel
      clearTimeout(st.holdT);
      if (st.swell) { this.swellN = Math.max(0, this.swellN - 1); if (!this.swellN) { eng.swell(false); this.swellAt = null; } }
      this.ptrs.delete(id);
    }
    drawTouch(g, dt) {
      const px = this.px, ink = this.ink(), s = this.s;
      this.rings = this.rings || [];
      for (let i = this.rings.length - 1; i >= 0; i--) {
        const r = this.rings[i]; r.age += dt / 0.45;
        if (r.age >= 1) { this.rings.splice(i, 1); continue; }
        g.strokeStyle = rgba(ink, 0.55 * (1 - r.age)); g.lineWidth = 1.2 * px;
        g.beginPath(); g.arc(r.x, r.y, s * (0.01 + r.age * 0.045), 0, TAU); g.stroke();
      }
      const sw = this.swellAt;
      if (sw) {
        sw.t = Math.min(1, sw.t + dt / 1.6);
        const R = s * (0.06 + sw.t * 0.22), col = this.fieldCol[0].map((x) => x * 255);
        const gr = g.createRadialGradient(sw.x, sw.y, 0, sw.x, sw.y, R);
        gr.addColorStop(0, rgba(col, 0.32 * sw.t)); gr.addColorStop(1, rgba(col, 0));
        g.fillStyle = gr; g.beginPath(); g.arc(sw.x, sw.y, R, 0, TAU); g.fill();
      }
    }

    clear() { this.wipe = true; this.marks = []; this.prevArp = null; this.prevBass = null; this.arpGroup = []; }
  }

  /* ---------------- the gallery: two works share one frame ---------------- */
  const WORKS = { canvas: 'The Canvas', field: 'The Field' };
  class OrreryGallery {
    constructor(canvas, engine, getP) {
      this.cv = canvas; this.engine = engine; this.getP = getP;
      this.slotCut = [1, 1, 1, 1]; this.slotGain = [1, 1, 1, 1];
      this.works = {};
      let pref = 'canvas'; try { pref = localStorage.getItem('orrery-work') || 'canvas'; } catch (e) { /* storage unavailable */ }
      this.listeners = [];
      this.set(WORKS[pref] ? pref : 'canvas', false);
    }
    make(name) {
      if (this.works[name]) return this.works[name];
      let w = null;
      if (name === 'canvas') { try { w = new OrreryCanvas(this.cv, this.engine, this.getP); } catch (e) { console.warn('Canvas work unavailable', e); } }
      else w = new window.OrreryVis(this.cv, this.engine, this.getP);
      if (w) { w.slotCut = this.slotCut; w.slotGain = this.slotGain; this.works[name] = w; }
      return w;
    }
    set(name, save = true) {
      const w = this.make(name) || this.make('field');
      this.active = w; this.workName = w.name === 'canvas' ? 'canvas' : 'field';
      if (w.clear) w.clear();
      if (w.w) { w.w = 0; } // force a fresh size check for the shared surface
      if (save) { try { localStorage.setItem('orrery-work', this.workName); } catch (e) { /* storage unavailable */ } }
      this.listeners.forEach((f) => f(this.workName));
      return this.workName;
    }
    bindPointer(onZone) {
      const cv = this.cv;
      let zone = null;
      const zoneKey = (h) => (h ? h.zone + (h.j !== undefined ? h.j : '') + (h.i !== undefined ? h.i : '') : null);
      cv.addEventListener('pointerdown', (e) => {
        if (!this.active.pointer || e.button > 0) return;
        e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (err) { /* capture unavailable */ }
        this.active.pointer('down', e);
      });
      cv.addEventListener('pointermove', (e) => {
        if (!this.active.pointer) return;
        this.active.pointer('move', e);
        if (e.buttons) return;
        const h = this.active.hover(e), k = zoneKey(h);
        cv.style.cursor = h && h.zone !== 'arp' && h.zone !== 'bass' ? 'pointer' : 'crosshair';
        if (k !== zone) { zone = k; onZone(h); }
      });
      for (const t of ['pointerup', 'pointercancel']) cv.addEventListener(t, (e) => { if (this.active.pointer) this.active.pointer('up', e); });
      cv.addEventListener('pointerleave', (e) => { if (!e.buttons && zone) { zone = null; onZone(null); } });
      cv.addEventListener('lostpointercapture', (e) => { if (this.active.pointer) this.active.pointer('up', e); });
    }
    toggle() { return this.set(this.workName === 'canvas' ? 'field' : 'canvas'); }
    get title() { return WORKS[this.workName]; }
    get otherTitle() { return WORKS[this.workName === 'canvas' ? 'field' : 'canvas']; }
    get vt() { return this.active.vt; }
    get gate() { return this.active.gate; }
    event(ev) { this.active.event(ev); }
    frame(dt, data) { this.active.frame(dt, data); }
    onChange(f) { this.listeners.push(f); }
  }

  window.OrreryCanvas = OrreryCanvas;
  window.OrreryGallery = OrreryGallery;
})();
