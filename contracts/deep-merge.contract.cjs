// Contract for the shared deep-merge helper, owned by the humans, not by the agent that writes the helper.
// Usage: node contracts/deep-merge.contract.cjs <targetDir>
// Runs the target's lib/utils/deep-merge.js and the target's own lodash _.merge side by side on fresh copies of the
// same inputs. Exit 0 only when every case agrees on the result (deep, prototype-aware) and on which nested objects
// are shared with the sources. Prints every disagreement.
'use strict';
const path = require('node:path');
const { isDeepStrictEqual, inspect } = require('node:util');

const targetDir = path.resolve(process.argv[2] || '.');
const deepMerge = require(path.join(targetDir, 'lib/utils/deep-merge.js'));
if (typeof deepMerge !== 'function') {
  console.log("✗ export shape: the module must export the function itself — `module.exports = deepMerge;` — because migrated files use `const deepMerge = require('…/deep-merge')`");
  console.log('0/13 cases agree with lodash _.merge (wrong export shape)');
  process.exit(1);
}
const lodashMerge = require(path.join(targetDir, 'node_modules/lodash/merge.js'));

class Box { constructor() { this.x = 1; } }
const fn = () => 1;

// Each case builds fresh inputs (merge mutates) and may probe which source objects the result shares.
const cases = [
  { name: 'nested objects', make: () => [{ a: { b: 1, c: { d: 2 } } }, { a: { c: { e: 3 } }, f: 4 }] },
  { name: 'arrays merge by index', make: () => [{ a: [1, { x: 1 }, 3] }, { a: [9, { y: 2 }] }] },
  { name: 'undefined never overwrites', make: () => [{ a: 1, b: { c: 2 } }, { a: undefined, b: { c: undefined } }] },
  { name: 'null overwrites', make: () => [{ a: 1, b: { c: 2 } }, { a: null, b: null }] },
  { name: 'several sources, left to right', make: () => [{ a: 1 }, { a: 2, b: { c: 1 } }, { b: { c: 2, d: 3 } }, null, undefined] },
  { name: 'object onto a primitive is deep-copied', make: () => [{ a: 1 }, { a: { b: { c: 1 } } }],
    probe: (r, s) => [r.a === s[0].a, r.a.b === s[0].a.b] },
  { name: 'array onto a non-array is deep-copied', make: () => [{ a: 'x' }, { a: [{ b: 1 }, [2]] }],
    probe: (r, s) => [r.a === s[0].a, r.a[0] === s[0].a[0], r.a[1] === s[0].a[1]] },
  { name: 'object into missing key is deep-copied', make: () => [{}, { a: { b: { c: [1, { d: 1 }] } } }],
    probe: (r, s) => [r.a === s[0].a, r.a.b === s[0].a.b, r.a.b.c === s[0].a.b.c, r.a.b.c[1] === s[0].a.b.c[1]] },
  { name: 'Date is assigned as-is', make: () => [{ a: { x: 1 }, b: 1 }, { a: new Date(0), b: new Date(1) }],
    probe: (r, s) => [r.a === s[0].a, r.b === s[0].b] },
  { name: 'class instance is assigned as-is', make: () => [{ a: 1 }, { a: new Box() }], probe: (r, s) => [r.a === s[0].a] },
  { name: 'functions are assigned as-is', make: () => [{ a: 1 }, { a: fn }], probe: (r) => [r.a === fn] },
  { name: 'returns the destination', make: () => [{ a: 1 }, { b: 2 }], probe: (r, s, d) => [r === d] },
  { name: 'prototype pollution is ignored',
    make: () => [{}, JSON.parse('{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"ok":1}')],
    // only safety is compared here: skipping "constructor" entirely (stricter than lodash) is allowed
    probe: (r) => [({}).polluted === undefined, Object.prototype.polluted === undefined, r.ok === 1], probeOnly: true }
];

function runOne(fn, c) {
  const [dest, ...sources] = c.make();
  try {
    const result = fn(dest, ...sources);
    return { result, probe: c.probe ? c.probe(result, sources, dest) : [] };
  } catch (e) {
    return { error: String(e && e.message) };
  }
}

const failures = [];
for (const c of cases) {
  const expected = runOne(lodashMerge, c);
  const got = runOne(deepMerge, c);
  delete Object.prototype.polluted;
  const same = c.probeOnly ? isDeepStrictEqual(got.probe, expected.probe) && !got.error : isDeepStrictEqual(got, expected);
  if (!same) failures.push({ name: c.name, expected, got });
}

for (const f of failures) {
  console.log(`✗ ${f.name}\n  lodash _.merge: ${inspect(f.expected, { depth: 6 })}\n  deepMerge:      ${inspect(f.got, { depth: 6 })}`);
}
console.log(`${cases.length - failures.length}/${cases.length} cases agree with lodash _.merge`);
process.exit(failures.length ? 1 : 0);
