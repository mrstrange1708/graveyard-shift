import { run } from './run.js';
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

export function parseChangedLines(diffText) {
  const changed = new Set();
  const lines = diffText.split('\n');
  for (const line of lines) {
    const match = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (match) {
      const start = parseInt(match[1], 10);
      const countStr = match[2];
      const count = countStr !== undefined ? parseInt(countStr, 10) : 1;
      if (count === 0) continue; // pure deletion
      for (let i = 0; i < count; i++) {
        changed.add(start + i);
      }
    }
  }
  return Array.from(changed).sort((a, b) => a - b);
}

export function parseLcov(lcovText, targetFile) {
  const hitsMap = new Map();
  const sections = lcovText.split('end_of_record');
  const posixTarget = targetFile.replace(/\\/g, '/');

  for (const section of sections) {
    const lines = section.split('\n');
    let currentSf = null;
    const sectionDa = new Map();

    for (const l of lines) {
      if (l.startsWith('SF:')) {
        currentSf = l.slice(3).trim().replace(/\\/g, '/');
      } else if (l.startsWith('DA:')) {
        const parts = l.slice(3).split(',');
        if (parts.length >= 2) {
          const lineNum = parseInt(parts[0], 10);
          const hits = parseInt(parts[1], 10);
          sectionDa.set(lineNum, hits);
        }
      }
    }

    if (currentSf && (currentSf === posixTarget || currentSf.endsWith('/' + posixTarget) || posixTarget.endsWith('/' + currentSf))) {
      for (const [k, v] of sectionDa.entries()) {
        hitsMap.set(k, v);
      }
      break; // found our section
    }
  }

  return hitsMap;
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

    const judgment = judge(changedLines, hitsMap);

    return {
      testsPassed: code === 0,
      testOutputTail: (stdout + stderr).split('\n').slice(-60).join('\n'),
      ...judgment
    };
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}
