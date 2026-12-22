The first REAL end-to-end run failed. Fix these bugs (change only what is needed; keep all tests passing and add the
tests named below):

1. FATAL — src/tirion.js runTirion: the prompt path is relative (state/prompts/x.md) but Tirion resolves `@path`
   relative to `--cd <targetDir>`, so it reported "failed to read file: no such file or directory". Use
   promptPath = path.resolve(promptDir, `${Date.now()}.md`) (absolute). Test: with a relative promptDir and a cwd
   different from process.cwd(), the arg after --prompt is an absolute path that exists.
2. src/file-workflow.js: every log.line call must be log.line(emoji, message) — two arguments (the emoji is
   currently glued into the message, so the logger prints "undefined").
   Make the messages human: "🧭 planner: <verdict> (<risk> risk) — <reason>" (log this in migrate after parseBrief),
   "🔧 Tirion is migrating <file>", "🔧 Tirion finished (<outcome>)" or "🔧 Tirion failed: <error first 150 chars>",
   "🧪 tests <passed|FAILED>, lodash <gone|still there>, only target changed: <yes|no>",
   "🚦 PR #<n> opened → SonarQube gate <OK|ERROR> (<dashboardUrl>)", "🩹 repairing with <n> Sonar issues / test output",
   "⚖️ MERGED PR #<n>" / "⚖️ REFUSED: <reason first 150>" / "⚖️ SKIPPED: <reason>".
3. src/file-workflow.js migrate: when Tirion fails, return { skipped: false, ok: false, branch, error: result.error ||
   result.outcome, ... }. decide: when there is no PR (final.prNumber missing) do NOT call closePr; still mark the file
   "refused" with reason "Tirion could not complete the change: <error>" (or "Tests failed: <first lines of tail>").
   Test: Tirion fails → closePr not called, ledger status refused, reason starts with "Tirion could not complete".
4. Planner (plannerSpec instructions): files that use _.merge or _.chain must get verdict SKIP with reason
   "needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it". Never answer
   MIGRATE while telling the coding agent to keep a lodash call.
   Also in src/file-workflow.js migrate: if the file source contains "_.merge(" or "_.chain(" force SKIP with that
   same reason even if the planner said MIGRATE (deterministic guard; log "🧭 guard: forced SKIP — uses _.merge").
   migrate therefore needs the source: add `source: "{{nodes.read.content.source}}"` to the migrate toolStep args.
5. src/surveyor.js: sort files that use merge or chain AFTER all others (then by calls, then name). Test it.
6. src/foreman.js: after `await runner.run(f)` / `resume`, if the returned result has status === "failed", log
   log.line("💥", `${f}: workflow failed — ${String(result.error?.message ?? result.error ?? "unknown").slice(0, 200)}`).
Run `npm test` until green. Do not commit.
