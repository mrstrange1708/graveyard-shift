Review feedback on src/file-workflow.js: the tools call functions that DO NOT EXIST in this repo (e.g.
gatekeeper.commitAll, gatekeeper.getHeadSha, runTirion(promptFn, args)). The tests pass only because the mocks copy
that imaginary API. Rewrite the tool bodies to call the REAL module APIs below (read src/*.js to confirm), and make
the test mocks use exactly these signatures. Change only src/file-workflow.js, src/gatekeeper.js (item 4),
test/file-workflow.test.js and test/gatekeeper.test.js.

REAL APIs (deps.git = module src/git.js, deps.tirion = src/tirion.js, deps.inspector = src/inspector.js, deps.gatekeeper = src/gatekeeper.js):
  git.freshBranch(cwd, branch, base)        git.commitAll(cwd, message) → boolean
  git.pushBranch(cwd, branch)               git.headSha(cwd) → string        git.checkoutBase(cwd, base)
  tirion.runTirion({ bin, cwd, prompt, timeoutSec, promptDir }) → { ok, code, outcome, finalText, error, usage }
  tirion.migrationPrompt({ migration, file, brief })      tirion.repairPrompt({ migration, file, testOutputTail, sonarIssues })
  inspector.inspect({ targetDir, file, testCommand, detect, baseRef }) → { ok, testsPassed, testOutputTail, stillDetected, onlyTargetChanged }
  gatekeeper.openOrReusePr({ repo, branch, base, title, body }) → { number, url }
  gatekeeper.waitForSonar({ sonarUrl, token, projectKey, prNumber, headSha }) → { analyzed, passed, status, failedConditions, issues, dashboardUrl }
  gatekeeper.mergePr({ repo, number, headSha })           gatekeeper.closePr({ repo, number, comment })
config fields: targetDir, baseBranch, repo, testCommand, detect, sonarUrl, sonarToken, sonarProjectKey, tirionBin,
  tirionTimeoutSec, stateDir, plus the migration fields (name, guidelines).

1. In createCrewTools add two private helpers:
   - tirionCall(prompt) = deps.tirion.runTirion({ bin: config.tirionBin, cwd: config.targetDir, prompt,
       timeoutSec: config.tirionTimeoutSec, promptDir: path.join(config.stateDir, "prompts") })
   - publish({ file, branch, message, body }) = commitAll(targetDir, message); pushBranch(targetDir, branch);
       sha = headSha(targetDir); pr = openOrReusePr({ repo, branch, base: baseBranch, title: "Graveyard Shift: drop lodash from " + file, body });
       sonar = waitForSonar({ sonarUrl, token: sonarToken, projectKey: sonarProjectKey, prNumber: pr.number, headSha: sha });
       return { ran: true, prNumber: pr.number, prUrl: pr.url, headSha: sha, ...sonar }
   migrate: tirionCall(migrationPrompt({ migration: config, file, brief: parsed.instructions }));
   gate: if migrate.skipped || !migrate.ok || !inspect.ok → { ran: false, passed: false }; else publish(...) with body
     including the planner reason (store parsed.reason in the migrate result as `plannerReason`).
   repair: no-op { ran: false } when migrate.skipped, or (inspect.ok && gate.passed). Otherwise
     tirionCall(repairPrompt({ migration: config, file, testOutputTail: inspect.testOutputTail ?? "",
     sonarIssues: gate.issues ?? [] })), re-inspect; if ok → publish(...) (branch = migrate.branch) and return
     { ...published, inspect: newInspect }; else { ran: true, passed: false, inspect: newInspect }.
     If migrate.ok was false (Tirion failed), repair must not run either: return { ran: false }.
   decide: merged → mergePr({ repo, number: final.prNumber, headSha: final.headSha }); refused → if final.prNumber
     closePr({ repo, number, comment }) where comment lists failed Sonar conditions (metricKey actual vs threshold) and
     up to 5 issues, or "Tests failed" / "Tirion could not complete the change: <error>". Reason in the ledger is the
     same text (first 300 chars). ALWAYS git.checkoutBase in a finally block. ledger.set also gets finishedAt.
2. Replace the hard-coded "/tmp" checkpoint paths in tests with fs.mkdtempSync(os.tmpdir()) dirs.
3. Add the resume test: gatekeeper.waitForSonar throws Error("simulated crash") on the first call; run(file) must
   reject or return a failed status; the checkpoint file then has completedNodeIds containing "migrate" and
   "inspect"; create a NEW runner (same deps, waitForSonar now returns passed) and call resume(checkpoint) →
   runTirion was called exactly once in total, mergePr called once.
4. src/gatekeeper.js mergePr({ repo, number, headSha }): pass `--match-head-commit <headSha>` when headSha is given,
   so only the commit SonarQube approved can be merged. Update its test.
Run `npm test` until green. Do not commit.
