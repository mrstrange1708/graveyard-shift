Rewrite ONLY test/file-workflow.test.js (do not touch src/). src/file-workflow.js is correct; the test mocks are wrong.
Root cause of the 2 failures: mock config has no stateDir/tirionBin/etc, so path.join(undefined) throws inside a tool.

mockDeps(dir) must return:
  config: { name: "lodash → native", guidelines: ["rule 1"], targetDir: dir, baseBranch: "master", repo: "o/r",
            testCommand: "true", detect: "lodash", sonarUrl: "https://sonar.test", sonarToken: "t",
            sonarProjectKey: "k", tirionBin: "tirion", tirionTimeoutSec: 60, stateDir: dir }
  effects: [] and every fake pushes { kind, ... } into it:
  ledger: { set: (file, patch) → effects.push({ kind: "ledger", file, status: patch.status }) }
  log: { line() {}, event() {} }
  tirion: { runTirion: async (opts) → push {kind:"tirion"}; return { ok: true, outcome: "completed", finalText: "ok" },
            migrationPrompt: () => "migrate prompt", repairPrompt: () => "repair prompt" }
  git: { freshBranch, commitAll (returns true), pushBranch, headSha (returns "sha1"), checkoutBase } all async no-ops
  inspector: { inspect: async () → ({ ok: true, testsPassed: true, testOutputTail: "" }) }
  gatekeeper: { openOrReusePr: async () → ({ number: 7, url: "https://github.com/o/r/pull/7" }),
                waitForSonar: async () → ({ analyzed: true, passed: true, status: "OK", failedConditions: [], issues: [] }),
                mergePr: async (args) → push { kind: "merge", number: args.number, headSha: args.headSha },
                closePr: async (args) → push { kind: "close", number: args.number } }
  readFile: async () → "const _ = require('lodash');"
Use dir = fs.mkdtempSync(path.join(os.tmpdir(), "gs-wf-")) per test; checkpointFile = path.join(dir, "cp.json").
Scripted model: liveOrScripted({ scripted: { id: "scripted-planner", turns: [() => ({ content: BRIEF })] }, maxCalls: 5 })
  with BRIEF = '{"verdict":"MIGRATE","risk":"low","reason":"simple","instructions":"use Object.hasOwn"}'.

Tests:
1. happy path → one merge effect { number: 7, headSha: "sha1" }, ledger status "merged", exactly 1 tirion call.
2. SKIP brief → 0 tirion calls, ledger status "skipped".
3. gate fails then repair passes → waitForSonar returns passed:false (with one issue) on call 1 and passed:true on
   call 2 → 2 tirion calls, one merge.
4. sonar still failing after repair → closePr called with number 7, ledger status "refused", no merge.
5. crash + resume: first runner's waitForSonar throws new Error("simulated crash"); await runner.run(...) inside
   try/catch (it may reject or resolve with a failed status — accept both). Read checkpoint JSON: completedNodeIds
   includes "migrate" and "inspect". Build a SECOND runner with the same effects array but a passing waitForSonar and
   call resume(checkpoint) → total tirion calls === 1 and exactly one merge.
Run `npm test` until green. Do not commit.
