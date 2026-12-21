import { run } from './run.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { changedFiles } from './git.js';

export async function inspect({ targetDir, file, testCommand, detect }) {
  const { code, stdout, stderr } = await run('sh', ['-c', testCommand], { cwd: targetDir, timeoutMs: 600000 });
  
  const content = readFileSync(join(targetDir, file), 'utf8');
  const stillDetected = new RegExp(detect).test(content);
  
  const changed = await changedFiles(targetDir);
  const onlyTargetChanged = changed.length === 1 && changed[0] === file;
  
  return {
    testsPassed: code === 0,
    testOutputTail: (stdout + stderr).split('\n').slice(-60).join('\n'),
    stillDetected,
    onlyTargetChanged,
    ok: code === 0 && !stillDetected && onlyTargetChanged
  };
}
