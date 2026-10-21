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
    // Original behaviour paused the music when the hands stopped moving or the
    // conductor left the frame. Off in ictus mode: the orchestra keeps playing.
    "stopWhenStill": false,
    "stopWhenPoseLost": false
  },
  // Beat detection tuning (see beat-detector.js). Distances are fractions of
  // the calibrated arm span. Values chosen from simulated conducting tests.
  "beats": {
    "minStrokeDepth": 0.05,
    "reboundHeight": 0.015,
    "smoothingFrames": 2,
    "outlierRatio": 0.3,
    "pauseResetBeats": 4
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