/* ORRERY — sound editor for all 8 voices: source, ADSR, filter, effects, mix */
(function () {
  const D = window.ORRERY_DEFS;
  const { makeSlider, h, clamp } = window.OrreryControls;
  const UI = window.OrreryUI;
  const engine = UI.engine;
  const $ = (s) => document.querySelector(s);
  const root = $('#editor'), panel = root.querySelector('.ed-panel');
  const wave = $('#edWave'), resp = $('#edResp');
  const NAMES = ['Drone', 'Bass', 'Arp', 'Bells', 'A', 'B', 'C', 'D'];
  const LONG = ['Drone', 'Bass', 'Arp', 'Bells', 'Sample A', 'Sample B', 'Sample C', 'Sample D'];
  const HUE = (i) => { const t = UI.theme(); return (t.voices && t.voices[i]) || '#888888'; };
  let cur = 0, opener = null, open = false;
  const playheads = [];

  const ms = (s) => (s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(2)} s`);
  const pct = (v) => `${Math.round(v * 100)}%`;
  const db = (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`;
  const hz = (n) => { const f = 20 * Math.pow(1000, n); return f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 0 : 1)} kHz` : `${Math.round(f)} Hz`; };
  const curDur = () => (engine.smp[cur] ? engine.smp[cur].dur : 1);
  const isSample = () => engine.vp[cur].src === 'sample';

  const GROUPS = {
    gEnv: [
      { id: 'attack', label: 'Attack', def: 0.003, min: 0.001, max: 4, curve: 'exp', fmt: ms, desc: 'Fade-in time of each note. Raise it to take the click off the bells.' },
      { id: 'decay', label: 'Decay', def: 0.3, min: 0.01, max: 6, curve: 'exp', fmt: ms, desc: 'Time to fall from the peak to the sustain level.' },
      { id: 'sustain', label: 'Sustain', def: 1, min: 0, max: 1, fmt: pct, desc: 'Level held for as long as the note lasts.' },
      { id: 'release', label: 'Release', def: 0.04, min: 0.004, max: 6, curve: 'exp', fmt: ms, desc: 'Fade-out after the note ends.' },
    ],
    gFilter: [
      { id: 'cutoff', label: 'Cutoff', def: 1, min: 0, max: 1, fmt: hz, desc: 'Filter frequency.' },
      { id: 'reso', label: 'Reso', def: 0.1, min: 0, max: 1, fmt: pct, desc: 'Filter resonance. In band-pass mode it narrows the band.' },
    ],
    gFx: [
      { id: 'drive', label: 'Drive', def: 0, min: 0, max: 1, fmt: pct, desc: 'Warm saturation. Level is compensated as you push it.' },
      { id: 'crush', label: 'Crush', def: 0, min: 0, max: 1, fmt: (v) => (v < 0.005 ? 'off' : `${Math.round(16 - v * 13)} bit`), desc: 'Bitcrusher: lowers bit depth for lo-fi grit.' },
      { id: 'chorus', label: 'Chorus', def: 0, min: 0, max: 1, fmt: pct, desc: 'Two slowly wobbling delays spread left and right. Thickens and widens.' },
      { id: 'echo', label: 'Echo', def: 0, min: 0, max: 1, fmt: pct, desc: 'Send to the tempo-synced ping-pong delay (Space › Time and Echo set its character).' },
      { id: 'verb', label: 'Reverb', def: 0, min: 0, max: 1, fmt: pct, desc: 'Send to the reverb (Space › Reverb and Size set its character).' },
    ],
    gMix: [
      { id: 'gain', label: 'Gain', def: 0, min: -24, max: 12, step: 0.1, fmt: db, desc: 'Level of this voice before its fader.' },
      { id: 'pan', label: 'Pan', def: 0, min: -1, max: 1, bipolar: true, fmt: (v) => (Math.abs(v) < 0.02 ? 'C' : `${v < 0 ? 'L' : 'R'}${Math.round(Math.abs(v) * 100)}`), desc: 'Stereo position.' },
      { id: 'tune', label: 'Tune', def: 0, min: -24, max: 24, step: 1, bipolar: true, fmt: (v) => `${v > 0 ? '+' : ''}${v} st`, desc: 'Sample tuning in semitones. Samples are treated as a C4: tune them there.' },
      { id: 'fine', label: 'Fine', def: 0, min: -50, max: 50, step: 1, bipolar: true, fmt: (v) => `${v > 0 ? '+' : ''}${v} ct`, desc: 'Fine sample tuning in cents.' },
      { id: 'start', label: 'Start', def: 0, min: 0, max: 1, fmt: (v) => `${(v * curDur()).toFixed(2)} s`, desc: 'Trim start of the sample.' },
      { id: 'end', label: 'End', def: 1, min: 0, max: 1, fmt: (v) => `${(v * curDur()).toFixed(2)} s`, desc: 'Trim end of the sample.' },
    ],
  };
  const SAMPLE_ONLY = new Set(['tune', 'fine', 'start', 'end']);

  const ctl = {};
  for (const gid in GROUPS) {
    const box = $('#' + gid);
    for (const def of GROUPS[gid]) {
      const s = makeSlider(def, {
        group: 'Sound', describe: UI.describe,
        onSet: (id, v) => { engine.setVoiceParam(cur, id, v); if (id === 'cutoff' || id === 'reso') drawResp(); },
      });
      ctl[def.id] = s; box.append(s.el);
    }
  }

  // voice tabs
  const tabs = NAMES.map((n, i) => {
    const b = h('button', 'ed-tab' + (i >= 4 ? ' smp' : ''), { role: 'tab', 'aria-selected': 'false', 'aria-label': LONG[i] });
    b.style.setProperty('--hue', `var(--v${i})`); b.textContent = n;
    b.addEventListener('click', () => select(i));
    $('#edTabs').append(b); return b;
  });
  $('#edTabs').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const n = (cur + (e.key === 'ArrowRight' ? 1 : 7)) % 8; select(n); tabs[n].focus(); }
  });

  // source, filter type, play mode
  const srcBtns = [['synth', 'Synth'], ['sample', 'Sample']].map(([id, lab]) => {
    const b = h('button', '', { role: 'radio', 'aria-checked': 'false' }); b.textContent = lab;
    b.addEventListener('click', () => { engine.setVoiceParam(cur, 'src', id); sync(); });
    $('#edSrc').append(b); return b;
  });
  const FT = [['lp', 'LP', 'Low-pass'], ['bp', 'BP', 'Band-pass'], ['hp', 'HP', 'High-pass']];
  const ftBtns = FT.map(([id, lab, name]) => {
    const b = h('button', '', { role: 'radio', 'aria-checked': 'false', 'aria-label': name, title: name }); b.textContent = lab;
    b.addEventListener('click', () => { engine.setVoiceParam(cur, 'ftype', id); sync(); drawResp(); });
    $('#edFtype').append(b); return b;
  });
  const modeBtns = D.SAMPLE_MODES.map((m) => {
    const b = h('button', '', { role: 'radio', 'aria-checked': 'false' }); b.textContent = m.name;
    b.addEventListener('click', () => engine.setSlotMode(cur - 4, m.id));
    UI.describe(b, `Mode · ${m.name}`, m.desc, '#CBD5E1');
    $('#edMode').append(b); return b;
  });

  const HINTS = {
    0: 'Drone: the envelope swells in on Play and again on every chord change; Release fades it out on Stop. A sample loops over its trimmed region, pitched from C4. Drone › Tone and Drift still shape it.',
    1: 'Bass: Bass › Cutoff, Reso, Drive and Pattern still apply to a sample. The sample is pitched from C4 and shaped by this envelope.',
    2: 'Arp: Arp › Decay sets how long each note is held before Release. Samples are pitched from C4.',
    3: 'Bells: Bells › Decay sets how long each note is held. With a sample, Ratio does nothing and Index sets brightness. Slow the Attack or close the filter to soften them.',
    hit: 'Hit: each trigger plays from Start. Its length follows Sampler › Grain, then the Release tail plays.',
    chop: 'Chop: 16 slices of the trimmed region are reshuffled. Short attack and release keep slices punchy.',
    grain: 'Grain: each grain uses its own smooth window, so the envelope is bypassed. Everything else applies.',
    tone: 'Tone: plays chord notes, treating the trimmed sample as C4. Use Tune and Fine to get it there.',
  };

  $('#edAudition').addEventListener('click', () => engine.audition(cur));
  $('#edImport').addEventListener('click', () => UI.pickSample(cur));
  $('#edFactory').addEventListener('click', () => { engine.resetSample(cur); UI.toast(`${LONG[cur]}: factory sample restored`); });
  $('#edReset').addEventListener('click', () => {
    const d = engine.constructor.voiceDefaults(cur);
    for (const k in d) if (k !== 'src') engine.setVoiceParam(cur, k, d[k]);
    sync(); drawResp(); UI.toast(`${LONG[cur]}: sound settings reset`);
  });
  $('#edClose').addEventListener('click', close);
  root.addEventListener('pointerdown', (e) => { if (e.target === root) close(); });
  UI.describe($('#edAudition'), 'Audition', 'Plays one note on this voice with every setting applied. Shortcut: Enter.', '#CBD5E1');
  UI.describe($('#edReset'), 'Reset', 'Returns envelope, filter, effects and mix of this voice to defaults. The sample stays.', '#CBD5E1');
  UI.describe($('#edImport'), 'Import sample', 'Load WAV, MP3, OGG, FLAC or AIFF. On Drone, Bass, Arp and Bells the source switches to Sample automatically.', '#CBD5E1');

  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); engine.audition(cur); return; }
    if (e.key === 'Tab') {
      const f = [...panel.querySelectorAll('button:not([disabled]), [tabindex="0"]')].filter((el) => el.offsetParent !== null);
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  });

  function select(i) {
    cur = i; playheads.length = 0;
    tabs.forEach((t, k) => { t.setAttribute('aria-selected', String(k === i)); t.tabIndex = k === i ? 0 : -1; });
    panel.style.setProperty('--hue', `var(--v${i})`);
    $('#edTitle').textContent = LONG[i];
    sync(); sizeCanvases(); drawResp();
  }

  function sync() {
    const vp = engine.vp[cur], smp = engine.smp[cur], sample = vp.src === 'sample';
    for (const id in ctl) { ctl[id].setSilently(vp[id]); ctl[id].setDisabled(SAMPLE_ONLY.has(id) && !sample); }
    $('#edSrc').parentElement.classList.toggle('slot', cur >= 4);
    srcBtns.forEach((b) => b.setAttribute('aria-checked', String(b.textContent.toLowerCase() === vp.src)));
    $('#edSrc').hidden = cur >= 4;
    ftBtns.forEach((b, k) => b.setAttribute('aria-checked', String(FT[k][0] === vp.ftype)));
    $('#edModeWrap').hidden = cur < 4;
    if (cur >= 4) {
      const mode = engine.slotModes[cur - 4];
      modeBtns.forEach((b, k) => b.setAttribute('aria-checked', String(D.SAMPLE_MODES[k].id === mode)));
      $('#edHint').textContent = HINTS[mode];
    } else $('#edHint').textContent = HINTS[cur];
    panel.querySelector('.lg-trim-row').hidden = !sample;
    panel.querySelector('.lg-trim-row').lastChild.textContent = cur === 0 ? 'Drag S and E to set the loop' : 'Drag S and E to trim';
    if (smp) {
      $('#edName').textContent = sample ? smp.name : 'Built-in synth';
      $('#edDur').textContent = sample ? `${smp.dur.toFixed(2)} s · ${smp.buf.numberOfChannels === 1 ? 'mono' : 'stereo'}` : `sample ready: ${smp.name}`;
    }
  }

  function sizeCanvases() {
    const dpr = window.devicePixelRatio || 1;
    for (const c of [wave, resp]) { c.width = Math.round(c.clientWidth * dpr); c.height = Math.round(c.clientHeight * dpr); }
  }

  /* ---------- envelope + waveform ---------- */
  const PAD_T = 22, PAD_B = 22;
  function geom() {
    const dpr = window.devicePixelRatio || 1, W = wave.width, H = wave.height;
    const top = PAD_T * dpr, bot = H - PAD_B * dpr;
    const vp = engine.vp[cur], dur = curDur(), sample = isSample();
    let x0 = 0, x1 = W, Lw;
    if (sample) { x0 = vp.start * W; x1 = vp.end * W; }
    // the drone loops its region, so its envelope gets its own time axis like a synth
    const ownAxis = !sample || cur === 0;
    if (ownAxis) Lw = Math.max(1, vp.attack + vp.decay * 1.4 + 0.4 + vp.release);
    else Lw = Math.max(0.005, ((vp.end - vp.start) * dur) / Math.pow(2, (vp.tune + vp.fine / 100) / 12));
    const ex0 = ownAxis ? 0 : x0, ex1 = ownAxis ? W : x1;
    const tx = (t) => ex0 + clamp(t / Lw, 0, 1) * (ex1 - ex0);
    const A = Math.min(vp.attack, Lw), Dk = Math.min(A + vp.decay, Lw), R0 = Math.max(Dk, Lw - vp.release);
    const yOf = (lvl) => bot - lvl * (bot - top);
    const dLvl = vp.sustain + (1 - vp.sustain) * Math.exp(-3);
    return { dpr, W, H, top, bot, vp, dur, x0, x1, ex0, ex1, ownAxis, Lw, tx, sample, nodes: { a: [tx(A), yOf(1)], d: [tx(Dk), yOf(dLvl)], r: [tx(R0), yOf(dLvl)] } };
  }

  function draw(at) {
    const smp = engine.smp[cur]; if (!smp) return;
    const g = wave.getContext('2d'), G = geom(), { dpr, W, H, top, bot } = G;
    const hue = HUE(cur), T = UI.theme();
    g.clearRect(0, 0, W, H);
    g.font = `${11 * dpr}px Sans, sans-serif`; g.textBaseline = 'middle'; g.fillStyle = T.muted;
    // ruler: sample seconds, or envelope seconds for synths
    const span = G.sample ? G.dur : G.Lw;
    const steps = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 30, 60];
    const st = steps.find((s) => span / s <= 10) || 60;
    for (let t = 0; t <= span + 1e-6; t += st) {
      const x = (t / span) * W;
      g.fillRect(x, H - PAD_B * dpr, 1, 5 * dpr);
      g.textAlign = t === 0 ? 'left' : 'center';
      if (x < W - 30 * dpr) g.fillText(`${+t.toFixed(2)}s`, x + (t === 0 ? 2 * dpr : 0), H - 9 * dpr);
    }
    if (G.sample) {
      const mid = (top + bot) / 2, amp = (bot - top) / 2, p = smp.peaks, N = Math.floor(W);
      for (let x = 0; x < N; x++) {
        const k0 = Math.floor((x / N) * p.length), k1 = Math.max(k0 + 1, Math.floor(((x + 1) / N) * p.length));
        let m = 0; for (let k = k0; k < k1; k++) m = Math.max(m, p[k]);
        g.fillStyle = hue; g.globalAlpha = x >= G.x0 && x <= G.x1 ? 0.85 : 0.18;
        const a = Math.max(dpr * 0.5, m * amp); g.fillRect(x, mid - a, 1, a * 2);
      }
      g.globalAlpha = 1;
      g.fillStyle = T.night ? 'rgba(15,14,13,0.6)' : 'rgba(242,239,232,0.7)';
      g.fillRect(0, top - 4 * dpr, G.x0, bot - top + 8 * dpr); g.fillRect(G.x1, top - 4 * dpr, W - G.x1, bot - top + 8 * dpr);
    } else {
      // synth: faint grid behind the envelope
      g.strokeStyle = T.rule; g.lineWidth = 1;
      for (let k = 1; k < 4; k++) { const y = top + ((bot - top) * k) / 4; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    }
    // envelope
    const n = G.nodes;
    const envPath = () => {
      g.beginPath(); g.moveTo(G.ex0, bot); g.lineTo(n.a[0], n.a[1]);
      // decay is exponential in the engine, so draw it that way
      const S = G.vp.sustain, span = n.d[0] - n.a[0];
      for (let k = 1; k <= 24; k++) { const f = k / 24, lv = S + (1 - S) * Math.exp(-3 * f); g.lineTo(n.a[0] + span * f, bot - lv * (bot - top)); }
      g.lineTo(n.r[0], n.d[1]); g.lineTo(G.ex1, bot);
    };
    envPath(); g.closePath();
    const gr = g.createLinearGradient(0, top, 0, bot); gr.addColorStop(0, hue + (G.sample ? '22' : '40')); gr.addColorStop(1, hue + '05');
    g.fillStyle = gr; g.fill();
    envPath(); g.strokeStyle = G.sample ? T.ink : hue; g.lineWidth = 1.8 * dpr; g.stroke();
    if (G.ownAxis) { // stage labels
      g.fillStyle = T.muted; g.font = `500 ${10.5 * dpr}px Sans, sans-serif`; g.textAlign = 'center';
      const lab = (x0, x1, s) => { if (x1 - x0 > 26 * dpr) g.fillText(s, (x0 + x1) / 2, bot - 10 * dpr); };
      lab(G.ex0, n.a[0], 'A'); lab(n.a[0], n.d[0], 'D'); lab(n.d[0], n.r[0], 'S'); lab(n.r[0], G.ex1, 'R');
    }
    if (G.sample) for (const [x, lab] of [[G.x0, 'S'], [G.x1, 'E']]) {
      const tx = clamp(x, 8 * dpr, W - 8 * dpr);
      g.fillStyle = hue; g.fillRect(clamp(x - dpr, 0, W - 2 * dpr), top - 6 * dpr, 2 * dpr, bot - top + 12 * dpr);
      g.beginPath(); g.roundRect(tx - 8 * dpr, top - 20 * dpr, 16 * dpr, 14 * dpr, 4 * dpr); g.fill();
      g.fillStyle = T.paper; g.font = `600 ${10 * dpr}px Sans, sans-serif`; g.textAlign = 'center'; g.fillText(lab, tx, top - 13 * dpr);
    }
    for (const k of ['a', 'd', 'r']) {
      const [x, y] = n[k], hot = drag && drag.k === k;
      g.beginPath(); g.arc(x, y, (hot ? 7 : 5.5) * dpr, 0, Math.PI * 2);
      g.fillStyle = T.surface; g.fill(); g.lineWidth = 1.6 * dpr; g.strokeStyle = T.ink; g.stroke();
    }
    // live playheads
    for (let i = playheads.length - 1; i >= 0; i--) {
      const ph = playheads[i], pr = (at - ph.t) / ph.wall;
      if (pr > 1) { playheads.splice(i, 1); continue; }
      if (pr < 0) continue;
      let x;
      if (G.sample && ph.a !== undefined) { const f = ph.rev ? ph.b - (ph.b - ph.a) * pr : ph.a + (ph.b - ph.a) * pr; x = f * W; }
      else x = G.tx(at - ph.t);
      g.globalAlpha = 0.25 + 0.6 * (1 - pr); g.fillStyle = T.ink;
      g.fillRect(x - dpr * 0.5, top, dpr * (ph.grain ? 1 : 1.5), bot - top); g.globalAlpha = 1;
    }
  }

  let drag = null;
  function hit(x, y) {
    const G = geom(), r = 11 * G.dpr;
    for (const k of ['a', 'd', 'r']) { const [nx, ny] = G.nodes[k]; if (Math.hypot(x - nx, y - ny) < r) return { k }; }
    if (G.sample && Math.abs(x - G.x0) < 9 * G.dpr) return { k: 'start' };
    if (G.sample && Math.abs(x - G.x1) < 9 * G.dpr) return { k: 'end' };
    return null;
  }
  const local = (e) => { const r = wave.getBoundingClientRect(), dpr = window.devicePixelRatio || 1; return [(e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr]; };
  wave.addEventListener('pointerdown', (e) => {
    const [x, y] = local(e); const hh = hit(x, y); if (!hh) return;
    drag = { ...hh, G: geom() }; wave.setPointerCapture(e.pointerId); e.preventDefault();
  });
  wave.addEventListener('pointermove', (e) => {
    const [x, y] = local(e);
    if (!drag) { const hh = hit(x, y); wave.style.cursor = hh ? (hh.k === 'start' || hh.k === 'end' ? 'ew-resize' : 'grab') : 'default'; return; }
    // synths keep the time axis frozen while dragging so the dot follows the pointer
    const G = drag.G.ownAxis ? drag.G : geom(), vp = engine.vp[cur];
    const tAt = (px) => ((clamp(px, G.ex0, G.ex1) - G.ex0) / Math.max(1, G.ex1 - G.ex0)) * G.Lw;
    const lvl = clamp((G.bot - y) / (G.bot - G.top), 0, 1);
    const set = (k, v) => { engine.setVoiceParam(cur, k, v); ctl[k].setSilently(engine.vp[cur][k]); };
    if (drag.k === 'start') set('start', clamp(x / G.W, 0, vp.end - 0.002));
    else if (drag.k === 'end') set('end', clamp(x / G.W, vp.start + 0.002, 1));
    else if (drag.k === 'a') set('attack', clamp(tAt(x), 0.001, 4));
    else if (drag.k === 'd') { set('decay', clamp(tAt(x) - vp.attack, 0.01, 6)); set('sustain', lvl); }
    else if (drag.k === 'r') set('release', clamp(G.Lw - tAt(x), 0.004, 6));
    wave.style.cursor = drag.k === 'start' || drag.k === 'end' ? 'ew-resize' : 'grabbing';
  });
  const endDrag = () => { drag = null; };
  wave.addEventListener('pointerup', endDrag); wave.addEventListener('pointercancel', endDrag);

  /* ---------- filter response ---------- */
  const NF = 160, freqs = new Float32Array(NF);
  for (let i = 0; i < NF; i++) freqs[i] = 20 * Math.pow(1000, i / (NF - 1));
  function drawResp() {
    if (!open) return;
    const g = resp.getContext('2d'), W = resp.width, H = resp.height, dpr = window.devicePixelRatio || 1, hue = HUE(cur), T = UI.theme();
    g.clearRect(0, 0, W, H);
    g.strokeStyle = T.rule; g.lineWidth = 1;
    for (const f of [100, 1000, 10000]) { const x = (Math.log(f / 20) / Math.log(1000)) * W; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    const y0 = H * 0.4; g.beginPath(); g.moveTo(0, y0); g.lineTo(W, y0); g.stroke();
    const mag = engine.voiceResponse(cur, freqs);
    const yOf = (m) => clamp(y0 - ((20 * Math.log10(Math.max(1e-5, m))) / 24) * (H * 0.4), 2 * dpr, H);
    const path = () => { g.beginPath(); for (let i = 0; i < NF; i++) { const x = (i / (NF - 1)) * W, y = yOf(mag[i]); i ? g.lineTo(x, y) : g.moveTo(x, y); } };
    path(); g.lineTo(W, H); g.lineTo(0, H); g.closePath();
    const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, hue + '55'); gr.addColorStop(1, hue + '05');
    g.fillStyle = gr; g.fill();
    path(); g.strokeStyle = hue; g.lineWidth = 1.6 * dpr; g.stroke();
    g.fillStyle = T.muted; g.font = `${10 * dpr}px Sans, sans-serif`; g.textBaseline = 'bottom'; g.textAlign = 'left';
    for (const [f, l] of [[100, '100'], [1000, '1k'], [10000, '10k']]) g.fillText(l, (Math.log(f / 20) / Math.log(1000)) * W + 3 * dpr, H - 3 * dpr);
  }

  /* ---------- open / close ---------- */
  function openEditor(v, from) {
    opener = from || document.activeElement;
    root.hidden = false; open = true;
    document.body.classList.add('modal-open');
    requestAnimationFrame(() => root.classList.add('show'));
    select(v);
    tabs[v].focus();
  }
  function close() {
    if (!open) return;
    open = false; root.classList.remove('show');
    document.body.classList.remove('modal-open');
    setTimeout(() => { if (!open) root.hidden = true; }, 160);
    if (opener && opener.focus) opener.focus();
  }

  engine.on((ev) => {
    if (!open) return;
    if ((ev.type === 'sample' || ev.type === 'mode') && (ev.voice === cur || ev.slot === cur - 4)) sync();
    if (ev.type === 'voiceparam' && ev.voice === cur && !drag) {
      const k = ev.key; if (ctl[k]) ctl[k].setSilently(engine.vp[cur][k]);
      if (k === 'src' || k === 'ftype') sync();
      if (k === 'ftype' || k === 'cutoff' || k === 'reso') drawResp();
    }
  });
  window.addEventListener('resize', () => { if (open) { sizeCanvases(); drawResp(); } });

  window.OrreryEditor = {
    open: openEditor,
    isOpen: () => open,
    event(ev) {
      if (!open || ev.voice !== cur) return;
      if ((ev.type === 'note' && ev.a !== undefined) || ev.type === 'play') {
        playheads.push({ t: ev.time, wall: ev.wall, a: ev.a, b: ev.b, rev: ev.rev, grain: ev.grain });
        if (playheads.length > 40) playheads.shift();
      } else if (ev.type === 'note' && !isSample()) {
        const vp = engine.vp[cur], P = engine.P;
        const gate = cur === 2 ? 0.06 + Math.pow(P.arpDecay, 2) * 1.6 : cur === 3 ? 0.05 + Math.pow(P.bellDecay, 1.5) * 2.5 : 0.25;
        playheads.push({ t: ev.time, wall: Math.max(0.05, Math.min(geom().Lw, gate + vp.release)) });
        if (playheads.length > 40) playheads.shift();
      }
    },
    frame(at) { if (open) draw(at); },
  };
})();
