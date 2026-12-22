Free-tier model quotas run out during long nights. Running out of quota is NOT a failure of the file, so it must not
count toward "3 failures in a row" (which would end the 6-hour shift early). Implement this in src/foreman.js only
(plus its tests):

- Add `export function isQuotaError(text)` → /quota|RESOURCE_EXHAUSTED|rate.?limit|\b429\b|too many requests/i.test(text ?? "").
- After each run/resume of a file, collect the error text from: the thrown error message, the failed Omega step
  (result.steps entry with status "failed" → its .error), and the ledger item's reason.
- If isQuotaError(text): set the ledger item back to { status: "pending", reason: "waiting for model quota" },
  log.line("⏳", `free model quota exhausted — sleeping ${Math.round(quotaWaitMs / 60000)} min, then retrying ${file}`),
  log.event("quota.wait", { file }), DO NOT increment consecutiveErrors, and `await sleep(quotaWaitMs)` (bounded by the
  shift end). New option quotaWaitMs = 30 * 60e3. Remove that file's checkpoint (removeCheckpoint) so the retry starts
  clean.
- Foreman tests: a run whose failed step error is "RESOURCE_EXHAUSTED: quota exceeded" → file back to pending,
  sleep called with quotaWaitMs, the night does NOT stop after three such results, and the next run of that file
  succeeds → merged.
Run `npm test` until green. Do not commit.
