Two review fixes (change only what is described):
1. src/tirion.js: remove the empty catch block. Extract a small `parseLastJsonLine(stdout)` function that returns {}
   when there is no line starting with "{", and otherwise returns JSON.parse of it wrapped so that a parse failure
   returns {} — implement it without an empty catch (e.g. catch (error) { return { parseError: error.message }; }).
2. SECURITY — src/run.js + src/inspector.js: the target repo's test command runs code an AI just wrote, so it must
   NOT see our secrets (SONAR_TOKEN, GEMINI_API_KEY, GOOGLE_API_KEY, GH_TOKEN, …).
   - run.js: add option `cleanEnv` (boolean). When true, the child env is ONLY
     { PATH, HOME, TMPDIR, LANG, CI: '1', npm_config_cache } taken from process.env when defined, plus options.env.
     When false (default) keep the current behaviour.
   - inspector.js: compute changedFiles/onlyTargetChanged and stillDetected FIRST; if onlyTargetChanged is false,
     do NOT run the tests at all (testsPassed false, testOutputTail "Refused to run tests: unexpected files changed:
     <list>"). Otherwise run the test command with { cleanEnv: true }.
   - Tests: run.js cleanEnv hides a variable SONAR_TOKEN set in process.env (spawn `node -e "console.log(process.env.SONAR_TOKEN ?? 'none')"`);
     inspector does not run tests when an extra file changed.
Run `npm test` until green. Do not commit.
