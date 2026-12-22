SonarQube Cloud analysed this repository and the quality gate on main FAILS (new_reliability_rating = D).
Fix exactly these SonarQube issues (verbatim from the SonarQube API), with the smallest correct change each.
Do NOT edit scripts/plug-test.sh (it is running right now).

- CRITICAL BUG javascript:S2871 src/git.js:22 — Provide a compare function to avoid sorting elements alphabetically.
- CRITICAL BUG javascript:S2871 src/surveyor.js:25 — Provide a compare function to avoid sorting elements alphabetically.
  (for strings use (a, b) => a.localeCompare(b))
- MAJOR BUG javascript:S1534 src/gatekeeper.js:64 — Duplicate name 'analyzed'.
  (remove the duplicate key; keep the object's meaning: analyzed:false on timeout)
- MINOR CODE_SMELL javascript:S7773 test/fixtures/fake-tirion.mjs:8 — Prefer `Number.parseInt` over `parseInt`.
Run `npm test` until green. Do not commit.
