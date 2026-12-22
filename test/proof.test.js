import test from 'node:test';
import assert from 'node:assert/strict';
import { parseChangedLines, parseLcov, judge } from '../src/proof.js';

test('parseChangedLines parses hunk headers correctly', () => {
  const diff = `@@ -1,3 +20,2 @@
-old1
-old2
+new1
+new2
`;
  const lines = parseChangedLines(diff);
  assert.deepEqual(lines, [20, 21]);
});

test('parseChangedLines handles omitted count (defaults to 1) and pure deletion (count=0)', () => {
  const diff = `@@ -5 +10 @@
+single line added
@@ -15,0 +20,2 @@
+pure addition
+second added
@@ -25,2 +30,0 @@
-pure deletion
-second deleted
`;
  const lines = parseChangedLines(diff);
  assert.deepEqual(lines, [10, 20, 21]);
});

test('parseLcov extracts DA records for matching SF section', () => {
  const lcov = `SF:lib/a.js
DA:1,5
DA:2,0
end_of_record
SF:lib/b.js
DA:1,10
end_of_record
`;
  const hitsA = parseLcov(lcov, 'lib/a.js');
  assert.equal(hitsA.get(1), 5);
  assert.equal(hitsA.get(2), 0);
  assert.equal(hitsA.has(3), false);

  const hitsB = parseLcov(lcov, 'lib/b.js');
  assert.equal(hitsB.get(1), 10);
});

test('judge computes covered, uncovered, and ok correctly', () => {
  // changedLines: [10, 11, 12, 13]
  // hitsMap: 10 has 2 hits, 11 has 0 hits, 12 has 1 hit, 13 has no DA record (not executable)
  const hitsMap = new Map([
    [10, 2],
    [11, 0],
    [12, 1]
  ]);

  const res = judge([10, 11, 12, 13], hitsMap);
  assert.equal(res.changed, 4);
  assert.deepEqual(res.executable, [10, 11, 12]);
  assert.deepEqual(res.covered, [10, 12]);
  assert.deepEqual(res.uncovered, [11]);
  assert.equal(res.ok, false);

  // When all executable changed lines are covered:
  const resOk = judge([10, 12], hitsMap);
  assert.equal(resOk.ok, true);

  // When no changed line is executable:
  const resNoExec = judge([13], hitsMap);
  assert.equal(resNoExec.executable.length, 0);
  assert.equal(resNoExec.ok, true);
});

test('parseLcov fails closed: no section, or an ambiguous suffix match, proves nothing', () => {
  const lcov = 'SF:lib/a.js\nDA:1,1\nend_of_record\nSF:other/lib/a.js\nDA:1,0\nend_of_record\n';
  assert.equal(parseLcov(lcov, 'lib/missing.js'), null);
  assert.equal(parseLcov('', 'lib/a.js'), null);
  assert.equal(parseLcov(lcov, 'lib/a.js').get(1), 1, 'exact path wins; a suffix lookalike is ignored');
  const dup = 'SF:lib/a.js\nDA:1,1\nend_of_record\nSF:./lib/a.js\nDA:1,0\nend_of_record\n';
  assert.equal(parseLcov(dup, 'lib/a.js'), null, 'two sections for one file is ambiguous');
});

test('proveChange fails closed when the coverage run produces no lcov file', async () => {
  const { proveChange } = await import('../src/proof.js');
  const runFn = async (cmd) => (cmd === 'git'
    ? { code: 0, stdout: '@@ -3 +3 @@\n', stderr: '' }
    : { code: 0, stdout: 'tests passed', stderr: '' });
  const r = await proveChange({ targetDir: '.', file: 'lib/a.js', baseRef: 'origin/master', coverageCommand: 'true {dir}', runFn });
  assert.equal(r.ok, false);
  assert.match(r.reason, /coverage unavailable/);
});
