/*
Beat (ictus) detection for Semi-Conductor.

Idea: a conductor's beat lands at the lowest point of each stroke. We follow
the vertical position of each wrist, find those low points, and set the tempo
from the time between consecutive beats. Between beats nothing changes, so if
the conductor stops beating, the orchestra keeps the last tempo.

Image coordinates: y grows downwards, so "lowest point" = local MAXIMUM of y.
All distances are relative to the calibrated arm span, so the detector works
regardless of how far the conductor stands from the camera.

Which hand beats is found automatically: the hand that produced the most beat
strokes recently (with hysteresis, so the other hand can shape dynamics or
give cues without taking over). Each beat also carries its shape (sideways
position, sideways travel, depth), which beat-pattern.js uses to tell which
beat of the bar it is.
*/

import BeatPattern from './beat-pattern.js';

const DEFAULTS = {
  minBpm: 40,
  maxBpm: 200,
  // A stroke must travel down at least this far (× arm span) to count as a beat
  minStrokeDepth: 0.05,
  // After the low point, the hand must rise at least this far to confirm it
  reboundHeight: 0.015,
  // A stroke starts from the highest point within this time. A hand held
  // still for long would otherwise collect tracking jitter into a "stroke".
  strokeWindowMs: 1000,
  // Tempo = average beat length over this many beats. Set to the beats per bar
  // (4 in 4/4): stroke shapes differ per beat position, and averaging over a
  // full bar cancels the small timing bias that this causes.
  beatsPerBar: 4,
  // A beat interval this far off the current tempo (ratio) is held back until
  // the next interval confirms it, so one stray movement can't jerk the tempo
  outlierRatio: 0.3,
  // Intervals ~2× the current beat are treated as one missed beat, ~3× as two
  missedBeatTolerance: 0.25,
  // Reset the tempo history after a pause this many beats long; the next
  // two beats then define a fresh tempo (the old tempo still plays meanwhile)
  pauseResetBeats: 4,
  // Which wrist conducts: the one with more beat strokes in this window.
  // The other hand only takes over with this many more strokes.
  roleWindowMs: 4000,
  roleSwitchLead: 3,
  // A stroke sooner than this fraction of the current beat is a stray movement
  strayRatio: 0.55,
  // Average the wrist height over this many frames to suppress tracking jitter.
  // Delays every beat equally (~1 frame), so the tempo is unaffected.
  smoothingFrames: 2
};

class WristTracker {
  constructor(opts) {
    this.opts = opts;
    this.reset();
  }

  reset() {
    this.beatTimes = []; // recent beat times of this hand (for the hand roles)
    this.phase = 'up';   // 'up': hand rising/at top, 'down': stroke in progress
    this.top = null;     // highest point recently (see strokeWindowMs)
    this.upSamples = []; // samples while waiting for the next stroke
    this.low = null;     // lowest point of the current stroke {t, y, before, after}
    this.prev = null;    // previous sample
    this.raw = [];       // last raw heights for smoothing
  }

  /* Number of beat strokes in the role window */
  strokes(now) {
    while (this.beatTimes.length && now - this.beatTimes[0] > this.opts.roleWindowMs) this.beatTimes.shift();
    return this.beatTimes.length;
  }

  /* Feed one sample; returns a beat { t, x, y, dx, drop } (pixels), or null */
  update(t, xRaw, yRaw, armspan) {
    // Moving average over the last few frames (time = average time, so no bias)
    this.raw.push({ t, x: xRaw, y: yRaw });
    if (this.raw.length > this.opts.smoothingFrames) this.raw.shift();
    const avg = (k) => this.raw.reduce((a, p) => a + p[k], 0) / this.raw.length;
    const y = avg('y'), x = avg('x');
    t = avg('t');
    const s = { t, x, y };
    const prev = this.prev;
    this.prev = s;
    let beat = null;

    if (this.phase === 'up') {
      this.upSamples.push(s);
      while (t - this.upSamples[0].t > this.opts.strokeWindowMs) this.upSamples.shift();
      if (!this.top || y < this.top.y) this.top = s;
      if (t - this.top.t > this.opts.strokeWindowMs) {
        this.top = this.upSamples.reduce((a, p) => (p.y < a.y ? p : a));
      }
      // Hand has dropped far enough below the top: a stroke has begun
      if (y - this.top.y >= this.opts.minStrokeDepth * armspan) {
        this.phase = 'down';
        this.low = { t, x, y, before: prev, after: null };
      }
    } else {
      if (y >= this.low.y) {
        this.low = { t, x, y, before: prev, after: null };   // still going down
      } else {
        if (!this.low.after) this.low.after = s;          // first sample after the low point
        // Hand has risen far enough from the low point: confirm the beat
        if (this.low.y - y >= this.opts.reboundHeight * armspan) {
          const low = this.low;
          beat = { t: interpolatePeakTime(low), x: low.x, y: low.y,
                   dx: low.x - this.top.x, drop: low.y - this.top.y };
          this.beatTimes.push(beat.t);
          this.phase = 'up';
          this.top = s;
          this.upSamples = [s];
        }
      }
    }
    return beat;
  }
}

/* Parabolic interpolation through the samples around the low point.
   Gives a beat time finer than the camera frame interval. */
function interpolatePeakTime(peak) {
  const a = peak.before, b = peak, c = peak.after;
  // (b's own t/y are the low point; a and c are its neighbouring samples)
  if (!a || !c) return b.t;
  const denom = (a.y - 2 * b.y + c.y);
  if (denom === 0) return b.t;
  // Fit through equally spaced points is exact only for equal spacing;
  // use the local time step average, which is close enough for camera frames.
  const offset = 0.5 * (a.y - c.y) / denom; // in steps, between -0.5 and 0.5
  const step = (c.t - a.t) / 2;
  return b.t + Math.max(-0.5, Math.min(0.5, offset)) * step;
}

export default class BeatDetector {
  constructor(options = {}) {
    this.opts = Object.assign({}, DEFAULTS, options);
    this.wrists = [new WristTracker(this.opts), new WristTracker(this.opts)];
    this.pattern = new BeatPattern(this.opts.beatsPerBar);
    this.reset();
  }

  reset() {
    this.wrists.forEach(w => w.reset());
    this.pattern.reset();
    this.beatHand = null; // 0 or 1 once known
    this.index = -1;      // running beat count, including missed beats
    this.strokeTimes = []; // all recent strokes of the beating hand (incl. strays)
    this.beatTimes = [];
    this.intervals = [];
    this.beatCount = 0;
    this.pending = null;
    this.bpm = null; // null until two beats have been seen
  }

  get beatInterval() { return this.bpm ? 60000 / this.bpm : null; }

  /*
    Feed one camera frame. wrists = [{x, y}, {x, y}] in pixels (an entry is
    null if that wrist was not detected reliably). mirror[i] is true if wrist i
    is the conductor's left hand (its pattern is mirrored).
    Returns null, or when the beating hand gives a beat:
    { beat: true, beatCount, beatTime, bpm, hand, beatNumber, patternLocked }
    bpm is the updated tempo, or null if this beat did not change it.
    beatNumber is the beat of the bar (1..n), or null until the pattern is known.
  */
  update(t, wrists, armspan, mirror = [false, false]) {
    const beats = [null, null];
    wrists.forEach((w, i) => {
      if (w && Number.isFinite(w.x) && Number.isFinite(w.y)) beats[i] = this.wrists[i].update(t, w.x, w.y, armspan);
    });

    // Hand roles: the hand with clearly more strokes beats
    const strokes = this.wrists.map(w => w.strokes(t));
    const before = this.beatHand;
    if (this.beatHand === null) {
      if (strokes[0] >= 2 || strokes[1] >= 2) this.beatHand = strokes[0] >= strokes[1] ? 0 : 1;
    } else {
      const other = 1 - this.beatHand;
      if (strokes[other] >= strokes[this.beatHand] + this.opts.roleSwitchLead) this.beatHand = other;
    }
    if (this.beatHand !== before) {
      // Earlier beats may have come from the other hand (e.g. a twitch of the
      // resting hand): measure again from this hand's own strokes
      const own = this.wrists[this.beatHand].beatTimes;
      const prev = beats[this.beatHand] ? own[own.length - 2] : own[own.length - 1];
      this.restart(prev);
    }
    // Before the roles are known, the first stroke of either hand counts
    const hand = this.beatHand !== null ? this.beatHand : (beats[0] ? 0 : 1);
    const b = beats[hand];
    if (!b) return null;

    const sign = mirror[hand] ? -1 : 1;
    return this.registerBeat(b.t, hand, {
      x: sign * b.x / armspan, dx: sign * b.dx / armspan, drop: b.drop / armspan
    });
  }

  /* New measurement starting from one known beat time (the tempo is kept) */
  restart(lastBeatTime) {
    this.pattern.reset();
    this.intervals = [];
    this.pending = null;
    this.strokeTimes = [];
    this.beatTimes = lastBeatTime !== undefined ? [lastBeatTime] : [];
    this.index = lastBeatTime !== undefined ? 0 : -1;
  }

  /*
    Strokes rejected as strays, but evenly spaced: the conductor really beats
    this fast (e.g. the tempo was first measured at half speed). Returns the
    new beat interval, or null.
  */
  checkStrayRun() {
    const s = this.strokeTimes;
    if (s.length < 5) return null;
    const iv = [];
    for (let i = s.length - 4; i < s.length; i++) iv.push(s[i] - s[i - 1]);
    const mean = iv.reduce((a, b) => a + b, 0) / iv.length;
    if (mean >= 0.7 * this.beatInterval || 60000 / mean > this.opts.maxBpm) return null;
    return iv.every(v => Math.abs(v / mean - 1) <= 0.2) ? mean : null;
  }

  registerBeat(beatTime, hand = 0, shape = null) {
    const o = this.opts;
    const last = this.beatTimes[this.beatTimes.length - 1];
    let step = 1;
    let pat = { beatNumber: null, locked: false, fits: true };
    const result = (bpm) => ({ beat: true, beatCount: this.beatCount, beatTime, bpm, hand,
                               beatNumber: pat.beatNumber, patternLocked: pat.locked });
    const addToPattern = () => {
      this.index += step;
      if (shape) pat = this.pattern.add(this.index, shape);
    };

    if (last === undefined) {               // very first beat: no tempo yet
      this.beatTimes.push(beatTime);
      this.beatCount++;
      addToPattern();
      return result(null);
    }

    let interval = beatTime - last;
    if (interval < 60000 / o.maxBpm) return null;   // too soon: jitter, ignore
    this.strokeTimes.push(beatTime);
    if (this.strokeTimes.length > 6) this.strokeTimes.shift();
    if (this.beatInterval && interval < o.strayRatio * this.beatInterval) {
      const faster = this.checkStrayRun();
      if (faster === null) return null;                // stray stroke
      // Evenly spaced "strays": accept them as the real, faster beat
      this.restart(beatTime);
      this.intervals = [faster];
      this.bpm = 60000 / faster;
      this.beatCount++;
      return result(this.bpm);
    }

    // How many beats this interval spans (missed beats, or a pause)
    if (this.beatInterval) {
      const ratio = interval / this.beatInterval;
      const n = Math.round(ratio);
      if (n >= 2 && n <= 3 && Math.abs(ratio - n) <= o.missedBeatTolerance) step = n;
      else if (ratio > o.pauseResetBeats) {
        // After a pause the conductor continues with some beat of the bar:
        // take the one the stroke looks like (default: simply the next beat)
        step = shape ? this.pattern.bestStep(this.index, shape, Array.from({ length: o.beatsPerBar }, (_, i) => i + 1)) : 1;
      }
      else if (ratio > 1 + o.outlierRatio && ratio < 3.5 && shape) {
        // Ambiguous: a much slower beat, or a missed one? Let the beat's
        // shape decide (e.g. a deep downstroke where beat 4 was due = beat 4 was missed)
        step = this.pattern.bestStep(this.index, shape, ratio < 2 ? [1, 2] : [2, 3]);
      }
    }

    this.beatTimes.push(beatTime);
    if (this.beatTimes.length > 8) this.beatTimes.shift();
    this.beatCount++;
    addToPattern();

    // Long pause (or slower than plausible): start a fresh measurement.
    // The orchestra keeps playing at the old tempo until a new one is known.
    if (60000 / interval < o.minBpm || (this.beatInterval && interval > o.pauseResetBeats * this.beatInterval)) {
      this.intervals = [];
      this.pending = null;
      this.beatTimes = [beatTime];
      return result(null);
    }

    // Once the bar pattern is known, a stroke that does not look like the
    // expected beat (e.g. a stray movement) does not change the tempo
    if (pat.locked && !pat.fits) return result(null);

    if (this.beatInterval) {
      // Missed beats: an interval of ~2× or ~3× the current beat
      interval /= step;

      // Big jump in tempo: only accept once a second beat confirms it
      const r = interval / this.beatInterval;
      if (r < 1 - o.outlierRatio || r > 1 + o.outlierRatio) {
        if (this.pending && Math.abs(interval / this.pending - 1) <= o.outlierRatio / 2) {
          this.intervals = [this.pending, interval];   // confirmed: new tempo
          this.pending = null;
        } else {
          this.pending = interval;                       // wait for confirmation
          return result(null);
        }
      } else {
        this.pending = null;
        this.intervals.push(interval);
      }
    } else {
      this.intervals.push(interval);
    }

    while (this.intervals.length > o.beatsPerBar) this.intervals.shift();
    const mean = this.intervals.reduce((a, b) => a + b, 0) / this.intervals.length;
    this.bpm = Math.min(o.maxBpm, 60000 / mean);
    return result(this.bpm);
  }
}
