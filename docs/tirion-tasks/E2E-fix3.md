Two bugs found by the second real run. Change only these:
1. src/gatekeeper.js waitForSonar: the quality gate call sends `project` but SonarQube's
   /api/qualitygates/project_status requires `projectKey` (it answered HTTP 400). Use
   { projectKey, pullRequest: String(prNumber) }. (Keep `project` for /api/project_pull_requests/list — that one is correct.)
   Update test/gatekeeper.test.js so the fake fetch REJECTS (HTTP 400) a project_status URL that lacks projectKey.
2. src/foreman.js: an Omega run result has no top-level `error`; a failed step is in result.steps as
   { nodeId, status: "failed", error: "<message>" }. When result.status === "failed", find that step and log
   log.line("💥", `${f}: ${step?.nodeId ?? "workflow"} step failed — ${String(step?.error ?? "unknown").slice(0, 200)}`),
   and set the ledger item to { status: "error", reason: `${nodeId} step failed: ${error}`.slice(0, 300) }.
   Add a foreman test where the fake runner returns { status: "failed", steps: [{ nodeId: "gate", status: "failed", error: "boom" }] }.
Run `npm test` until green. Do not commit.
