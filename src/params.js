/* ORRERY — control map
 * 8 modules × 5 knobs = 40 knobs. 8 mixer faders. 4 sample slots.
 * Everything is pre-patched ("normalled"), like a modular with the cables already in.
 */
(function () {
  const pct = (v) => `${Math.round(v * 100)}%`;
  const ms = (s) => (s < 1 ? `${Math.round(s * 1000)}ms` : `${s.toFixed(2)}s`);
  const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

  const SCALES = [
    { name: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
    { name: 'Minor', steps: [0, 2, 3, 5, 7, 8, 10] },
    { name: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
    { name: 'Phrygian', steps: [0, 1, 3, 5, 7, 8, 10] },
    { name: 'Lydian', steps: [0, 2, 4, 6, 7, 9, 11] },
    { name: 'Mixolyd.', steps: [0, 2, 4, 5, 7, 9, 10] },
    { name: 'Pent. Maj', steps: [0, 2, 4, 7, 9] },
    { name: 'Pent. Min', steps: [0, 3, 5, 7, 10] },
    { name: 'Hirajoshi', steps: [0, 2, 3, 7, 8] },
    { name: 'Whole', steps: [0, 2, 4, 6, 8, 10] },
  ];

  const PROGRESS = [
    { name: 'Static', bars: 0 },
    { name: '16 bars', bars: 16 },
    { name: '8 bars', bars: 8 },
    { name: '4 bars', bars: 4 },
    { name: '2 bars', bars: 2 },
    { name: '1 bar', bars: 1 },
  ];

  const ARP_RATES = [
    { name: '1/32', div: 1 },
    { name: '1/16', div: 2 },
    { name: '1/8', div: 4 },
    { name: '3/16', div: 6 },
    { name: '1/4', div: 8 },
  ];

  const FM_RATIOS = [0.5, 1, 1.414, 2, 2.76, 3, 3.5, 4, 5.4, 7];

  const DELAY_TIMES = [
    { name: '1/16', steps: 1 },
    { name: '1/8', steps: 2 },
    { name: '3/16', steps: 3 },
    { name: '1/4', steps: 4 },
    { name: '3/8', steps: 6 },
    { name: '1/2', steps: 8 },
  ];

  // Knob definition: id, label, desc, def (default), min/max (continuous) OR options (discrete), fmt, big, bipolar
  const MODULES = [
    {
      id: 'clock', name: 'Clock', hue: '#CBD5E1', plate: ['tempo', 'swing'], art: 'after Agnes Martin',
      knobs: [
        { id: 'tempo', label: 'Tempo', big: true, min: 30, max: 180, def: 84, step: 1, fmt: (v) => `${Math.round(v)}`, desc: 'Master tempo in BPM. Every module is clocked from here.' },
        { id: 'swing', label: 'Swing', def: 0.12, fmt: pct, desc: 'Pushes every other 16th late for a looser, shuffled groove.' },
        { id: 'density', label: 'Density', def: 0.5, fmt: pct, desc: 'Global probability multiplier. Left thins everything out, right fills it in.' },
        { id: 'mutate', label: 'Mutate', def: 0.35, fmt: pct, desc: 'Chance each bar that patterns rewrite a few of their own steps.' },
        { id: 'humanize', label: 'Human', def: 0.25, fmt: pct, desc: 'Random timing and velocity drift, so nothing lands exactly on the grid.' },
        { id: 'ratchet', label: 'Ratchet', def: 0.1, fmt: pct, isNew: true, desc: 'Chance an arp note or sample hit rolls into a quick burst of 2–4 repeats.' },
        { id: 'accent', label: 'Accent', def: 0.45, fmt: pct, isNew: true, desc: 'How much louder the downbeats are than the offbeats.' },
      ],
    },
    {
      id: 'harmony', name: 'Harmony', hue: '#A5B4FC', plate: ['color', 'spread'], art: 'after Josef Albers',
      knobs: [
        { id: 'scale', label: 'Scale', big: true, options: SCALES.map((s) => s.name), def: 2, desc: 'The scale every voice draws its notes from.' },
        { id: 'root', label: 'Root', options: NOTE_NAMES, def: 2, desc: 'Key center of the whole patch.' },
        { id: 'progress', label: 'Changes', options: PROGRESS.map((p) => p.name), def: 3, desc: 'How often the chord moves. Static holds one chord forever.' },
        { id: 'spread', label: 'Spread', def: 0.45, fmt: pct, desc: 'Voicing width. Close clusters on the left, wide open chords on the right.' },
        { id: 'color', label: 'Color', def: 0.5, fmt: pct, desc: 'Chord extensions: triads → sevenths → ninths and suspensions.' },
        { id: 'gravity', label: 'Gravity', def: 0.4, fmt: pct, isNew: true, desc: 'How strongly the chords pull back home to the tonic.' },
        { id: 'transpose', label: 'Transpose', min: -12, max: 12, step: 1, def: 0, bipolar: true, isNew: true, fmt: (v) => `${v > 0 ? '+' : ''}${Math.round(v)} st`, desc: 'Shifts every pitched voice up or down, in semitones.' },
      ],
    },
    {
      id: 'drone', name: 'Drone', hue: '#7DD3FC', voice: 0, plate: ['droneTone', 'droneDrift'], art: 'after Mark Rothko',
      knobs: [
        { id: 'droneTone', label: 'Tone', big: true, def: 0.4, fmt: pct, desc: 'Low-pass cutoff of the pad. Dark and warm to bright and buzzy.' },
        { id: 'droneDetune', label: 'Detune', def: 0.35, fmt: pct, desc: 'Spread between the twin oscillators in each drone voice.' },
        { id: 'droneDrift', label: 'Drift', def: 0.4, fmt: pct, desc: 'Slow LFO and random wander on the filter and pitch.' },
        { id: 'droneSwell', label: 'Swell', def: 0.55, fmt: pct, desc: 'How slowly the pad glides into each new chord.' },
        { id: 'droneShimmer', label: 'Shimmer', def: 0.25, fmt: pct, desc: 'Adds a soft sine layer an octave and a fifth above.' },
        { id: 'droneWave', label: 'Wave', options: ['Saw', 'Square', 'Triangle', 'Sine'], def: 0, isNew: true, desc: 'Oscillator shape of the synth drone: rich saw, hollow square, soft triangle or pure sine.' },
        { id: 'droneBreath', label: 'Breath', def: 0.15, fmt: pct, isNew: true, desc: 'Slow swells in volume, like breathing.' },
      ],
    },
    {
      id: 'bass', name: 'Bass', hue: '#F9A8D4', voice: 1, plate: ['bassCutoff', 'bassReso'], art: 'after Kazimir Malevich',
      knobs: [
        { id: 'bassPattern', label: 'Pattern', big: true, def: 0.3, fmt: (v) => `${Math.round(1 + v * 11)}/16`, desc: 'Euclidean density: how many hits are spread evenly across the bar.' },
        { id: 'bassCutoff', label: 'Cutoff', def: 0.35, fmt: pct, desc: 'Filter cutoff for the bass line.' },
        { id: 'bassReso', label: 'Reso', def: 0.3, fmt: pct, desc: 'Filter resonance. High settings get squelchy.' },
        { id: 'bassGlide', label: 'Glide', def: 0.2, fmt: pct, desc: 'Portamento time between bass notes.' },
        { id: 'bassDrive', label: 'Drive', def: 0.25, fmt: pct, desc: 'Saturation after the filter.' },
        { id: 'bassOct', label: 'Octave', min: -1, max: 1, step: 1, def: 0, bipolar: true, isNew: true, fmt: (v) => `${v > 0 ? '+' : ''}${Math.round(v)}`, desc: 'Drops the bass an octave or lifts it.' },
        { id: 'bassSub', label: 'Sub', def: 0.7, fmt: pct, isNew: true, desc: 'Level of the sine an octave below the synth bass.' },
      ],
    },
    {
      id: 'arp', name: 'Arp', hue: '#FCD34D', voice: 2, plate: ['arpChance', 'arpDecay'], art: 'after Wassily Kandinsky',
      knobs: [
        { id: 'arpChance', label: 'Chance', big: true, def: 0.5, fmt: pct, desc: 'Probability that each arp step actually plays.' },
        { id: 'arpRate', label: 'Rate', options: ARP_RATES.map((r) => r.name), def: 2, desc: 'Arp clock division.' },
        { id: 'arpLength', label: 'Length', min: 2, max: 16, step: 1, def: 7, fmt: (v) => `${Math.round(v)} steps`, desc: 'Loop length in steps. Odd lengths drift against the bar.' },
        { id: 'arpRange', label: 'Range', min: 1, max: 4, step: 1, def: 2, fmt: (v) => `${Math.round(v)} oct`, desc: 'How many octaves the arp walks across.' },
        { id: 'arpDecay', label: 'Decay', def: 0.35, fmt: pct, desc: 'Note length, from plucked to sustained.' },
        { id: 'arpDir', label: 'Direction', options: ['Walk', 'Up', 'Down', 'Bounce', 'Random'], def: 0, isNew: true, desc: 'Shape of the pattern: a wandering walk, straight up or down, bouncing, or random.' },
        { id: 'arpOct', label: 'Octave', min: -1, max: 2, step: 1, def: 0, bipolar: true, isNew: true, fmt: (v) => `${v > 0 ? '+' : ''}${Math.round(v)}`, desc: 'Register shift for the whole arp.' },
      ],
    },
    {
      id: 'bells', name: 'Bells', hue: '#5EEAD4', voice: 3, plate: ['bellIndex', 'bellDecay'], art: 'after Alexander Calder',
      knobs: [
        { id: 'bellChance', label: 'Chance', big: true, def: 0.35, fmt: pct, desc: 'How often a bell strikes. Sparse to busy.' },
        { id: 'bellRatio', label: 'Ratio', options: FM_RATIOS.map((r) => `${r}`), def: 4, desc: 'FM modulator ratio. Non-integers sound metallic and bell-like. No effect when the bells play a sample.' },
        { id: 'bellIndex', label: 'Index', def: 0.28, fmt: pct, desc: 'FM depth: pure sine to clangorous. With a sample source, this sets brightness instead.' },
        { id: 'bellDecay', label: 'Decay', def: 0.5, fmt: pct, desc: 'Ring-out time of each strike.' },
        { id: 'bellHeight', label: 'Height', min: 3, max: 7, step: 1, def: 5, fmt: (v) => `oct ${Math.round(v)}`, desc: 'Register the bells play in.' },
        { id: 'bellCluster', label: 'Cluster', def: 0.15, fmt: pct, isNew: true, desc: 'Chance a strike becomes a quick strummed chord of 2–3 notes.' },
        { id: 'bellSpread', label: 'Spread', def: 0.7, fmt: pct, isNew: true, desc: 'Stereo width of the bell strikes.' },
      ],
    },
    {
      id: 'sampler', name: 'Samples', hue: '#FDBA74', plate: ['smpScatter', 'smpGrain'], art: 'after Henri Matisse',
      knobs: [
        { id: 'smpChance', label: 'Chance', big: true, def: 0.5, fmt: pct, desc: 'Trigger density for all four sample slots.' },
        { id: 'smpPitch', label: 'Pitch', min: -24, max: 24, step: 1, def: 0, bipolar: true, fmt: (v) => `${v > 0 ? '+' : ''}${Math.round(v)} st`, desc: 'Transposes every sample, in semitones.' },
        { id: 'smpScatter', label: 'Scatter', def: 0.35, fmt: pct, desc: 'Randomizes where in the sample playback starts.' },
        { id: 'smpReverse', label: 'Reverse', def: 0.15, fmt: pct, desc: 'Chance that any given trigger plays backwards.' },
        { id: 'smpGrain', label: 'Grain', def: 0.4, fmt: pct, desc: 'Slice / grain length, from tiny clicks to long phrases.' },
        { id: 'smpStutter', label: 'Stutter', def: 0.08, fmt: pct, isNew: true, desc: 'Chance a Hit or Chop trigger machine-guns into 16th or 32nd repeats.' },
        { id: 'smpWobble', label: 'Wobble', def: 0.1, fmt: pct, isNew: true, desc: 'Random pitch drift on each trigger, like old tape.' },
      ],
    },
    {
      id: 'space', name: 'Space', hue: '#C4B5FD', plate: ['verbSize', 'verbMix'], art: 'after James Turrell',
      knobs: [
        { id: 'verbMix', label: 'Reverb', big: true, def: 0.4, fmt: pct, desc: 'Reverb return level.' },
        { id: 'verbSize', label: 'Size', def: 0.6, fmt: (v) => `${(1 + v * 9).toFixed(1)}s`, desc: 'Reverb tail length, from room to cathedral.' },
        { id: 'echoTime', label: 'Time', options: DELAY_TIMES.map((d) => d.name), def: 2, desc: 'Ping-pong delay time, synced to tempo.' },
        { id: 'echoMix', label: 'Echo', def: 0.3, fmt: pct, desc: 'Delay level and feedback together.' },
        { id: 'verbDamp', label: 'Damp', def: 0.45, fmt: pct, isNew: true, desc: 'Darkens the reverb tail. Low is bright and airy, high is warm and distant.' },
        { id: 'duck', label: 'Duck', def: 0.2, fmt: pct, isNew: true, desc: 'Sidechain: the bass and slot A push the drone and reverb out of the way, so the mix breathes.' },
        { id: 'tape', label: 'Tape', def: 0.15, fmt: pct, isNew: true, desc: 'Wow, flutter, a little high cut and soft saturation on the whole mix.' },
        { id: 'master', label: 'Master', def: 0.75, fmt: (v) => { if (v <= 0.001) return '−∞'; const db = 20 * Math.log10(v * 1.333); return `${Math.abs(db) < 0.05 ? '0.0' : db.toFixed(1)} dB`; }, desc: 'Output level after the bus compressor.' },
      ],
    },
  ];

  const CHANNELS = [
    { id: 'drone', name: 'Drone', hue: '#7DD3FC' },
    { id: 'bass', name: 'Bass', hue: '#F9A8D4' },
    { id: 'arp', name: 'Arp', hue: '#FCD34D' },
    { id: 'bells', name: 'Bells', hue: '#5EEAD4' },
    { id: 'a', name: 'Smp A', hue: '#FDBA74' },
    { id: 'b', name: 'Smp B', hue: '#FCA5A5' },
    { id: 'c', name: 'Smp C', hue: '#D8B4FE' },
    { id: 'd', name: 'Smp D', hue: '#86EFAC' },
  ];
  const FADER_DEFAULTS = [0.68, 0.72, 0.62, 0.56, 0.7, 0.55, 0.6, 0.55];

  const SAMPLE_MODES = [
    { id: 'hit', name: 'Hit', desc: 'Euclidean one-shots locked to the grid.' },
    { id: 'chop', name: 'Chop', desc: 'Random 16th-note slices cut from the sample.' },
    { id: 'grain', name: 'Grain', desc: 'A continuous cloud of tiny, scattered grains.' },
    { id: 'tone', name: 'Tone', desc: 'Played melodically on the current chord (assumes the sample is in C).' },
  ];
  const SLOT_DEFAULT_MODES = ['hit', 'hit', 'grain', 'tone'];

  // How each knob shows up in the visualizer
  // what each parameter does to The Canvas (the default work); VIS_FIELD describes The Field
  const VIS = {
    tempo: 'Sets how fast the paint dries, so the canvas always remembers the same number of bars.',
    swing: 'Nudges every other pencil column, and every other bass block, off the beat.',
    density: 'Rules the pencil grid finer or wider, and drops more cut-outs on each sample hit.',
    mutate: 'Lets the wet paint creep and drift, and breaks gaps into the pencil lines.',
    humanize: 'Puts a tremor in the pencil lines and loosens where the circles land.',
    ratchet: 'Doubles some pencil lines and gives some circles a second ring.',
    accent: 'Presses the pencil harder on accented steps and enlarges accented blocks.',
    scale: 'Sets how many squares nest in the Albers group: two, three or four.',
    root: 'Turns the whole palette around the colour wheel.',
    progress: 'How often the squares and fields take on a new chord, and how slowly the colours blend.',
    spread: 'How far the inner squares sit below centre, the way Albers hung them.',
    color: 'The saturation and range of every colour on the canvas.',
    gravity: 'Sinks the square group lower on the canvas.',
    transpose: 'Nudges every hue and raises or lowers the squares.',
    droneTone: 'How luminous the two colour fields are.',
    droneDetune: 'Prints each colour field twice, slightly off register.',
    droneDrift: 'How fast the soft edges of the fields wander.',
    droneSwell: 'How slowly the fields bloom in and fade away.',
    droneShimmer: 'Scatters glints across the fields.',
    droneWave: 'The brush on the field edges: dragged for Saw, crisp for Square, soft for Triangle, hazy for Sine.',
    droneBreath: 'Makes the border between the two fields rise and fall.',
    bassPattern: 'More notes in the pattern make slimmer blocks.',
    bassCutoff: 'A closed filter fades the blocks toward the paper; open it for full colour.',
    bassReso: 'Rules a thin ink stripe beside each block.',
    bassGlide: 'Drags a tapering smear from one block to the next.',
    bassDrive: 'More red blocks, with rougher edges.',
    bassOct: 'Raises or lowers the diagonal the blocks fall along.',
    bassSub: 'Puts a pale square shadow behind each block, white on white.',
    arpChance: 'More notes, more circles in the constellation.',
    arpRate: 'Faster rates paint smaller circles.',
    arpLength: 'Every this many notes, the line closes into a shape.',
    arpRange: 'How far the circles spread up the canvas.',
    arpDecay: 'The size of the soft halo around each circle.',
    arpDir: 'How circles are joined: zigzags for Walk, lines for Up, dashes for Down, arcs for Bounce, rays for Random.',
    arpOct: 'Lifts or lowers the whole constellation.',
    bellChance: 'How many discs hang on the mobile, four to eight.',
    bellRatio: 'Whole-number ratios hang round discs; metallic ratios hang leaves.',
    bellIndex: 'How many discs are red, blue and yellow instead of black.',
    bellDecay: 'How long the mobile keeps swinging after a strike.',
    bellHeight: 'How low the mobile hangs.',
    bellCluster: 'A strike also swings the neighbouring arms.',
    bellSpread: 'How far the arms of the mobile reach.',
    smpChance: 'How many cut-outs fall on each hit.',
    smpPitch: 'Lower pitch, bigger cut-outs.',
    smpScatter: 'How far the cut-outs land from their corner.',
    smpReverse: 'Reversed hits cut holes in the paint instead of adding shapes.',
    smpGrain: 'More grains, more confetti from slots in Grain mode.',
    smpStutter: 'Repeats a cut-out two or three times in a row.',
    smpWobble: 'Wobblier, more twisted shapes.',
    verbMix: 'How bright the light in the room is.',
    verbSize: 'The size of the light, and how many bars the paint lasts.',
    echoTime: 'How far the misprinted echo copy sits from the original.',
    echoMix: 'How strongly the echo copy prints.',
    verbDamp: 'Softens and warms the light.',
    duck: 'Dims the light each time the bass hits.',
    tape: 'Yellows the paper and adds grain and a slight waver.',
    master: 'How densely the paint covers the canvas.',
  };
  const VIS_FIELD = {
    tempo: 'Spins the step ring and the sample moons faster or slower.',
    swing: 'Pushes the odd ticks of the step ring late and stretches the moon orbit into an ellipse.',
    density: 'Adds stars to the field and more particles to every burst.',
    mutate: 'Stirs turbulence into the light trails.',
    humanize: 'Wobbles particle positions and makes stars twinkle unevenly.',
    scale: 'Redraws the scale dial around the core.',
    root: 'Rotates the whole palette around the color wheel.',
    progress: 'Sets how big the shockwave is when the chord changes.',
    spread: 'Zooms the whole system in or out.',
    color: 'From one hue to a full spectrum, and from muted to saturated.',
    droneTone: 'Size of the nebula clouds and how much they bloom.',
    droneDetune: 'Splits the image into red and blue fringes while the pad plays.',
    droneDrift: 'How fast the nebula clouds drift.',
    droneSwell: 'How slowly the nebula brightens and fades.',
    droneShimmer: 'Sprinkles twinkling dust inside the nebula.',
    bassPattern: 'Number of lobes the bass ring ripples into.',
    bassCutoff: 'Thin and crisp bass ring, or wide and soft.',
    bassReso: 'How long the bass ring keeps ringing after a hit.',
    bassGlide: 'How smoothly the ring slides between bass notes.',
    bassDrive: 'Bass hits shake and warp the whole picture.',
    arpChance: 'Length of the comet tails.',
    arpRate: 'How fast the comets fly around their orbit.',
    arpLength: 'How many recent notes join into a constellation.',
    arpRange: 'How far out the comets reach.',
    arpDecay: 'How long each comet lives.',
    bellChance: 'Brightness of the bell ripples.',
    bellRatio: 'Number of petals in each ripple.',
    bellIndex: 'How wavy each ripple edge gets, like FM depth.',
    bellDecay: 'How far and how long the ripples travel.',
    bellHeight: 'Which orbit the ripples are born on.',
    smpChance: 'Particles per sample burst.',
    smpPitch: 'Particle size: lower pitch, bigger particles.',
    smpScatter: 'How wide each burst sprays.',
    smpReverse: 'Reversed hits implode instead of explode, and bursts swirl.',
    smpGrain: 'Streak length of every particle.',
    verbMix: 'How long the light trails persist.',
    verbSize: 'Trails expand outward. Big rooms give hyperspace streaks.',
    echoTime: 'Rotation of the trails each frame.',
    echoMix: 'Strength of the counter-rotating echo copies.',
    master: 'Overall exposure.',
    ratchet: 'Rolls show up as quick double sparks and stuttering bursts.',
    accent: 'Downbeat ticks on the step ring glow brighter.',
    gravity: 'The core of the painting glows warmer when the harmony is home.',
    transpose: 'The chroma flower turns as every note shifts.',
    droneWave: 'Nebula edges: soft for sine, crisp for square.',
    droneBreath: 'The nebula breathes in and out with it.',
    bassOct: 'The bass ring grows for low octaves and shrinks for high ones.',
    bassSub: 'A soft halo around the bass ring.',
    arpDir: 'Comets fly clockwise for Up, counter-clockwise for Down, both ways for Bounce.',
    arpOct: 'Pushes the comets to outer or inner orbits.',
    bellCluster: 'Strikes bloom into clusters of ripples.',
    bellSpread: 'Ripples scatter wider around their notes.',
    smpStutter: 'Bursts repeat in rapid trains.',
    smpWobble: 'Particle colors drift off-hue.',
    verbDamp: 'The glow turns warmer and softer.',
    duck: 'The nebula dims on every bass hit, so the painting breathes.',
    tape: 'Film grain and a slight wobble in the trails.',
  };


  // Chance + Temperature. For each parameter: a "safe" sweet spot (value range, or allowed option indices)
  // and the temperature below which Chance leaves it alone. Temperature 1 stays inside the sweet spots and only
  // nudges; temperature 10 can land anywhere in the full range.
  const CHANCE = {
    tempo: { safe: [72, 108], lock: 4 }, swing: { safe: [0, 0.3] }, density: { safe: [0.35, 0.65] }, mutate: { safe: [0.15, 0.5] },
    humanize: { safe: [0.1, 0.4] }, ratchet: { safe: [0, 0.15] }, accent: { safe: [0.3, 0.6] },
    scale: { safeOpts: [0, 1, 2, 4, 5, 6, 7], lock: 3 }, root: { lock: 5 }, progress: { safeOpts: [2, 3, 4] },
    spread: { safe: [0.3, 0.7] }, color: { safe: [0.3, 0.7] }, gravity: { safe: [0.3, 0.7] }, transpose: { safe: [0, 0], lock: 8 },
    droneTone: { safe: [0.25, 0.6] }, droneDetune: { safe: [0.15, 0.45] }, droneDrift: { safe: [0.2, 0.6] }, droneSwell: { safe: [0.35, 0.8] },
    droneShimmer: { safe: [0.1, 0.45] }, droneWave: { safeOpts: [0, 2, 3] }, droneBreath: { safe: [0, 0.35] },
    bassPattern: { safe: [0.15, 0.5] }, bassCutoff: { safe: [0.2, 0.5] }, bassReso: { safe: [0.1, 0.4] }, bassGlide: { safe: [0, 0.35] },
    bassDrive: { safe: [0.1, 0.4] }, bassOct: { safe: [0, 0], lock: 6 }, bassSub: { safe: [0.5, 0.85] },
    arpChance: { safe: [0.3, 0.65] }, arpRate: { safeOpts: [1, 2, 3] }, arpLength: { safe: [5, 12] }, arpRange: { safe: [1, 3] },
    arpDecay: { safe: [0.2, 0.5] }, arpDir: { safeOpts: [0, 1, 3] }, arpOct: { safe: [0, 0], lock: 5 },
    bellChance: { safe: [0.2, 0.5] }, bellRatio: { safeOpts: [1, 3, 5, 7] }, bellIndex: { safe: [0.1, 0.35] }, bellDecay: { safe: [0.3, 0.7] },
    bellHeight: { safe: [4, 6] }, bellCluster: { safe: [0, 0.25] }, bellSpread: { safe: [0.4, 0.9] },
    smpChance: { safe: [0.3, 0.6] }, smpPitch: { safe: [0, 0], lock: 5 }, smpScatter: { safe: [0.1, 0.5] }, smpReverse: { safe: [0, 0.25] },
    smpGrain: { safe: [0.2, 0.6] }, smpStutter: { safe: [0, 0.15] }, smpWobble: { safe: [0, 0.2] },
    verbMix: { safe: [0.25, 0.55] }, verbSize: { safe: [0.3, 0.75] }, echoTime: { safeOpts: [1, 2, 3, 4] }, echoMix: { safe: [0.15, 0.45] },
    verbDamp: { safe: [0.3, 0.7] }, duck: { safe: [0.1, 0.4] }, tape: { safe: [0, 0.3] }, master: { lock: 99 },
  };
  const TEMP_WORDS = ['', 'Gentle', 'Gentle', 'Safe', 'Safe', 'Curious', 'Curious', 'Bold', 'Bold', 'Wild', 'Anything'];

  window.ORRERY_DEFS = {
    MODULES, CHANNELS, FADER_DEFAULTS, SAMPLE_MODES, SLOT_DEFAULT_MODES,
    SCALES, PROGRESS, ARP_RATES, FM_RATIOS, DELAY_TIMES, NOTE_NAMES, ms, VIS, VIS_FIELD, CHANCE, TEMP_WORDS,
  };
})();
