import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../src/run.js';

test('run.js cleanEnv hides SONAR_TOKEN', async () => {
  process.env.SONAR_TOKEN = 'secret';
  const { stdout } = await run('node', ['-e', 'console.log(process.env.SONAR_TOKEN ?? "none")'], { cleanEnv: true });
  assert.equal(stdout.trim(), 'none');
  delete process.env.SONAR_TOKEN;
});
