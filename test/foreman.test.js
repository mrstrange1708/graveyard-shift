import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runShift } from '../src/foreman.js';
import { openLedger } from '../src/state.js';
import { createLog } from '../src/log.js';

test('1. processes files in survey order and clocks out when the shift time is over; shift.end event written', async () => {
  let currentTime = 1000;
  const now = () => currentTime;
  const sleep = async (ms) => {
    currentTime += ms;
  };

  const config = {
    name: 'Test Shift',
    repo: 'test/repo',
    shiftHours: 1,
    maxFilesPerNight: 10
  };

  const ledgerItems = {};
  const ledger = {
    data: { items: ledgerItems },
    add(files) {
      for (const f of files) {
        if (!this.data.items[f]) {
          this.data.items[f] = { status: 'pending', attempts: 0 };
        }
      }
    },
    set(f, patch) {
      this.data.items[f] = { ...this.data.items[f], ...patch };
    },
    next() {
      return Object.keys(this.data.items).find(f => this.data.items[f].status === 'pending');
    },
    inProgress() {
      return Object.keys(this.data.items).find(f => this.data.items[f].status === 'in_progress');
    },
    counts() {
      const c = { pending: 0, in_progress: 0, merged: 0, refused: 0, skipped: 0, error: 0 };
      for (const f in this.data.items) {
        const st = this.data.items[f].status;
        if (c[st] !== undefined) c[st]++;
      }
      return c;
    }
  };

  const logEvents = [];
  const logLines = [];
  const log = {
    line: (emoji, msg) => logLines.push(`${emoji} ${msg}`),
    event: (kind, data) => logEvents.push({ kind, data })
  };

  const survey = () => [
    { file: 'file1.js', calls: 2, functions: ['map'] },
    { file: 'file2.js', calls: 5, functions: ['filter'] }
  ];

  const makeRunner = (file) => ({
    run: async () => {
      currentTime += 10 * 60e3; // advance 10 mins
      ledger.set(file, { status: 'merged' });
    },
    resume: async () => {}
  });

  const readCheckpoint = () => null;
  const removeCheckpoint = () => {};
  const report = async () => {};

  currentTime = 0;
  config.shiftHours = 25 / 60; // 25 minutes so both files run (2 * 10 mins = 20 mins < 25 mins)

  let syncBaseCalled = false;
  const syncBase = () => {
    syncBaseCalled = true;
  };

  const counts = await runShift({
    config,
    ledger,
    log,
    survey,
    makeRunner,
    report,
    readCheckpoint,
    removeCheckpoint,
    now,
    sleep,
    syncBase
  });

  assert.equal(syncBaseCalled, true);
  assert.equal(counts.merged, 2);
  assert.ok(logEvents.some(e => e.kind === 'shift.end'));
  assert.ok(logLines.some(l => l.includes('clocked in')));
  assert.ok(logLines.some(l => l.includes('clocked out')));
});

test('2. an in_progress file with a checkpoint is resumed FIRST (resume called with that checkpoint, run not called for it), and the log file contains "RESUMED"', async () => {
  let currentTime = 1000;
  const now = () => currentTime;
  const sleep = async (ms) => { currentTime += ms; };

  const config = { name: 'Test', repo: 'r', shiftHours: 1, maxFilesPerNight: 10 };
  const ledgerItems = {
    'stuck.js': { status: 'in_progress', attempts: 1, startedAt: new Date(1000).toISOString() }
  };
  const ledger = {
    data: { items: ledgerItems },
    add() {},
    set(f, patch) { ledgerItems[f] = { ...ledgerItems[f], ...patch }; },
    next() { return Object.keys(ledgerItems).find(f => ledgerItems[f].status === 'pending'); },
    inProgress() { return Object.keys(ledgerItems).find(f => ledgerItems[f].status === 'in_progress'); },
    counts() { return { pending: 0, in_progress: 0, merged: 1, refused: 0, skipped: 0, error: 0 }; }
  };

  const logLines = [];
  const log = {
    line: (emoji, msg) => logLines.push(`${emoji} ${msg}`),
    event: () => {}
  };

  let resumeCalled = false;
  let runCalled = false;
  const makeRunner = (file) => ({
    run: async () => { runCalled = true; ledger.set(file, { status: 'merged' }); },
    resume: async (cp) => {
      resumeCalled = true;
      assert.equal(file, 'stuck.js');
      assert.deepEqual(cp.completedNodeIds, ['input', 'read']);
      ledger.set(file, { status: 'merged' });
    }
  });

  const checkpoint = { completedNodeIds: ['input', 'read'], nextNodeIds: ['plan'] };
  const readCheckpoint = (f) => (f === 'stuck.js' ? checkpoint : null);
  const removeCheckpoint = () => {};
  const survey = () => [];
  const report = async () => {};

  currentTime = 5000;
  await runShift({
    config, ledger, log, survey, makeRunner, report, readCheckpoint, removeCheckpoint, now, sleep
  });

  assert.ok(resumeCalled);
  assert.equal(runCalled, false);
  assert.ok(logLines.some(l => l.includes('RESUMED')));
});

test('foreman requeues skipped item waiting for deep-merge helper when helper file exists on targetDir', async () => {
  let currentTime = 1000;
  const now = () => currentTime;
  const sleep = async (ms) => { currentTime += ms; };

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'undertaker-foreman-'));
  try {
    fs.mkdirSync(path.join(tmp, 'lib', 'utils'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'lib/utils/deep-merge.js'), 'module.exports = {};');

    const config = {
      name: 'Test Shift',
      repo: 'test/repo',
      baseBranch: 'master',
      targetDir: tmp,
      shiftHours: 1,
      maxFilesPerNight: 10,
      helpers: {
        'deep-merge': {
          path: 'lib/utils/deep-merge.js'
        }
      }
    };

    const ledgerItems = {
      'file1.js': { status: 'skipped', reason: 'needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it' }
    };
    const ledger = {
      data: { items: ledgerItems },
      add(files) {
        for (const f of files) {
          if (!this.data.items[f]) {
            this.data.items[f] = { status: 'pending', attempts: 0 };
          }
        }
      },
      set(f, patch) {
        this.data.items[f] = { ...this.data.items[f], ...patch };
      },
      next() {
        return Object.keys(this.data.items).find(f => this.data.items[f].status === 'pending');
      },
      inProgress() {
        return Object.keys(this.data.items).find(f => this.data.items[f].status === 'in_progress');
      },
      counts() {
        const c = { pending: 0, in_progress: 0, merged: 0, refused: 0, skipped: 0, error: 0 };
        for (const f in this.data.items) {
          const st = this.data.items[f].status;
          if (c[st] !== undefined) c[st]++;
        }
        return c;
      }
    };

    const logLines = [];
    const log = {
      line: (emoji, msg) => logLines.push(`${emoji} ${msg}`),
      event: () => {}
    };

    const survey = () => [
      { file: 'file1.js', calls: 2, functions: ['merge'] }
    ];

    let runnerCalledFor = null;
    const makeRunner = (file) => {
      runnerCalledFor = file;
      return {
        run: async () => {
          ledger.set(file, { status: 'merged' });
        },
        resume: async () => {}
      };
    };

    const readCheckpoint = () => null;
    const removeCheckpoint = () => {};
    const report = async () => {};

    await runShift({
      config,
      ledger,
      log,
      survey,
      makeRunner,
      report,
      readCheckpoint,
      removeCheckpoint,
      now,
      sleep
    });

    assert.equal(runnerCalledFor, 'file1.js');
    assert.equal(ledgerItems['file1.js'].status, 'merged');
    assert.ok(logLines.some(l => l.includes('approved deep-merge helper')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('3. stops picking new files at maxFilesPerNight and patrols (log contains "patrol")', async () => {
  let currentTime = 1000;
  const now = () => currentTime;
  const sleep = async (ms) => { currentTime += ms; };

  const config = { name: 'Test', repo: 'r', shiftHours: 0.1, maxFilesPerNight: 1 };
  const ledgerItems = {
    'file1.js': { status: 'merged' },
    'file2.js': { status: 'pending' }
  };
  const ledger = {
    data: { items: ledgerItems },
    add() {},
    set(f, patch) { ledgerItems[f] = { ...ledgerItems[f], ...patch }; },
    next() { return Object.keys(ledgerItems).find(f => ledgerItems[f].status === 'pending'); },
    inProgress() { return null; },
    counts() { return { pending: 1, in_progress: 0, merged: 1, refused: 0, skipped: 0, error: 0 }; }
  };

  const logLines = [];
  const log = {
    line: (emoji, msg) => logLines.push(`${emoji} ${msg}`),
    event: () => {}
  };

  let runCount = 0;
  const makeRunner = () => ({
    run: async () => { runCount++; },
    resume: async () => {}
  });

  const survey = () => [];
  const readCheckpoint = () => null;
  const removeCheckpoint = () => {};
  const report = async () => {};

  currentTime = 0;
  config.shiftHours = 10 / 60; // 10 minutes shift

  await runShift({
    config, ledger, log, survey, makeRunner, report, readCheckpoint, removeCheckpoint,
    now: () => currentTime,
    sleep: async (ms) => { currentTime += ms; }
  });

  assert.equal(runCount, 0); // because merged (1) >= maxFilesPerNight (1)
  assert.ok(logLines.some(l => l.includes('patrol')));
});

test('5. quota error handling: status set to pending, quotaWaitMs sleep called, does not count toward consecutiveErrors, checkpoint removed', async () => {
  let currentTime = 1000;
  const now = () => currentTime;
  const sleeps = [];
  const sleep = async (ms) => {
    sleeps.push(ms);
    currentTime += ms;
  };

  const config = { name: 'Test', repo: 'r', shiftHours: 1, maxFilesPerNight: 10 };
  const ledgerItems = {
    'quota.js': { status: 'pending' }
  };
  const ledger = {
    data: { items: ledgerItems },
    add() {},
    set(f, patch) { ledgerItems[f] = { ...ledgerItems[f], ...patch }; },
    next() { return Object.keys(ledgerItems).find(f => ledgerItems[f].status === 'pending'); },
    inProgress() { return null; },
    counts() {
      const c = { pending: 0, in_progress: 0, merged: 0, refused: 0, skipped: 0, error: 0 };
      for (const f in ledgerItems) {
        const st = ledgerItems[f].status;
        if (c[st] !== undefined) c[st]++;
      }
      return c;
    }
  };

  const logLines = [];
  const log = {
    line: (emoji, msg) => logLines.push(`${emoji} ${msg}`),
    event: () => {}
  };

  let runCalls = 0;
  const makeRunner = () => ({
    run: async () => {
      runCalls++;
      if (runCalls === 1) {
        throw new Error('RESOURCE_EXHAUSTED: quota exceeded');
      } else {
        ledger.set('quota.js', { status: 'merged' });
      }
    },
    resume: async () => {}
  });

  const survey = () => [];
  const readCheckpoint = () => null;
  let checkpointRemoved = false;
  const removeCheckpoint = (f) => {
    if (f === 'quota.js') checkpointRemoved = true;
  };
  const report = async () => {};

  await runShift({
    config, ledger, log, survey, makeRunner, report, readCheckpoint, removeCheckpoint, now, sleep
  });

  assert.equal(sleeps[0], 60000); // chunked in max 60s steps
  assert.equal(checkpointRemoved, true);
  assert.equal(ledgerItems['quota.js'].status, 'merged');
  assert.ok(logLines.some(l => l.includes('out of free quota')));
});


test('sleep detector: a nap interrupted by a 47-minute laptop sleep is reported and ends on wall-clock', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-sleep-'));
  let clock = Date.parse('2026-12-21T23:20:00Z');
  const sleeps = [];
  const sleep = async (ms) => { sleeps.push(ms); clock += sleeps.length === 2 ? 47 * 60e3 : ms; };
  const ledger = openLedger(path.join(dir, 'state'));
  const log = createLog({ runsDir: path.join(dir, 'runs'), now: () => new Date(clock) });
  const lines = [];
  const origLine = log.line;
  log.line = (e, m, d) => { lines.push(`${e} ${m}`); origLine(e, m, d); };
  await runShift({
    config: { name: 'n', repo: 'r', shiftHours: 0.5, maxFilesPerNight: 5 },
    ledger, log, survey: () => [], makeRunner: () => ({}), report: async () => {},
    readCheckpoint: () => null, removeCheckpoint: () => {}, now: () => clock, sleep, patrolMs: 20 * 60e3
  });
  assert.ok(lines.some((l) => l.includes('asleep for ~47 min')), lines.join('\n'));
  const events = fs.readFileSync(path.join(dir, 'runs', 'events.jsonl'), 'utf8');
  assert.match(events, /"kind":"host.sleep"/);
  assert.ok(sleeps.every((ms) => ms <= 60e3), 'naps are chunked to at most 60 s');
});

test('a stalled model stream counts as a transient provider error', async () => {
  const { isQuotaError } = await import('../src/errors.js');
  assert.ok(isQuotaError('Model stream stalled: Model provider google:gemini-3.1-flash-lite sent no first byte of its stream'));
  assert.ok(!isQuotaError('SyntaxError: Unexpected token'));
});
