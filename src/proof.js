import { run } from './run.js';
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import path, { join } from 'node:path';
import { tmpdir } from 'node:os';

export function parseChangedLines(diffText) {
  const changed = new Set();
  const lines = diffText.split('\n');
  for (const line of lines) {
    const match = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (match) {
      const start = Number.parseInt(match[1], 10);
      const countStr = match[2];
      const count = countStr !== undefined ? Number.parseInt(countStr, 10) : 1;
      if (count === 0) continue; // pure deletion
      for (let i = 0; i < count; i++) {
        changed.add(start + i);
      }
    }
  }
  return Array.from(changed).sort((a, b) => a - b);
}

// Returns the DA hit map of the ONE lcov section whose SF path is exactly `targetFile` (after normalising), or
// null when there is no such section or more than one — an ambiguous or missing section proves nothing.
export function parseLcov(lcovText, targetFile) {
  const want = path.posix.normalize(targetFile.replace(/\\/g, '/'));
  const matches = [];
  for (const section of lcovText.split('end_of_record')) {
    const sf = section.match(/^SF:(.+)$/m)?.[1]?.trim().replace(/\\/g, '/');
    if (!sf || path.posix.normalize(sf) !== want) continue;
    const hits = new Map();
    for (const [, line, count] of section.matchAll(/^DA:(\d+),(\d+)/gm)) hits.set(Number(line), Number(count));
    matches.push(hits);
  }
  return matches.length === 1 ? matches[0] : null;
}

export function judge(changedLines, hitsMap) {
  let executableCount = 0;
  const covered = [];
  const uncovered = [];

  for (const line of changedLines) {
    if (hitsMap.has(line)) {
      executableCount++;
      const hits = hitsMap.get(line);
      if (hits > 0) {
        covered.push(line);
      } else {
        uncovered.push(line);
      }
    }
  }

  const executable = covered.concat(uncovered).sort((a, b) => a - b);
  const ok = executable.length === 0 ? true : uncovered.length === 0;

  return {
    changed: changedLines.length,
    executable,
    covered,
    uncovered,
    ok
  };
}

export async function proveChange({ targetDir, file, baseRef, coverageCommand, runFn = run }) {
  const tmpDir = mkdtempSync(join(tmpdir(), 'undertaker-cov-'));
  try {
    const resolvedCommand = coverageCommand.replace(/\{dir\}/g, tmpDir);
    const { code, stdout, stderr } = await runFn('sh', ['-c', resolvedCommand], { cwd: targetDir, timeoutMs: 600000, cleanEnv: true });
    
    // No lcov.info means the coverage run itself failed: then nothing is proven (empty hits map).
    const lcovPath = join(tmpDir, 'lcov.info');
    const lcovText = existsSync(lcovPath) ? readFileSync(lcovPath, 'utf8') : '';

    const hitsMap = parseLcov(lcovText, file);

    const diffRes = await runFn('git', ['diff', '-U0', baseRef, '--', file], { cwd: targetDir });
    const diffText = diffRes.stdout || '';
    const changedLines = parseChangedLines(diffText);

    // Fail closed: no coverage data for this exact file means nothing is proven.
    const judgment = hitsMap
      ? judge(changedLines, hitsMap)
      : { changed: changedLines.length, executable: [], covered: [], uncovered: changedLines, ok: false, reason: `coverage unavailable for ${file}` };

    return {
      testsPassed: code === 0,
      testOutputTail: (stdout + stderr).split('\n').slice(-60).join('\n'),
      ...judgment
    };
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}
