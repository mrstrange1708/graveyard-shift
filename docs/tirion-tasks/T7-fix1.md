Two review fixes (change only these):
1. Orphan Tirion after a hard crash: when the crew is killed with kill -9, the Tirion child process keeps running and
   would race a resumed run. In bin/night-shift.js, BEFORE runShift: run `pkill -f <absolute path of
   config.stateDir/prompts>` via run() from src/run.js (every Tirion we start has a prompt file under that folder in
   its argv). If pkill exits 0, log.line("🧹", "stopped an orphaned Tirion left over from the crash"). Exit code 1
   (nothing matched) is normal — no log.
2. src/foreman.js: remove the empty catch around `await report()`; instead catch (e) and
   log.line("📝", `morning report failed: ${e.message}`).
Run `npm test` until green. Do not commit.
