// Prints the STRUCTURE of a Timeline export only. Digits are masked; no real values are shown.
import { readFileSync } from 'node:fs';

const mask = (s) => String(s).replace(/\d/g, '#');
const data = JSON.parse(readFileSync(process.argv[2], 'utf8'));

function paths(v, prefix, out) {
  if (Array.isArray(v)) {
    out.add(prefix + '[]');
    for (const x of v) paths(x, prefix + '[]', out);
  } else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) paths(x, prefix ? prefix + '.' + k : k, out);
  } else if (prefix) out.add(prefix);
}

const coordRe = /^-?\d+(\.\d+)?°?,\s*-?\d+(\.\d+)?°?$/;
const isoRe = /^\d{4}-\d\d-\d\dT/;
const coordEx = new Map();
let timeEx = null;
function scan(v, p) {
  if (typeof v === 'string') {
    if (coordRe.test(v) || /^geo:/.test(v)) { if (!coordEx.has(p)) coordEx.set(p, mask(v)); }
    else if (isoRe.test(v) && !timeEx) timeEx = mask(v);
  } else if (Array.isArray(v)) v.forEach((x) => scan(x, p + '[]'));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) scan(x, p ? p + '.' + k : k);
}

console.log('top-level type:', Array.isArray(data) ? 'array' : typeof data);
console.log('top-level keys:', Array.isArray(data) ? '(array)' : Object.keys(data).join(', '));

const segs = data.semanticSegments || [];
const kinds = {};
const kindPaths = {};
for (const s of segs) {
  const kind = ['visit', 'timelinePath', 'activity'].find((k) => k in s) || 'other';
  kinds[kind] = (kinds[kind] || 0) + 1;
  paths(s, '', (kindPaths[kind] ||= new Set()));
}
console.log('semanticSegments:', segs.length, JSON.stringify(kinds));
for (const [k, set] of Object.entries(kindPaths)) {
  console.log(`-- key paths under ${k}:`);
  [...set].sort().forEach((p) => console.log('   ' + p));
}
scan(segs, 'semanticSegments[]');
const raw = data.rawSignals || [];
console.log('rawSignals:', raw.length);
const rp = new Set();
raw.forEach((r) => paths(r, '', rp));
[...rp].sort().forEach((p) => console.log('   ' + p));
scan(raw, 'rawSignals[]');
console.log('-- coordinate string examples (masked):');
for (const [p, e] of coordEx) console.log(`   ${p}: ${e}`);
console.log('-- timestamp example (masked):', timeEx);
