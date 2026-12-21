import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../src/run.js';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

test('run.js timeout', async () => {
  const { code, stderr } = await run('sleep', ['2'], { timeoutMs: 500 });
  assert.equal(code, 124);
  assert.match(stderr, /Timed out/);
});

test('run.js success', async () => {
  const { code, stdout } = await run('echo', ['hello']);
  assert.equal(code, 0);
  assert.equal(stdout.trim(), 'hello');
});
