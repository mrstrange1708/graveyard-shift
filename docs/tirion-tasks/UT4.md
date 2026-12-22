Task UT4 — make the morning report honest and useful: every fact comes from data, the model only writes the
headline, standfirst and sign-off. Do not create notes/todo files. Read src/report-facts.js, src/reporter.js,
src/render-report.js and test/report.test.js first. Never run bin/ scripts, gh or git push; verify with `npm test`.
Keep code Sonar-clean (no nested ternaries, no empty catch blocks, cognitive complexity < 15: split into helpers).

1. src/report-facts.js — collectFacts():
   a. clockOut fallback: if there is no shift.end event, clockOut = ts of the LAST event of this shift (not Date.now()),
      and set `clockedOut: false` (true when a shift.end exists). Expose `plannedEnd` = ISO of the shift.start event's
      `endAt` (number ms) when present.
   b. New `quotaWaits`: number of "quota.wait" events in this shift. New `repairs`: number of fileRows with repaired.
   c. New `silentGaps`: for consecutive events of this shift whose ts differ by more than 40 minutes, push
      { from, to, minutes } — UNLESS a host.sleep event inside that interval already explains it. (Patrol naps are 20
      min and quota waits 15 min, so a > 40 min silence means the computer was asleep or the process was suspended.)
      Also, when clockedOut is false and plannedEnd is after the last event, push a final gap
      { from: lastEventTs, to: plannedEnd, minutes, open: true }.
   d. needsYouGroups: each group also gets `action` (string):
      - reason contains "deep-merge helper" → "Approve the shared deep-merge helper with `npm run approve -- deep-merge`; the next shift builds it as its own gated PR, then migrates these files."
      - reason contains "_.chain" → "Rewrite by hand: _.chain pipelines have no safe one-to-one native replacement."
      - otherwise → "Read the planner's reason and decide whether to migrate by hand."
      Additionally add a group for every HELD file (status "held"): reason "held — tests do not execute every changed
      line", files [file], action `Review ${prUrl}: add a test for the unproven lines, or merge it yourself.`
2. src/reporter.js:
   a. New exported pure function `whatWentWrong(facts)` → array of first-person bullet strings, built ONLY from facts,
      in a tired-but-proud night-shift voice, one bullet per fact that applies (skip the ones that are zero):
      - quotaWaits: `The free model quota ran dry ${n} time(s); each time I slept 15 minutes and picked the same file back up — nothing was lost.`
      - repairs: `${n} file(s) failed their first check; I sent the exact failure back to Tirion once and they passed on the second try.`
      - resumes: `I was killed ${n} time(s) mid-file and resumed from the last checkpoint without redoing finished steps.`
      - each silentGap (minutes rounded): open gap → `I went silent at ${HH:MM of from} and never clocked out — the computer slept (lid closed on battery). ${minutes} minutes of the shift were lost; no work was done or faked while asleep.`
        other gap → `No sign of life from ${HH:MM} to ${HH:MM} (~${minutes} min): the computer was asleep, so I was too.`
      - each hostSleeps entry → `My sleep detector caught the computer asleep for ~${minutes} min at ${HH:MM of from}.`
      - counts.refused / counts.error / counts.held when > 0 → one bullet each naming the count and the files.
      - if no bullet applies → ["Nothing went wrong. Suspiciously quiet night."]
      HH:MM = local time of the ISO string.
   b. The model prompt asks ONLY for { headline, standfirst, signOff }. Pass the facts plus `whatWentWrong` bullets.
      After parsing, set narrative.whatWentWrong = whatWentWrong(facts) and narrative.needsYou = "" (the groups now
      carry the actions). When the model call fails or JSON parsing fails, log it: log?.line("📝", `reporter model unavailable, using the template: ${String(e.message).slice(0,120)}`).
   c. fallbackTemplate: headline `${merged} merged, ${skipped} waiting on you, ${refused} refused`; standfirst built
      from durationHours/merged/lodashCallsRemoved/skipped only; signOff "Clocking out. The coffee is yours now.".
      Remove the canned lines "Encountered strict Quality Gate refusals…" and "Review the N refused PRs…".
   d. Validate numbers in headline AND standfirst as today (add quotaWaits, repairs and gap minutes to valid numbers).
3. src/render-report.js: in md and html "What I need from you", render each group as: bold reason, file count, then
   the `action` on its own line (md: "  → action"; html: a <p class="action"> inside the <li>; style it like the other
   callouts). Only print narrative.needsYou when it is non-empty. Show "Clocked out: no — see what went wrong" in the
   facts tiles when facts.clockedOut === false.
4. bin/morning-report.js: accept an optional `--runs <dir>` argument that overrides config.runsDir (so an archived
   night like runs/night-1 can be reported). Outputs land in that dir.
5. Tests (fakes only): collectFacts — clockOut falls back to the last event and clockedOut false; a 79-minute silence
   becomes one silentGap; an open gap to plannedEnd; needsYouGroups actions for deep-merge and _.chain and held.
   whatWentWrong — quota/repair/gap bullets present, zero-valued ones absent, the quiet-night bullet when nothing
   applies. Update existing assertions that relied on the old fallback text. All tests must pass: `npm test`.
