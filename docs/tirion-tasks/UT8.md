Task UT8 — the morning report shows the human decision and what it led to. Do not create notes/todo files. Read
src/report-facts.js, src/render-report.js, src/reporter.js, test/report.test.js first. Never run bin/ scripts, gh or
git push; verify with `npm test` only. Keep code Sonar-clean (no nested ternaries, no empty catch, small helpers).

Events that already exist in runs/events.jsonl (each has ts, kind, and for kind "line" a `message`):
- { kind: "approval", name: "deep-merge" }                       ← written by bin/approve.js
- { kind: "line", message: "merging helper deep-merge PR #14" }   ← the helper PR merged
- { kind: "helper.requeue", files: ["lib/a.js", ...] }            ← the Foreman re-queued waiting files
- { kind: "line", message: "surveyor: 1 files still use lodash (0 new)" }

1. src/report-facts.js collectFacts() — add (only from this shift's events, like the rest):
   a. `decisions`: one entry per DISTINCT approval name (the latest approval event of that name):
      { name, approvedAt (ts of the FIRST approval event of that name in the shift), helperPr (number from the first
      line matching /^merging helper <name> PR #(\d+)/, or null), requeued (files.length summed over helper.requeue
      events, 0 if none), mergedAfter (how many of those requeued files have ledger status "merged") }.
   b. `stillUsing`: the number from the LAST line event matching /^surveyor: (\d+) files still use/ (null if none).
   Use small helper functions so collectFacts' complexity does not grow.
2. src/render-report.js:
   - Markdown: when facts.decisions is non-empty, a section "## The decision you made" placed BEFORE "## Shipped",
     one line per decision:
     `- ✍️ You approved the **${name}** helper at ${HH:MM} → built and merged as PR #${helperPr} → ${requeued} waiting files re-queued → ${mergedAfter} merged.`
     (omit the "→ built and merged as PR #…" part when helperPr is null; omit the re-queue parts when requeued is 0).
   - HTML: the same sentence in a highlighted callout box styled like the existing callouts, placed before Shipped.
   - Add a stat tile / table row "Files still on lodash" = facts.stillUsing when it is a number.
3. src/reporter.js: add facts.stillUsing and every decision's helperPr/requeued/mergedAfter to the valid numbers
   used to validate the model's headline/standfirst.
4. Tests (fakes, tmp files): decisions built from the events above (helperPr 14, requeued 2, mergedAfter = number of
   those files merged in the fake ledger); stillUsing 1; markdown contains "The decision you made" and "PR #14";
   no section when there is no approval event. All tests must pass: `npm test`.
