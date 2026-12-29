/* ORRERY — controls. No knobs: cells (scrub numerals), plates (XY fields), lines (level), sliders. */
(function () {
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const h = (tag, cls, attrs = {}) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };

  // value <-> normalized position for a parameter definition
  function scale(def) {
    const discrete = !!def.options;
    const min = discrete ? 0 : def.min ?? 0, max = discrete ? def.options.length - 1 : def.max ?? 1;
    const step = discrete ? 1 : def.step || 0;
    const exp = def.curve === 'exp' && min > 0;
    const toN = (v) => clamp(exp ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min || 1), 0, 1);
    const fromN = (n) => (exp ? min * Math.pow(max / min, clamp(n, 0, 1)) : min + clamp(n, 0, 1) * (max - min));
    const snap = (v) => { let x = clamp(v, min, max); if (step) x = Math.round(x / step) * step; return +x.toFixed(6); };
    const fmt = (v) => (discrete ? def.options[Math.round(v)] : def.fmt ? def.fmt(v) : (+v).toFixed(2));
    // parse typed text back into a value
    const parse = (txt) => {
      const t = String(txt).trim().toLowerCase();
      if (discrete) { const i = def.options.findIndex((o) => o.toLowerCase().startsWith(t)); return i >= 0 ? i : null; }
      const m = t.replace(',', '.').match(/[-+]?\d*\.?\d+/); if (!m) return null;
      let v = parseFloat(m[0]);
      const pctLike = def.fmt && /%$/.test(def.fmt(def.def)) && max <= 1;
      if (pctLike) v /= 100;
      if (/ms\b/.test(t)) v /= 1000;
      if (/khz/.test(t)) v *= 1000;
      return v;
    };
    return { discrete, min, max, step, toN, fromN, snap, fmt, parse };
  }

  // shared keyboard handling for slider-like controls
  function sliderKeys(e, S, value, set, def) {
    const big = e.shiftKey ? 10 : 1;
    const nudge = (dir, coarse) => {
      if (S.discrete || (S.step && (S.max - S.min) / S.step <= 48)) set(value + dir * (S.step || 1) * (coarse ? Math.max(1, Math.round((S.max - S.min) / (S.step || 1) / 10)) : 1));
      else set(S.fromN(S.toN(value) + dir * (coarse ? 0.1 : 0.01 * big)));
    };
    switch (e.key) {
      case 'ArrowUp': case 'ArrowRight': nudge(1, false); break;
      case 'ArrowDown': case 'ArrowLeft': nudge(-1, false); break;
      case 'PageUp': nudge(1, true); break;
      case 'PageDown': nudge(-1, true); break;
      case 'Home': set(S.min); break;
      case 'End': set(S.max); break;
      case 'Delete': case 'Backspace': set(def.def); break;
      default: return false;
    }
    e.preventDefault(); return true;
  }

  /**
   * CELL — a label, a large serif numeral and a rule. Drag sideways (or up/down) to scrub,
   * double-click or Enter to type, Alt-click or Delete to reset, arrow keys for steps.
   */
  function makeCell(def, opts) {
    const S = scale(def);
    const el = h('div', 'cell' + (S.discrete ? ' word' : ''), { tabindex: '0', role: 'slider', 'aria-label': `${opts.group} ${def.label}`, 'aria-valuemin': String(S.min), 'aria-valuemax': String(S.max) });
    const lab = h('span', 'c-lab'); lab.textContent = def.label;
    const val = h('span', 'c-val');
    const rule = h('span', 'c-rule'); const fill = h('i'); rule.append(fill);
    el.append(lab, val, rule);
    if (opts.hue) el.style.setProperty('--hue', opts.hue);
    let value = def.def;
    const render = () => {
      const n = S.toN(value);
      if (def.bipolar) { fill.style.left = `${Math.min(n, 0.5) * 100}%`; fill.style.width = `${Math.abs(n - 0.5) * 100}%`; }
      else { fill.style.left = '0'; fill.style.width = `${n * 100}%`; }
      const txt = S.fmt(value); val.textContent = txt;
      el.setAttribute('aria-valuenow', String(+(+value).toFixed(4))); el.setAttribute('aria-valuetext', txt);
    };
    const set = (v, quiet) => { const nv = S.snap(v); if (nv === value) return; value = nv; render(); if (!quiet) opts.onSet(def.id, value); };

    // scrub: horizontal or vertical drag, relative; shift = fine
    let down = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || el.classList.contains('typing')) return;
      if (e.altKey) { set(def.def); e.preventDefault(); return; }
      el.setPointerCapture(e.pointerId);
      down = { x: e.clientX, y: e.clientY, n: S.toN(value), v: value, moved: false };
      el.focus({ preventScroll: true }); e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => {
      if (!down) return;
      const dx = e.clientX - down.x, dy = down.y - e.clientY, d = Math.abs(dx) > Math.abs(dy) ? dx : dy;
      if (!down.moved && Math.abs(d) < 3) return;
      down.moved = true; el.classList.add('active'); document.body.classList.add('scrubbing');
      if (S.discrete) set(down.v + Math.round(d / 18));
      else set(S.fromN(down.n + d / (e.shiftKey ? 900 : 160)));
    });
    const up = () => { if (!down) return; down = null; el.classList.remove('active'); document.body.classList.remove('scrubbing'); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => { e.preventDefault(); const dir = e.deltaY < 0 ? 1 : -1; if (S.discrete || S.step) set(value + dir * (S.step || 1)); else set(S.fromN(S.toN(value) + dir * (e.shiftKey ? 0.005 : 0.02))); }, { passive: false });

    // type an exact value
    const type = () => {
      if (el.classList.contains('typing')) return;
      el.classList.add('typing');
      const inp = h('input', 'c-in', { type: 'text', 'aria-label': `Type a value for ${def.label}`, spellcheck: 'false' });
      inp.value = S.fmt(value);
      val.replaceWith(inp); inp.focus(); inp.select();
      const done = (commit) => {
        if (!el.classList.contains('typing')) return;
        if (commit) { const v = S.parse(inp.value); if (v !== null && !Number.isNaN(v)) set(v); }
        el.classList.remove('typing'); inp.replaceWith(val); render(); el.focus({ preventScroll: true });
      };
      inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') done(true); else if (e.key === 'Escape') done(false); });
      inp.addEventListener('blur', () => done(true));
    };
    el.addEventListener('dblclick', (e) => { e.preventDefault(); type(); });
    el.addEventListener('keydown', (e) => {
      if (el.classList.contains('typing')) return;
      if (e.key === 'Enter') { e.preventDefault(); type(); return; }
      sliderKeys(e, S, value, (v) => set(v), def);
    });
    if (opts.describe) opts.describe(el, def);
    render();
    return { el, def, set: (v) => set(v), get: () => value, setSilently(v) { value = S.snap(v); render(); }, S };
  }

  /**
   * PLATE — a square XY field drawn as an abstract composition. Two parameters at once.
   * Click or drag anywhere to place the point; arrow keys move it (←→ X, ↑↓ Y).
   */
  function makePlate(defX, defY, opts) {
    const SX = scale(defX), SY = scale(defY);
    const el = h('div', 'plate', { tabindex: '0', role: 'slider', 'aria-label': `${opts.group} plate: ${defX.label} across, ${defY.label} up` });
    const cv = h('canvas'); el.append(cv);
    if (opts.hue) el.style.setProperty('--hue', opts.hue);
    let vx = defX.def, vy = defY.def, dirty = true;
    const nx = () => SX.toN(vx), ny = () => SY.toN(vy);
    const aria = () => { el.setAttribute('aria-valuetext', `${defX.label} ${SX.fmt(vx)}, ${defY.label} ${SY.fmt(vy)}`); el.setAttribute('aria-valuenow', String(Math.round(nx() * 100))); el.setAttribute('aria-valuemin', '0'); el.setAttribute('aria-valuemax', '100'); };
    const setX = (v, quiet) => { const n = SX.snap(v); if (n === vx) return; vx = n; dirty = true; aria(); if (!quiet) opts.onSet(defX.id, vx); };
    const setY = (v, quiet) => { const n = SY.snap(v); if (n === vy) return; vy = n; dirty = true; aria(); if (!quiet) opts.onSet(defY.id, vy); };
    let drag = false;
    const at = (e) => { const r = cv.getBoundingClientRect(); setX(SX.fromN((e.clientX - r.left) / r.width)); setY(SY.fromN(1 - (e.clientY - r.top) / r.height)); };
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.altKey) { setX(defX.def); setY(defY.def); return; }
      el.setPointerCapture(e.pointerId); drag = true; el.classList.add('active'); el.focus({ preventScroll: true }); at(e); e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => { if (drag) at(e); });
    const up = () => { drag = false; el.classList.remove('active'); dirty = true; };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('pointerenter', () => { el.classList.add('hover'); dirty = true; });
    el.addEventListener('pointerleave', () => { el.classList.remove('hover'); dirty = true; });
    el.addEventListener('focus', () => { dirty = true; }); el.addEventListener('blur', () => { dirty = true; });
    el.addEventListener('keydown', (e) => {
      const st = e.shiftKey ? 0.1 : 0.02;
      const stepN = (S, v, dir) => (S.discrete || S.step ? v + dir * (S.step || 1) : S.fromN(S.toN(v) + dir * st));
      let ok = true;
      if (e.key === 'ArrowRight') setX(stepN(SX, vx, 1)); else if (e.key === 'ArrowLeft') setX(stepN(SX, vx, -1));
      else if (e.key === 'ArrowUp') setY(stepN(SY, vy, 1)); else if (e.key === 'ArrowDown') setY(stepN(SY, vy, -1));
      else if (e.key === 'Delete' || e.key === 'Backspace') { setX(defX.def); setY(defY.def); }
      else ok = false;
      if (ok) e.preventDefault();
    });
    if (opts.describe) opts.describe(el, defX, defY);
    aria();
    return {
      el, cv, defX, defY,
      x: { get: () => vx, set: (v) => setX(v), setSilently: (v) => { vx = SX.snap(v); dirty = true; aria(); }, def: defX, S: SX },
      y: { get: () => vy, set: (v) => setY(v), setSilently: (v) => { vy = SY.snap(v); dirty = true; aria(); }, def: defY, S: SY },
      norm: () => [nx(), ny()], fmt: () => [SX.fmt(vx), SY.fmt(vy)],
      isActive: () => drag || el.matches(':focus-visible') || el.classList.contains('hover'),
      dirty: () => dirty, clean: () => { dirty = false; }, touch: () => { dirty = true; },
    };
  }

  /** LINE — a horizontal level: thick ink = level, colored hairline beneath = live meter. */
  function makeLine(opts) {
    const wrap = h('div', 'line');
    const track = h('div', 'l-track', { tabindex: '0', role: 'slider', 'aria-label': `${opts.name} level`, 'aria-valuemin': '0', 'aria-valuemax': '100' });
    const lvl = h('i', 'l-lvl'), met = h('i', 'l-met'), thumb = h('i', 'l-thumb');
    track.append(lvl, met, thumb);
    const val = h('span', 'l-val');
    const mute = h('button', 'l-mute', { 'aria-pressed': 'false', 'aria-label': `Mute ${opts.name}`, title: `Mute ${opts.name}` });
    wrap.append(track, val, mute);
    if (opts.hue) wrap.style.setProperty('--hue', opts.hue);
    let value = opts.def;
    const dbTxt = (v) => { const g = v <= 0.001 ? 0 : v * v * 1.6; if (g <= 0) return '−∞'; const d = 20 * Math.log10(g); return Math.abs(d) < 0.05 ? '0.0' : d.toFixed(1); };
    const render = () => {
      lvl.style.width = `${value * 100}%`; thumb.style.left = `${value * 100}%`;
      val.textContent = `${dbTxt(value)} dB`;
      track.setAttribute('aria-valuenow', String(Math.round(value * 100))); track.setAttribute('aria-valuetext', `${dbTxt(value)} dB`);
    };
    const set = (v) => { value = clamp(v, 0, 1); render(); opts.onSet(value); };
    let drag = false;
    const at = (e) => { const r = track.getBoundingClientRect(); set((e.clientX - r.left) / r.width); };
    track.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; if (e.altKey) { set(opts.def); return; } track.setPointerCapture(e.pointerId); drag = true; track.classList.add('active'); track.focus({ preventScroll: true }); at(e); e.preventDefault(); });
    track.addEventListener('pointermove', (e) => { if (drag) at(e); });
    const up = () => { drag = false; track.classList.remove('active'); };
    track.addEventListener('pointerup', up); track.addEventListener('pointercancel', up);
    track.addEventListener('dblclick', () => set(opts.def));
    track.addEventListener('wheel', (e) => { e.preventDefault(); set(value + (e.deltaY < 0 ? 1 : -1) * (e.shiftKey ? 0.005 : 0.02)); }, { passive: false });
    track.addEventListener('keydown', (e) => sliderKeys(e, scale({ min: 0, max: 1, def: opts.def }), value, set, { def: opts.def }));
    let muted = false;
    const setMute = (m) => { muted = m; mute.setAttribute('aria-pressed', String(m)); wrap.classList.toggle('muted', m); opts.onMute(m); };
    mute.addEventListener('click', () => setMute(!muted));
    if (opts.describe) opts.describe(track, mute);
    render();
    return { el: wrap, set, get: () => value, setMute, meter: (n) => { met.style.width = `${(n * 100).toFixed(1)}%`; } };
  }

  /** SLIDER — compact horizontal slider (sound editor). */
  function makeSlider(def, opts) {
    const S = scale(def);
    const row = h('div', 'sl');
    const lab = h('span', 'sl-lab'); lab.textContent = def.label;
    const track = h('div', 'sl-track', { tabindex: '0', role: 'slider', 'aria-label': `${opts.group} ${def.label}`, 'aria-valuemin': String(S.min), 'aria-valuemax': String(S.max) });
    track.innerHTML = '<div class="sl-rail"></div><div class="sl-fill"></div><div class="sl-thumb"></div>';
    const fill = track.querySelector('.sl-fill'), thumb = track.querySelector('.sl-thumb');
    const val = h('span', 'sl-val');
    row.append(lab, track, val);
    let value = def.def, disabled = false;
    const render = () => {
      const n = S.toN(value);
      if (def.bipolar) { fill.style.left = `${Math.min(n, 0.5) * 100}%`; fill.style.width = `${Math.abs(n - 0.5) * 100}%`; }
      else { fill.style.left = '0'; fill.style.width = `${n * 100}%`; }
      thumb.style.left = `${n * 100}%`;
      const txt = S.fmt(value); val.textContent = txt;
      track.setAttribute('aria-valuenow', String(+(+value).toFixed(4))); track.setAttribute('aria-valuetext', txt);
    };
    const set = (v) => { if (disabled) return; const nv = S.snap(v); if (nv === value) return; value = nv; render(); opts.onSet(def.id, value); };
    const posN = (x) => { const r = track.getBoundingClientRect(); return (x - r.left) / Math.max(1, r.width); };
    let drag = false, fine = false, sx = 0, sn = 0;
    track.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || disabled) return;
      if (e.altKey) { set(def.def); return; }
      track.setPointerCapture(e.pointerId); drag = true; track.classList.add('active'); track.focus({ preventScroll: true });
      fine = e.shiftKey; sx = e.clientX; sn = S.toN(value);
      if (!fine) set(S.fromN(posN(e.clientX)));
      e.preventDefault();
    });
    track.addEventListener('pointermove', (e) => {
      if (!drag) return;
      if (fine || e.shiftKey) { const r = track.getBoundingClientRect(); set(S.fromN(sn + ((e.clientX - sx) / r.width) * 0.15)); }
      else set(S.fromN(posN(e.clientX)));
    });
    const end = () => { drag = false; track.classList.remove('active'); };
    track.addEventListener('pointerup', end); track.addEventListener('pointercancel', end);
    track.addEventListener('dblclick', () => set(def.def));
    track.addEventListener('wheel', (e) => { e.preventDefault(); const d = e.deltaY < 0 ? 1 : -1; if (S.step) set(value + d * S.step); else set(S.fromN(S.toN(value) + d * (e.shiftKey ? 0.005 : 0.025))); }, { passive: false });
    track.addEventListener('keydown', (e) => { if (!disabled) sliderKeys(e, S, value, set, def); });
    if (opts.describe) opts.describe(track, def);
    render();
    return {
      el: row, def, set: (v) => set(v), get: () => value,
      setSilently(v) { value = S.snap(v); render(); },
      setDisabled(d) { disabled = d; row.classList.toggle('off', d); track.setAttribute('aria-disabled', String(d)); track.tabIndex = d ? -1 : 0; },
    };
  }

  window.OrreryControls = { makeCell, makePlate, makeLine, makeSlider, h, clamp, scale };
})();
