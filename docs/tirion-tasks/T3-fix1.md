Review feedback on T3 (fix only these):
1. src/surveyor.js: `functions` must be the sorted unique LODASH function names used in the file, extracted from the
   same /\b_\.([a-zA-Z]+)\(/g matches as `calls` (e.g. ["get","has"]). Not the file's own function declarations.
   Update the test to assert functions for a fixture that uses _.get and _.has twice.
2. src/git.js: add an internal `git(cwd, args)` helper that calls run('git', args, { cwd }) and THROWS an Error
   containing the command and stderr when code !== 0. Use it for every git command, so a failed fetch/checkout/push
   is never silent. `commitAll(cwd, message)` returns false without throwing when there is nothing to commit
   (check `git status --porcelain` first), true after a commit.
3. src/git.js changedFiles: use `git status --porcelain --untracked-files=all` and return the paths (so files Tirion
   created are counted too).
4. src/run.js: rename the local variable `process` to `child` (it shadows the global).
5. Add test/inspector.test.js: create a temp git repo (git init, set user.email/name locally, commit a file
   lib/a.js containing `const _ = require('lodash');`), then (a) modify only lib/a.js to remove lodash, testCommand
   "true" → ok true; (b) also create lib/b.js → onlyTargetChanged false; (c) testCommand "false" → testsPassed false.
Run `npm test` until green. Do not commit.
