/*
Beat pattern recognition (which beat of the bar a stroke is).

Each detected beat (ictus) comes with three shape features, all relative to
the calibrated arm span and seen from the conductor (mirrored camera image,
+x = the conductor's right; for a left beating hand x is mirrored, so the
templates below always describe the right-hand pattern):

  x    – where the beat lands sideways, relative to the average of the bar
  dx   – sideways travel from the preceding high point into the beat
  drop – how far the hand fell from that high point (stroke depth)

Standard 4/4 pattern: 1 down (deepest stroke, from the top), 2 in (to the
left), 3 out (across to the right), 4 up (short stroke, then the big rebound
to the top for the next 1).

The features of the last two bars are z-scored and compared with the template
for every possible bar position. The best-fitting position wins once it is
clearly better than the others (with hysteresis, so single odd strokes cannot
flip the count).
*/

export const TEMPLATES = {
  // Per beat position (beat 1 first). Values only matter relative to each other.
  4: { x: [0, -1, 1, 0.2], dx: [0, -0.8, 1, -0.5], drop: [1, -0.3, 0.1, -0.7] },
  3: { x: [0, 1, 0.2], dx: [0, 1, -0.6], drop: [1, -0.1, -0.7] },
  2: { x: [0, 0.4], dx: [0, 0.4], drop: [1, -1] }
};

const DEFAULTS = {
  bars: 2,            // compare the last this many bars
  weights: { x: 1, dx: 1, drop: 1.2 },
  lockMargin: 0.25,   // best hypothesis must beat the runner-up by this to lock
  switchMargin: 0.35, // ...and by this (twice in a row) to change a locked count
  fitMargin: 2.5      // a beat "fits" unless another position matches it this much better
};

export default class BeatPattern {
  constructor(beatsPerBar = 4, options = {}) {
    this.n = beatsPerBar;
    this.template = TEMPLATES[beatsPerBar] || null;
    this.opts = Object.assign({}, DEFAULTS, options);
    this.reset();
  }

  reset() {
    this.history = [];     // {index, x, dx, drop}
    this.locked = null;    // beat number (0-based) of beat index 0 when locked
    this.challenger = null;
  }

  /*
    Add one beat. index = running beat count (includes missed beats).
    Returns { beatNumber (1..n or null), locked, fits }.
  */
  add(index, f) {
    if (!this.template) return { beatNumber: null, locked: false, fits: true };
    const o = this.opts;
    this.history.push({ index, x: f.x, dx: f.dx, drop: f.drop });
    while (this.history.length > o.bars * this.n) this.history.shift();
    // x relative to the average landing point of the window
    const meanX = this.history.reduce((a, h) => a + h.x, 0) / this.history.length;

    if (this.history.length >= this.n + 1) {
      const z = this.zScores(meanX);
      const scores = [];
      for (let h = 0; h < this.n; h++) scores.push(this.score(z, h));
      const ranked = scores.map((s, h) => ({ s, h })).sort((a, b) => b.s - a.s);
      const margin = ranked[0].s - ranked[1].s;
      const best = ranked[0].h;
      if (this.locked === null) {
        if (margin >= o.lockMargin) this.locked = best;
      } else if (best !== this.locked && margin >= o.switchMargin) {
        // Needs two consecutive confirmations to change the count
        if (this.challenger === best) { this.locked = best; this.challenger = null; }
        else this.challenger = best;
      } else {
        this.challenger = null;
      }
    }

    if (this.locked === null) return { beatNumber: null, locked: false, fits: true };
    const pos = mod(index + this.locked, this.n);
    return { beatNumber: pos + 1, locked: true, fits: this.fits(meanX, pos) };
  }

  /*
    Which of several possible beat counts fits a new beat's shape best?
    Used when the time since the last beat is ambiguous (a slower beat, or a
    missed one?). Returns the candidate step whose bar position matches best.
  */
  bestStep(index, f, steps) {
    if (!this.template || this.locked === null) return steps[0];
    const saved = this.history;
    let best = steps[0], bestScore = -Infinity;
    for (const step of steps) {
      this.history = saved.concat([{ index: index + step, x: f.x, dx: f.dx, drop: f.drop }]).slice(-this.opts.bars * this.n);
      const meanX = this.history.reduce((a, h) => a + h.x, 0) / this.history.length;
      const z = this.zScores(meanX);
      const s = this.matchAt(z[z.length - 1], mod(index + step + this.locked, this.n));
      if (s > bestScore) { bestScore = s; best = step; }
    }
    this.history = saved;
    return best;
  }

  matchAt(b, pos) {
    const tz = zTemplate(this.template), w = this.opts.weights;
    return ['x', 'dx', 'drop'].reduce((a, k) => a + w[k] * b[k] * tz[k][pos], 0);
  }

  /* Z-scores of each feature over the window (0 if a feature does not vary) */
  zScores(meanX) {
    const out = this.history.map(h => ({ index: h.index }));
    for (const key of ['x', 'dx', 'drop']) {
      const vals = this.history.map(h => key === 'x' ? h.x - meanX : h[key]);
      const m = vals.reduce((a, v) => a + v, 0) / vals.length;
      const sd = Math.sqrt(vals.reduce((a, v) => a + (v - m) * (v - m), 0) / vals.length);
      vals.forEach((v, i) => { out[i][key] = sd > 1e-6 ? (v - m) / sd : 0; });
    }
    return out;
  }

  /* Mean template agreement if beat index 0 is beat position h */
  score(z, h) {
    const t = this.template, w = this.opts.weights;
    const tz = zTemplate(t);
    let s = 0, wsum = 0;
    for (const b of z) {
      const p = mod(b.index + h, this.n);
      for (const key of ['x', 'dx', 'drop']) {
        s += w[key] * b[key] * tz[key][p];
        wsum += w[key];
      }
    }
    return s / wsum;
  }

  /* Does the newest beat look like the bar position it is counted as? */
  fits(meanX, pos) {
    const z = this.zScores(meanX);
    const b = z[z.length - 1];
    const match = (p) => this.matchAt(b, p);
    const own = match(pos);
    for (let p = 0; p < this.n; p++) {
      if (p !== pos && match(p) - own > this.opts.fitMargin) return false;
    }
    return true;
  }
}

const zCache = new Map();
function zTemplate(t) {
  if (zCache.has(t)) return zCache.get(t);
  const out = {};
  for (const key of ['x', 'dx', 'drop']) {
    const v = t[key], m = v.reduce((a, b) => a + b, 0) / v.length;
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) * (b - m), 0) / v.length) || 1;
    out[key] = v.map(a => (a - m) / sd);
  }
  zCache.set(t, out);
  return out;
}

function mod(a, n) { return ((a % n) + n) % n; }

/*
  Tempo that brings the music back onto the conductor's beat.
  posInBar  – where the music was (in beats from the bar start, may be fractional)
              at the moment of the conductor's beat
  beatNumber – the beat the conductor gave (1..n), or null if unknown: then the
              music only snaps to its nearest beat
  Small errors are corrected by playing slightly faster or slower for about
  one beat. When the music is a whole beat or more off the conductor's count
  (e.g. the conductor started on another beat than the music assumed), it
  jumps by whole beats instead of drifting over several bars.
  Returns { bpm, error, jump } – error in beats (positive = music is behind),
  jump = whole beats to move the music forward (negative = back), usually 0.
*/
export function alignmentTempo(bpm, posInBar, beatNumber, beatsPerBar, opts = {}) {
  const catchUpBeats = opts.catchUpBeats || 1;
  const maxAdjust = opts.maxAdjust || 0.25;
  const jumpThreshold = opts.jumpThreshold || 0.75;
  const target = beatNumber ? beatNumber - 1 : Math.round(posInBar);
  let error = target - posInBar;
  // Wrap to the nearest equivalent position (-n/2, n/2]
  error = error - beatsPerBar * Math.round(error / beatsPerBar);
  let jump = 0;
  if (!beatNumber) error = Math.max(-0.5, Math.min(0.5, error));
  else if (Math.abs(error) >= jumpThreshold) { jump = Math.round(error); error -= jump; }
  const ratio = Math.max(1 - maxAdjust, Math.min(1 + maxAdjust, 1 + error / catchUpBeats));
  return { bpm: bpm * ratio, error, jump };
}
