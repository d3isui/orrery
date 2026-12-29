/* ORRERY — "The Score" interface */
(function () {
  const D = window.ORRERY_DEFS;
  const { makeCell, makePlate, makeLine, h, clamp } = window.OrreryControls;
  const { drawPlate } = window.OrreryPlates;
  const engine = new window.OrreryEngine();
  window.orrery = engine;
  const $ = (s, el = document) => el.querySelector(s);
  const P = engine.P;
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
  const MOD = Object.fromEntries(D.MODULES.map((m) => [m.id, m]));
  const PARAM_MOD = {}; for (const m of D.MODULES) for (const k of m.knobs) PARAM_MOD[k.id] = m;
  const VOICE_HUE = (v) => `var(--v${v})`;
  const MOD_HUE = { clock: 'var(--ink)', harmony: 'var(--violet)', drone: VOICE_HUE(0), bass: VOICE_HUE(1), arp: VOICE_HUE(2), bells: VOICE_HUE(3), sampler: VOICE_HUE(4), space: 'var(--violet)' };

  /* ---------- theme ---------- */
  const root = document.documentElement;
  let C = {};
  function readTheme() {
    const cs = getComputedStyle(root), v = (n) => cs.getPropertyValue(n).trim();
    C = { paper: v('--paper'), paper2: v('--paper-2'), surface: v('--surface'), ink: v('--ink'), inkSolid: v('--ink'), muted: v('--muted'), rule: v('--rule'),
      red: v('--red'), blue: v('--blue'), yellow: v('--yellow-hi'), green: v('--green'), violet: v('--violet'), orange: v('--orange'), pink: v('--pink'), olive: v('--olive'),
      night: root.dataset.theme === 'night', voices: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => v(`--v${i}`)) };
    Object.values(plates).forEach((p) => p.touch());
    for (let i = 0; i < 4; i++) drawWave(i);
  }
  function setTheme(t, save) {
    root.dataset.theme = t;
    $('#theme').textContent = t === 'day' ? 'Night' : 'Day';
    $('#theme').setAttribute('aria-label', `Switch to ${t === 'day' ? 'Night' : 'Day'}`);
    if (save) { try { localStorage.setItem('orrery-theme', t); } catch (e) { /* storage unavailable */ } }
    requestAnimationFrame(readTheme);
  }

  /* ---------- the museum label ---------- */
  const label = $('#info');
  let labelT;
  function renderLabel({ title, meta, desc, hint, hue }) {
    label.innerHTML = '';
    const t = h('div', 'lb-title');
    if (hue) { const sw = h('span', 'sw'); sw.style.setProperty('--hue', hue); t.append(sw); }
    t.insertAdjacentHTML('beforeend', title);
    label.append(t);
    if (meta) { const m = h('div', 'lb-meta'); m.textContent = meta; label.append(m); }
    if (desc) { const d = h('div', 'lb-desc'); d.textContent = desc; label.append(d); }
    if (hint) { const x = h('div', 'lb-hint'); x.textContent = hint; label.append(x); }
  }
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function defaultLabel() {
    renderLabel({
      title: 'Orrery, <em>No. 1</em>',
      meta: `in ${$('#key').textContent} · ${window.orreryVis && window.orreryVis.workName === 'field' ? 'light and sound' : 'pigment, graphite and light on canvas'}, 2026`,
      desc: window.orreryVis && window.orreryVis.workName === 'field' ? 'Moves only while sound plays. Hover or focus anything to read its label here.' : 'Moves only while sound plays, and plays when you touch it. Hover or focus anything to read its label here.',
      hint: 'Space plays · R chance · H still · V stage · W work',
    });
  }
  function show(payload) { clearTimeout(labelT); renderLabel(payload); }
  function unshow() { clearTimeout(labelT); labelT = setTimeout(defaultLabel, 1400); }
  function bind(el, payloadFn) {
    el.addEventListener('pointerenter', () => show(payloadFn()));
    el.addEventListener('focus', () => show(payloadFn()));
    el.addEventListener('pointerleave', unshow);
    el.addEventListener('blur', unshow);
  }
  const HINT_CELL = 'Drag ⟷ · double-click to type · Alt-click resets';
  function paramPayload(def, group, hue) {
    const vis = ((window.orreryVis && window.orreryVis.workName === 'field') ? D.VIS_FIELD : D.VIS)[def.id];
    return { title: `${esc(group)} — <em>${esc(def.label)}</em>`, meta: vis ? `In the painting: ${vis.charAt(0).toLowerCase()}${vis.slice(1)}` : '', desc: def.desc, hint: HINT_CELL, hue };
  }
  // public describe: (el, title, desc[, hue]) or (el, def) for a sound-editor parameter
  function describe(el, a, b, c) {
    if (typeof a === 'object') bind(el, () => paramPayload(a, 'Sound', 'var(--hue)'));
    else bind(el, () => ({ title: esc(a), desc: b, hue: c }));
  }

  const toastEl = $('#toast');
  let toastT;
  function toast(msg) { toastEl.textContent = msg; toastEl.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('show'), 2400); }

  const hudParam = $('#hudParam');
  let hudT;
  function flashParam(txt) { hudParam.textContent = txt; hudParam.classList.add('show'); clearTimeout(hudT); hudT = setTimeout(() => hudParam.classList.remove('show'), 1100); }

  /* ---------- controls registry ---------- */
  const ctrls = {}; // param id -> { get, set, setSilently, def }
  const plates = {}; // module id -> plate
  const xyText = {}; // module id -> element showing plate values
  function onSet(id, v) {
    engine.set(id, v);
    onParam(id);
    const m = PARAM_MOD[id], def = m.knobs.find((k) => k.id === id);
    if (plates[m.id] && (m.plate[0] === id || m.plate[1] === id)) updateXY(m.id);
    flashParam(`${m.name} · ${def.label}   ${window.OrreryControls.scale(def).fmt(v)}`);
  }
  function updateXY(mid) {
    const p = plates[mid], el = xyText[mid]; if (!p || !el) return;
    const [fx, fy] = p.fmt();
    el.innerHTML = mid === 'clock' || mid === 'harmony' ? `${esc(p.defX.label)} <b>${esc(fx)}</b><br>${esc(p.defY.label)} <b>${esc(fy)}</b>` : `${esc(p.defX.label)} <b>${esc(fx)}</b> · ${esc(p.defY.label)} <b>${esc(fy)}</b>`;
  }

  function buildPlate(m) {
    const defX = m.knobs.find((k) => k.id === m.plate[0]), defY = m.knobs.find((k) => k.id === m.plate[1]);
    const p = makePlate(defX, defY, {
      group: m.name, hue: MOD_HUE[m.id], onSet,
      describe: (el) => bind(el, () => ({
        title: `${esc(m.name)} — <em>plate</em>`, meta: m.art,
        desc: `Across: ${defX.label}. ${defX.desc} Up: ${defY.label}. ${defY.desc}`,
        hint: 'Drag the point · arrow keys move it · Alt-click resets', hue: MOD_HUE[m.id],
      })),
    });
    plates[m.id] = p;
    ctrls[defX.id] = p.x; ctrls[defY.id] = p.y;
    return p.el;
  }
  function buildCells(m) {
    const box = h('div', 'cells');
    for (const k of m.knobs) {
      if (m.plate.includes(k.id)) continue;
      const c = makeCell(k, { group: m.name, hue: MOD_HUE[m.id], onSet, describe: (el, def) => bind(el, () => paramPayload(def, m.name, MOD_HUE[m.id])) });
      ctrls[k.id] = c; box.append(c.el);
    }
    return box;
  }
  function buildHead(m, num, opts = {}) {
    const head = h('div', 'st-head');
    const top = h('div', 'st-top');
    const n = h('span', 'st-num'); n.textContent = num;
    const nm = h('h3', 'st-name'); nm.textContent = m.name;
    top.append(n, nm); head.append(top);
    const xy = h('div', 'st-xy'); xyText[m.id] = xy; head.append(xy);
    if (opts.sound !== undefined) {
      const links = h('div', 'st-links');
      const b = h('button', 'lk', { 'aria-label': `${m.name} sound: sample, envelope, filter, effects` }); b.innerHTML = 'Sound <span class="ar" aria-hidden="true">→</span>';
      b.addEventListener('click', (e) => window.OrreryEditor.open(opts.sound, e.currentTarget));
      bind(b, () => ({ title: `${esc(m.name)} — <em>sound</em>`, meta: 'The atelier', desc: 'Swap the synth for a sample, and shape the ADSR envelope, filter, drive, bitcrush, chorus, echo, reverb and pan.', hint: 'Enter auditions · Esc closes', hue: MOD_HUE[m.id] }));
      const tag = h('span', 'src-tag'); tag.textContent = 'Sample'; tag.hidden = true; srcTags[opts.sound] = tag;
      links.append(b, tag); head.append(links);
    }
    return head;
  }

  /* ---------- mixer lines ---------- */
  const strips = [];
  function buildLine(v) {
    const c = D.CHANNELS[v];
    const ln = makeLine({
      name: c.name, hue: VOICE_HUE(v), def: D.FADER_DEFAULTS[v],
      onSet: (x) => engine.setFader(v, x), onMute: (m) => engine.setMute(v, m),
      describe: (track, mute) => {
        bind(track, () => ({ title: `${esc(c.name)} — <em>level</em>`, meta: 'In the painting: this voice glows only as loud as you let it.', desc: 'Thick ink is the level, the colored hairline under it is the live meter.', hint: 'Drag ⟷ · double-click resets · arrow keys', hue: VOICE_HUE(v) }));
        bind(mute, () => ({ title: `${esc(c.name)} — <em>mute</em>`, desc: 'Filled dot: on. Hollow dot: muted, including its reverb and echo sends.', hue: VOICE_HUE(v) }));
      },
    });
    strips[v] = ln;
    return ln.el;
  }

  /* ---------- build the score ---------- */
  const score = $('#score');
  const srcTags = {};
  const marks = {}; // voice -> { cv, list }

  // Time + Key
  const duo = h('section', 'duo', { 'aria-label': 'Time and key' });
  for (const [mid, num, name] of [['clock', '§', 'Time'], ['harmony', '§', 'Key']]) {
    const m = MOD[mid], half = h('div', 'half', { 'aria-label': name });
    const head = buildHead({ ...m, name }, num);
    half.append(head, buildPlate(m), buildCells(m));
    duo.append(half);
  }
  score.append(duo);

  // voice staves
  ['drone', 'bass', 'arp', 'bells'].forEach((mid, i) => {
    const m = MOD[mid];
    const st = h('section', 'stave', { 'aria-label': m.name });
    st.style.setProperty('--hue', MOD_HUE[mid]);
    const cv = h('canvas', 'marks', { 'aria-hidden': 'true' });
    marks[i] = { cv, list: [] };
    st.append(buildHead(m, ROMAN[i], { sound: m.voice }), buildPlate(m), buildCells(m), cv, buildLine(m.voice));
    score.append(st);
  });

  // samples
  const sm = MOD.sampler;
  const smSt = h('section', 'stave samples', { 'aria-label': 'Samples' });
  smSt.style.setProperty('--hue', MOD_HUE.sampler);
  smSt.append(buildHead(sm, 'V'), buildPlate(sm), buildCells(sm), h('div'), h('div'));
  score.append(smSt);
  const slotsBox = h('div', 'slots');
  const slotUI = [];
  const fileSample = $('#fileSample');
  let pendingSlot = 0;
  for (let i = 0; i < 4; i++) {
    const v = 4 + i, letter = 'ABCD'[i];
    const row = h('div', 'slot', { 'aria-label': `Sample ${letter}` }); row.style.setProperty('--hue', VOICE_HUE(v));
    const id = h('div', 'slot-id'); const b = h('span', 'badge', { 'aria-hidden': 'true' }); b.textContent = letter;
    const nm = h('button', 'slot-name factory', { title: 'Open this sample in the sound editor' }); nm.textContent = '—';
    id.append(b);
    const wave = h('canvas', 'wave', { 'aria-hidden': 'true' });
    const seg = h('div', 'seg', { role: 'radiogroup', 'aria-label': `Slot ${letter} play mode` });
    const segBtns = D.SAMPLE_MODES.map((md) => {
      const bt = h('button', '', { role: 'radio', 'aria-checked': 'false' }); bt.textContent = md.name;
      bt.addEventListener('click', () => engine.setSlotMode(i, md.id));
      bind(bt, () => ({ title: `Slot ${letter} — <em>${esc(md.name)}</em>`, desc: md.desc, hue: VOICE_HUE(v) }));
      seg.append(bt); return bt;
    });
    seg.addEventListener('keydown', (e) => {
      const idx = D.SAMPLE_MODES.findIndex((md) => md.id === engine.slotModes[i]); let n = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (idx + 1) % 4;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (idx + 3) % 4;
      if (n !== null) { e.preventDefault(); engine.setSlotMode(i, D.SAMPLE_MODES[n].id); segBtns[n].focus(); }
    });
    const acts = h('div', 'slot-acts');
    const snd = h('button', 'lk', { 'aria-label': `Sample ${letter} sound` }); snd.innerHTML = 'Sound <span class="ar" aria-hidden="true">→</span>';
    const imp = h('button', 'lk', { 'aria-label': `Import a sample into slot ${letter}` }); imp.textContent = 'Import';
    acts.append(snd, imp);
    id.append(nm);
    row.append(id, wave, seg, acts, buildLine(v));
    slotsBox.append(row);
    const openEd = (e) => window.OrreryEditor.open(v, e.currentTarget);
    nm.addEventListener('click', openEd); snd.addEventListener('click', openEd); wave.addEventListener('click', openEd);
    imp.addEventListener('click', () => pickSample(v));
    bind(snd, () => ({ title: `Sample ${letter} — <em>sound</em>`, desc: 'Trim, envelope, filter, drive, bitcrush, chorus, echo, reverb, pan and tuning.', hue: VOICE_HUE(v) }));
    bind(imp, () => ({ title: `Sample ${letter} — <em>import</em>`, desc: 'Load a WAV, MP3, OGG, FLAC or AIFF. You can also drop a file anywhere on this row.', hue: VOICE_HUE(v) }));
    row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('drag'); });
    row.addEventListener('dragleave', () => row.classList.remove('drag'));
    row.addEventListener('drop', (e) => { e.preventDefault(); row.classList.remove('drag'); const f = e.dataTransfer.files[0]; if (f) importSample(v, f); });
    slotUI.push({ nm, wave, segBtns });
  }
  score.append(slotsBox);

  // space
  const sp = MOD.space;
  const spSt = h('section', 'stave space', { 'aria-label': 'Space' });
  spSt.style.setProperty('--hue', MOD_HUE.space);
  const mm = h('div', 'master-meter', { 'aria-hidden': 'true' }); mm.innerHTML = '<div id="mmL"></div><div id="mmR"></div><span>Output</span>';
  spSt.append(buildHead(sp, 'VI'), buildPlate(sp), buildCells(sp), mm);
  score.append(spSt);
  for (const mid in plates) updateXY(mid);

  /* ---------- samples ---------- */
  function pickSample(v) { pendingSlot = v; fileSample.value = ''; fileSample.click(); }
  fileSample.addEventListener('change', () => { const f = fileSample.files[0]; if (f) importSample(pendingSlot, f); });
  const VNAME = ['the drone', 'the bass', 'the arp', 'the bells', 'slot A', 'slot B', 'slot C', 'slot D'];
  async function importSample(v, file) {
    try { await engine.loadSample(v, await file.arrayBuffer(), file.name.replace(/\.[^.]+$/, '')); toast(`“${file.name}” now plays ${VNAME[v]}`); }
    catch (err) { toast(`Couldn’t decode ${file.name}. Try WAV, MP3, OGG or FLAC.`); }
  }
  function drawWave(i) {
    const slot = engine.smp[4 + i]; if (!slot || !slotUI[i]) return;
    const c = slotUI[i].wave, dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth || 120, hh = c.clientHeight || 20;
    c.width = w * dpr; c.height = hh * dpr;
    const g = c.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, w, hh);
    const vp = engine.vp[4 + i], p = slot.peaks, N = Math.floor(w);
    for (let x = 0; x < N; x += 2) {
      const k0 = Math.floor((x / N) * p.length), k1 = Math.max(k0 + 1, Math.floor(((x + 2) / N) * p.length));
      let m = 0; for (let k = k0; k < k1; k++) m = Math.max(m, p[k]);
      const f = x / N, inside = f >= vp.start && f <= vp.end;
      g.fillStyle = inside ? (C.voices ? C.voices[4 + i] : '#888') : (C.rule || '#ccc');
      const a = Math.max(1, m * (hh - 2)); g.fillRect(x, (hh - a) / 2, 1.2, a);
    }
  }
  function renderSlotMode(i, mode) { slotUI[i].segBtns.forEach((b, k) => b.setAttribute('aria-checked', String(D.SAMPLE_MODES[k].id === mode))); }

  /* ---------- masthead ---------- */
  const playBtn = $('#play'), holdBtn = $('#hold'), recBtn = $('#rec');
  const bpmEl = $('#bpm'), posEl = $('#pos'), keyEl = $('#key'), chordEl = $('#chordRO');
  function togglePlay() { engine.playing ? engine.stop() : engine.play(); }
  playBtn.addEventListener('click', togglePlay);
  holdBtn.addEventListener('click', () => { engine.hold = !engine.hold; holdBtn.setAttribute('aria-pressed', String(engine.hold)); toast(engine.hold ? 'Still: patterns and harmony frozen' : 'Moving again'); });
  recBtn.addEventListener('click', async () => {
    if (!engine.recording) {
      await engine.startRecording();
      recBtn.setAttribute('aria-pressed', 'true'); $('#recLabel').textContent = '0:00';
      const t0 = performance.now();
      recBtn._t = setInterval(() => { const s = Math.floor((performance.now() - t0) / 1000); $('#recLabel').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }, 250);
      if (!engine.playing) engine.play();
    } else {
      clearInterval(recBtn._t);
      const blob = await engine.stopRecording();
      recBtn.setAttribute('aria-pressed', 'false'); $('#recLabel').textContent = 'Record';
      download(blob, `orrery-${stamp()}.wav`); toast('Recording saved as WAV');
    }
  });
  const btnLabel = (el, title, desc) => bind(el, () => ({ title, desc }));
  btnLabel(playBtn, 'Play — <em>Space</em>', 'Start or stop the patch. Stopping freezes the painting where it is.');
  btnLabel($('#rand'), 'Chance — <em>R</em>', 'Rolls the parameters to new positions. How far it may go is set by Temp beside it: 1 gentle nudges, 10 anything goes. Levels and samples stay.');
  btnLabel(holdBtn, 'Still — <em>H</em>', 'Freezes the patterns and the chord, so you can sit inside a moment.');
  btnLabel(recBtn, 'Record', 'Captures the master output. Click again to stop and save a 16-bit WAV.');
  btnLabel($('#stageBtn'), 'Stage — <em>V</em>', 'Hangs the painting full screen. Esc returns to the score.');
  btnLabel($('#save'), 'Save — <em>Ctrl S</em>', 'Saves every parameter, level, sample setting and scene to a .json patch.');
  btnLabel($('#open'), 'Open — <em>Ctrl O</em>', 'Loads a .json patch. Imported audio itself is not stored in patches.');
  btnLabel($('#theme'), 'Day / <em>Night</em>', 'Switches between the white gallery and the dark room.');
  btnLabel($('#guideBtn'), 'Guide — <em>G</em>', 'The full guide to every control and parameter, and a one-minute tour.');

  const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
  let dlCap = null;
  if (window.claude && window.claude.use) window.claude.use('downloads').then((d) => { dlCap = d; }).catch(() => {});
  async function download(blob, name) {
    if (window.claude) {
      if (!dlCap) { toast('Saving files isn’t available in this preview. Use the desktop app.'); return; }
      try { await dlCap.save({ filename: name, data: blob }); } catch (e) { toast('Save was cancelled'); }
      return;
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  // chance (randomize), shaped by Temperature 1–10
  const temp = makeCell({ id: 'temp', label: 'Temp', min: 1, max: 10, step: 1, def: 4, fmt: (v) => `${Math.round(v)}`,
    desc: 'How far Chance may go. 1 nudges everything within sweet spots and never touches tempo, key or scale. 10 lets anything land anywhere.' }, {
    group: 'Chance', onSet: (id, v) => { flashParam(`Temperature ${v} · ${D.TEMP_WORDS[v]}`); try { localStorage.setItem('orrery-temp', String(v)); } catch (e) { /* no storage */ } },
    describe: (el) => bind(el, () => ({ title: `Chance — <em>temperature ${temp.get()}</em>`, meta: D.TEMP_WORDS[temp.get()], desc: 'How far Chance may roll. 1–2 Gentle: small nudges inside the sweet spots. 3–4 Safe: roams the sweet spots; scale, then tempo, may change, the key stays. 5–6 Curious: wider ranges; key, octaves and sample pitch may move. 7–8 Bold: most of every range, transpose joins at 8. 9–10 Anything: every value is possible, harsh ones included.', hint: HINT_CELL })),
  });
  temp.el.classList.add('mini');
  $('#tempCell').append(temp.el);
  try { const t = +localStorage.getItem('orrery-temp'); if (t >= 1 && t <= 10) temp.setSilently(t); } catch (e) { /* no storage */ }

  function randomize() {
    const T = temp.get(), u = (T - 1) / 9, reach = Math.pow(Math.max(0, (u - 0.25) / 0.75), 1.3), move = 0.45 + 0.55 * u;
    const out = {};
    for (const m of D.MODULES) for (const d of m.knobs) {
      const rule = D.CHANCE[d.id] || {}, c = ctrls[d.id];
      if (T < (rule.lock || 0)) continue;
      const cur = c.get();
      let v;
      if (d.options) {
        if (Math.random() < 0.5 * (1 - u)) continue; // cool temperatures often keep the current choice
        const pool = rule.safeOpts && Math.random() > u ? rule.safeOpts : d.options.map((_, i) => i);
        v = pool[Math.floor(Math.random() * pool.length)];
      } else {
        const min = d.min ?? 0, max = d.max ?? 1, [sLo, sHi] = rule.safe || [min, max];
        const lo = sLo + (min - sLo) * reach, hi = sHi + (max - sHi) * reach;
        const target = lo + Math.random() * (hi - lo);
        v = clamp(cur + (target - cur) * move, lo, hi);
      }
      out[d.id] = v;
    }
    // taste: below the bold temperatures, keep the mix from tipping over
    if (T <= 6) {
      const g = (id) => (id in out ? out[id] : ctrls[id].get());
      const busy = g('arpChance') + g('bellChance') + g('smpChance');
      if (busy > 1.5) for (const id of ['arpChance', 'bellChance', 'smpChance']) out[id] = g(id) * (1.5 / busy);
      if (g('bassReso') * g('bassDrive') > 0.2) out.bassDrive = 0.2 / Math.max(0.05, g('bassReso'));
      const wet = g('verbMix') + g('echoMix');
      if (wet > 1) { out.verbMix = g('verbMix') / wet; out.echoMix = g('echoMix') / wet; }
      if (D.FM_RATIOS[g('bellRatio')] % 1 && g('bellIndex') > 0.4) out.bellIndex = 0.3;
    }
    for (const id in out) ctrls[id].set(out[id]);
    flashParam(`Chance · ${T} ${D.TEMP_WORDS[T]}`); toast(`Chance at temperature ${T}: ${D.TEMP_WORDS[T].toLowerCase()}`);
  }
  $('#rand').addEventListener('click', randomize);

  /* ---------- scenes ---------- */
  const scenes = [null, null, null, null];
  let currentScene = -1, storing = false, morphTween = null;
  const MORPHS = ['Cut', '1 bar', '2 bars', '4 bars', '8 bars', '16 bars'], MORPH_BARS = [0, 1, 2, 4, 8, 16];
  const morph = makeCell({ id: 'morph', label: 'Morph', options: MORPHS, def: 3, desc: 'How long the glide between scenes takes. Cut jumps instantly.' }, {
    group: 'Scenes', onSet: () => {}, describe: (el, def) => bind(el, () => ({ title: 'Scenes — <em>morph</em>', desc: def.desc, hint: HINT_CELL })),
  });
  $('#morphCell').append(morph.el);
  const scBox = $('#scenes'), scSection = $('.scenes');
  const scBtns = [0, 1, 2, 3].map((i) => {
    const b = h('button', 'scene', { 'aria-label': `Scene ${ROMAN[i]}, empty` });
    b.innerHTML = `${ROMAN[i]}<i class="sc-prog"></i>`;
    b.addEventListener('click', (e) => {
      if (storing || e.shiftKey || !scenes[i]) storeScene(i); else recallScene(i);
    });
    bind(b, () => ({ title: `Scene <em>${ROMAN[i]}</em>`, desc: scenes[i] ? 'Click to glide here. Shift-click to overwrite with the current patch.' : 'Empty. Click to store the current patch here.', hint: 'Morph sets the glide time' }));
    scBox.append(b); return b;
  });
  const scStore = $('#scStore');
  scStore.addEventListener('click', () => setStoring(!storing));
  bind(scStore, () => ({ title: 'Scenes — <em>store</em>', desc: 'Arms storing: the next scene you click is overwritten with the current patch.' }));
  function setStoring(on) { storing = on; scStore.setAttribute('aria-pressed', String(on)); scSection.classList.toggle('storing', on); }
  function snapshot() { const params = {}; for (const id in ctrls) params[id] = ctrls[id].get(); return { params, faders: strips.map((s) => s.get()) }; }
  function renderScenes() {
    scBtns.forEach((b, i) => {
      b.classList.toggle('stored', !!scenes[i]); b.classList.toggle('current', i === currentScene);
      b.setAttribute('aria-label', `Scene ${ROMAN[i]}, ${scenes[i] ? (i === currentScene ? 'current' : 'stored') : 'empty'}`);
    });
  }
  function storeScene(i) { scenes[i] = snapshot(); currentScene = i; setStoring(false); renderScenes(); toast(`Stored in scene ${ROMAN[i]}`); }
  function recallScene(i) {
    const target = scenes[i]; if (!target) return;
    if (morphTween) cancelAnimationFrame(morphTween.raf);
    const bars = MORPH_BARS[morph.get()];
    const dur = bars ? (bars * 4 * 60) / P.tempo : 0;
    const from = snapshot();
    // discrete and stepped parameters jump at the start; continuous ones glide
    const glide = [];
    for (const id in target.params) {
      const c = ctrls[id]; if (!c) continue;
      const d = c.def, to = target.params[id];
      if (!dur || d.options) c.set(to); else glide.push([c, from.params[id], to]);
    }
    const fGlide = target.faders.map((to, k) => [strips[k], from.faders[k], to]);
    currentScene = i; renderScenes();
    const bar = scBtns[i].querySelector('.sc-prog');
    if (!dur) { for (const [c, , to] of glide) c.set(to); for (const [s, , to] of fGlide) s.set(to); toast(`Scene ${ROMAN[i]}`); return; }
    const t0 = performance.now();
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / (dur * 1000)), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      for (const [c, a, b] of glide) c.set(a + (b - a) * e);
      for (const [s, a, b] of fGlide) s.set(a + (b - a) * e);
      bar.style.width = `${k * 100}%`;
      if (k < 1) morphTween.raf = requestAnimationFrame(step); else { bar.style.width = '0'; morphTween = null; }
    };
    morphTween = { raf: requestAnimationFrame(step) };
    toast(`Gliding to scene ${ROMAN[i]} over ${MORPHS[morph.get()]}`);
  }

  // patches
  function getPatch() {
    const s = snapshot();
    return { app: 'orrery', version: 4, params: s.params, faders: s.faders, mutes: engine.mutes.slice(), modes: engine.slotModes.slice(), voices: engine.vp.map((x) => ({ ...x })), scenes, morph: morph.get(), temperature: temp.get() };
  }
  function applyPatch(p) {
    if (!p || p.app !== 'orrery') throw new Error('not an orrery patch');
    for (const id in p.params) if (ctrls[id]) ctrls[id].set(p.params[id]);
    (p.faders || []).forEach((v, i) => strips[i] && strips[i].set(v));
    (p.mutes || []).forEach((m, i) => strips[i] && strips[i].setMute(!!m));
    (p.modes || []).forEach((m, i) => D.SAMPLE_MODES.some((x) => x.id === m) && engine.setSlotMode(i, m));
    (p.slots || []).forEach((sp2, i) => { if (i < 4 && sp2) for (const k in sp2) if (k in engine.vp[4 + i]) engine.setVoiceParam(4 + i, k, sp2[k]); });
    (p.voices || []).forEach((sp2, v) => { if (v < 8 && sp2) for (const k in sp2) if (k in engine.vp[v]) engine.setVoiceParam(v, k, sp2[k]); });
    if (Array.isArray(p.scenes)) { for (let i = 0; i < 4; i++) scenes[i] = p.scenes[i] || null; currentScene = -1; renderScenes(); }
    if (typeof p.morph === 'number') morph.setSilently(p.morph);
    if (typeof p.temperature === 'number') temp.setSilently(p.temperature);
  }
  function savePatch() { download(new Blob([JSON.stringify(getPatch(), null, 2)], { type: 'application/json' }), `orrery-patch-${stamp()}.json`); toast('Patch saved'); }
  $('#save').addEventListener('click', savePatch);
  const filePatch = $('#filePatch');
  $('#open').addEventListener('click', () => { filePatch.value = ''; filePatch.click(); });
  filePatch.addEventListener('change', async () => {
    const f = filePatch.files[0]; if (!f) return;
    try { applyPatch(JSON.parse(await f.text())); toast(`Opened ${f.name}`); } catch (e) { toast(`${f.name} isn’t an Orrery patch`); }
  });

  /* ---------- stage ---------- */
  const visCard = $('#visCard');
  let staged = false, idleT;
  function setStage(on) {
    if (on === staged) return;
    staged = on;
    visCard.classList.toggle('stage', on); document.body.classList.toggle('staged', on);
    if (on) { if (visCard.requestFullscreen) visCard.requestFullscreen().catch(() => {}); visCard.focus({ preventScroll: true }); wake(); }
    else { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); $('#stageBtn').focus({ preventScroll: true }); }
    fit();
  }
  function wake() { visCard.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => staged && visCard.classList.add('idle'), 2500); }
  visCard.addEventListener('pointermove', () => staged && wake());
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && staged) setStage(false); });
  $('#stageBtn').addEventListener('click', () => setStage(true));
  $('#stageExit').addEventListener('click', () => setStage(false));
  visCard.addEventListener('dblclick', (e) => { if (e.target.id === 'vis' && vis.workName === 'canvas') return; setStage(!staged); }); // The Canvas is played, so only its frame double-clicks
  bind(visCard, () => ({ title: 'Orrery, <em>No. 1</em>', meta: 'Generative light on black · dimensions variable', desc: 'Every parameter changes something in this painting, and it moves only while sound plays. Double-click to hang it full screen.' }));

  $('#theme').addEventListener('click', () => setTheme(root.dataset.theme === 'day' ? 'night' : 'day', true));

  // keyboard
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    const edOpen = (window.OrreryEditor && window.OrreryEditor.isOpen()) || (window.OrreryGuide && window.OrreryGuide.isOpen());
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); savePatch(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') { e.preventDefault(); filePatch.value = ''; filePatch.click(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space') {
      if (e.target.tagName === 'BUTTON' && e.target !== playBtn && !staged) return;
      e.preventDefault(); if (e.target === playBtn) return; togglePlay(); return;
    }
    if (edOpen) return;
    if (e.key === 'Escape') { if (staged) setStage(false); else if (storing) setStoring(false); }
    else if (e.key === 'r' || e.key === 'R') randomize();
    else if (e.key === 'h' || e.key === 'H') holdBtn.click();
    else if (e.key === 'v' || e.key === 'V') setStage(!staged);
    else if (e.key === 'w' || e.key === 'W') { vis.toggle(); toast(`Now hanging ${vis.title}`); }
    else if (['1', '2', '3', '4'].includes(e.key)) { const i = +e.key - 1; if (e.shiftKey || !scenes[i]) storeScene(i); else recallScene(i); }
  });

  function onParam(id) {
    if (id === 'tempo') bpmEl.textContent = Math.round(P.tempo);
    if (id === 'scale' || id === 'root') { keyEl.textContent = `${D.NOTE_NAMES[P.root]} ${D.SCALES[P.scale].name}`; if (!label.matches(':hover')) defaultLabel(); }
  }
  onParam('tempo'); onParam('scale');

  /* ---------- visualizer + events ---------- */
  const vis = new window.OrreryGallery($('#vis'), engine, () => P);
  window.orreryVis = vis;
  const workBtn = $('#workBtn');
  function syncWork() {
    workBtn.textContent = vis.otherTitle.replace('The ', '');
    workBtn.setAttribute('aria-label', `Hang ${vis.otherTitle} instead (W)`);
    visCard.setAttribute('aria-label', `The painting: ${vis.title}`);
    visCard.dataset.work = vis.workName;
  }
  syncWork();
  vis.onChange(() => { syncWork(); if (!label.matches(':hover')) defaultLabel(); });
  workBtn.addEventListener('click', (e) => { e.stopPropagation(); vis.toggle(); toast(`Now hanging ${vis.title}`); });
  workBtn.addEventListener('dblclick', (e) => e.stopPropagation());
  // playing the painting: the label explains each part as the pointer passes over it
  const ZONES = {
    arp: ['Arp', 'Tap the upper half for an arp note: the higher you tap, the higher it sounds. Drag for a run. Hold still to swell the drone.', 2],
    bass: ['Bass', 'Tap the lower half for a bass note. Drag for a bassline. Hold still to swell the drone.', 1],
    bells: ['Bells', 'Tap a disc of the mobile to ring its bell. Sweep across the mobile to strum it.', 3],
    key: ['Key', 'Tap the squares to move to the next chord now.', null],
  };
  vis.bindPointer((h) => {
    if (!h) { unshow(); return; }
    let z = ZONES[h.zone];
    if (h.zone === 'sample') { const s = engine.smp[4 + h.i]; z = ['Samples', `Tap this corner to fire slot ${'ABCD'[h.i]}${s && s.name ? `, ${s.name}` : ''}. The cut-outs land where you tap.`, 4 + h.i]; }
    show({ title: `Play the painting — <em>${z[0]}</em>`, meta: 'The Canvas is an instrument too, with or without the transport running', desc: z[1], hint: 'Tap · drag · hold', hue: z[2] !== null ? D.CHANNELS[z[2]].hue : undefined });
  });
  bind(workBtn, () => ({ title: `${vis.title}`, meta: 'Two works share the frame', desc: vis.workName === 'canvas' ? 'The Canvas paints the music as a modern painting: a pencil grid, colour fields, squares, blocks, circles, a mobile and cut-outs, one artist per stave. Switch to The Field for the earlier glowing orbit.' : 'The Field draws the music as an orbit of light. Switch to The Canvas for the painting that composes itself.', hint: 'Click or press W to switch' }));
  const queue = [];
  const pulse = { clock: 0, harmony: 0, drone: 0, bass: 0, arp: 0, bells: 0, sampler: 0, space: 0 };
  const VOICE_MOD = ['drone', 'bass', 'arp', 'bells', 'sampler', 'sampler', 'sampler', 'sampler'];
  let chordName = '', chordPcs = [], curStep = -1, beat = 0;
  engine.on((ev) => {
    switch (ev.type) {
      case 'transport':
        playBtn.setAttribute('aria-pressed', String(ev.playing)); playBtn.setAttribute('aria-label', ev.playing ? 'Stop (Space)' : 'Play (Space)');
        if (!ev.playing) posEl.textContent = '001·1';
        break;
      case 'sample': {
        if (ev.voice < 4) break;
        const i = ev.voice - 4, u = slotUI[i];
        u.nm.textContent = ev.info.name; u.nm.title = ev.info.name; u.nm.classList.toggle('factory', !ev.info.user);
        requestAnimationFrame(() => drawWave(i));
        break;
      }
      case 'voiceparam': {
        if (ev.key === 'src' && srcTags[ev.voice]) srcTags[ev.voice].hidden = engine.vp[ev.voice].src !== 'sample';
        if (ev.voice < 4) break;
        const i = ev.voice - 4, s2 = engine.vp[ev.voice];
        if (ev.key === 'start' || ev.key === 'end') drawWave(i);
        if (ev.key === 'cutoff' || ev.key === 'ftype') vis.slotCut[i] = s2.ftype === 'lp' ? s2.cutoff : s2.ftype === 'hp' ? 1 - s2.cutoff * 0.7 : 0.6;
        if (ev.key === 'gain') vis.slotGain[i] = clamp(Math.pow(10, s2.gain / 20), 0.3, 2);
        break;
      }
      case 'mode': renderSlotMode(ev.slot, ev.mode); break;
      default: queue.push(ev);
    }
  });
  engine.init();
  engine.slotModes.forEach((m, i) => renderSlotMode(i, m));

  /* ---------- marks: a live graphic score per voice ---------- */
  const PX_PER_BEAT = 14;
  function addMark(v, kind, y, size) { const mk = marks[v]; if (!mk) return; mk.list.push({ b: beat, kind, y, size }); if (mk.list.length > 220) mk.list.shift(); }
  function drawMarks(levels) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    for (let v = 0; v < 4; v++) {
      const mk = marks[v], cv = mk.cv, W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
      if (!W) continue;
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      const g = cv.getContext('2d'); g.clearRect(0, 0, W, H);
      const col = C.voices ? C.voices[v] : '#888', ink = C.ink || '#000';
      const xOf = (b) => W - (beat - b) * PX_PER_BEAT * dpr;
      // faint staff lines
      g.strokeStyle = C.rule || '#ddd'; g.lineWidth = 1;
      for (let k = 1; k < 4; k++) { const y = Math.round((H * k) / 4) + 0.5; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
      for (let n = mk.list.length - 1; n >= 0; n--) {
        const m = mk.list[n], x = xOf(m.b);
        if (x < -20) { mk.list.splice(0, n + 1); break; }
        const y = (1 - m.y) * (H - 8 * dpr) + 4 * dpr;
        if (m.kind === 'band') { g.fillStyle = col; g.globalAlpha = 0.5; g.fillRect(x, H / 2 - m.size * H * 0.4, PX_PER_BEAT * dpr * 0.26, m.size * H * 0.8); g.globalAlpha = 1; }
        else if (m.kind === 'bar') { g.fillStyle = ink; g.fillRect(x, H - 4 * dpr - m.size * (H - 8 * dpr), 2 * dpr, m.size * (H - 8 * dpr)); }
        else if (m.kind === 'dot') { g.fillStyle = col; g.beginPath(); g.arc(x, y, (1.6 + m.size * 1.6) * dpr, 0, Math.PI * 2); g.fill(); }
        else if (m.kind === 'ring') { g.strokeStyle = col; g.lineWidth = 1.2 * dpr; g.beginPath(); g.arc(x, y, (2.5 + m.size * 4) * dpr, 0, Math.PI * 2); g.stroke(); }
      }
    }
  }

  /* ---------- frame loop ---------- */
  const scope = new Float32Array(2048), chroma = new Float32Array(12), bands = new Float32Array(48), lv = new Float32Array(8);
  const hudChord = $('#hudChord'), hudKey = $('#hudKey'), hudTempo = $('#hudTempo'), hudBar = $('#hudBar');
  let lastT = performance.now(), lastBand = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    const at = engine.ctx ? engine.ctx.currentTime : 0;
    if (engine.playing) beat += dt * (P.tempo / 60);
    const due = [];
    for (let i = 0; i < queue.length; ) { if (queue[i].time === undefined || queue[i].time <= at) due.push(queue.splice(i, 1)[0]); else i++; }
    for (const ev of due) {
      vis.event(ev);
      if (window.OrreryEditor) window.OrreryEditor.event(ev);
      if (ev.type === 'note') {
        const mid = VOICE_MOD[ev.voice]; pulse[mid] = 1;
        const y = ev.midi !== undefined ? clamp((ev.midi - 28) / 72, 0, 1) : 0.5;
        if (ev.voice === 1) addMark(1, 'bar', 0, ev.vel);
        else if (ev.voice === 2) addMark(2, 'dot', y, ev.vel);
        else if (ev.voice === 3) addMark(3, 'ring', y, ev.vel);
      } else if (ev.type === 'step') {
        curStep = ev.step % 16; if (ev.step % 4 === 0) pulse.clock = 1;
        posEl.textContent = `${String(Math.floor(ev.step / 16) + 1).padStart(3, '0')}·${Math.floor((ev.step % 16) / 4) + 1}`;
      } else if (ev.type === 'chord') {
        chordPcs = [...new Set(ev.tones.map((m) => m % 12))];
        if (ev.name !== chordName) { chordName = ev.name; chordEl.textContent = chordName; pulse.harmony = 1; }
      }
    }
    // levels
    let master = 0;
    const L = engine.readLevels();
    if (L) {
      for (let i = 0; i < 8; i++) {
        const db = 20 * Math.log10(L[i] + 1e-6), n = clamp((db + 54) / 54, 0, 1);
        lv[i] = n > lv[i] ? n : lv[i] * 0.9 + n * 0.1;
        strips[i].meter(lv[i]);
      }
      engine.readScope(scope);
      let pk = 0, ss = 0; for (let j = 0; j < 2048; j++) { const x = scope[j]; ss += x * x; if (Math.abs(x) > pk) pk = Math.abs(x); }
      master = Math.sqrt(ss / 2048);
      const m = clamp((20 * Math.log10(pk + 1e-6) + 48) / 48, 0, 1);
      $('#mmL').style.clipPath = `inset(0 ${(100 - m * 100).toFixed(1)}% 0 0)`;
      $('#mmR').style.clipPath = `inset(0 ${(100 - m * 96).toFixed(1)}% 0 0)`;
      engine.readChroma(chroma, bands);
    }
    if (engine.playing && beat - lastBand > 0.25) { lastBand = beat; addMark(0, 'band', 0.5, lv[0]); }
    vis.frame(dt, { master, levels: L ? lv : null, chroma, bands, playing: engine.playing });

    // plates: redraw when touched or while sound moves them
    const lvlOf = { drone: lv[0], bass: lv[1], arp: lv[2], bells: lv[3], sampler: Math.max(lv[4], lv[5], lv[6], lv[7]), space: clamp(master * 6, 0, 1), clock: 0, harmony: 0 };
    for (const mid in plates) {
      const p = plates[mid], moving = pulse[mid] > 0.01 || lvlOf[mid] > 0.02;
      if (p.dirty() || moving || (mid === 'clock' && engine.playing)) {
        drawPlate(mid, p.cv, p, { C, pulse: pulse[mid], level: lvlOf[mid], t: vis.vt, chord: chordPcs, step: engine.playing ? curStep : -1 });
        p.clean();
      }
      pulse[mid] = Math.max(0, pulse[mid] - dt * 3 * (vis.gate > 0.05 ? 1 : 0));
    }
    drawMarks(lv);

    if (staged) { hudChord.textContent = chordName || '—'; hudKey.textContent = keyEl.textContent; hudTempo.textContent = `${Math.round(P.tempo)} bpm`; hudBar.textContent = `bar ${posEl.textContent}`; }
    if (window.OrreryEditor) window.OrreryEditor.frame(at);
    requestAnimationFrame(frame);
  }

  /* ---------- fit small windows (web preview) ---------- */
  function fit() {
    const need = 1180, w = window.innerWidth;
    if (w < need && !staged) { document.body.classList.add('fit'); document.body.style.zoom = String(w / need); }
    else { document.body.classList.remove('fit'); document.body.style.zoom = ''; }
  }
  fit(); window.addEventListener('resize', () => { fit(); for (let i = 0; i < 4; i++) drawWave(i); Object.values(plates).forEach((p) => p.touch()); });

  // start
  let theme = null; try { theme = localStorage.getItem('orrery-theme'); } catch (e) { /* no storage */ }
  setTheme(theme || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day'), false);
  readTheme();
  defaultLabel();
  renderScenes();
  requestAnimationFrame(frame);

  window.OrreryUI = { engine, describe, toast, pickSample, importSample, drawWave, theme: () => C };
})();
