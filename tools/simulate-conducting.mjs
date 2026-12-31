// Simulated conducting tests for the gesture modules (no camera needed).
// Usage: npm run simulate
//
// Generates synthetic 2D wrist paths for a 4/4 (or 3/4, 2/4) beat pattern with
// camera timing jitter and tracking noise, feeds them through the same modules
// the app uses, and reports pattern recognition, tempo, bar alignment, hand
// roles, dynamics and cues. The paths are a simplification of real conducting:
// treat the numbers as a regression check, not as proof it works on camera.

import BeatDetector from '../src/scripts/beat-detector.js';
import ExpressionHand from '../src/scripts/expression-hand.js';
import { alignmentTempo } from '../src/scripts/beat-pattern.js';
import config from '../src/config.js';

// Beat shapes (arm spans, conductor's view: +x = right, +y = down).
// ictus = where each beat lands, top = high point before the NEXT beat.
const SHAPES = {
  4: { ictus: [[0, 0], [-0.16, 0], [0.2, 0], [0.04, -0.06]],
       top: [[-0.04, -0.13], [-0.1, -0.15], [0.16, -0.16], [0.02, -0.38]] },
  3: { ictus: [[0, 0], [0.2, 0], [0.05, -0.06]],
       top: [[0.06, -0.13], [0.16, -0.16], [0.02, -0.38]] },
  2: { ictus: [[0, 0], [0.08, -0.02]],
       top: [[0.1, -0.16], [0.02, -0.36]] }
};

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
function gauss(r) { return Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r()); }

/*
  Build a conducting performance.
  bpms[k] = tempo of beat k (interval from beat k to k+1).
  firstBeat = bar position (0-based) where the hand rests before the first stroke;
  the first stroke is the next beat (firstBeat 2 = Auftakt on beat 4, then 1).
  scale = stroke size factor. pauses = { beatIndex: ms } extra hold after a beat.
*/
function makePerformance(o) {
  const n = o.beatsPerBar, shape = SHAPES[n];
  // A pause holds the hand still at beat k, then the next stroke follows at tempo
  const times = [1000], holds = [];
  for (let k = 0; k < o.bpms.length; k++) {
    holds.push((o.pauses || {})[k] || 0);
    times.push(times[k] + holds[k] + 60000 / o.bpms[k]);
  }
  const pos = (k) => (k + o.firstBeat) % n;
  const scale = o.scale || 1;
  function at(t) {
    if (t <= times[0]) return { x: shape.ictus[pos(0)][0] * scale, y: 0 };
    let k = times.findIndex((tk, i) => i + 1 < times.length && t >= tk && t < times[i + 1]);
    if (k < 0) { const last = shape.ictus[pos(times.length - 1)]; return { x: last[0] * scale, y: last[1] * scale }; }
    const I0 = shape.ictus[pos(k)], I1 = shape.ictus[pos(k + 1)], T = shape.top[pos(k)];
    const start = times[k] + holds[k];
    const s = Math.max(0, (t - start) / (times[k + 1] - start)), f = 0.4;
    let X, Y;
    if (s < f) { const u = 1 - (1 - s / f) ** 2; X = I0[0] + (T[0] - I0[0]) * u; Y = I0[1] + (T[1] - I0[1]) * u; }
    else { const u = ((s - f) / (1 - f)) ** 2; X = T[0] + (I1[0] - T[0]) * u; Y = T[1] + (I1[1] - T[1]) * u; }
    return { x: X * scale, y: Y * scale };
  }
  return { times, at, pos, end: times[times.length - 1] + 1500 };
}

/*
  Run one scenario. Returns stats. left(t) gives the free hand's
  { wrist, elbow } in arm spans relative to its shoulder, or null (not visible).
*/
function run(o) {
  const r = rng(o.seed || 1);
  const A = 480;                        // arm span in pixels
  const cx = 400, cy = 260;             // body centre in the 800x450 image
  const beatSide = o.beatWithLeft ? -1 : 1;
  const shoulderBeat = { x: cx + beatSide * 0.1 * A, y: cy - 0.2 * A };
  const shoulderFree = { x: cx - beatSide * 0.1 * A, y: cy - 0.2 * A };
  const perf = makePerformance(o);
  // Same settings as the app (pose-controller.js)
  const det = new BeatDetector(Object.assign({ minBpm: config.detection.minimumBpm, maxBpm: config.detection.maximumBpm,
    beatsPerBar: o.beatsPerBar }, config.beats, o.beats || {}));
  const hand = new ExpressionHand(config.expression || {});
  const noise = () => gauss(r) * (o.noisePx || 4);
  const fps = o.fps || 20;

  // Music model: like Tone.Transport, started on the first beat that gives a tempo
  const lookAheadMs = 100;
  let music = null; // { t0, pos0, bpm, baseBpm, revertAt }
  const musicPos = (t) => music ? music.pos0 + (t - music.t0) * music.bpm / 60000 : null;
  const setMusicBpm = (t, bpm) => { music.pos0 = musicPos(t); music.t0 = t; music.bpm = bpm; };

  const events = [], alignErr = [], cues = [];
  let t = 0, level0 = null, nextProbe = 0;
  while (t < perf.end) {
    t += 1000 / fps + (r() - 0.5) * 30;
    if (music && music.revertAt && t >= music.revertAt) { setMusicBpm(music.revertAt, music.baseBpm); music.revertAt = null; }
    // Alignment probe: where was the (heard) music at each real beat? The
    // music's bar position should equal the conductor's bar position.
    while (nextProbe < perf.times.length && perf.times[nextProbe] <= t) {
      if (music && nextProbe > music.startK) {
        const n = o.beatsPerBar, m = musicPos(perf.times[nextProbe]);
        let err = perf.pos(nextProbe) - m;
        err -= n * Math.round(err / n);
        alignErr.push({ k: nextProbe, err });
      }
      nextProbe++;
    }
    const p = perf.at(t);
    // Beating wrist: pattern mirrored for a left beating hand
    const beatW = { x: cx + beatSide * (0.15 * A + p.x * A) + noise(), y: cy + 0.1 * A + p.y * A + noise() };
    const free = o.left ? o.left(t) : null;
    // (free-hand x offsets are in the conductor's view: - = left, + = right)
    const freeW = free ? { x: shoulderFree.x + free.wrist[0] * A + noise(), y: shoulderFree.y + free.wrist[1] * A + noise() } : null;
    const freeE = free ? { x: shoulderFree.x + free.elbow[0] * A + noise(), y: shoulderFree.y + free.elbow[1] * A + noise() } : null;

    // Index 0 = beating hand, 1 = free hand (the detector must work out the roles)
    const ev = det.update(t, [beatW, freeW], A, [o.beatWithLeft, !o.beatWithLeft]);
    const st = hand.update(t, free ? { wrist: freeW, elbow: freeE, shoulder: shoulderFree } : null, A);
    if (level0 === null) level0 = st.level;
    if (!ev) continue;

    // Which real beat was this? (nearest generated beat time)
    let k = 0, best = Infinity;
    perf.times.forEach((tk, i) => { if (Math.abs(tk - ev.beatTime) < best) { best = Math.abs(tk - ev.beatTime); k = i; } });
    events.push({ k, beatTime: ev.beatTime, hand: ev.hand, beatNumber: ev.beatNumber, truth: perf.pos(k) + 1, bpm: ev.bpm, locked: ev.patternLocked, detBpm: det.bpm, t });
    const cue = hand.takeCue();
    if (cue !== null) cues.push({ k, group: cue });

    if (!music && ev.bpm) music = { t0: t + lookAheadMs, pos0: 0, bpm: ev.bpm, baseBpm: ev.bpm, revertAt: null, startK: k };
    else if (music) {
      if (ev.bpm) music.baseBpm = ev.bpm;
      if (o.align !== false) {
        const posAtBeat = musicPos(ev.beatTime);
        if (posAtBeat !== null && posAtBeat >= 0) {
          const inBar = posAtBeat - o.beatsPerBar * Math.floor(posAtBeat / o.beatsPerBar);
          const a = alignmentTempo(music.baseBpm, inBar, ev.beatNumber, o.beatsPerBar);
          setMusicBpm(t, a.bpm);
          music.pos0 += a.jump;
          music.revertAt = t + 60000 / music.baseBpm;
        }
      }
    }
  }

  return { events, perf, cues, alignErr, level: hand.level, level0, beatHand: det.beatHand, music, det };
}

function steadyTempoError(res, bpms) {
  let worst = 0;
  for (const e of res.events) {
    // skip the start, the last beat (the hand stops there) and 6 beats after a tempo change
    if (e.k < 6 || e.k >= bpms.length || !e.detBpm) continue;
    const target = bpms[e.k - 1];
    if ([2, 3, 4, 5, 6].some(d => bpms[e.k - d] !== target)) continue;
    worst = Math.max(worst, Math.abs(e.detBpm / target - 1));
  }
  return worst;
}

function patternStats(res) {
  const firstLock = res.events.find(e => e.locked);
  const after = res.events.filter(e => e.locked);
  const correct = after.filter(e => e.beatNumber === e.truth).length;
  const seen = new Set(res.events.map(e => e.k));
  const missed = res.perf.times.filter((_, k) => !seen.has(k)).length;
  return { lockedAfterBeats: firstLock ? firstLock.k + 1 : null, correct: after.length ? correct / after.length : 0, n: after.length, missed };
}

const pct = (v) => (100 * v).toFixed(1) + ' %';
const rows = [];
function report(name, cols) { rows.push({ name, ...cols }); }

// --- 1. Pattern recognition and tempo, 4/4, 3/4, 2/4 ---
const tempoPlan = [...Array(12).fill(100), ...Array(8).fill(80), ...Array(12).fill(120)];
for (const beatsPerBar of [4, 3, 2]) {
  for (const [fps, noisePx, scale] of [[20, 4, 1], [15, 8, 1], [20, 4, 0.6], [15, 8, 0.6]]) {
    for (const firstBeat of [beatsPerBar - 1, 0, 1]) {
      const res = run({ beatsPerBar, bpms: tempoPlan, firstBeat, fps, noisePx, scale, seed: 7 + firstBeat + fps });
      const ps = patternStats(res);
      report(`${beatsPerBar}/4 ${fps}fps ${noisePx}px size ${scale}, 1st stroke = beat ${(firstBeat + 1) % beatsPerBar + 1}`,
        { lock: ps.lockedAfterBeats, missed: ps.missed, correct: pct(ps.correct), tempoErr: pct(steadyTempoError(res, tempoPlan)) });
    }
  }
}

// --- 1b. Holding still for 4 s mid-piece: false beats during the pause, tempo after ---
for (const [fps, noisePx, scale] of [[20, 4, 1], [15, 8, 1], [15, 8, 0.6]]) {
  const bpms = Array(24).fill(100);
  const res = run({ beatsPerBar: 4, bpms, firstBeat: 3, fps, noisePx, scale, pauses: { 12: 4000 }, seed: 21 });
  const pauseStart = res.perf.times[12] + 300, pauseEnd = res.perf.times[13] - 600;
  // A beat placed inside the hold (the held beat itself may be confirmed late: not counted)
  const falseBeats = res.events.filter(e => e.beatTime > pauseStart + 400 && e.beatTime < pauseEnd).length;
  const after = res.events.filter(e => e.k >= 17 && e.k < 24 && e.detBpm);
  const err = Math.max(...after.map(e => Math.abs(e.detBpm / 100 - 1)));
  const ps = patternStats(res);
  report(`pause 4 s, ${fps}fps ${noisePx}px size ${scale}`, { falseBeatsInPause: falseBeats, tempoErr: pct(err), correct: pct(ps.correct) });
}

// --- 2. Bar alignment: music position at each real beat (in beats; + = music behind) ---
const alignPlan = [...Array(16).fill(100), ...Array(12).fill(80), ...Array(16).fill(120)];
for (const align of [false, true]) {
  for (const firstBeat of [3, 0, 2]) {
    const res = run({ beatsPerBar: 4, bpms: alignPlan, firstBeat, fps: 15, noisePx: 6, align, seed: 11 + firstBeat });
    const errs = res.alignErr;
    const late = (from) => errs.filter(e => e.k >= from).map(e => Math.abs(e.err));
    const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
    const settled = errs.find((e, i) => errs.slice(i, i + 4).length === 4 && errs.slice(i, i + 4).every(x => Math.abs(x.err) < 0.1));
    report(`align ${align ? 'on ' : 'off'}: 1st stroke = beat ${(firstBeat + 1) % 4 + 1}`, {
      firstErr: errs[0] ? errs[0].err.toFixed(2) : '-',
      within01From: settled ? `beat ${settled.k + 1}` : 'never',
      meanAbsErrAfter12: mean(late(12)).toFixed(3) + ' beats',
      maxAbsErrAfter12: Math.max(...late(12)).toFixed(3) + ' beats'
    });
  }
}

// --- 3. Hand roles + dynamics: free hand rises slowly (crescendo) while beating ---
const rest = () => ({ wrist: [0, 0.45], elbow: [0, 0.22] });
const cresc = (t) => {
  // raised at 3 s (wrist 0.25 below shoulder), then rises 0.25 arm span over 3 s from 5 s, holds
  if (t < 3000) return rest();
  const rise = Math.max(0, Math.min(1, (t - 5000) / 3000)) * 0.25;
  return { wrist: [0.05, 0.25 - rise], elbow: [0.05, 0.35] };
};
const dim = (t) => {
  if (t < 3000) return rest();
  const fall = Math.max(0, Math.min(1, (t - 5000) / 3000)) * 0.2;
  return { wrist: [0.05, 0.05 + fall], elbow: [0.05, 0.3] };
};
for (const [name, left, beatWithLeft] of [['crescendo (right beats)', cresc, false], ['diminuendo (right beats)', dim, false],
                                         ['crescendo (left beats)', cresc, true], ['free hand at rest', rest, false]]) {
  const res = run({ beatsPerBar: 4, bpms: Array(24).fill(100), firstBeat: 3, fps: 20, noisePx: 6, left, beatWithLeft, seed: 3 });
  const wrongHand = res.events.filter(e => e.hand !== 0).length;
  const ps = patternStats(res);
  report(`roles/dynamics: ${name}`, { level: `${res.level0.toFixed(2)} → ${res.level.toFixed(2)}`, beatsFromFreeHand: wrongHand, patternCorrect: pct(ps.correct) });
}

// --- 4. Cues: point left / ahead / right, held ~0.6 s ---
const pointAt = (dir) => (t) => {
  if (t < 4000 || t > 4600) return rest();
  const side = { left: -0.4, ahead: 0, right: 0.3 }[dir];
  return { wrist: [side, 0.02], elbow: [side / 2, 0.03] };
};
for (const dir of ['left', 'ahead', 'right']) {
  // the free hand is the conductor's left; pointing "left" is outward for it
  const res = run({ beatsPerBar: 4, bpms: Array(16).fill(100), firstBeat: 3, fps: 20, noisePx: 6, left: pointAt(dir), seed: 5 });
  const cue = res.cues[0];
  const beatAfter = cue ? res.perf.times[cue.k] - 4000 : null;
  report(`cue: point ${dir}`, { cues: res.cues.map(c => ['high strings', 'all', 'low strings'][c.group]).join(', ') || 'none', firstCueOnBeatAt: cue ? `+${Math.round(beatAfter)} ms` : '-' });
}

for (const { name, ...cols } of rows) console.log(name.padEnd(44), Object.entries(cols).map(([k, v]) => `${k}=${v}`).join('  '));
export { run, makePerformance, SHAPES };
