Two small fixes from the third real run (change only these):
1. src/file-workflow.js line with "https://sonar.test": that is a test value hard-coded into production logging. Log the
   real link: `${pub.dashboardUrl ?? "no dashboard link"}`. Never reference sonar.test outside test/.
2. The surveyor scanned whatever branch the target repo happened to be on (a leftover night/* branch), so it missed a
   file. Add `syncBase(cwd, base)` to src/git.js: git fetch origin <base>, git checkout <base>, git reset --hard
   origin/<base> (via the throwing git() helper). In src/foreman.js call an injected `syncBase()` before EVERY survey
   (clock-in and patrol). bin/night-shift.js passes `syncBase: () => git.syncBase(config.targetDir, config.baseBranch)`.
   Foreman test: syncBase is called before survey (record call order).
Run `npm test` until green. Do not commit.
