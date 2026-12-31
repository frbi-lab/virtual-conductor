# Semi-Conductor (personal fork) – notes for Claude Code

Fork of Google Creative Lab's archived Semi-Conductor (2018, Apache 2.0).
Goal: a conducting simulator in which the orchestra genuinely follows the conductor.

## Run
- `npm install` · `npm run fetch-samples` (once, ~55 MB string samples) · `npm run dev`
- Needs webcam + Chrome/Safari. PoseNet weights load at runtime from
  storage.googleapis.com/tfjs-models/weights/posenet/mobilenet_v1_075/ (online as of Oct 2026).

## Architecture (src/scripts)
- main.js – app state; wires modules together
- pose-controller.js – webcam → PoseNet → tempo, volume, section, stop
- audio-player.js – Tone.js Transport plays song.json note by note via Samplers
- renderer.js / orchestra.js / posenet-renderer.js – DOM UI, PIXI orchestra, skeleton overlay
- config.js – all tuning constants (tempo limits, zones, smoothing)

## How conducting is interpreted
- **Tempo (default `tempoMode: "ictus"`, src/scripts/beat-detector.js):** follows the raw
  height of both wrists; the more active wrist conducts. A beat = lowest point of a stroke
  (stroke ≥ 5 % of arm span deep, confirmed after the hand rises 1.5 %), timed with
  sub-frame interpolation. Tempo = average beat interval over one bar (beats per bar from
  the song's time signature), which cancels the different stroke shapes of beats 1–4.
  Missed beats (~2×/3× interval) are corrected; a big tempo jump needs a second
  confirming beat. **No strokes → tempo unchanged, music keeps playing.** After a pause
  longer than 4 beats, the next two beats measure a fresh tempo.
- Music starts on the 2nd detected beat (first one that defines a tempo), like an upbeat.
- A red frame flashes on each detected beat (posenet-renderer.js) – useful for tuning.
- `stopWhenStill` / `stopWhenPoseLost` (config.js) restore the old pause behaviour.
- `tempoMode: "speed"`: original 2018 method (tempo = wrist speed / arm span).
- Volume = height of the higher hand. Sections = horizontal hand midpoint (3 zones).
- Calibration = T-pose (arm span).

## Section timing (config.js `ensemble`)
- ensemble-timing.js: each section plays a few ms early/late. Offset = lag per section +
  fluctuation; sections correct towards each other (`listen`) and the beat (`follow`), more
  scatter after a rest. Lags are assumptions, to be tuned by ear. Slider "Section spread"
  (0-200 %) on the conducting page; 0 = all sections exactly together.
- sample-onset.js: after loading, every sample is shifted so it becomes audible after 15 ms
  (`sampleOnset`; false = as recorded). Raw samples differ by 5-165 ms.
- The offsets are relative to the music's own clock, not yet to the conductor's beat (see
  phase alignment below).
- `npm test` checks scatter, note order, chords and sample alignment.

## Testing the beat detector without a camera
Simulated conducting tests (vite-node) were used to choose the defaults in config.js `beats`:
steady-tempo error ≤ ~3 % at 15–20 fps with 4–8 px tracking noise; ritardando followed with
~half a bar lag. Not yet validated against real webcam tracking.

## Planned improvements
1. Replace PoseNet (tfjs 0.13) with MediaPipe hand/pose landmarker.
2. Phase alignment: let the music land on the detected beat, not just match its tempo.
3. More instruments / full-orchestra pieces (MIDI → JSON via https://tonejs.github.io/Midi/).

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
