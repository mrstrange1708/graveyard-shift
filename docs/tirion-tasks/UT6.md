Task UT6 — fix this repository's SonarQube Cloud findings (quality gate is red). Do not create notes/todo files.
Never run bin/ scripts, gh or git push; verify with `npm test`.
Verbatim findings:
- CRITICAL javascript:S2871 src/helper-builder.js line 53 and 54: "Provide a compare function to avoid sorting elements alphabetically." → use .sort((a, b) => a.localeCompare(b)).
- MINOR javascript:S7773 src/proof.js lines 12 and 14: "Prefer `Number.parseInt` over `parseInt`."
- Duplication: src/foreman.js lines 76-92 and 99-115 are the same block (run a runner, read the failed step, log 💥,
  set ledger error, catch). The main loop has the same pattern a third time. Extract ONE inner async function
  `runItem(file, start)` inside runShift where `start` is `(runner) => runner.resume(cp)` or `(runner) => runner.run(file)`;
  it returns errorText (string, "" when fine) and does the logging/ledger updates exactly as today. Use it in all
  three places, then call `await settle(file, errorText)` as today. Behaviour must stay identical (tests prove it).
- Add a file `.sonarcloud.properties` at the repo root with exactly:
    sonar.sources=src,bin,scripts
    sonar.tests=test
  (tests are test code, not source; this is how SonarQube Cloud automatic analysis is told which is which).
All tests must pass: `npm test`.
