/*
Makes the sections of the orchestra play slightly apart, like real players.

offset of a section = its habitual lag + a fluctuating part. The fluctuation is
not independent noise: at every point in the score each section corrects part of
its distance to the others ("listen") and the whole group is pulled back to the
conducted time ("follow"). This is the idea of the linear feedback correction
model for ensembles (Wing et al. 2014, doi 10.1098/rsif.2013.1125).
All times are in seconds.
*/

const gauss = (random) =>
  Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

export default class EnsembleTiming {
  constructor(sectionNames, options, random = Math.random) {
    this.options = options;
    this.random = random;
    this.amount = options.amount;
    this.sections = {};
    sectionNames.forEach((name) => {
      this.sections[name] = Object.assign(
        { lag: 0 }, (options.sections || {})[name]);
    });
    this.reset();
  }

  /* 0 = everybody exactly together, 1 = configured spread, 2 = double */
  setAmount(amount) {
    if (amount >= 0) this.amount = amount;
  }

  reset() {
    this.scoreTime = null;
    Object.values(this.sections).forEach((section) => {
      section.deviation = 0;
      section.noteEnd = -Infinity;  // end of the last note, in score time
      section.noteStart = null;     // start of the last note, in score time
      section.dueAt = null;         // exact audio time of the last note
      section.playedAt = -Infinity; // audio time of the last note
    });
  }

  /* Once per point in the score, shared by all sections */
  advance(scoreTime) {
    if (scoreTime === this.scoreTime) return;
    this.scoreTime = scoreTime;
    const { listen, follow, spread } = this.options;
    const all = Object.values(this.sections);
    const mean = all.reduce((sum, s) => sum + s.deviation, 0) / all.length;
    all.forEach((s) => {
      s.deviation += spread * gauss(this.random)
        - listen * (s.deviation - mean)
        - follow * mean;
    });
  }

  /* Returns the audio time at which this section really plays the note.
     time: exact audio time, note: { time, duration } from the score,
     now: current audio time (nothing can be played earlier) */
  schedule(name, time, note, now) {
    const { entryRest, entrySpread, maxOffset } = this.options;
    const section = this.sections[name];
    const scoreTime = Math.round(note.time * 1000) / 1000;
    this.advance(scoreTime);

    // Notes of a chord stay together (the due time tells a chord from a note that
    // is repeated because the music jumped back)
    if (scoreTime === section.noteStart && Math.abs(time - section.dueAt) < 0.005) {
      section.noteEnd = Math.max(section.noteEnd, scoreTime + note.duration);
      return section.playedAt;
    }
    // First note after a rest: less certain, extra scatter that then settles
    if (scoreTime - section.noteEnd > entryRest) {
      section.deviation += entrySpread * gauss(this.random);
    }
    section.noteStart = scoreTime;
    section.dueAt = time;
    section.noteEnd = scoreTime + note.duration;

    const offset = this.amount * (section.lag + section.deviation);
    const limit = maxOffset * Math.max(1, this.amount);
    let playAt = time + Math.max(-limit, Math.min(limit, offset));
    // Never swap or merge successive notes of a section
    playAt = Math.max(playAt, Math.min(section.playedAt + 0.03, time + limit));
    playAt = Math.max(playAt, now);
    section.playedAt = playAt;
    return playAt;
  }
}
