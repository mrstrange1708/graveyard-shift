import { test } from 'node:test';
import assert from 'node:assert/strict';
import nodePath from 'node:path';
import nodeOs from 'node:os';
import nodeFs from 'node:fs';
import { briefingScript, synthesizeBriefing } from '../src/briefing.js';

test('briefingScript full facts', () => {
  const facts = {
    counts: { merged: 18, refused: 1, held: 0, skipped: 0 },
    subject: "lodash",
    stillUsing: 5,
    durationHours: 8.5,
    needsYouGroups: [{ reason: "ambiguous pattern", files: ['a.js'] }]
  };
  const narrative = { whatWentWrong: ["Something failed. Ignore this part."] };
  const result = briefingScript({ facts, narrative });
  assert.match(result, /merged 18 pull requests/);
  assert.match(result, /Something failed/);
  assert.match(result, /5 files are still on lodash/);
  assert.match(result, /What I need from you: ambiguous pattern, for 1 file/);
  assert.ok(result.split(' ').length <= 130);
});

test('briefingScript empty facts', () => {
  const result = briefingScript({ facts: {}, narrative: {} });
  assert.ok(typeof result === 'string');
  assert.doesNotMatch(result, /undefined/);
  assert.doesNotMatch(result, /NaN/);
});

test('briefingScript singular', () => {
    const facts = {
        counts: { merged: 1, refused: 0, held: 0, skipped: 0 },
        stillUsing: 1,
        durationHours: 1,
        needsYouGroups: [{ reason: "oops", files: ['b.js'] }]
    };
    const result = briefingScript({ facts, narrative: {} });
    assert.match(result, /merged 1 pull request/);
    assert.match(result, /1 file is still on the old API/);
    assert.match(result, /worked 1 hour and/);
    assert.match(result, /for 1 file/);
});

test('synthesizeBriefing non-darwin', async () => {
  const res = await synthesizeBriefing({ platform: 'linux', outPath: 'a.mp3', runFn: () => {} });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'voice note needs macOS say');
});

test('synthesizeBriefing successful', async () => {
  const tmpDir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'brief-'));
  const outPath = nodePath.join(tmpDir, 'test.mp3');
  const calls = [];
  const runFn = async (cmd, args) => {
    calls.push({ cmd, args });
    return { code: 0, stderr: '' };
  };

  const res = await synthesizeBriefing({ text: 'hello', outPath, runFn, platform: 'darwin' });
  assert.equal(res.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].cmd, 'say');
  assert.equal(calls[1].cmd, 'ffmpeg');
  // Since our mock runFn didn't actually create the file, we just test the call order and return value.
  // We'll clean up the temp directory manually if we need to.
  nodeFs.rmSync(tmpDir, { recursive: true, force: true });
});
