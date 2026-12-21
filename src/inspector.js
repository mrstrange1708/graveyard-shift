import { run } from './run.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { filesChangedSince } from './git.js';

export async function inspect({ targetDir, file, testCommand, detect, baseRef }) {
  const changed = await filesChangedSince(targetDir, baseRef);
  const onlyTargetChanged = changed.length === 1 && changed[0] === file;
  
  if (!onlyTargetChanged) {
    return {
      testsPassed: false,
      testOutputTail: "Refused to run tests: unexpected files changed: " + changed.join(', '),
      stillDetected: true,
      onlyTargetChanged,
      ok: false
    };
  }

  const { code, stdout, stderr } = await run('sh', ['-c', testCommand], { cwd: targetDir, timeoutMs: 600000, cleanEnv: true });
  
  const content = readFileSync(join(targetDir, file), 'utf8');
  const stillDetected = new RegExp(detect).test(content);
  
  return {
    testsPassed: code === 0,
    testOutputTail: (stdout + stderr).split('\n').slice(-60).join('\n'),
    stillDetected,
    onlyTargetChanged,
    ok: code === 0 && !stillDetected && onlyTargetChanged
  };
}
