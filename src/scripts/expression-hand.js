/*
The free hand (the one not beating time): dynamics and cues.

Dynamics – movement changes the level:
  moving the hand up = crescendo, moving it down = diminuendo, holding it
  still keeps the level. Only while the hand is raised in front of the body
  (not hanging at the side), and only after it has been raised for a moment,
  so lifting the arm into position is not taken as a crescendo.

Cues (Einsatz) – point at a group, it comes in on the next beat:
  pointing = elbow and wrist raised to about shoulder height (an arm lifted
  for a crescendo keeps the elbow low). The direction picks the group:
  to the conductor's left = high strings, straight ahead = everyone,
  to the right = low strings. The pose must be held briefly; the cue then
  waits for the next beat of the beating hand.

Positions are image pixels in the mirrored camera image (+x = conductor's
right); all distances are relative to the calibrated arm span.
*/

const DEFAULTS = {
  startLevel: 0.6,
  // Level change per arm span of vertical hand travel (0..1 scale)
  dynamicsGain: 1.2,
  // Hand speed = slope of a line fitted through this window, so jitter cancels
  speedWindowMs: 500,
  // Ignore slower movements (arm spans per second): tracking jitter, drift.
  // A slow crescendo (hand up ~30 cm in 3 s) is about 0.08.
  dynamicsDeadzone: 0.05,
  // ...and faster ones: dropping the arm to rest, or bringing it into position
  dynamicsMaxSpeed: 0.9,
  // Hand counts as raised when the wrist is at most this far below the shoulder
  raisedBelowShoulder: 0.3,
  // ...and has been raised for this long
  settleMs: 400,
  // Pointing: wrist and elbow within these heights of the shoulder
  pointWristTolerance: 0.15,
  pointElbowTolerance: 0.12,
  // Sideways wrist offset from its own shoulder that means "left" / "right"
  pointSideOffset: 0.2,
  pointHoldMs: 250,
  // A cue not used by a beat within this time is dropped
  cueTimeoutMs: 3000
};

export default class ExpressionHand {
  constructor(options = {}) {
    this.opts = Object.assign({}, DEFAULTS, options);
    this.reset();
  }

  reset() {
    this.level = this.opts.startLevel;
    this.raisedSince = null;
    this.track = [];        // recent wrist samples for the speed
    this.trend = 0;         // 1 = crescendo, -1 = diminuendo, 0 = holding
    this.pointing = null;   // group index the hand currently points at
    this.pointSince = null;
    this.pendingCue = null; // { group, t }
  }

  /*
    Feed one frame. arm = { wrist, elbow, shoulder } with {x, y} or null.
    Returns { level, trend, pointing, pendingCue }.
  */
  update(t, arm, armspan) {
    const o = this.opts;
    const ok = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y);
    if (this.pendingCue && t - this.pendingCue.t > o.cueTimeoutMs) this.pendingCue = null;

    if (!arm || !ok(arm.wrist) || !ok(arm.shoulder)) {
      this.track = []; this.raisedSince = null; this.trend = 0;
      this.pointing = null; this.pointSince = null;
      return this.state();
    }
    const { wrist, elbow, shoulder } = arm;
    const below = (wrist.y - shoulder.y) / armspan; // + = wrist below shoulder

    // --- Cue: pointing pose, held ---
    const pointing = Math.abs(below) <= o.pointWristTolerance && ok(elbow)
      && Math.abs(elbow.y - shoulder.y) / armspan <= o.pointElbowTolerance;
    if (pointing) {
      const side = (wrist.x - shoulder.x) / armspan;
      const group = side < -o.pointSideOffset ? 0 : side > o.pointSideOffset ? 2 : 1;
      if (group !== this.pointing) { this.pointing = group; this.pointSince = t; }
      else if (t - this.pointSince >= o.pointHoldMs
               && (!this.pendingCue || this.pendingCue.group !== group)) {
        this.pendingCue = { group, t };
      }
    } else {
      this.pointing = null; this.pointSince = null;
    }

    // --- Dynamics: vertical movement of the raised hand ---
    const raised = below <= o.raisedBelowShoulder;
    if (!raised) this.raisedSince = null;
    else if (this.raisedSince === null) this.raisedSince = t;
    const settled = raised && t - this.raisedSince >= o.settleMs;

    const last = this.track.length ? this.track[this.track.length - 1].t : t;
    this.track.push({ t, y: wrist.y });
    while (t - this.track[0].t > o.speedWindowMs) this.track.shift();
    this.trend = 0;
    if (settled && !pointing && t - this.track[0].t >= o.speedWindowMs / 2) {
      const v = slope(this.track) * 1000 / armspan;   // arm spans/s, + = moving down
      if (Math.abs(v) >= o.dynamicsDeadzone && Math.abs(v) <= o.dynamicsMaxSpeed) {
        this.level = Math.max(0, Math.min(1, this.level - o.dynamicsGain * v * (t - last) / 1000));
        this.trend = v < 0 ? 1 : -1;
      }
    }
    return this.state();
  }

  /* Called on each beat of the beating hand: returns the group to bring in, if any */
  takeCue() {
    const cue = this.pendingCue;
    this.pendingCue = null;
    return cue ? cue.group : null;
  }

  state() {
    return { level: this.level, trend: this.trend, pointing: this.pointing,
             pendingCue: this.pendingCue ? this.pendingCue.group : null };
  }
}

/* Least-squares slope of y over t (px per ms) */
function slope(samples) {
  const n = samples.length;
  const mt = samples.reduce((a, s) => a + s.t, 0) / n, my = samples.reduce((a, s) => a + s.y, 0) / n;
  let num = 0, den = 0;
  for (const s of samples) { num += (s.t - mt) * (s.y - my); den += (s.t - mt) * (s.t - mt); }
  return den > 0 ? num / den : 0;
}
