import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../src/run.js';
import { commitAll } from '../src/git.js';

import { inspect } from '../src/inspector.js';

test('inspector.test.js: git repo test', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'inspector-'));
  await run('git', ['init'], { cwd: tmp });
  await run('git', ['config', 'user.email', 'test@example.com'], { cwd: tmp });
  await run('git', ['config', 'user.name', 'Test User'], { cwd: tmp });

  mkdirSync(join(tmp, 'lib'));
  const libA = join(tmp, 'lib', 'a.js');
  writeFileSync(libA, 'const _ = require("lodash");');
  await run('git', ['add', '.'], { cwd: tmp });
  await run('git', ['commit', '-m', 'Initial commit'], { cwd: tmp });

  // (a) modify lib/a.js to remove lodash
  writeFileSync(libA, '// no lodash');
  await run('git', ['add', '.'], { cwd: tmp });
  await run('git', ['commit', '-m', 'Remove lodash'], { cwd: tmp });

  // Test: extra file change
  writeFileSync(join(tmp, 'lib', 'b.js'), 'console.log("hi");');
  await run('git', ['add', '.'], { cwd: tmp });
  await run('git', ['commit', '-m', 'Add lib/b.js'], { cwd: tmp });
  
  const result = await inspect({ 
    targetDir: tmp, 
    file: 'lib/a.js', 
    testCommand: 'true', 
    detect: 'lodash',
    baseRef: 'HEAD~2'
  });

  assert.equal(result.ok, false);
  assert.match(result.testOutputTail, /unexpected files changed/);
});
