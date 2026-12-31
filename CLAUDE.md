# Semi-Conductor (personal fork) – notes for Claude Code

Fork of Google Creative Lab's archived Semi-Conductor (2018, Apache 2.0).
Goal: a conducting simulator in which the orchestra genuinely follows the conductor.

## Run
- `npm install` · `npm run fetch-samples` (once, ~55 MB string samples) · `npm run dev`
- Needs webcam + Chrome/Safari. PoseNet weights load at runtime from
  storage.googleapis.com/tfjs-models/weights/posenet/mobilenet_v1_075/ (online as of Oct 2026).

## Architecture (src/scripts)
- main.js – app state; wires modules together
- pose-controller.js – webcam → PoseNet → beats, free hand → tempo, alignment, volume, sections
- beat-detector.js – beat (ictus) detection, hand roles, tempo
- beat-pattern.js – which beat of the bar (4/4, 3/4, 2/4 templates); bar-alignment maths
- expression-hand.js – free hand: dynamics by movement, cues by pointing
- audio-player.js – Tone.js Transport plays song.json note by note via Samplers; bar alignment
- renderer.js / orchestra.js / posenet-renderer.js – DOM UI, PIXI orchestra, skeleton overlay
- config.js – all tuning constants (tempo limits, zones, smoothing)

## How conducting is interpreted (default `tempoMode: "ictus"`)
- **Hand roles (beat-detector.js):** found automatically – the hand with more beat strokes in
  the last 4 s beats time; the other only takes over with 3 more strokes. When the roles are
  set or change, the tempo is re-measured from that hand's own strokes.
- **Beats:** a beat = lowest point of a stroke (≥ 3.5 % of arm span deep, measured from the
  highest point of the last second; confirmed after a 1.5 % rebound), sub-frame interpolated.
  Frames are timed when captured, not after PoseNet (that would make every beat late).
  Tempo = average beat interval over one bar. Strokes sooner than 0.55 beat are strays; an
  evenly spaced run of "strays" is accepted as a faster tempo (escapes a half-tempo lock).
  **No strokes → tempo unchanged, music keeps playing.** Music starts on the 2nd beat.
- **Beat pattern (beat-pattern.js):** each beat's shape (sideways position, sideways travel,
  stroke depth; mirrored for a left beating hand) is matched against templates for 4/4
  (down–in–out–up), 3/4 and 2/4 over the last two bars. Locks after ~6–7 beats. Used to
  (a) show the beat number, (b) skip tempo updates from strokes that don't fit the expected
  beat, (c) decide "slower beat or missed beat?" and which beat follows a pause.
- **Bar alignment (audio-player.js alignToBeat, config `alignment`):** on each beat the music's
  bar position is compared with the conductor's beat; small offsets are corrected by playing up
  to 25 % faster/slower for one beat, offsets ≥ 0.75 beat jump by whole beats.
- **Free hand (expression-hand.js, config `expression`):** dynamics by movement – hand up =
  crescendo, down = diminuendo, still = keep (speed = line fit over 0.5 s; ignored below 0.05 or
  above 0.9 arm spans/s, so jitter and dropping the arm don't count; only while the hand is
  raised). Cues: elbow + wrist raised to shoulder height and held 250 ms = pointing; left /
  ahead / right picks high strings / everyone / low strings; the section comes in on the next beat.
- Screen: beat number, dynamics bar and cue text bottom right (renderer.js renderBeat etc.);
  a red frame flashes on each detected beat (posenet-renderer.js).
- `stopWhenStill` / `stopWhenPoseLost` (config.js) restore the old pause behaviour.
- `tempoMode: "speed"`: original 2018 method (tempo = wrist speed / arm span; volume = hand
  height; section = hand midpoint).
- Calibration = T-pose (arm span).

## Section timing (config.js `ensemble`)
- ensemble-timing.js: each section plays a few ms early/late. Offset = lag per section +
  fluctuation; sections correct towards each other (`listen`) and the beat (`follow`), more
  scatter after a rest. Lags are assumptions, to be tuned by ear. Slider "Section spread"
  (0-200 %) on the conducting page; 0 = all sections exactly together.
- sample-onset.js: after loading, every sample is shifted so it becomes audible after 15 ms
  (`sampleOnset`; false = as recorded). Raw samples differ by 5-165 ms.
- The offsets are relative to the music's clock, which bar alignment keeps on the conductor's beat.
- `npm test` checks scatter, note order, chords and sample alignment.

## Testing without a camera
`npm run simulate` (tools/simulate-conducting.mjs) runs the gesture modules on synthetic 2D
conducting (4/4, 3/4, 2/4; 15–20 fps; 4–8 px jitter; normal and small strokes; tempo changes;
a 4 s hold; a free hand doing crescendo / diminuendo / cues) and prints pattern accuracy,
tempo error, bar alignment and role/dynamics/cue results. Synthetic paths are a
simplification: real PoseNet noise and Frank's movements still need a camera trial.
Known weak spot: holding still with heavy jitter can create a phantom beat; after a pause
the bar count may then be off until it re-locks (~4 beats).

## Planned improvements
1. Real-camera trial: tune `beats`, `expression`, `alignment` in config.js.
2. Replace PoseNet (tfjs 0.13) with MediaPipe hand/pose landmarker (palm direction, fingers).
3. Expression / phrasing from the free hand (beyond loud/soft); stroke size as dynamics.
4. More instruments / full-orchestra pieces (MIDI → JSON via https://tonejs.github.io/Midi/).
5. Tutorial GIFs still show the 2018 gestures (texts are updated).

## Gotchas found while reviving it (Oct 2026)
- Original Parcel 1 build is dead on current Node (deasync); now Vite 5 (vite.config.mjs).
- Tone.js must be 13.8.x: 13.3 crashes in current Chrome (AudioContext.listener read-only).
  Do NOT jump to Tone 14+ without porting (default export, Tone.Master, Sampler signature changed).
  13.8 Sampler only accepts the positional form `new Tone.Sampler(urls, onload, baseUrl)`.
- pixi.js 4 needs Node's `url` module → `url` npm package + alias in vite.config.mjs.
- Audio context is resumed on the start click (main.js startCalibration) – browsers require a gesture.
- Sample file names must not contain "#": Vite's static server returns index.html instead.
  fetch-samples stores sharps as "S" (a#3 → aS3).
- main.js and other files use CRLF line endings – preserve them when editing.
- Google Analytics snippet removed from index.html.
- Camera: request the camera's native widescreen picture (ideal 1280x720) and set the display
  height from its real aspect ratio (renderer.js fitDisplayToCamera, 800px wide). Asking for
  600x500 made the browser crop the sides of a 16:9 Mac camera (~1/3 of the width lost), so
  the conductor had to stand much further back for the T-pose. Hand zones in config.js are
  now fractions of the image width; video sizes in the SCSS come from --video-width/--video-height.
