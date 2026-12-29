/* ORRERY — plates. Each module's XY field, drawn as a small homage to a modern master.
   st: { nx, ny, pulse, level, t, C (theme colors), chord: [pc], step, wave } — nothing moves without sound. */
(function () {
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${clamp(a, 0, 1).toFixed(3)})`; };
  const PC_COLORS = (C) => [C.blue, C.violet, C.red, C.orange, C.yellow, C.green, C.olive, C.pink];

  const ART = {
    // Agnes Martin — a quiet grid; the lean is swing, the density is tempo, the lit point is the step
    clock(g, W, H, s) {
      const { C } = s;
      g.fillStyle = C.paper2; g.fillRect(0, 0, W, H);
      const n = 4, pad = W * 0.16, sp = (W - pad * 2) / (n - 1);
      g.strokeStyle = hexA(C.ink, 0.12); g.lineWidth = 1;
      for (let i = 0; i < n; i++) { const y = pad + i * sp; g.beginPath(); g.moveTo(pad * 0.5, y); g.lineTo(W - pad * 0.5, y); g.stroke(); }
      const lean = s.ny * sp * 0.5;
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        const k = r * n + c, x = pad + c * sp, y = pad + r * sp + (c % 2 ? lean : 0);
        const lit = k === s.step;
        g.fillStyle = lit ? C.red : C.ink;
        g.beginPath(); g.arc(x, y, (lit ? 3.2 + s.pulse * 1.5 : 1.2 + s.nx * 0.9) * s.px, 0, TAU); g.fill();
      }
    },
    // Josef Albers — Homage to the Square; nested squares are the sounding chord
    harmony(g, W, H, s) {
      const { C } = s, cols = PC_COLORS(C);
      g.fillStyle = C.paper2; g.fillRect(0, 0, W, H);
      const tones = s.chord.length ? s.chord : [2, 5, 9];
      const spread = 0.06 + s.ny * 0.1, sat = 0.35 + s.nx * 0.65;
      let size = W * 0.84, x = (W - size) / 2, y = H * 0.08;
      for (let i = 0; i < Math.min(4, tones.length); i++) {
        g.fillStyle = hexA(cols[(tones[i] * 7) % cols.length], mix(0.25, 1, sat) * (i === 0 ? 0.55 : 0.9));
        g.fillRect(x, y, size, size);
        const next = size * (0.72 - spread);
        x += (size - next) / 2; y += (size - next) * 0.62; size = next;
      }
    },
    // Mark Rothko — two soft fields; Tone lights the upper one, Drift softens the edges
    drone(g, W, H, s) {
      const { C } = s;
      g.fillStyle = C.night ? '#1d1730' : '#3a2f5c'; g.fillRect(0, 0, W, H);
      const blur = (2 + s.ny * 9) * s.px, breathe = 1 + s.level * 0.25 + s.pulse * 0.1;
      g.save(); g.filter = `blur(${blur.toFixed(1)}px)`;
      g.fillStyle = hexA(C.blue, (0.45 + s.nx * 0.55) * Math.min(1, breathe)); g.fillRect(W * 0.1, H * 0.1, W * 0.8, H * 0.42);
      g.fillStyle = hexA(C.violet, 0.55 + s.level * 0.4); g.fillRect(W * 0.1, H * 0.57, W * 0.8, H * 0.33);
      g.restore();
    },
    // Kazimir Malevich — the red square; Cutoff sizes it, Reso tilts it
    bass(g, W, H, s) {
      const { C } = s;
      g.fillStyle = C.paper2; g.fillRect(0, 0, W, H);
      const sz = W * (0.32 + s.nx * 0.3) * (1 + s.pulse * 0.06);
      g.save(); g.translate(W / 2, H * 0.46); g.rotate((-4 - s.ny * 22) * Math.PI / 180);
      g.fillStyle = C.red; g.fillRect(-sz / 2, -sz / 2, sz, sz); g.restore();
      g.fillStyle = C.ink; g.fillRect(W * 0.16, H * 0.84, W * (0.18 + s.level * 0.3), H * 0.045);
    },
    // Kandinsky — point, line, plane; Chance scatters the points, Decay grows the triangle
    arp(g, W, H, s) {
      const { C } = s;
      g.fillStyle = C.paper2; g.fillRect(0, 0, W, H);
      const ts = 0.3 + s.ny * 0.45;
      g.fillStyle = C.yellow; g.beginPath();
      g.moveTo(W * 0.55, H * (0.5 - ts * 0.55)); g.lineTo(W * (0.55 + ts * 0.5), H * (0.5 + ts * 0.45)); g.lineTo(W * (0.55 - ts * 0.55), H * (0.5 + ts * 0.45)); g.closePath(); g.fill();
      g.strokeStyle = C.ink; g.lineWidth = 1.2 * s.px; g.beginPath(); g.moveTo(W * 0.08, H * 0.9); g.lineTo(W * 0.92, H * 0.42); g.stroke();
      const n = 2 + Math.round(s.nx * 7);
      for (let i = 0; i < n; i++) {
        const x = W * (0.12 + ((i * 0.37) % 0.8)), y = H * (0.12 + ((i * 0.53) % 0.34));
        g.fillStyle = i === n - 1 && s.pulse > 0.05 ? C.red : C.ink;
        g.beginPath(); g.arc(x, y, (1.4 + (i % 3) + (i === n - 1 ? s.pulse * 3 : 0)) * s.px, 0, TAU); g.fill();
      }
    },
    // Calder — a mobile; Index tilts the arms, Decay sizes the discs; it swings when bells strike
    bells(g, W, H, s) {
      const { C } = s;
      g.fillStyle = C.paper2; g.fillRect(0, 0, W, H);
      const sw = Math.sin(s.t * 2.1) * s.pulse * 0.25, tilt = (s.nx - 0.5) * 0.6 + sw;
      const disc = (0.05 + s.ny * 0.09) * W;
      g.strokeStyle = C.ink; g.lineWidth = 1.2 * s.px;
      g.beginPath(); g.moveTo(W * 0.5, 0); g.lineTo(W * 0.5, H * 0.24); g.stroke();
      const arm = (cx, cy, len, ang, d1, c1, d2, c2) => {
        const x1 = cx - Math.cos(ang) * len * 0.45, y1 = cy - Math.sin(ang) * len * 0.45, x2 = cx + Math.cos(ang) * len * 0.55, y2 = cy + Math.sin(ang) * len * 0.55;
        g.beginPath(); g.moveTo(x1, y1); g.quadraticCurveTo(cx, cy - len * 0.12, x2, y2); g.stroke();
        g.fillStyle = c1; g.beginPath(); g.arc(x1, y1 + d1, d1, 0, TAU); g.fill();
        return [x2, y2, d2, c2];
      };
      const [x2, y2] = arm(W * 0.5, H * 0.24, W * 0.7, tilt, disc, C.green, 0, 0);
      g.beginPath(); g.moveTo(x2, y2); g.lineTo(x2, y2 + H * 0.2); g.stroke();
      const [x3, y3] = arm(x2 - W * 0.05, y2 + H * 0.2, W * 0.42, -tilt * 1.4 - sw, disc * 0.8, C.red, 0, 0);
      g.fillStyle = C.yellow; g.beginPath(); g.arc(x3, y3 + disc * 1.2, disc * 1.2, 0, TAU); g.fill();
      g.fillStyle = C.ink; g.beginPath(); g.arc(W * 0.5 + Math.cos(tilt) * W * 0.3, H * 0.24 + Math.sin(tilt) * W * 0.3 + disc * 0.6, disc * 0.6, 0, TAU); g.fill();
    },
    // Matisse — paper cut-outs; Grain grows the leaf, Scatter throws fragments around it
    sampler(g, W, H, s) {
      const { C } = s;
      g.fillStyle = C.paper2; g.fillRect(0, 0, W, H);
      const sc = 0.55 + s.ny * 0.45, cx = W * 0.48, cy = H * 0.56;
      g.save(); g.translate(cx, cy); g.scale(sc * (1 + s.pulse * 0.05), sc * (1 + s.pulse * 0.05)); g.rotate(-0.25);
      g.fillStyle = C.orange; g.beginPath();
      g.moveTo(-W * 0.34, H * 0.28);
      g.bezierCurveTo(-W * 0.3, -H * 0.2, -W * 0.02, H * 0.22, W * 0.06, -H * 0.36);
      g.bezierCurveTo(W * 0.26, -H * 0.16, W * 0.36, H * 0.06, W * 0.24, H * 0.34);
      g.bezierCurveTo(W * 0.08, H * 0.22, -W * 0.08, H * 0.42, -W * 0.34, H * 0.28);
      g.fill(); g.restore();
      const n = Math.round(s.nx * 6), cols = [C.blue, C.pink, C.ink, C.green];
      for (let i = 0; i < n; i++) {
        const a = i * 2.4, r = W * (0.3 + (i % 3) * 0.05), x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * 0.8;
        g.fillStyle = cols[i % cols.length]; g.save(); g.translate(x, y); g.rotate(a);
        g.beginPath(); g.ellipse(0, 0, W * 0.05, W * 0.022, 0, 0, TAU); g.fill(); g.restore();
      }
    },
    // James Turrell — an aperture of light; Size opens it, Reverb makes it glow
    space(g, W, H, s) {
      const { C } = s;
      g.fillStyle = '#0d0c12'; g.fillRect(0, 0, W, H);
      const aw = W * (0.22 + s.nx * 0.5), ah = H * (0.3 + s.nx * 0.45), x = (W - aw) / 2, y = (H - ah) / 2;
      const glow = 0.25 + s.ny * 0.75, lit = 0.55 + s.level * 0.45;
      const gr = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W * 0.75);
      gr.addColorStop(0, hexA('#9B82F0', 0.55 * glow * lit)); gr.addColorStop(1, hexA('#9B82F0', 0));
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.fillStyle = hexA('#D9CCFF', 0.55 + 0.4 * glow * lit); g.fillRect(x, y, aw, ah);
    },
  };

  function drawPlate(id, cv, plate, st) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
    if (!W || !H) return;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const g = cv.getContext('2d');
    const [nx, ny] = plate.norm();
    const s = { ...st, nx, ny, px: dpr };
    g.clearRect(0, 0, W, H);
    (ART[id] || ART.clock)(g, W, H, s);
    // the point you hold
    const x = nx * W, y = (1 - ny) * H, active = plate.isActive();
    if (active) {
      g.strokeStyle = hexA(st.C.night ? '#ffffff' : '#141312', 0.45); g.lineWidth = 1; g.setLineDash([2 * dpr, 3 * dpr]);
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); g.setLineDash([]);
    }
    g.lineWidth = 1.5 * dpr;
    g.fillStyle = st.C.surface; g.strokeStyle = st.C.inkSolid;
    g.beginPath(); g.arc(x, y, (active ? 6 : 4.5) * dpr, 0, TAU); g.fill(); g.stroke();
  }

  window.OrreryPlates = { drawPlate };
})();
