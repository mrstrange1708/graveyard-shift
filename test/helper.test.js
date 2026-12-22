import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { readApprovals, approve } from '../src/approvals.js';
import { buildHelper } from '../src/helper-builder.js';

test('approvals round-trip', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'undertaker-appr-'));
  try {
    assert.deepEqual(readApprovals(tmp), {});
    approve(tmp, 'deep-merge');
    const loaded = readApprovals(tmp);
    assert.ok(loaded['deep-merge']);
    assert.ok(loaded['deep-merge'].approvedAt);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('buildHelper - exists when helper file already present on base', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'undertaker-bh-'));
  try {
    const helperPath = 'lib/utils/deep-merge.js';
    fs.mkdirSync(path.join(tmp, 'lib', 'utils'), { recursive: true });
    fs.writeFileSync(path.join(tmp, helperPath), 'module.exports = {};');

    const config = {
      targetDir: tmp,
      baseBranch: 'master',
      repo: 'test/repo',
      stateDir: path.join(tmp, 'state'),
      helpers: {
        'deep-merge': {
          path: helperPath,
          test: 'lib/utils/deep-merge.test.js',
          spec: 'spec'
        }
      }
    };

    let synced = false;
    const deps = {
      log: { line: () => {}, event: () => {} },
      git: {
        syncBase: async () => { synced = true; },
        freshBranch: async () => {},
        checkoutBase: async () => {}
      },
      tirion: {},
      inspector: {},
      gatekeeper: {},
      fileExists: (p) => fs.existsSync(p)
    };

    const res = await buildHelper({ name: 'deep-merge', config, deps });
    assert.equal(res.status, 'exists');
    assert.ok(synced);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('buildHelper - merged path when tirion succeeds, files match, proof ok, and sonar passes', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'undertaker-bh2-'));
  try {
    const helperPath = 'lib/utils/deep-merge.js';
    const testPath = 'lib/utils/deep-merge.test.js';
    fs.mkdirSync(path.join(tmp, 'lib', 'utils'), { recursive: true });

    const config = {
      targetDir: tmp,
      baseBranch: 'master',
      repo: 'test/repo',
      stateDir: path.join(tmp, 'state'),
      helpers: {
        'deep-merge': {
          path: helperPath,
          test: testPath,
          spec: 'spec'
        }
      }
    };

    const deps = {
      log: { line: () => {}, event: () => {} },
      git: {
        syncBase: async () => {},
        freshBranch: async () => {},
        commitAll: async () => {},
        filesChangedSince: async () => [helperPath, testPath],
        pushBranch: async () => {},
        headSha: async () => 'sha123',
        checkoutBase: async () => {}
      },
      tirion: {
        runTirion: async () => ({ ok: true })
      },
      inspector: {
        proveChange: async () => ({ testsPassed: true, ok: true, covered: [1, 2], executable: [1, 2] })
      },
      gatekeeper: {
        openOrReusePr: async () => ({ number: 42, url: 'https://github.com/test/repo/pull/42' }),
        waitForSonar: async () => ({ analyzed: true, passed: true, status: 'OK' }),
        mergePr: async () => {}
      },
      fileExists: () => false
    };

    const res = await buildHelper({ name: 'deep-merge', config, deps });
    assert.equal(res.status, 'merged');
    assert.equal(res.prUrl, 'https://github.com/test/repo/pull/42');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('buildHelper - refuses when an extra file changed', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'undertaker-bh3-'));
  try {
    const helperPath = 'lib/utils/deep-merge.js';
    const testPath = 'lib/utils/deep-merge.test.js';
    fs.mkdirSync(path.join(tmp, 'lib', 'utils'), { recursive: true });

    const config = {
      targetDir: tmp,
      baseBranch: 'master',
      repo: 'test/repo',
      stateDir: path.join(tmp, 'state'),
      helpers: {
        'deep-merge': {
          path: helperPath,
          test: testPath,
          spec: 'spec'
        }
      }
    };

    const deps = {
      log: { line: () => {}, event: () => {} },
      git: {
        syncBase: async () => {},
        freshBranch: async () => {},
        commitAll: async () => {},
        filesChangedSince: async () => [helperPath, testPath, 'extra.js'],
        checkoutBase: async () => {}
      },
      tirion: {
        runTirion: async () => ({ ok: true })
      },
      inspector: {},
      gatekeeper: {},
      fileExists: () => false
    };

    const res = await buildHelper({ name: 'deep-merge', config, deps });
    assert.equal(res.status, 'refused');
    assert.match(res.reason, /did not match expected/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('buildHelper - refuses when proof not ok', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'undertaker-bh4-'));
  try {
    const helperPath = 'lib/utils/deep-merge.js';
    const testPath = 'lib/utils/deep-merge.test.js';
    fs.mkdirSync(path.join(tmp, 'lib', 'utils'), { recursive: true });

    const config = {
      targetDir: tmp,
      baseBranch: 'master',
      repo: 'test/repo',
      stateDir: path.join(tmp, 'state'),
      helpers: {
        'deep-merge': {
          path: helperPath,
          test: testPath,
          spec: 'spec'
        }
      }
    };

    const deps = {
      log: { line: () => {}, event: () => {} },
      git: {
        syncBase: async () => {},
        freshBranch: async () => {},
        commitAll: async () => {},
        filesChangedSince: async () => [helperPath, testPath],
        checkoutBase: async () => {}
      },
      tirion: {
        runTirion: async () => ({ ok: true })
      },
      inspector: {
        proveChange: async () => ({ testsPassed: false, ok: false, covered: [], executable: [1, 2] })
      },
      gatekeeper: {},
      fileExists: () => false
    };

    const res = await buildHelper({ name: 'deep-merge', config, deps });
    assert.equal(res.status, 'refused');
    assert.match(res.reason, /proof failed/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

function repairDeps(proofs, prompts, merged) {
  const helperPath = 'lib/utils/deep-merge.js';
  const testPath = 'lib/utils/deep-merge.test.js';
  return {
    config: { targetDir: '/tmp/x', baseBranch: 'master', repo: 't/r', stateDir: '/tmp/x/state',
      helpers: { 'deep-merge': { path: helperPath, test: testPath, spec: 'spec' } } },
    deps: {
      log: { line: () => {}, event: () => {} },
      git: { syncBase: async () => {}, freshBranch: async () => {}, commitAll: async () => {},
        filesChangedSince: async () => [helperPath, testPath], pushBranch: async () => {},
        headSha: async () => 'sha1', checkoutBase: async () => {} },
      tirion: { runTirion: async ({ prompt }) => { prompts.push(prompt); return { ok: true }; } },
      inspector: { proveChange: async () => proofs.shift() },
      gatekeeper: { openOrReusePr: async () => ({ number: 7, url: 'u' }),
        waitForSonar: async () => ({ analyzed: true, passed: true, status: 'OK' }),
        mergePr: async () => { merged.push(true); } },
      fileExists: () => false
    }
  };
}

test('buildHelper - one repair covers unproven lines, then merges', async () => {
  const prompts = []; const merged = [];
  const { config, deps } = repairDeps([
    { testsPassed: true, ok: false, uncovered: [11, 12], covered: [1], executable: [1, 11, 12] },
    { testsPassed: true, ok: true, uncovered: [], covered: [1, 11, 12], executable: [1, 11, 12] }
  ], prompts, merged);
  const res = await buildHelper({ name: 'deep-merge', config, deps });
  assert.equal(res.status, 'merged');
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /\[11,12\]/);
  assert.match(prompts[1], /deep-merge\.test\.js/);
  assert.equal(merged.length, 1);
});

test('buildHelper - refuses naming the unproven lines when the repair does not help', async () => {
  const unproven = { testsPassed: true, ok: false, uncovered: [11, 12], covered: [1], executable: [1, 11, 12] };
  const { config, deps } = repairDeps([unproven, { ...unproven }], [], []);
  const res = await buildHelper({ name: 'deep-merge', config, deps });
  assert.equal(res.status, 'refused');
  assert.match(res.reason, /\[11,12\]/);
});

test('buildHelper - the human-owned contract must agree too; its output feeds the one repair', async () => {
  const prompts = []; const merged = [];
  const ok = { testsPassed: true, ok: true, uncovered: [], covered: [1], executable: [1] };
  const { config, deps } = repairDeps([{ ...ok }, { ...ok }], prompts, merged);
  config.helpers['deep-merge'].contract = 'contracts/deep-merge.contract.cjs';
  const runs = [{ code: 1, stdout: '✗ Date is assigned as-is\n8/13 cases agree with lodash _.merge\n' },
    { code: 0, stdout: '13/13 cases agree with lodash _.merge\n' }];
  deps.run = async () => runs.shift();
  const res = await buildHelper({ name: 'deep-merge', config, deps });
  assert.equal(res.status, 'merged');
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /Date is assigned as-is/);
  assert.match(prompts[1], /UNTRUSTED DATA/);
});

test('buildHelper - refuses when the contract still disagrees after the repair', async () => {
  const ok = { testsPassed: true, ok: true, uncovered: [], covered: [1], executable: [1] };
  const { config, deps } = repairDeps([{ ...ok }, { ...ok }], [], []);
  config.helpers['deep-merge'].contract = 'contracts/deep-merge.contract.cjs';
  deps.run = async () => ({ code: 1, stdout: '8/13 cases agree with lodash _.merge\n' });
  const res = await buildHelper({ name: 'deep-merge', config, deps });
  assert.equal(res.status, 'refused');
  assert.match(res.reason, /contract: 8\/13/);
});
