import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { openOrReusePr, waitForSonar, mergePr, closePr } from '../src/gatekeeper.js';
import { readFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FAKE_GH = path.join(__dirname, 'fixtures/fake-gh.mjs');
const LOG_FILE = path.join(__dirname, 'fake-gh.log');

const cleanup = () => { try { unlinkSync(LOG_FILE); } catch {} };

test('waitForSonar - success', async () => {
  const fakeFetch = async (url) => {
    if (url.toString().includes('pull_requests/list')) {
      return {
        ok: true,
        json: async () => ({
          pullRequests: [{
            key: '123',
            analysisDate: '2023-01-01',
            commit: { sha: 'abc' }
          }]
        })
      };
    }
    if (url.toString().includes('qualitygates/project_status')) {
      return {
        ok: true,
        json: async () => ({
          projectStatus: { status: 'OK', conditions: [] }
        })
      };
    }
    return { ok: true, json: async () => ({}) };
  };
  const result = await waitForSonar({
    sonarUrl: 'http://fake.sonar',
    token: 'secret',
    projectKey: 'my-project',
    prNumber: '123',
    headSha: 'abc',
    fetchFn: fakeFetch,
    sleep: async () => {},
    now: () => 1000
  });
  assert.strictEqual(result.analyzed, true);
  assert.strictEqual(result.passed, true);
});

test('waitForSonar - error', async () => {
  const fakeFetch = async (url) => {
    if (url.toString().includes('pull_requests/list')) {
      return {
        ok: true,
        json: async () => ({
          pullRequests: [{
            key: '123',
            analysisDate: '2023-01-01',
            commit: { sha: 'abc' }
          }]
        })
      };
    }
    if (url.toString().includes('qualitygates/project_status')) {
      return {
        ok: true,
        json: async () => ({
          projectStatus: { status: 'ERROR', conditions: [{ status: 'FAILED' }] }
        })
      };
    }
    if (url.toString().includes('issues/search')) {
      return {
        ok: true,
        json: async () => ({ issues: [{ rule: 'test-rule', severity: 'BLOCKER', message: 'oops', component: 'c' }] })
      };
    }
    return { ok: true, json: async () => ({}) };
  };
  const result = await waitForSonar({
    sonarUrl: 'http://fake.sonar',
    token: 'secret',
    projectKey: 'my-project',
    prNumber: '123',
    headSha: 'abc',
    fetchFn: fakeFetch,
    sleep: async () => {},
    now: () => 1000
  });
  assert.strictEqual(result.analyzed, true);
  assert.strictEqual(result.passed, false);
  assert.strictEqual(result.issues.length, 1);
});

test('openOrReusePr - reuse existing', async () => {
  process.env.FAKE_GH_LIST = JSON.stringify([{ number: 5, url: 'http://u/5' }]);
  const result = await openOrReusePr({
    repo: 'o/r', branch: 'b', base: 'main', title: 't', body: 'b',
    ghBin: FAKE_GH
  });
  assert.strictEqual(result.number, 5);
  assert.strictEqual(result.reused, true);
});

test('openOrReusePr - create new', async () => {
  process.env.FAKE_GH_LIST = '[]';
  const result = await openOrReusePr({
    repo: 'o/r', branch: 'b', base: 'main', title: 't with "quotes" and $(rm -rf)', body: 'b',
    ghBin: FAKE_GH
  });
  assert.strictEqual(result.number, 7);
  assert.strictEqual(result.url, 'https://github.com/o/r/pull/7');
  assert.strictEqual(result.reused, false);
});

test('waitForSonar - rejects 400 when projectKey is missing in project_status', async () => {
  const fakeFetch = async (url) => {
    const urlStr = url.toString();
    if (urlStr.includes('pull_requests/list')) {
      return {
        ok: true,
        json: async () => ({
          pullRequests: [{
            key: '123',
            analysisDate: '2023-01-01',
            commit: { sha: 'abc' }
          }]
        })
      };
    }
    if (urlStr.includes('qualitygates/project_status')) {
      if (!urlStr.includes('projectKey=')) {
        return { ok: false, status: 400, text: async () => 'Missing projectKey' };
      }
      return {
        ok: true,
        json: async () => ({
          projectStatus: { status: 'OK', conditions: [] }
        })
      };
    }
    return { ok: true, json: async () => ({}) };
  };

  await assert.rejects(async () => {
    await waitForSonar({
      sonarUrl: 'http://fake.sonar',
      token: 'secret',
      projectKey: '',
      prNumber: '123',
      headSha: 'abc',
      fetchFn: fakeFetch,
      sleep: async () => {},
      now: () => 1000
    });
  }, /HTTP 400|Bad Request/);
});
