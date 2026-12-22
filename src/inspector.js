import { run } from './run.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { filesChangedSince } from './git.js';
import { proveChange } from './proof.js';

export async function inspect({ targetDir, file, testCommand, coverageCommand, detect, baseRef }) {
  const changed = await filesChangedSince(targetDir, baseRef);
  const onlyTargetChanged = changed.length === 1 && changed[0] === file;
  
  if (!onlyTargetChanged) {
    return {
      testsPassed: false,
      testOutputTail: "Refused to run tests: unexpected files changed: " + changed.join(', '),
      stillDetected: true,
      onlyTargetChanged,
      changed,
      ok: false
    };
  }

  if (!coverageCommand) {
    // Without a coverage command nothing can be proven: hold rather than silently pass.
    throw new Error('coverageCommand is not configured — the proof gate cannot run');
  }
  const proofRes = await proveChange({ targetDir, file, baseRef, coverageCommand });
  
  const content = readFileSync(join(targetDir, file), 'utf8');
  const stillDetected = new RegExp(detect).test(content);
  
  return {
    testsPassed: proofRes.testsPassed,
    testOutputTail: proofRes.testOutputTail,
    stillDetected,
    onlyTargetChanged,
    proof: {
      changed: proofRes.changed,
      executable: proofRes.executable,
      covered: proofRes.covered,
      uncovered: proofRes.uncovered,
      ok: proofRes.ok
    },
    ok: proofRes.testsPassed && !stillDetected && onlyTargetChanged
  };
}

