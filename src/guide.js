/* ORRERY — in-app guide: a booklet drawer, a spotlight tour, and a first-run welcome. */
(function () {
  const D = window.ORRERY_DEFS;
  const UI = window.OrreryUI;
  const $ = (s, el = document) => el.querySelector(s);
  const h = (tag, cls, attrs = {}) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* no storage */ } } };

  /* ---------------- the tour ---------------- */
  const STEPS = [
    { sel: '#play', title: 'Press <em>play</em>', text: 'Orrery composes as it plays. Nothing is pre-recorded, and no two minutes are the same. Space starts and stops it.' },
    { sel: '#visCard', title: 'The <em>painting</em>', text: 'The music, painted: each voice paints like the artist its stave is hung after. It is also an instrument. Tap the top half for notes, the bottom for bass, the mobile for bells; hold to swell the drone. W switches the work, V hangs it full screen.' },
    { sel: '#info', title: 'The <em>label</em>', text: 'Hover or focus anything and this museum label explains what it does, both to the sound and to the painting.' },
    { sel: '.stave .cell', title: '<em>Cells</em>', text: 'Drag sideways to change a value, and hold Shift for fine moves. Double-click to type an exact value. Arrow keys step it, and Alt-click resets it.' },
    { sel: '.stave .plate', title: '<em>Plates</em>', text: 'Each stave’s artwork is a two-way pad for its two most expressive parameters. Drag the point, or use the arrow keys. Both values are printed beside it.' },
    { sel: '.stave .line', title: '<em>Lines</em>', text: 'The level of each voice. Thick ink is the volume, the colored hairline under it is the live meter, and the dot mutes it.' },
    { sel: '.stave .lk', title: '<em>Sound</em>', text: 'Opens the sound editor. Swap any voice’s synth for a sample, then shape its envelope, filter, drive, crush, chorus, echo, reverb and pan.' },
    { sel: '.chance-grp', title: 'Chance and <em>Temp</em>', text: 'Chance rerolls the patch. Temp sets how far it may go: 1 makes gentle nudges inside the sweet spots, 10 lets anything happen. Start around 3 or 4.' },
    { sel: '.scenes', title: '<em>Scenes</em>', text: 'Store four moments of the piece and glide between them over up to 16 bars. Keys 1–4 recall them, and Shift+1–4 stores them.' },
    { sel: '#guideBtn', title: 'Anything <em>else</em>', text: 'The full guide lives here, with every parameter explained. Press G any time.' },
  ];
  const tour = h('div', 'tour', { hidden: '' });
  const spot = h('div', 'tour-spot', { 'aria-hidden': 'true' });
  const card = h('div', 'tour-card', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tourTitle', tabindex: '-1' });
  card.innerHTML = `<div class="tc-count" id="tourCount"></div><div class="tc-title" id="tourTitle"></div><p class="tc-text" id="tourText"></p>
    <div class="tc-acts"><button class="tb small" id="tourEnd">End tour</button><span class="tc-sp"></span><button class="tb small" id="tourBack">Back</button><button class="tb small tc-next" id="tourNext">Next</button></div>`;
  tour.append(spot, card);
  document.body.append(tour);
  let step = 0, touring = false, lastFocus = null;

  function place() {
    const s = STEPS[step], target = $(s.sel);
    $('#tourCount').textContent = `${step + 1} / ${STEPS.length}`;
    $('#tourTitle').innerHTML = s.title;
    $('#tourText').textContent = s.text;
    $('#tourBack').disabled = step === 0;
    $('#tourNext').textContent = step === STEPS.length - 1 ? 'Done' : 'Next';
    const zoom = parseFloat(document.body.style.zoom) || 1;
    const r = target ? target.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
    const pad = 8, x = r.left * zoom - pad, y = r.top * zoom - pad, w = r.width * zoom + pad * 2, hh = r.height * zoom + pad * 2;
    Object.assign(spot.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${hh}px` });
    // put the card beside the target, where there is room
    const cw = 340, ch = card.offsetHeight || 190, vw = innerWidth, vh = innerHeight;
    let cx = x + w + 18, cy = y;
    if (cx + cw > vw - 16) cx = x - cw - 18;
    if (cx < 16) { cx = Math.min(Math.max(16, x), vw - cw - 16); cy = y + hh + 18; if (cy + ch > vh - 16) cy = Math.max(16, y - ch - 18); }
    cy = Math.min(Math.max(16, cy), vh - ch - 16);
    Object.assign(card.style, { left: `${cx}px`, top: `${cy}px` });
  }
  function startTour(at = 0) {
    closeGuide(); dismissWelcome();
    lastFocus = document.activeElement;
    touring = true; step = at; tour.hidden = false;
    requestAnimationFrame(() => { tour.classList.add('show'); place(); card.focus(); });
  }
  function endTour() {
    if (!touring) return;
    touring = false; tour.classList.remove('show'); store.set('orrery-toured', '1');
    setTimeout(() => { if (!touring) tour.hidden = true; }, 200);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function go(d) { const n = step + d; if (n < 0) return; if (n >= STEPS.length) { endTour(); return; } step = n; place(); }
  $('#tourNext').addEventListener('click', () => go(1));
  $('#tourBack').addEventListener('click', () => go(-1));
  $('#tourEnd').addEventListener('click', endTour);
  tour.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); endTour(); }
    else if (e.key === 'ArrowRight' || (e.key === 'Enter' && e.target.tagName !== 'BUTTON')) { e.preventDefault(); go(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    else if (e.key === 'Tab') { const f = [...card.querySelectorAll('button:not([disabled])')]; const i = f.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); } }
    e.stopPropagation();
  });
  spot.addEventListener('click', () => go(1));
  window.addEventListener('resize', () => touring && place());

  /* ---------------- the booklet ---------------- */
  const PLATE_NAMES = {};
  for (const m of D.MODULES) PLATE_NAMES[m.id] = m.plate.map((id) => m.knobs.find((k) => k.id === id).label).join(' × ');
  const staveName = { clock: 'Time', harmony: 'Key', drone: 'I · Drone', bass: 'II · Bass', arp: 'III · Arp', bells: 'IV · Bells', sampler: 'V · Samples', space: 'VI · Space' };
  const staves = D.MODULES.map((m) => `
    <section class="gb-stave"><h4>${esc(staveName[m.id])} <span class="gb-art">${esc(m.art)}</span></h4>
      <p class="gb-plate"><b>Plate:</b> ${esc(PLATE_NAMES[m.id])}</p>
      <dl>${m.knobs.map((k) => `<dt>${esc(k.label)}</dt><dd>${esc(k.desc)}</dd>`).join('')}</dl></section>`).join('');
  const temps = [[1, 2, 'Gentle', 'Small nudges inside the sweet spots. Tempo, scale and key never move. Good for a performance.'],
    [3, 4, 'Safe', 'Roams the sweet spots. The scale may change from 3 and the tempo from 4 (72–108 bpm). The key stays.'],
    [5, 6, 'Curious', 'Ranges widen. The key, octaves and sample pitch may move.'],
    [7, 8, 'Bold', 'Most of every range is open. Transpose joins at 8. The mix-taming rules switch off above 6.'],
    [9, 10, 'Anything', 'Every value is possible, harsh ones included. For discovery, then store what you like in a scene.']];
  const CH = [
    { id: 'start', t: 'Start here', b: `<ol class="gb-steps"><li><b>Press play</b>, the red disc at the top, or press Space. Give it a few bars: the harmony changes every four bars by default.</li><li><b>Hover anything.</b> The label under the painting explains it.</li><li><b>Drag a number sideways.</b> Try Drone › Swell, or the Bass plate.</li><li><b>Press Chance</b> with Temp at 3 for a fresh variation that still sounds good.</li><li><b>Click scene I</b> to store what you have, then keep exploring. Click I again to glide back.</li></ol>`, show: 0 },
    { id: 'score', t: 'Reading the score', b: `<p>The top bar holds the transport (play, tempo, bar, chord and key) and the actions. On the left hangs the painting, with its label and the four scenes below. On the right is the score, one stave per part of the instrument:</p><p><b>Time</b> and <b>Key</b> sit on top. Below them come one stave each for the four synth voices (<b>I Drone</b>, <b>II Bass</b>, <b>III Arp</b>, <b>IV Bells</b>), then <b>V Samples</b> with its four slots, and <b>VI Space</b> for reverb, echo and the master.</p><p>Each stave reads left to right: its name and plate values, the plate, the cells, a live strip of the notes it plays, and its level line.</p>`, show: 1 },
    { id: 'controls', t: 'Cells, plates, lines', b: `<table class="gb-t"><tr><th></th><th>Mouse</th><th>Keyboard</th></tr>
      <tr><td><b>Cell</b></td><td>Drag ⟷ (Shift = fine) · double-click to type · Alt-click resets · scroll</td><td>Tab to it · ← → / ↑ ↓ step · Page Up/Down · Home/End · Enter types · Delete resets</td></tr>
      <tr><td><b>Plate</b></td><td>Click or drag to place the point · Alt-click resets</td><td>← → move across · ↑ ↓ move up · Shift = bigger steps · Delete resets</td></tr>
      <tr><td><b>Line</b></td><td>Click or drag the level · double-click resets · the dot mutes</td><td>← → step the level · Tab to the dot, then Space mutes</td></tr></table>
      <p>When you type a value, plain numbers work, and so do units and names: <code>120</code>, <code>35%</code>, <code>300 ms</code>, <code>2 kHz</code>, <code>Bounce</code>, <code>Lyd</code>.</p>`, show: 3 },
    { id: 'staves', t: 'Every stave, every parameter', b: staves },
    { id: 'sound', t: 'The sound editor', b: `<p>Open it with <b>Sound →</b> on any voice stave or sample row. Tabs switch voices without closing it.</p><ul><li><b>Source</b> (Drone, Bass, Arp, Bells): the built-in synth or a sample. Every voice ships with a factory sample. <b>Import sample</b> loads WAV, MP3, OGG, FLAC or AIFF, and you can also drop a file on a sample row.</li><li><b>Envelope</b>: Attack, Decay, Sustain, Release. You can also drag the three dots on the graph.</li><li><b>Filter</b>: LP, BP or HP, with Cutoff and Resonance and a live response curve.</li><li><b>Effects</b>: Drive, Crush (bitcrusher), Chorus, Echo send, Reverb send.</li><li><b>Mix &amp; pitch</b>: Gain, Pan, Tune, Fine, and Start/End trim, which you can also set by dragging S and E on the waveform.</li></ul><p>Samples are treated as a C4 and pitched to the music, so tune them there. The four sample slots also choose a play mode: <b>Hit</b> plays rhythmic one-shots, <b>Chop</b> plays reshuffled slices, <b>Grain</b> plays a cloud of tiny fragments, and <b>Tone</b> plays melodic notes on the chord. <b>Audition</b> (or Enter) plays one note with everything applied.</p>`, show: 6 },
    { id: 'chance', t: 'Chance and temperature', b: `<p><b>Chance</b> (or R) rerolls the patch. <b>Temp</b> beside it, from 1 to 10, sets how far it may go. Every parameter has a sweet spot. Cool temperatures stay inside it and only nudge from where you are, while hot ones reach the edges of every range. Levels, mutes, samples and the master never change.</p><table class="gb-t">${temps.map(([a, b, w, d]) => `<tr><td class="gb-n">${a}–${b}</td><td><b>${w}</b></td><td>${d}</td></tr>`).join('')}</table><p>At 6 and below, a few taste rules keep the mix balanced. The arp, bells and samples can't all get busy at once, resonance and drive can't both peak, reverb plus echo stays under 100%, and inharmonic bells keep a low index.</p>`, show: 7 },
    { id: 'scenes', t: 'Scenes', b: `<p>Four memories of the whole patch: every parameter and level. Click an <b>empty</b> scene to store the patch there, and a <b>stored</b> one to glide to it. Shift-click a scene, or arm <b>Store</b>, to overwrite it. <b>Morph</b> sets the glide time, from Cut (instant) to 16 bars. Continuous values glide, while choices like scale or wave switch at the start. Keys 1–4 recall scenes and Shift+1–4 stores them. Scenes are saved in patches.</p>`, show: 8 },
    { id: 'painting', t: 'The painting', b: `<p>Two works share the frame. <b>The Canvas</b> (the default) is a modern painting that composes itself from the music. Each voice paints like the artist its stave is hung after:</p><ul><li><b>Time</b>: a ruled pencil grid, after Agnes Martin. The current step shades its column as it passes.</li><li><b>Key</b>: nested squares in the chord's colours, after Josef Albers.</li><li><b>Drone</b>: two soft colour fields that breathe, after Mark Rothko.</li><li><b>Bass</b>: tilted blocks that land along a diagonal on each note, after Kazimir Malevich.</li><li><b>Arp</b>: circles placed by pitch and step, joined into a constellation, after Wassily Kandinsky.</li><li><b>Bells</b>: a hanging mobile; each bell swings its disc, after Alexander Calder.</li><li><b>Samples</b>: paper cut-outs scattered from the four corners, one corner per slot, after Henri Matisse.</li><li><b>Space</b>: the light falling on the whole canvas, after James Turrell.</li></ul><p>Marks are stamped into paint that fades over a few bars, so the canvas remembers the recent music. Reverb Size sets how long it lasts. By day it is pigment on paper; by night, pigment that glows on black.</p><p>It only moves while sound plays. Stop, and it holds perfectly still. <b>The Field</b> is the earlier glowing orbit; switch with <b>W</b> or the button that appears when you hover the painting. Every parameter changes something in both works, and the label tells you what for the one on the wall. <b>Stage</b> (V, or double-click the frame) hangs it full screen, and Esc comes back. You can also play The Canvas: see the next chapter.</p>`, show: 1 },
    { id: 'files', t: 'Recording, patches, day and night', b: `<ul><li><b>Record</b> captures the master output. Click it again to save a 16-bit WAV.</li><li><b>Save</b> (Ctrl+S) writes a .json patch with every parameter, level, mute, sample setting, scene, morph and temperature. <b>Open</b> (Ctrl+O) loads one. Imported audio itself is not stored, so keep your sample files.</li><li><b>Night</b> or <b>Day</b> switches between the white gallery and the dark room. It starts from your system setting and remembers your choice.</li></ul>` },
    { id: 'play', t: 'Playing the painting', b: `<p>The Canvas is an instrument as well as a picture. Play it with the transport running, or on its own with the transport stopped. Hover any part of it and the label says what it plays.</p><table class="gb-t"><tr><td><b>Upper half</b></td><td>Tap for an arp note: the higher you tap, the higher the note. Drag for a run.</td></tr><tr><td><b>Lower half</b></td><td>Tap for a bass note; drag for a bassline.</td></tr><tr><td><b>Hold still</b></td><td>Anywhere in either half: the drone swells and opens up for as long as you hold.</td></tr><tr><td><b>The mobile</b></td><td>Tap a disc to ring its bell. Sweep across it to strum.</td></tr><tr><td><b>A corner</b></td><td>Fires that corner's sample slot: A on the left, B lower right, C at the bottom, D top left.</td></tr><tr><td><b>The squares</b></td><td>Move the harmony to the next chord now.</td></tr></table><p>Every note is snapped to the current scale, so nothing you tap is out of key. The marks land where you touch, and the recorder captures it all. On a touchscreen several fingers work at once. Double-click the painting's frame, not the canvas, for Stage.</p>`, show: 1 },
    { id: 'keys', t: 'Keyboard shortcuts', b: `<table class="gb-t gb-keys">${[['Space', 'Play / stop'], ['R', 'Chance'], ['H', 'Still (freeze patterns and harmony)'], ['V', 'Stage'], ['W', 'Switch the work: The Canvas or The Field'], ['G or ?', 'This guide'], ['1–4', 'Recall a scene'], ['Shift+1–4', 'Store a scene'], ['Ctrl+S / Ctrl+O', 'Save / open a patch'], ['Esc', 'Close the guide, editor or stage'], ['Enter', 'Type into a cell; audition in the editor'], ['Arrows', 'Step the focused cell, plate or line'], ['Delete', 'Reset the focused control']].map(([k, d]) => `<tr><td><kbd>${k}</kbd></td><td>${d}</td></tr>`).join('')}</table>` },
  ];

  const sheet = h('aside', 'guide', { hidden: '', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'guideTitle' });
  sheet.innerHTML = `<header class="gd-head"><div><div class="gd-kicker">Orrery, No. 1</div><h2 id="guideTitle" class="gd-title">A guide <em>to the instrument</em></h2></div>
      <div class="gd-acts"><button class="tb" id="gdTour">Take the tour</button><button class="tb" id="gdClose" aria-label="Close guide">Close</button></div></header>
    <nav class="gd-nav" aria-label="Chapters">${CH.map((c, i) => `<a href="#gd-${c.id}" data-i="${i}"><span>${['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'][i]}</span>${esc(c.t)}</a>`).join('')}</nav>
    <div class="gd-body" tabindex="0">${CH.map((c, i) => `<section id="gd-${c.id}" class="gd-ch"><h3><span>${['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'][i]}</span>${esc(c.t)}</h3>${c.b}${c.show !== undefined ? `<button class="lk gd-show" data-step="${c.show}">Show me <span class="ar" aria-hidden="true">→</span></button>` : ''}</section>`).join('')}</div>`;
  document.body.append(sheet);
  let guideOpen = false, guideOpener = null;
  function openGuide(chapter) {
    if (guideOpen) return;
    dismissWelcome();
    guideOpener = document.activeElement; guideOpen = true; sheet.hidden = false;
    document.body.classList.add('guide-open');
    requestAnimationFrame(() => { sheet.classList.add('show'); $('#gdClose', sheet).focus(); if (chapter) { const el = $(`#gd-${chapter}`, sheet); if (el) el.scrollIntoView(); } });
  }
  function closeGuide() {
    if (!guideOpen) return;
    guideOpen = false; sheet.classList.remove('show'); document.body.classList.remove('guide-open');
    setTimeout(() => { if (!guideOpen) sheet.hidden = true; }, 220);
    if (guideOpener && guideOpener.focus && guideOpener.isConnected && guideOpener !== document.body) guideOpener.focus();
    if (sheet.contains(document.activeElement)) document.activeElement.blur(); // never leave focus inside the closed sheet
  }
  $('#gdClose', sheet).addEventListener('click', closeGuide);
  $('#gdTour', sheet).addEventListener('click', () => startTour(0));
  sheet.querySelectorAll('.gd-nav a').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); const el = $(a.getAttribute('href'), sheet); el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); el.querySelector('h3').focus && el.querySelector('h3').setAttribute('tabindex', '-1'); el.querySelector('h3').focus({ preventScroll: true }); }));
  sheet.querySelectorAll('.gd-show').forEach((b) => b.addEventListener('click', () => startTour(+b.dataset.step)));
  sheet.addEventListener('keydown', (e) => {
    if (!guideOpen) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeGuide(); return; }
    if (e.key === 'Tab') { const f = [...sheet.querySelectorAll('button, a, [tabindex="0"]')].filter((x) => x.offsetParent !== null); const i = f.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); } }
    e.stopPropagation();
  });
  // highlight the chapter in view
  const body = $('.gd-body', sheet), links = [...sheet.querySelectorAll('.gd-nav a')];
  body.addEventListener('scroll', () => {
    let cur = 0; CH.forEach((c, i) => { if ($(`#gd-${c.id}`, sheet).offsetTop - body.offsetTop <= body.scrollTop + 40) cur = i; });
    links.forEach((a, i) => a.classList.toggle('on', i === cur));
  });
  links[0].classList.add('on');

  const gBtn = $('#guideBtn');
  gBtn.addEventListener('click', () => (guideOpen ? closeGuide() : openGuide()));
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((window.OrreryEditor && window.OrreryEditor.isOpen()) || touring) return;
    if (e.key === 'g' || e.key === 'G' || e.key === '?') { e.preventDefault(); guideOpen ? closeGuide() : openGuide(); }
  });

  /* ---------------- first-run welcome ---------------- */
  const welcome = h('div', 'welcome', { role: 'dialog', 'aria-labelledby': 'wcTitle', hidden: '' });
  welcome.innerHTML = `<div class="wc-title" id="wcTitle">New to <em>Orrery?</em></div><p>A one-minute tour shows you the score, the painting and the controls.</p><div class="wc-acts"><button class="tb small tc-next" id="wcTour">Take the tour</button><button class="tb small" id="wcLater">Not now</button></div>`;
  document.body.append(welcome);
  function dismissWelcome() { if (!welcome.hidden) { welcome.hidden = true; store.set('orrery-toured', '1'); } }
  $('#wcTour').addEventListener('click', () => startTour(0));
  $('#wcLater').addEventListener('click', () => { dismissWelcome(); UI.toast('The guide is always under Guide, or press G'); });
  if (!store.get('orrery-toured')) setTimeout(() => { welcome.hidden = false; }, 900);

  window.OrreryGuide = { open: openGuide, close: closeGuide, tour: startTour, isOpen: () => guideOpen || touring };
})();
