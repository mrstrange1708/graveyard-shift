Task (change only what is listed; keep every test green; do NOT create any notes/todo files):

3. src/report-facts.js: add `hostSleeps` = host.sleep events of the latest shift ([{ from, to, minutes }]) and
   `minutesAsleep` (sum). In both renderers add them to "What went wrong" as
   "💤 my laptop fell asleep at HH:MM for N min — no work happened while it slept" (one bullet per sleep), and a
   stat tile "minutes asleep" when > 0. Test it.

4. src/file-workflow.js decide: when the failure text matches the Foreman's isQuotaError (import it from
   ./foreman.js — or move isQuotaError to a new src/errors.js and import it in both), do NOT log "REFUSED"; log
   log.line("⏳", "model provider unavailable — the Foreman will retry this file later") and set ledger status
   "error" with reason "model unavailable: <first 150 chars>" (the Foreman then re-queues it).

Run `npm test` until green. Do not commit.
