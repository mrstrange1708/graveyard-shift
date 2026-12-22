Task (change only what is listed; keep every test green; do NOT create any notes/todo files):

2. Sleep detector (src/foreman.js): replace the patrol/quota waits with `nap(ms)` that sleeps in chunks of at most
   60 s (via the injected sleep) and stops when WALL-CLOCK time (now()) has advanced by ms or the shift is over —
   timers pause while a laptop sleeps, wall-clock does not. If one chunk took longer than 5 minutes of wall-clock,
   the computer was asleep: log.line("💤", `the computer was asleep for ~${minutes} min — no work happened meanwhile`)
   and log.event("host.sleep", { minutes, from, to }) (ISO times). Tests with a fake clock: a chunk that jumps the
   clock by 47 min logs "asleep for ~47 min" and emits host.sleep; nap ends when wall-clock elapsed >= ms.


Run `npm test` until green. Do not commit.
