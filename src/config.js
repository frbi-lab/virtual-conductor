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

export default {
  "paths": {
    "samplesPath": "/samples/",
    "texturesPath": "/textures/"
  },
  "display": {
    // Size of the camera image used for tracking and drawing. The height is
    // recalculated at startup from the camera's real aspect ratio, so the
    // whole camera picture is used (the old fixed 600x500 cut off the sides
    // of a 16:9 laptop camera, forcing the conductor to stand far back).
    "height": 450,
    "width": 800,
    "color": "white",
    "lineWidth": 8,
    "pointRadius": 3,
    "maxTempoDisplay": 250,
    "roseInterval": 1800,
    "roseSpeed": 25
  },
  "tone": {
    "gain": 0.3,
    "reverb": 3,
    "jcReverbWet": 0.2,
    "reverbWet": 0.3
  },
  "smoothing": {
    "jumpDetection": false,
    "smoothing": 0.67,
    "maxJumpRatio": 0.4,
    "jumpResetTime": 500,
    "speedSmoothing": 0.8
  },
  "posenet": {
    "algorigthm": "multi-pose",
    "flipHorizontal": true,
    "mobileNetArchitecture": 0.75, // 1.01
    "outputStride": 16,
    "imageScaleFactor": 0.33, // 0.5
    "minPoseConfidence": 0.2,
    "minPartConfidence": 0.1
  },
  "detection": {
    "calibrationMargin": 50,
    "distanceMeasurementNumber": 5,
    "distanceMeasurementInterval": 50,
    "beatDistanceArmspanRatio": 0.4,
    "minimumBpm": 40,
    "maximumBpm": 200,
    "minimumDuration": 0.05,
    "maximumDuration": 6,
    "minimumVelocity": 0.1,
    "maximumVelocity": 1,
    "beatLengthStoppingIntervalRatio": 0.4,
    "stoppingDistanceArmspanRatio": 0.08,
    // Tempo mode: "ictus" = tempo from the time between beat points (low point
    // of each stroke); without strokes the last tempo continues.
    // "speed" = original 2018 behaviour (tempo from hand speed).
    "tempoMode": "ictus",
    // In ictus mode the hand that beats is found automatically; the other hand
    // controls dynamics (moving up/down) and cues (pointing at a section).
    // Original behaviour paused the music when the hands stopped moving or the
    // conductor left the frame. Off in ictus mode: the orchestra keeps playing.
    "stopWhenStill": false,
    "stopWhenPoseLost": false
  },
  // Beat detection tuning (see beat-detector.js). Distances are fractions of
  // the calibrated arm span. Values chosen from simulated conducting tests.
  "beats": {
    // 0.035 (was 0.05): small piano strokes were missed in simulation
    "minStrokeDepth": 0.035,
    "reboundHeight": 0.015,
    "smoothingFrames": 2,
    "outlierRatio": 0.3,
    "pauseResetBeats": 4
  },
  // Sections play slightly apart instead of exactly together (ensemble-timing.js).
  // Times in seconds. The resulting scatter between two sections (about 24 ms) is
  // in the range measured in string quartets and trios (24-49 ms). The lags per
  // section are assumptions, to be tuned by ear: negative = plays earlier.
  "ensemble": {
    "amount": 1,           // start value of the slider: 0 = together, 2 = double
    "spread": 0.015,       // random part per section and point in the score
    "listen": 0.5,         // how much sections correct towards each other (0-1)
    "follow": 0.3,         // how much the group is pulled back to the beat (0-1)
    "entryRest": 0.4,      // rest (score time) after which a note counts as an entry
    "entrySpread": 0.02,   // extra scatter on such an entry
    "maxOffset": 0.06,
    "sections": {
      "violin": { "lag": 0 },
      "string ensemble 1": { "lag": 0.004 },
      "viola": { "lag": 0.004 },
      "cello": { "lag": -0.004 },
      "contrabass": { "lag": -0.010 }
    },
    // Where every sample becomes audible after loading; false = leave samples as recorded
    "sampleOnset": 0.015
  },
  // Music follows the conductor's bar: beat 1 of the music lands on the
  // conductor's downbeat (needs the beat pattern, see beat-pattern.js).
  // Small offsets are corrected by playing up to maxAdjust faster/slower for
  // catchUpBeats beats; offsets of jumpThreshold beats or more jump.
  "alignment": {
    "enabled": true,
    "catchUpBeats": 1,
    "maxAdjust": 0.25,
    "jumpThreshold": 0.75
  },
  // The free hand (see expression-hand.js). Distances are fractions of the arm span.
  "expression": {
    "startLevel": 0.6,
    "dynamicsGain": 1.2,
    "speedWindowMs": 500,
    "dynamicsDeadzone": 0.05,
    "dynamicsMaxSpeed": 0.9,
    "raisedBelowShoulder": 0.3,
    "settleMs": 400,
    "pointWristTolerance": 0.15,
    "pointElbowTolerance": 0.12,
    "pointSideOffset": 0.2,
    "pointHoldMs": 250,
    "cueTimeoutMs": 3000
  },
  // Hand zones as fractions of the image width (0 = left edge, 1 = right edge)
  "zones": [
    {
      "start": 0,
      "end": 0.433,
      "instruments": ["violin", "string ensemble 1"]
    },
    {
      "start": 0.433,
      "end": 0.567,
      "instruments": ["violin", "string ensemble 1", "viola", "cello", "contrabass"]
    },
    {
      "start": 0.567,
      "end": 1,
      "instruments": ["viola", "cello", "contrabass"]
    }
  ]
}