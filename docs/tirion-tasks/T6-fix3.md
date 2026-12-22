Fix a real bug in src/file-workflow.js, `repair` tool, success branch (after newInspect.ok and publish(...)):
- It must NOT call gatekeeper.waitForSonar again: publish() already waited for SonarQube. Remove the second call.
- It must return { ...pub, ran: true, inspect: newInspect } (publish's result already contains passed/issues/
  failedConditions/headSha/prNumber/prUrl). Without `inspect`, decide crashes on `repair.inspect.ok`.
- In decide, compute the merge decision defensively: const finalInspect = repair.ran ? repair.inspect : inspect;
  merged only when final.passed === true && finalInspect?.ok === true. When building the refusal reason for a failed
  repair, use final.failedConditions / final.issues (not gate's).
Do not change the tests. Run `npm test`; all tests must pass (test 3 "gate fails then repair passes" was failing
because of this bug). Do not commit.
