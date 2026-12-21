import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

export function survey({ targetDir, include, exclude, detect }) {
  const detectRegex = new RegExp(detect);
  const results = [];

  function walk(dir) {
    const files = readdirSync(dir);
    for (const file of files) {
      const fullPath = join(dir, file);
      const relPath = relative(targetDir, fullPath);
      
      if (relPath.includes('node_modules')) continue;
      if (exclude && relPath.includes(exclude)) continue;

      const stat = statSync(fullPath);
      if (stat.isDirectory()) {
        walk(fullPath);
      } else if (file.endsWith('.js')) {
        const content = readFileSync(fullPath, 'utf8');
        if (detectRegex.test(content)) {
          const matches = [...content.matchAll(/\b_\.([a-zA-Z]+)\(/g)];
          const calls = matches.length;
          const functions = [...new Set(matches.map(m => m[1]))].sort((a, b) => a.localeCompare(b));
          results.push({ file: relPath.replace(/\\/g, '/'), calls, functions });
        }
      }
    }
  }

  walk(join(targetDir, include));

  return results.sort((a, b) => {
    const aMergeOrChain = a.functions.includes('merge') || a.functions.includes('chain');
    const bMergeOrChain = b.functions.includes('merge') || b.functions.includes('chain');
    if (aMergeOrChain && !bMergeOrChain) return 1;
    if (!aMergeOrChain && bMergeOrChain) return -1;
    return a.calls - b.calls || a.file.localeCompare(b.file);
  });
}
