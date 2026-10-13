/*
Beat (ictus) detection for Semi-Conductor.

Idea: a conductor's beat lands at the lowest point of each stroke. We follow
the vertical position of each wrist, find those low points, and set the tempo
from the time between consecutive beats. Between beats nothing changes, so if
the conductor stops beating, the orchestra keeps the last tempo.

Image coordinates: y grows downwards, so "lowest point" = local MAXIMUM of y.
All distances are relative to the calibrated arm span, so the detector works
regardless of how far the conductor stands from the camera.
*/

const DEFAULTS = {
  minBpm: 40,
  maxBpm: 200,
  // A stroke must travel down at least this far (× arm span) to count as a beat
  minStrokeDepth: 0.05,
  // After the low point, the hand must rise at least this far to confirm it
  reboundHeight: 0.015,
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
  // Which wrist conducts: the one with the larger vertical range in this window
  activityWindowMs: 1500,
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
    this.samples = [];   // recent {t, y} for activity measurement
    this.phase = 'up';   // 'up': hand rising/at top, 'down': stroke in progress
    this.top = null;     // highest point since the last beat
    this.low = null;     // lowest point of the current stroke {t, y, before, after}
    this.prev = null;    // previous sample
    this.raw = [];       // last raw heights for smoothing
  }

  /* Vertical range of motion over the activity window (in px) */
  activity(now) {
    let lo = Infinity, hi = -Infinity, n = 0;
    for (const p of this.samples) {
      if (now - p.t > this.opts.activityWindowMs) continue;
      lo = Math.min(lo, p.y); hi = Math.max(hi, p.y); n++;
    }
    return n < 2 ? 0 : hi - lo;
  }

  /* Feed one sample; returns the (interpolated) time of a beat, or null */
  update(t, yRaw, armspan) {
    // Moving average over the last few frames (time = average time, so no bias)
    this.raw.push({ t, y: yRaw });
    if (this.raw.length > this.opts.smoothingFrames) this.raw.shift();
    const y = this.raw.reduce((a, p) => a + p.y, 0) / this.raw.length;
    t = this.raw.reduce((a, p) => a + p.t, 0) / this.raw.length;
    const s = { t, y };
    this.samples.push(s);
    while (t - this.samples[0].t > this.opts.activityWindowMs) this.samples.shift();
    const prev = this.prev;
    this.prev = s;
    let beat = null;

    if (this.phase === 'up') {
      if (!this.top || y < this.top.y) this.top = s;
      // Hand has dropped far enough below the top: a stroke has begun
      if (y - this.top.y >= this.opts.minStrokeDepth * armspan) {
        this.phase = 'down';
        this.low = { t, y, before: prev, after: null };
      }
    } else {
      if (y >= this.low.y) {
        this.low = { t, y, before: prev, after: null };   // still going down
      } else {
        if (!this.low.after) this.low.after = s;          // first sample after the low point
        // Hand has risen far enough from the low point: confirm the beat
        if (this.low.y - y >= this.opts.reboundHeight * armspan) {
          beat = interpolatePeakTime(this.low);
          this.phase = 'up';
          this.top = s;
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
    this.reset();
  }

  reset() {
    this.wrists.forEach(w => w.reset());
    this.beatTimes = [];
    this.intervals = [];
    this.beatCount = 0;
    this.pending = null;
    this.bpm = null; // null until two beats have been seen
  }

  get beatInterval() { return this.bpm ? 60000 / this.bpm : null; }

  /*
    Feed one camera frame. yLeft / yRight are wrist heights in pixels
    (null if the wrist was not detected reliably).
    Returns null, or { beat: true, beatCount, beatTime, bpm } when a beat is detected.
    bpm is the updated tempo, or null if this beat did not define one yet.
  */
  update(t, yLeft, yRight, armspan) {
    const ys = [yLeft, yRight];
    const beats = [null, null];
    ys.forEach((y, i) => {
      if (y !== null && Number.isFinite(y)) beats[i] = this.wrists[i].update(t, y, armspan);
    });

    // Use the beat from the more active (conducting) hand only
    const active = this.wrists[0].activity(t) >= this.wrists[1].activity(t) ? 0 : 1;
    const beatTime = beats[active];
    if (beatTime === null) return null;

    return this.registerBeat(beatTime);
  }

  registerBeat(beatTime) {
    const o = this.opts;
    const last = this.beatTimes[this.beatTimes.length - 1];
    const result = (bpm) => ({ beat: true, beatCount: this.beatCount, beatTime, bpm });

    if (last === undefined) {               // very first beat: no tempo yet
      this.beatTimes.push(beatTime);
      this.beatCount++;
      return result(null);
    }

    let interval = beatTime - last;
    if (interval < 60000 / o.maxBpm) return null;   // too soon: jitter, ignore

    this.beatTimes.push(beatTime);
    if (this.beatTimes.length > 8) this.beatTimes.shift();
    this.beatCount++;

    // Long pause (or slower than plausible): start a fresh measurement.
    // The orchestra keeps playing at the old tempo until a new one is known.
    if (60000 / interval < o.minBpm || (this.beatInterval && interval > o.pauseResetBeats * this.beatInterval)) {
      this.intervals = [];
      this.pending = null;
      this.beatTimes = [beatTime];
      return result(null);
    }

    if (this.beatInterval) {
      // Missed beats: an interval of ~2× or ~3× the current beat
      const ratio = interval / this.beatInterval;
      const n = Math.round(ratio);
      if (n >= 2 && n <= 3 && Math.abs(ratio - n) <= o.missedBeatTolerance) interval /= n;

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
