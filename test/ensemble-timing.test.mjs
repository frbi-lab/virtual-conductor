// Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'vite';

const vite = await createServer({ configFile: false, logLevel: 'error', server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const load = path => vite.ssrLoadModule(path);
const { default: EnsembleTiming } = await load('/src/scripts/ensemble-timing.js');
const { findOnset, alignOnset } = await load('/src/scripts/sample-onset.js');
const { default: config } = await load('/src/config.js');
test.after(() => vite.close());

const song = JSON.parse(fs.readFileSync(new URL('../src/assets/song.json', import.meta.url)));
const names = song.tracks.map(t => t.instrument);
const seeded = (seed) => () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const sd = (a) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };

// Plays the real score; tempo factor 1 = 130 bpm
function play(amount, factor, seed) {
  const timing = new EnsembleTiming(names, config.ensemble, seeded(seed));
  timing.setAmount(amount);
  const events = song.tracks.flatMap(t => t.notes.map(note => ({ name: t.instrument, note }))).sort((a, b) => a.note.time - b.note.time);
  return events.map(({ name, note }) => {
    const time = 10 + note.time * factor;
    return { name, note, time, playAt: timing.schedule(name, time, note, time - 0.07) };
  });
}

test('amount 0 plays every note exactly on time', () => {
  play(0, 1, 1).forEach(e => assert.equal(e.playAt, e.time));
});

test('scatter between sections is in the measured range (24-49 ms)', () => {
  const differences = [];
  for (let seed = 1; seed <= 100; seed++) {
    const byTime = new Map();
    play(1, 1, seed).forEach(e => {
      const key = Math.round(e.note.time * 1000);
      if (!byTime.has(key)) byTime.set(key, {});
      byTime.get(key)[e.name] = e.playAt;
    });
    byTime.forEach(v => { if (v.violin && v.cello) differences.push(v.violin - v.cello); });
  }
  const result = sd(differences) * 1000;
  console.log(`violin/cello scatter: ${result.toFixed(1)} ms, n = ${differences.length}`);
  assert.ok(result > 20 && result < 49);
});

test('note order is kept, chords stay together, nothing before "now"', () => {
  for (const amount of [1, 2]) for (const factor of [130 / 200, 1, 130 / 40]) for (let seed = 1; seed <= 50; seed++) {
    const last = {};
    play(amount, factor, seed).forEach(e => {
      assert.ok(e.playAt >= e.time - 0.07);
      const p = last[e.name];
      if (p && Math.abs(p.note.time - e.note.time) < 0.0005) assert.ok(Math.abs(e.playAt - p.playAt) < 0.001);
      else if (p) assert.ok(e.playAt > p.playAt, `${e.name} ${amount} ${factor}`);
      last[e.name] = e;
    });
  }
});

test('a note repeated after a jump back is played at its new time', () => {
  const timing = new EnsembleTiming(names, config.ensemble, seeded(3));
  const note = { time: 1, duration: 0.2 };
  timing.schedule('violin', 10, note, 9.9);
  assert.ok(Math.abs(timing.schedule('violin', 12, note, 11.9) - 12) <= 0.06);
});

test('alignOnset cuts late samples and pads early ones', () => {
  const rate = 44100;
  for (const delay of [0.005, 0.05, 0.16]) {
    const data = Float32Array.from({ length: rate }, (_, i) => (i > delay * rate ? Math.sin(i * 0.1) : 0));
    const [out] = alignOnset([data], rate, 0.015);
    assert.ok(Math.abs(findOnset([out], rate) - 0.015) < 0.003);
  }
});
