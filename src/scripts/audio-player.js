/*
Copyright 2019 Google LLC

Licensed to the Apache Software Foundation (ASF) under one
or more contributor license agreements.  See the NOTICE file
distributed with this work for additional information
regarding copyright ownership.  The ASF licenses this file
to you under the Apache License, Version 2.0 (the
"License"); you may not use this file except in compliance
with the License.  You may obtain a copy of the License at

  http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing,
software distributed under the License is distributed on an
"AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
KIND, either express or implied.  See the License for the
specific language governing permissions and limitations
under the License.
*/

import Tone from 'tone';
import config from '../config.js';
import { getBeatLengthFromTempo, constrain } from './helpers';
import EnsembleTiming from './ensemble-timing';
import { alignOnset } from './sample-onset';
import { alignmentTempo } from './beat-pattern';

export default class AudioPlayer {
  constructor(props) {
    this.props = props;
    this.instrumentsLoaded = 0;
    this.activeInstruments = [];
    this.velocity = 0.7;  // Arbitrary starting point that will be overridden by user
    this.finishedInstruments = 0;
    this.totalMeasures = (props.song.duration / 60) * (props.song.header.bpm / 4);
    this.ensembleTiming = new EnsembleTiming(
      props.song.tracks.map(track => track.instrument), config.ensemble);
    this.beatsPerBar = (props.song.header.timeSignature || [4])[0];
    this.baseBpm = props.song.header.bpm; // the conductor's tempo, without alignment nudges
    this.loadInstruments();
  }

  /* How far apart the sections play: 0 = exactly together, 1 = normal */
  setEnsembleAmount(amount) {
    this.ensembleTiming.setAmount(amount);
  }

  /* Called from main.js when tempo received from PoseController */
  setTempo(tempo) {
    this.baseBpm = constrain(tempo, {
      min: 0,
      max: config.detection.maximumBpm
    });
    if (!this.alignTimer) Tone.Transport.bpm.value = this.baseBpm;
  }

  /*
    Called on each conducting beat (ictus mode). Brings the music onto the
    beat: beatNumber (1..n) is the beat of the bar the conductor gave, or null
    if not known yet (then the music only moves to its nearest beat).
    beatTime is the beat's performance.now() time.
  */
  alignToBeat(beatTime, beatNumber) {
    const opts = config.alignment || {};
    if (opts.enabled === false || Tone.Transport.state !== 'started') return;
    // Audio time at which the beat was given (what was sounding at that moment)
    const raw = Tone.context.rawContext || {};
    const outputLatency = raw.outputLatency || raw.baseLatency || 0;
    const audioTime = Tone.context.currentTime - (performance.now() - beatTime) / 1000 - outputLatency;
    const pos = Tone.Transport.getTicksAtTime(audioTime) / Tone.Transport.PPQ;
    if (!(pos >= 0)) return;
    const n = this.beatsPerBar;
    const a = alignmentTempo(this.baseBpm, pos - n * Math.floor(pos / n), beatNumber, n, opts);
    if (a.jump) Tone.Transport.ticks = Math.max(0, Tone.Transport.ticks + a.jump * Tone.Transport.PPQ);
    // Play slightly faster/slower for one beat, then back to the conductor's tempo
    Tone.Transport.bpm.value = a.bpm;
    clearTimeout(this.alignTimer);
    this.alignTimer = setTimeout(() => {
      this.alignTimer = null;
      Tone.Transport.bpm.value = this.baseBpm;
    }, (opts.catchUpBeats || 1) * 60000 / this.baseBpm);
  }

  /* Set up effects, then call function to generate samplers */
  async loadInstruments() {
    // Make it sounds nice
    const gain = new Tone.Gain(config.tone.gain);
    const jcReverb = new Tone.JCReverb();
    const reverb = new Tone.Reverb(config.tone.reverb);
    jcReverb.wet.value = config.tone.jcReverbWet;
    reverb.wet.value = config.tone.reverbWet;
    await reverb.generate();

    this.generateSamplers({ gain, jcReverb, reverb });
  }

  /* Generates samplers for each track in the piece */
  generateSamplers(effects) {
    // Instruments should be given their official MIDI name, but lowercase,
    // e.g. 'cello'. This will be under tracks[i].instrument in the song json.
    this.props.song.tracks.forEach((track) => {
      this.activeInstruments.push(track.instrument);
      track.sampler = new Tone.Sampler(
        this.props.samples[track.instrument], // Sample URLs in samples.json
        () => {
          this.alignSamples(track);
          this.instrumentLoadCallback(); // Tells main.js the loading progress
        },
        config.paths.samplesPath // Root path for samples
      ).chain(effects.gain, effects.jcReverb, effects.reverb, Tone.Master);
    });
  }

  /* Shift every sample so that it becomes audible after the same delay */
  alignSamples(track) {
    const target = config.ensemble.sampleOnset;
    if (target === false) return;
    Object.keys(this.props.samples[track.instrument]).forEach((name) => {
      const buffer = track.sampler._buffers.get(Tone.Frequency(name).toMidi());
      const original = buffer.get();
      const channels = [];
      for (let i = 0; i < original.numberOfChannels; i++) channels.push(original.getChannelData(i));
      const aligned = alignOnset(channels, original.sampleRate, target);
      const result = Tone.context.createBuffer(aligned.length, aligned[0].length, original.sampleRate);
      aligned.forEach((data, i) => result.copyToChannel(data, i));
      buffer.set(result);
    });
  }

  /* Go through each track and trigger load function */
  queueSong() {
    const song = this.props.song;
    const startTime = this.props.song.startTime;

    // Queue each of the tracks
    Tone.Transport.bpm.value = this.startingBpm = song.header.bpm;
    Tone.Transport.timeSignature = song.header.timeSignature;
    song.tracks.forEach((track) => {
      this.queueTrack(track, track.sampler);
    });

    Tone.Transport.position = startTime;
  }

  /* Add all notes to the Transport, with the relevant instrument */
  queueTrack(track, instrument) {
    new Tone.Part((time, note) => {
      const measures = parseInt(Tone.Transport.position.split(':')[0]) + 1;
      this.props.setSongProgress(100 * measures / this.totalMeasures)

      // Only play the instrument this bar if it's active
      if (this.activeInstruments.includes(track.instrument)) {
        // Adjust note duration based on tempo (slower tempo = longer notes)
        const durationRatio = this.startingBpm / Math.max(Tone.Transport.bpm.value, config.detection.minimumBpm);
        const duration = constrain(note.duration * durationRatio, {
          max: config.detection.maximumDuration,
          min: config.detection.minimumDuration
        });

        const velocity = constrain(this.velocity, {
          max: config.detection.maximumVelocity,
          min: config.detection.minimumVelocity
        });

        // Each section plays a few milliseconds early or late, like real players
        const playAt = this.ensembleTiming.schedule(
          track.instrument, time, note, Tone.context.currentTime);
        // Cue a note to be triggered at the time, with the pitch and duration
        instrument.triggerAttackRelease(note.name, duration, playAt, velocity);
        this.props.triggerAnimation(track.instrument, duration, this.velocity);
      }
    }, track.notes).start();
  }

  /* Updates the loading screen with current progress */
  instrumentLoadCallback() {
    this.instrumentsLoaded++;
    const totalTracks = this.props.song.tracks.length;
    const percentage = 100 * this.instrumentsLoaded / totalTracks;
    this.props.setInstrumentsLoaded(percentage);
  }

  /* Change which instruments are playing based on PoseController data */
  setInstrumentGroup(i) {
    if (!config.zones[i]) return; // keep current group if zone is unknown
    this.activeInstruments = config.zones[i].instruments
  }

  /* Change velocity based on PoseController data */
  setVelocity(vel) {
    this.velocity = vel;
  }

  getBeatLength() {
    return getBeatLengthFromTempo(Tone.Transport.bpm.value);
  }

  start() {
    Tone.Transport.start();
  }

  stop() {
    Tone.Transport.pause();
  }

  restart() {
    Tone.Transport.stop();
    clearTimeout(this.alignTimer);
    this.alignTimer = null;
    this.beatsElapsed = 0;
    this.ensembleTiming.reset();
    Tone.Transport.bpm.value = this.baseBpm = this.startingBpm;
  }
}