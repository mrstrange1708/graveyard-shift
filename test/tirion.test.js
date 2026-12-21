import test from 'node:test';
import assert from 'node:assert/strict';
import { runTirion, migrationPrompt, repairPrompt } from '../src/tirion.js';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const TMP_DIR = path.join(process.cwd(), 'test/tmp');

test('tirion: migrationPrompt', () => {
    const brief = 'guidelines...';
    const result = migrationPrompt({
        migration: { guidelines: ['rule 1', 'rule 2'] },
        file: 'src/foo.js',
        brief
    });
    assert.ok(result.includes('src/foo.js'));
    assert.ok(result.includes('Edit ONLY the file'));
    assert.ok(result.includes('rule 1'));
});

test('tirion: repairPrompt handles missing data', () => {
    const result = repairPrompt({
        migration: {},
        file: 'src/bar.js',
        testOutputTail: '',
        sonarIssues: []
    });
    assert.ok(!result.includes('Test Output Tail:'));
    assert.ok(!result.includes('Sonar Issues:'));
});

test('tirion: runTirion success', async () => {
    mkdirSync(TMP_DIR, { recursive: true });
    const fakeBin = path.join(TMP_DIR, 'fake-tirion.mjs');
    writeFileSync(fakeBin, `#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
process.stderr.write('stderr');
process.stdout.write('{"outcome":{"status":"completed"},"final_text":"done","session_id":"s1","usage":{}}');
process.exit(0);
`, { mode: 0o755 });

    const result = await runTirion({
        bin: fakeBin,
        cwd: process.cwd(),
        prompt: 'test prompt',
        timeoutSec: 10,
        promptDir: TMP_DIR
    });

    assert.equal(result.ok, true);
    assert.equal(result.outcome, 'completed');
    assert.equal(result.finalText, 'done');
    assert.equal(result.stderrTail, 'stderr');
    rmSync(TMP_DIR, { recursive: true });
});

test('tirion: runTirion 75 then 0', async () => {
    mkdirSync(TMP_DIR, { recursive: true });
    const counterPath = path.join(TMP_DIR, 'counter');
    const fakeBin = path.join(process.cwd(), 'test/fixtures/fake-tirion.mjs');

    const result = await runTirion({
        bin: fakeBin,
        cwd: process.cwd(),
        prompt: 'test prompt',
        timeoutSec: 10,
        promptDir: TMP_DIR,
        sleep: () => Promise.resolve(),
        env: { FAKE_TIRION_EXIT: '75', FAKE_TIRION_COUNTER: counterPath }
    });

    assert.equal(result.ok, true);
    assert.equal(result.code, 0);
    rmSync(TMP_DIR, { recursive: true });
});
