import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { survey } from '../src/surveyor.js';

test('surveyor functions list unique sorted', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'surveyor-'));
  mkdirSync(join(tmp, 'lib'));
  writeFileSync(join(tmp, 'lib', 'test.js'), 'const _ = require("lodash"); _.get({}); _.has({}); _.get({}); _.has({});');
  
  const results = survey({ targetDir: tmp, include: 'lib/', detect: 'require\\([\'"]lodash[\'"]\\)' });
  assert.equal(results.length, 1);
  assert.deepEqual(results[0].functions, ['get', 'has']);
});
