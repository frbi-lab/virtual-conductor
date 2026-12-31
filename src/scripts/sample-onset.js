/*
The free samples start sounding after very different delays (5 to 165 ms), which
would drown any deliberate timing. alignOnset() shifts a recording so that it
reaches 10 % of its early peak level at the same moment in every sample.
*/

const THRESHOLD = 0.1;   // fraction of the peak level in the first 1.5 s
const WINDOW = 0.01;     // s, level measurement window
const HOP = 0.001;       // s
const FADE = 0.003;      // s, avoids a click where a recording is cut

/* channels: array of Float32Array. Returns seconds until the sound is audible */
export function findOnset(channels, sampleRate) {
  const size = Math.round(WINDOW * sampleRate);
  const hop = Math.round(HOP * sampleRate);
  const end = Math.min(channels[0].length - size, Math.round(1.5 * sampleRate));
  const levels = [];
  // Start before the recording, so that an immediate attack is measured correctly
  for (let start = hop - size; start < end; start += hop) {
    let sum = 0;
    channels.forEach((data) => {
      for (let i = Math.max(0, start); i < start + size; i++) sum += data[i] * data[i];
    });
    levels.push(Math.sqrt(sum));
  }
  const peak = levels.reduce((a, b) => Math.max(a, b), 0);
  if (!(peak > 0)) return null; // silent or too short: leave as it is
  const index = levels.findIndex((level) => level > THRESHOLD * peak);
  return (hop - size + index * hop + size / 2) / sampleRate;
}

/* Returns new channel data with the onset at `target` seconds */
export function alignOnset(channels, sampleRate, target) {
  const onset = findOnset(channels, sampleRate);
  if (onset === null) return channels;
  const shift = Math.round((onset - target) * sampleRate); // > 0: cut, < 0: pad
  const fade = Math.round(FADE * sampleRate);
  return channels.map((data) => {
    const out = new Float32Array(data.length - shift);
    if (shift >= 0) {
      out.set(data.subarray(shift));
      for (let i = 0; i < fade && shift > 0; i++) out[i] *= i / fade;
    } else {
      out.set(data, -shift);
    }
    return out;
  });
}
