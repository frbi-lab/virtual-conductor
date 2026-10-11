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

## How conducting is interpreted today (main weakness)
- Tempo = speed of the more active wrist (5 samples, 50 ms apart, every cycle),
  divided by 40 % of calibrated arm span → BPM, clamped 40–200, smoothed 0.8.
  No beat/ictus detection: a big slow legato beat reads as fast.
- Volume = height of the higher hand. Sections = horizontal hand midpoint (3 zones).
- Stop = both wrists still for ~40 % of a beat. Calibration = T-pose.

## Planned improvements
1. Replace PoseNet (tfjs 0.13) with MediaPipe hand/pose landmarker.
2. Ictus detection: find the lowest point of each beat stroke, tempo from inter-beat interval.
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
