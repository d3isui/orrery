# Orrery

A self-playing generative modular synthesizer for Linux and Windows.

![The Canvas at night, on stage: colour fields, nested squares, tilted blocks, circles and a hanging mobile](docs/canvas-night.jpg)

It has 57 parameters, 8 levels, 4 sample slots, 4 scenes and no patch cables: every module is already wired to the others, the way a normalled modular case is. Press **Space** and it starts playing. Then you shape it.

## Run it

Download from the [latest release](https://github.com/d3isui/orrery/releases/latest).

| Platform | File | How |
|---|---|---|
| Linux (any distro) | `Orrery-2.3.0-x86_64.AppImage` | `chmod +x Orrery-*.AppImage && ./Orrery-*.AppImage` |
| Debian / Ubuntu | `orrery_2.3.0_amd64.deb` | `sudo apt install ./orrery_2.3.0_amd64.deb` |
| Windows 10/11 | `Orrery-Portable-2.3.0.exe` | Double-click it. Nothing gets installed. The build is unsigned, so SmartScreen may ask you to click **More info → Run anyway**. |

### From source

```bash
npm install
npm start                 # run in development
npm run dist:linux        # AppImage + .deb       → dist/
npm run dist:win          # portable .exe + .zip  → dist/
npm run dist:win-installer  # NSIS installer (run this on Windows, or on Linux with a working wine)
```

## Signal flow

```
CLOCK ─┬─► HARMONY ─┬─► DRONE ───┐
       │            ├─► BASS ────┤
       │            ├─► ARP ─────┼─► MIX (8 faders) ─┬─────────────► bus comp ─► limiter ─► out
       │            ├─► BELLS ───┤                   ├─► REVERB ──┘
       └────────────┴─► SAMPLER ─┘ (slots A–D)       └─► ECHO ─────┘
```

The Clock drives every voice. Harmony picks the chord, and every pitched voice follows it. Each channel sends a fixed amount to the reverb and echo, so pads and bells sit further back than the bass.

## The score

![The score by day: the painting and its label on the left, the staves on the right](docs/score-day.jpg)

There are no knobs. The window reads like a graphic score: the painting (visualizer) hangs on the left with a museum label under it, and on the right each part of the instrument is a stave.

| Stave | Plate (XY) | Cells |
|---|---|---|
| **Time** | Tempo × Swing *(after Agnes Martin)* | Density, Mutate, Human, Ratchet, Accent |
| **Key** | Color × Spread *(after Josef Albers)* | Scale, Root, Changes, Gravity, Transpose |
| **I Drone** | Tone × Drift *(after Mark Rothko)* | Detune, Swell, Shimmer, Wave, Breath |
| **II Bass** | Cutoff × Reso *(after Kazimir Malevich)* | Pattern, Glide, Drive, Octave, Sub |
| **III Arp** | Chance × Decay *(after Wassily Kandinsky)* | Rate, Length, Range, Direction, Octave |
| **IV Bells** | Index × Decay *(after Alexander Calder)* | Chance, Ratio, Height, Cluster, Spread |
| **V Samples** | Scatter × Grain *(after Henri Matisse)* | Chance, Pitch, Reverse, Stutter, Wobble |
| **VI Space** | Size × Reverb *(after James Turrell)* | Time, Echo, Damp, Duck, Tape, Master |

That's 57 parameters, 17 more than before.

### Three controls replace the knobs

- **Cell**: a label, a large serif number and a rule under it showing where the value sits. Drag sideways or up and down to scrub, holding Shift for fine control. Double-click (or press Enter) to type an exact value, like `120`, `35%`, `Bounce` or `300 ms`. Arrow keys and Page Up/Down step the value, Home/End jump to the ends, and Delete or Alt-click resets it.
- **Plate**: each stave's square artwork is an XY pad for its two most expressive parameters. Click or drag to place the point, or use the arrow keys (← → moves across, ↑ ↓ moves up). Both values are printed under the stave name. Plates only move while sound is playing.
- **Line**: the level at the end of each stave. Thick ink is the level and the colored hairline under it is the live meter. The dot is mute: filled means on, hollow means muted.

The strip between the cells and the line is a live graphic score of what each voice is playing: the drone as bands, bass hits as bars, the arp as dots and the bells as rings. Like everything else, it only moves with sound.

### New parameters

- **Ratchet**: chance of quick 2–4× rolls on arp notes and sample hits.
- **Accent**: how much louder the downbeats are.
- **Gravity**: how strongly chords pull back to the tonic.
- **Transpose**: shifts everything ±12 semitones.
- **Wave**: drone oscillator shape (saw, square, triangle, sine).
- **Breath**: slow volume swells on the drone.
- **Octave** (bass and arp): register shift.
- **Sub**: level of the bass sub-oscillator.
- **Direction**: arp pattern shape (walk, up, down, bounce, random).
- **Cluster**: chance a bell strike becomes a strummed chord.
- **Spread**: stereo width of the bells.
- **Stutter**: chance a sample hit repeats as 16th or 32nd notes.
- **Wobble**: random tape-like pitch drift on samples.
- **Damp**: darkens the reverb tail.
- **Duck**: sidechain, so the bass and slot A push the drone and reverb out of the way.
- **Tape**: wow, flutter, high cut and saturation on the whole mix.

### Chance and Temperature

**Chance** (R) rerolls the patch. **Temp**, right beside it, sets how far it may go, from 1 to 10:

| Temp | Name | What a roll does |
|---|---|---|
| 1–2 | Gentle | Small nudges inside each parameter's sweet spot. Tempo, scale and key never move |
| 3–4 | Safe | Roams the sweet spots. Scale may change from 3, and tempo from 4 (72–108 bpm). The key stays |
| 5–6 | Curious | Ranges widen. Key, arp octave and sample pitch may move. Bass octave joins at 6 |
| 7–8 | Bold | Most of every range is open. Transpose joins at 8 |
| 9–10 | Anything | Every value is possible, harsh ones included |

At Temp 6 and below, taste rules keep the mix balanced: the arp, bells and samples can't all be busy at once, bass resonance and drive can't both peak, reverb plus echo stays under 100%, and inharmonic bells keep a low index. Levels, mutes, samples, sound-editor settings and Master are never touched.

### Guide and tour

**Guide** (G) opens a booklet with every control and parameter explained, and **Take the tour** runs a one-minute spotlight tour of the interface. On first launch a small card offers the tour.

### Scenes

There are four scene slots under the painting. Click an empty scene to store the whole patch, and click a stored one to glide to it over the **Morph** time (Cut, or 1 to 16 bars). Shift-click (or arm **Store**) to overwrite a scene. Keys 1–4 recall scenes, and Shift+1–4 stores them. Scenes are saved in patches.

### Day and night

**Night** switches from the white gallery to the dark room. The first time you open the app it follows your system setting, and after that it remembers your choice.

## Sound editor (every voice)

All eight voices share one sound editor: Drone, Bass, Arp, Bells and samples A–D. Open it with **Sound →** on the Drone, Bass, Arp or Bells stave, or on a sample row (clicking a sample's name or waveform works too). The tabs at the top switch voices without closing it.

**Source.** Drone, Bass, Arp and Bells can each play their built-in synth or a sample. Every voice comes with a factory sample (Warm Pad, Round Bass, Felt, Kalimba), so switching works right away. Click **Import sample** to load your own file; the source switches to Sample automatically. Samples are treated as a C4 and pitched to the notes the voice plays, so use Tune and Fine to put them there. The Drone loops its sample over the trimmed region.

Each voice has these controls (all sliders):

| Group | Controls |
|---|---|
| **Envelope** | Attack, Decay, Sustain, Release. You can also drag the three dots on the envelope graph |
| **Filter** | LP / BP / HP, Cutoff, Resonance, with a live response curve |
| **Effects** | Drive (saturation), Crush (bitcrusher, 16 down to 3 bits), Chorus (stereo, two modulated delays), Echo send, Reverb send |
| **Mix & pitch** | Gain, Pan, Tune, Fine, Start, End (Tune through End apply when the source is a sample) |

Signal path for each voice: notes → filter → drive → crush → chorus → gain → pan → fader, plus the echo and reverb sends.

The stave parameters still play their part. Arp › Decay and Bells › Decay set how long each note is held before Release. Bass › Cutoff, Reso and Drive shape the bass, whether it's a synth or a sample. When the bells play a sample, Index controls brightness instead of FM depth.

**Audition** (or Enter) plays one note on the voice with every setting applied. **Reset** restores the voice's sound defaults and keeps the sample. Every setting is saved in patches.

The default bells are softer now: a 12 ms attack, a gentle low-pass at about 5 kHz, and a lower FM Index.

## The painting

Two works share the frame on the left. Press **W**, or the button that appears when you hover the painting, to switch. Your choice is remembered.

**Both works only move while sound is playing.** Motion runs on "audio time", so when you stop, the picture holds perfectly still.

### The Canvas (default, new in 2.2)

A modern painting that composes itself from the music. Each voice paints like the artist its stave is hung after:

| Stave | Artist | On the canvas |
|---|---|---|
| Time | Agnes Martin | A ruled pencil grid; the current step shades its column |
| Key | Josef Albers | Nested squares in the chord's colours |
| I Drone | Mark Rothko | Two soft colour fields that bloom and breathe with the pad |
| II Bass | Kazimir Malevich | A tilted block lands along a diagonal on every note |
| III Arp | Wassily Kandinsky | Circles placed by pitch and step, joined into a constellation |
| IV Bells | Alexander Calder | A hanging mobile; each bell swings its disc |
| V Samples | Henri Matisse | Paper cut-outs scattered from four corners, one per slot |
| VI Space | James Turrell | The light falling across the whole canvas |

Marks land wet, then dry into a paint layer that fades over about one to five bars (Reverb **Size** decides), so the canvas remembers recent music. By day it is pigment on cream paper; by night, glowing pigment on black. Switching theme or work starts a fresh canvas.

Every one of the 57 parameters changes something. Hover any control to read its effect on the museum label. Some examples:

| Parameter | On the canvas |
|---|---|
| Density / Mutate | Finer pencil grid / paint creeps and pencil lines break |
| Scale / Spread / Gravity | Two to four nested squares / how low the inner squares sit / the group sinks |
| Drone Wave | Edge brush: dragged (Saw), crisp (Square), soft (Triangle), hazy (Sine) |
| Bass Drive / Glide / Sub | More red and rougher blocks / a smear between blocks / a white-on-white shadow |
| Arp Direction / Length | How circles are joined (zigzag, line, dash, arc, ray) / when a run closes into a shape |
| Bells Ratio / Index | Round discs or metallic leaves / how many discs are coloured |
| Sampler Reverse | Reversed hits cut holes instead of adding shapes |
| Echo Time / Echo | A misregistered second print, its offset and strength |
| Duck / Tape | The light dims on bass hits / yellowed paper, grain and waver |

### Playing the painting (new in 2.3)

![A canvas played by hand with the transport stopped](docs/played.jpg)

The Canvas is also an instrument. Play it along with the transport or on its own while the transport is stopped. Hover any part and the label says what it plays.

| Where | Tap | Drag or hold |
|---|---|---|
| Upper half | An arp note; higher is higher | Drag for a run |
| Lower half | A bass note | Drag for a bassline |
| Either half | | Hold still: the drone swells and opens for as long as you hold |
| The mobile | Rings that disc's bell | Sweep across to strum |
| A corner | Fires its sample slot (A left, B lower right, C bottom, D top left) | |
| The squares | Moves to the next chord now | |

Notes snap to the current scale, the marks land where you touch, the recorder captures everything, and touchscreens take several fingers at once. Double-click the painting's **frame** (not the canvas) for Stage.

### The Field

The earlier visualizer: a WebGL feedback field of light around a chroma flower, with a bass ring, drone nebula, spectrum crown, bell ripples, arp comets, sample moons and a step ring.

Press **Stage** (or V, or double-click the painting's frame) to go full screen with a minimal HUD. Esc returns to the score. Both works respect your system's reduce-motion setting.

## Buttons and shortcuts

| Control | Shortcut | |
|---|---|---|
| Play / Stop | Space | |
| Chance | R | Rolls every parameter except Master and Transpose. Levels and samples stay as they are |
| Stage | V | Full-screen painting (Esc to exit; double-clicking the painting's frame also works) |
| Work | W | Switch the painting between The Canvas and The Field |
| Scenes | 1–4 | Recall a scene; Shift+1–4 stores one |
| Still | H | Freezes the patterns and the chord |
| Record | | Records the master output. Click again to stop and save a 16-bit WAV |
| Save patch | Ctrl+S | A JSON file with every parameter, level, mute, slot mode, sound setting and scene (it doesn't store the audio of the samples) |
| Open patch | Ctrl+O | |


## Tech

Electron 33, the Web Audio API and WebGL2, written in plain JavaScript with no frameworks. Type: Instrument Serif, Instrument Sans and JetBrains Mono, bundled, so the app works fully offline. Scheduling uses a lookahead clock (sample-accurate, 140 ms ahead). Recording uses an AudioWorklet.

## Licence

The code is under the [MIT Licence](LICENSE). The bundled fonts are under the SIL Open Font License 1.1; their licence texts are in [`src/fonts`](src/fonts).
