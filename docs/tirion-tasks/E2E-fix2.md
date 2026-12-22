Two small fixes, change nothing else:
1. src/file-workflow.js inspect tool log line: use the real inspector fields:
   `🧪 tests ${insp.testsPassed ? "passed" : "FAILED"}, lodash ${insp.stillDetected ? "still there" : "gone"}, only target changed: ${insp.onlyTargetChanged ? "yes" : "no"}`
2. bin/night-shift.js orphan cleanup: the pkill pattern is far too broad ("state/prompts" also matches unrelated shell
   commands). Use the exact argv prefix Tirion is started with:
   pkill -f `--prompt @${path.resolve(config.stateDir, "prompts")}/`
   (src/tirion.js now passes an absolute prompt path after "@").
Run `npm test` until green. Do not commit.
