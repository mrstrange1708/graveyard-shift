Task UT9 — make the crew migration-agnostic: everything lodash-specific moves into migration.json, so another
migration only needs another JSON file. Behaviour for the current lodash migration must stay identical. Do not create
notes/todo files. Read src/config.js, src/surveyor.js, src/file-workflow.js, src/foreman.js, src/tirion.js,
src/report-facts.js, src/render-report.js, src/reporter.js and their tests first. Never run bin/ scripts, gh or git
push; verify with `npm test` only. Sonar-clean code (no nested ternaries, no empty catch, Number.parseInt, small helpers).

1. migration.json — add these fields (keep everything else):
   "subject": "lodash",
   "callPattern": "\\b_\\.([a-zA-Z]+)\\(",
   "lastIfCalled": ["merge", "chain"],
   "guards": [
     { "contains": "_.chain(", "reason": "uses _.chain — needs a human rewrite" },
     { "contains": "_.merge(", "unlessHelper": "deep-merge",
       "reason": "needs a shared deep-merge helper (lib/utils/deep-merge.js) — approve it with: npm run approve -- deep-merge" }
   ]
   and in helpers["deep-merge"] add:
   "usage": "add `const deepMerge = require('{require}');` and replace every _.merge(...) call with deepMerge(...) (same arguments). Do not copy, inline or modify the helper."
2. src/config.js: the migration file is `env.MIGRATION || 'migration.json'` (resolved against cwd); default
   `subject` to "the old API" when missing.
3. src/surveyor.js: use `callPattern` (global regex built from the string; default the lodash pattern above) to count
   calls/functions, and `lastIfCalled` (default []) instead of the hard-coded merge/chain sort.
4. src/file-workflow.js:
   - Guards come from config.guards (default []): the first guard whose `contains` is in the source applies; a guard
     with `unlessHelper` does NOT apply when that helper's file exists on base (use the existing mergeHelperFor logic,
     generalised to `helperFor(config, name, fileExists)` returning the helper path or null). Skip reason = guard.reason.
   - When a guard with `unlessHelper` matched but the helper exists, append to Tirion's instructions:
     `\nUse the shared helper already in the repo: ${helper.usage with {require} replaced by helperRequire(file, helper.path)}`
     and log 🧰 `using the approved ${name} helper for ${file}`.
   - plannerSpec(modelId, config, readyHelpers): the instructions list each guard as a sentence: for a guard without
     a ready helper: `Files containing ${contains} must get verdict SKIP with reason "${reason}".`; for a guard whose
     helper is ready: `Files containing ${contains} MAY get MIGRATE: the shared helper ${path} is already on the base
     branch; tell the coding agent to use it.` Keep the rest of the current planner text. Update callers/tests.
   - Replace "lodash" in texts with config.subject: PR title `Undertaker: drop ${subject} from ${file}`, commit
     messages `refactor(${file}): replace ${subject} [undertaker]` / `refactor(${file}): repair ${subject} removal`,
     inspect log `${subject} ${stillDetected ? "still there" : "gone"}`.
5. src/foreman.js: surveyor line `surveyor: ${n} files still use ${config.subject}`; the helper re-queue works for every
   helper in config.helpers whose file exists on base: re-queue skipped items whose reason contains
   `npm run approve -- ${name}` (log/event text as today, with the helper name).
6. src/tirion.js migrationPrompt: "When done, the file must no longer match /${migration.detect}/ and npm test must pass."
7. Report: rename the fact `lodashCallsRemoved` → `callsRemoved` everywhere (facts, renderers, reporter validation,
   tests) and pass `subject` into facts (from the ledger is not possible — add an optional `subject` argument to
   collectFacts and pass config.subject from reporter.js). Labels: `${subject} calls removed`, `Files still on
   ${subject}`, file rows `${subject}: fn1, fn2`. needsYouGroups action: reason contains "npm run approve -- X" →
   `Approve the shared X helper with \`npm run approve -- X\`; the next shift builds it as its own gated PR, then
   migrates these files.`; reason contains "needs a human rewrite" → "Rewrite by hand: there is no safe one-to-one
   replacement."; otherwise unchanged.
8. Tests: existing ones updated to the new names; add: config honours MIGRATION; surveyor with a bluebird-like
   callPattern "\\bBbPromise\\.([a-zA-Z]+)\\(" counts calls; a guard with unlessHelper is ignored when the helper file
   exists. All tests must pass: `npm test`.
