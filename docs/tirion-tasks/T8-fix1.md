Review of the first REAL morning report (src/report-facts.js). The numbers were wrong, which is unacceptable in a
report judged on honesty. Fix collectFacts (and the renderers only where noted). Change nothing else.

1. Scope to the LATEST shift only. Read runs/events.jsonl, find the LAST event with kind "shift.start"; only events
   at or after it count. clockIn = that event's ts; clockOut = the first "shift.end" after it (or null → "still on shift").
   Do NOT read counts from the .log file at all (it mixes shifts and double-counts); use events only.
2. crashes = number of distinct "resume" events in this shift (a crash is proven by a resume). Also count
   `stopped` = line events whose message starts with "stopped by signal" (dedupe events with the same ts+message).
   Report "crashesSurvived" = resumes; never count "💥" or the word "failed" as a crash — those are file errors,
   reported separately as `fileErrors` (ledger status "error").
3. Per-file rows include: file, status, reason, prUrl, prNumber, durationMs, attempts, functions (lodash functions
   used), calls, repaired (true when a "line" event in this shift for that file mentions "repairing").
4. Timeline: up to 25 entries from this shift's "line" events whose message starts with one of: "clocked in",
   "picked up", "planner:", "Tirion", "tests", "PR #", "MERGED", "REFUSED", "SKIPPED", "RESUMED", "stopped by signal",
   "patrol", "clocked out", "reached the cap" — each as { time: "HH:MM" local, text } — always keep RESUMED and
   stopped lines even past 25 (drop patrol lines first). Render it in both md and html (html: vertical timeline).
5. needsYou: group skipped files by reason → [{ reason, files: [...] }] and render it in the "What I need from you"
   section in both md and html as a bullet per reason with the file count and file names, BEFORE the model's text.
6. Shipped rows in md/html: "file — PR #n — 37s — lodash: has, get" (functions list) and mark "🩹 repaired" when repaired.
7. Remove every empty catch in report-facts.js (malformed lines: count them in `skippedLogLines` instead).
Update test/report.test.js: two shifts in one events file → only the second is counted; a resume event → crashesSurvived 1;
a "💥" line → crashesSurvived 0. Run `npm test` until green. Do not commit.
