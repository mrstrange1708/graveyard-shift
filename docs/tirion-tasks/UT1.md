Task UT1 (change only what is listed; keep every test green):

1. Rebrand "Graveyard Shift" → "Undertaker" everywhere in src/, bin/, test/, package.json ("name": "undertaker"),
   .env.example: Tirion prompts start "You are the night-shift coding agent of Undertaker."; PR title
   "Undertaker: drop lodash from <file>"; commit message suffix "[undertaker]"; PR body ends "Written by Tirion
   overnight; merged only if tests and SonarQube pass. — Undertaker"; HTML report masthead "THE UNDERTAKER'S GAZETTE"
   (subtitle "Night edition — buried tonight"), page <title> "The Undertaker's Gazette". Reporter instructions: the
   narrator is a tired-but-proud undertaker of deprecated code finishing a night shift (dry humour, honest).
   Do NOT touch README.md or runs/.

2. Sleep detector (src/foreman.js): replace the patrol/quota waits with `nap(ms)` that sleeps in chunks of at most
   60 s (via the injected sleep) and stops when WALL-CLOCK time (now()) has advanced by ms or the shift is over —
   timers pause while a laptop sleeps, wall-clock does not. If one chunk took longer than 5 minutes of wall-clock,
   the computer was asleep: log.line("💤", `the computer was asleep for ~${minutes} min — no work happened meanwhile`)
   and log.event("host.sleep", { minutes, from, to }) (ISO times). Tests with a fake clock: a chunk that jumps the
   clock by 47 min logs "asleep for ~47 min" and emits host.sleep; nap ends when wall-clock elapsed >= ms.

3. src/report-facts.js: add `hostSleeps` = host.sleep events of the latest shift ([{ from, to, minutes }]) and
   `minutesAsleep` (sum). In both renderers add them to "What went wrong" as
   "💤 my laptop fell asleep at HH:MM for N min — no work happened while it slept" (one bullet per sleep), and a
   stat tile "minutes asleep" when > 0. Test it.

4. src/file-workflow.js decide: when the failure text matches the Foreman's isQuotaError (import it from
   ./foreman.js — or move isQuotaError to a new src/errors.js and import it in both), do NOT log "REFUSED"; log
   log.line("⏳", "model provider unavailable — the Foreman will retry this file later") and set ledger status
   "error" with reason "model unavailable: <first 150 chars>" (the Foreman then re-queues it).
Run `npm test` until green. Do not commit.
