Task UT3a — "approve a helper": the human's one decision from the morning report. Do not create notes/todo files.
Read src/*.js first and reuse the REAL module APIs (git.js, tirion.js, inspector.js/proof.js, gatekeeper.js, log.js,
state.js). Never run bin/ scripts or gh yourself; verify only with `npm test` (fakes).

1. migration.json: add
   "helpers": {
     "deep-merge": {
       "path": "lib/utils/deep-merge.js",
       "test": "lib/utils/deep-merge.test.js",
       "replaces": "_.merge",
       "spec": "CommonJS module exporting function deepMerge(object, ...sources) with the same semantics as lodash _.merge: recursively merges own enumerable string-keyed properties of each source into object, left to right; plain objects and arrays are merged recursively (arrays by index); a source value of undefined never overwrites an existing value; any other value (string, number, boolean, null, Date, functions, class instances) is assigned as-is; null/undefined sources are skipped; mutates and returns object. No dependencies. The test file uses mocha + chai expect like the repo's other *.test.js files and covers: nested objects, arrays by index, undefined not overwriting, null overwriting, multiple sources, returns the same object."
     }
   }
2. NEW src/approvals.js: readApprovals(stateDir) → state/approvals.json ({ "deep-merge": { approvedAt } } or {}),
   approve(stateDir, name) writes it atomically (writeJsonAtomic).
3. NEW src/helper-builder.js: export async function buildHelper({ name, config, deps }) where deps = { log, git,
   tirion, inspector (for proveChange from proof.js), gatekeeper, fileExists }:
   - helper = config.helpers[name]; if fileExists(helper.path) on the base branch already → log "🧰 helper <name>
     already on <base>" and return { status: "exists" }.
   - branch "night/helper-<name>"; git.freshBranch; Tirion prompt: "You are the night-shift coding agent of
     Undertaker. Create exactly two new files: <path> and <test>. Do not modify any other file." + the spec.
   - after Tirion: git.commitAll; changed = git.filesChangedSince(targetDir, "origin/<base>") must equal exactly
     [helper.path, helper.test] (sorted) else refuse.
   - proof: proveChange({ targetDir, file: helper.path, baseRef, coverageCommand }) must have testsPassed and ok
     (every helper line executed by its own test).
   - publish like file-workflow does (pushBranch, headSha, openOrReusePr title "Undertaker: add <name> helper
     (approved by a human)", waitForSonar). Merge with mergePr({ repo, number, headSha }) only if tests, proof and
     SonarQube all pass; otherwise closePr with the reasons. Always git.checkoutBase in finally.
   - log lines with 🧰 for each stage; return { status: "merged"|"refused", prUrl, reason }.
4. NEW bin/approve.js: usage `node bin/approve.js <helper-name>`; loads env/config exactly like bin/night-shift.js,
   records the approval (approvals.js), log.line("✍️", `human approved the ${name} helper`), log.event("approval",
   { name }), then calls buildHelper with real deps and prints the result. package.json script
   "approve": "node bin/approve.js".
5. Tests (fakes only): approvals round-trip; buildHelper merged path (fake tirion/git/gatekeeper, proof ok); refuses
   when an extra file changed; refuses when proof not ok; returns "exists" when helper already present.
Run `npm test` until green. Do not commit.
