// Fetches the string samples Semi-Conductor needs from the free
// Sonatina Symphonic Orchestra library (CC Sampling Plus 1.0,
// https://github.com/peastman/sso) and rewrites src/assets/samples.json
// to point at them. Usage: npm run fetch-samples   (needs git)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const samplesJson = path.join(root, 'src/assets/samples.json');
const outDir = path.join(root, 'static/samples');
const cache = path.join(root, '.sso-cache');
const SSO = 'Sonatina Symphonic Orchestra/Samples';

const git = (args, cwd) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'inherit'] }).toString();

if (!fs.existsSync(cache)) {
  console.log('Cloning Sonatina file list (no audio yet)…');
  git(['clone', '--depth', '1', '--filter=blob:none', '--no-checkout', 'https://github.com/peastman/sso.git', cache], root);
}
const allFiles = git(['ls-tree', '-r', '--name-only', 'HEAD'], cache).split('\n').filter(Boolean);

// Index Sonatina files by "folder/lowercase-stem"
const index = new Map();
for (const f of allFiles) {
  if (!f.startsWith(SSO + '/')) continue;
  const rel = f.slice(SSO.length + 1);
  const ext = path.extname(rel).toLowerCase();
  if (!['.wav', '.flac'].includes(ext)) continue;
  const key = rel.slice(0, -ext.length).toLowerCase();
  if (!index.has(key) || ext === '.wav') index.set(key, f); // prefer wav
}

const localName = (src) => src.slice(SSO.length + 1).replace(/([a-g])#(\d)/gi, '$1S$2');

const samples = JSON.parse(fs.readFileSync(samplesJson, 'utf8'));
const wanted = [];
const missing = [];
for (const [instrument, notes] of Object.entries(samples)) {
  for (const [note, file] of Object.entries(notes)) {
    // Original names look like "Violin/violin-aS3.mp3"; Sonatina uses "#" for sharps
    const stem = decodeURIComponent(file).replace(/\.(mp3|wav|flac)$/i, '').replace(/([a-g])S(\d)$/i, '$1#$2').toLowerCase();
    const src = index.get(stem);
    if (!src) { missing.push(`${instrument} ${note} (${file})`); delete notes[note]; continue; }
    // Store sharps as "S" (e.g. a#3 -> aS3): static servers mishandle "#" in file names
    const rel = localName(src);
    notes[note] = rel.split('/').map(encodeURIComponent).join('/');
    wanted.push(src);
  }
}

console.log(`Downloading ${wanted.length} sample files…`);
git(['sparse-checkout', 'set', '--no-cone', '/LICENSE', ...wanted.map(w => '/' + w)], cache);
git(['checkout', 'HEAD'], cache);

for (const src of wanted) {
  const dest = path.join(outDir, localName(src));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(path.join(cache, src), dest);
}
fs.writeFileSync(samplesJson, JSON.stringify(samples, null, 2) + '\n');
fs.copyFileSync(path.join(cache, 'LICENSE'), path.join(outDir, 'SONATINA-LICENSE.txt'));

console.log(`Done: ${wanted.length} files in static/samples, samples.json updated.`);
if (missing.length) console.log(`Not found in Sonatina (skipped, Tone.js interpolates):\n  ${missing.join('\n  ')}`);
