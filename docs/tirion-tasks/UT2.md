Task UT2 — the changed-lines PROOF gate (Undertaker's main trust feature). Do not create notes/todo files.
"We prove it or we don't merge it": a change merges only if the target's own tests actually EXECUTE every changed
executable line. Lines no test runs are not proven, so the PR is held for a human.

1. migration.json: add
   "coverageCommand": "npx c8 --reporter=lcovonly --report-dir {dir} --temp-directory {dir}/raw npm test"
   ({dir} is replaced at runtime by a fresh temp directory OUTSIDE the target repo).
2. NEW src/proof.js (pure functions + one runner):
   - parseChangedLines(diffText) → sorted unique line numbers on the NEW side from `git diff -U0` hunk headers
     "@@ -a,b +c,d @@" (d omitted means 1; d = 0 means a pure deletion → no lines).
   - parseLcov(lcovText, file) → Map<line, hits> from the DA:<line>,<hits> records of the `SF:` section whose path
     ends with `file` (posix).
   - judge(changedLines, hitsMap) → { changed: n, executable: lines that have a DA record, covered, uncovered
     (executable with hits 0), ok: uncovered.length === 0 && executable.length > 0 } — if no changed line is
     executable, ok is true with note "no executable lines changed".
   - async proveChange({ targetDir, file, baseRef, coverageCommand, run }) → mkdtemp dir in os.tmpdir(), run
     `sh -c <coverageCommand with {dir} replaced>` in targetDir with { cleanEnv: true, timeoutMs: 600000 }, read
     <dir>/lcov.info, diff = `git diff -U0 <baseRef> -- <file>` (via run('git', …)), return
     { testsPassed: code === 0, testOutputTail, ...judge(...) }; rm -rf the temp dir in finally.
3. src/inspector.js: after the changed-files check passes, call proveChange INSTEAD of the plain test command
   (the coverage run IS the test run). Return the existing fields plus `proof: { changed, executable, covered,
   uncovered, ok }`. inspect.ok stays = tests passed && lodash gone && only target changed (proof is separate).
4. src/file-workflow.js:
   - inspect log line adds `, proof ${covered}/${executable} changed lines executed by tests`.
   - PR body adds a line "🔬 Proof: X of Y changed executable lines are executed by the test suite."
   - decide: when tests pass AND SonarQube passes BUT proof.ok is false → status "held": DO NOT merge and DO NOT
     close; comment on the PR via gatekeeper.commentPr({ repo, number, body }) (new: `gh pr comment <n> --repo R
     --body <text>`) saying "Held for a human: lines L1, L2 of <file> changed but no test executes them. Merge
     manually if you are happy, or add a test." Ledger { status: "held", reason: "unproven lines: L1, L2", prUrl,
     prNumber }. log.line("🔬", `HELD PR #${n}: ${uncovered.length} changed line(s) not executed by any test`).
   - merged log line becomes "⚖️ MERGED PR #n — proof X/Y lines".
   - Use the proof from the repair's re-inspection when a repair ran.
5. src/state.js counts() includes "held"; src/foreman.js counts "held" as handled; src/report-facts.js +
   both renderers: a "Held for a human — unproven changes" section (file, PR link, uncovered lines) and a stat tile
   "held"; Shipped rows show "proof X/Y".
6. Tests: test/proof.test.js for parseChangedLines (incl. pure deletion and omitted counts), parseLcov (picks the
   right SF section), judge (covered / uncovered / no executable lines). file-workflow test: gate OK + proof not
   ok → status held, commentPr called, mergePr NOT called.
Run `npm test` until green. Do not commit.
