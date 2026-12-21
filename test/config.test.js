import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config.js';

test('loadConfig loads migration.json fields', () => {
  const env = { TARGET_DIR: '/tmp/repo' };
  const config = loadConfig({ env, cwd: process.cwd() });
  assert.equal(config.repo, 'mrstrange1708/serverless-step-functions');
  assert.equal(config.targetDir, '/tmp/repo');
});

test('config.plannerModel defaults to "google:gemini-3.5-flash-lite"', () => {
  const env = { TARGET_DIR: '/tmp/repo' };
  const config = loadConfig({ env, cwd: process.cwd() });
  assert.equal(config.plannerModel, 'google:gemini-3.5-flash-lite');
});

test('import("@future-agi/omega-core") resolves and exports defineWorkflow', async () => {
  const omega = await import('@future-agi/omega-core');
  assert.equal(typeof omega.defineWorkflow, 'function');
});

test('loadConfig throws if TARGET_DIR is missing', () => {
  assert.throws(() => loadConfig({ env: {} }), /TARGET_DIR is required/);
});
