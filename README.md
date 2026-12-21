# Graveyard Shift

**Graveyard Shift** is an autonomous crew of AI agents (built on the Omega framework) that finishes code migration overnight—one file per pull request, while nobody watches. Every code change in the target repository is made by Tirion (run headless), and nothing merges until the target repo's tests pass and SonarQube Cloud's quality gate passes on that PR.

---

## Why the Migration Nobody Finishes Gets Done
Large-scale refactorings (such as replacing lodash calls, migrating APIs, or modernizing syntax) often stall because engineers burn out on tedious, repetitive pull requests and manual quality gate checks. Graveyard Shift automates the entire loop: surveying files, planning changes, executing migrations via Tirion, running tests, gatekeeping via SonarQube Cloud, handling repairs, merging successful PRs, and generating a morning report.

---

## The Crew

| Role | Implementation | Responsibility |
|---|---|---|
| **Foreman** | `src/foreman.js` | Main shift loop: clocks in, resumes in-progress items from Omega checkpoints, picks next pending items, enforces safety caps, operates patrol mode, and clocks out to Reporter. |
| **Surveyor** | `src/surveyor.js` | Finds target files matching detection rules and ranks them by fewest lodash calls first. |
| **Planner** | Omega `agentStep` (LLM) | Reads the target file and outputs a JSON brief: `{ verdict: "MIGRATE" | "SKIP", risk, reason, instructions }`. |
| **Migrator** | `src/tirion.js` | Runs `tirion --prompt @<brief file> --cd <TARGET_DIR> --format result-json --prompt-permission-mode fail-on-ask` on a fresh branch `night/<slug>`. |
| **Inspector** | `src/inspector.js` | Runs `testCommand` and verifies the file no longer matches `detect`. |
| **Gatekeeper** | `src/gatekeeper.js` | Commits, pushes, opens/reuses PR via `gh` CLI (`--repo <repo>`), waits for SonarQube Cloud analysis on the head commit, and reads the quality gate status & new issues. |
| **Repairer** | Tirion wrapper | Feeds failing test output or Sonar issues back to Tirion for automated fixing; no-op if all checks pass. |
| **Decider** | `src/decider.js` | On pass: `gh pr merge --squash --delete-branch`; on fail: `gh pr close` with a detailed explanation comment. Updates ledger. |
| **Reporter** | Omega agent | Synthesizes the morning report markdown and HTML from the ledger and event logs. |

---

## Architecture Diagram

```mermaid
graph TD
    Foreman --> Surveyor
    Surveyor --> Planner
    Planner --> Tirion[Migrator: Tirion]
    Tirion --> Inspector
    Inspector --> Gatekeeper
    Gatekeeper --> SonarQube[SonarQube Cloud Quality Gate]
    SonarQube -->|Pass| Decider[Decider: Merge PR]
    SonarQube -->|Fail| Repairer[Repairer / Decider: Close PR]
    Decider --> Reporter
```

---

## How the "Nothing Merges Until SonarQube Passes" Rule Is Enforced
1. **Gatekeeper Integration**: After pushing the migration branch and opening a PR via GitHub CLI, the Gatekeeper queries SonarQube Cloud API for analysis results matching the head commit SHA.
2. **Quality Gate Evaluation**: It explicitly blocks merging unless the SonarQube quality gate status is `OK` (or `PASSED`) and zero new blocker/critical issues are introduced.
3. **Automated Rejection / Repair**: If the quality gate fails or tests break, the Repairer attempts fixes or the Decider closes the PR (`gh pr close`), preventing any unverified code from merging into the base branch.

---

## Durability Design
- **Ledger (`state/ledger.json`)**: Persistent tracking of each file's status (`pending`, `in_progress`, `merged`, `refused`, `skipped`, `error`), attempt counts, PR URLs, and durations.
- **Omega Checkpoints (`state/checkpoints/<slug>.json`)**: Workflow checkpoints saved atomically via temporary files and renames (`workflow.checkpointed` event). If the process crashes or is killed (`kill -9`), the Foreman restarts the shift, loads the active checkpoint, and resumes exactly where it left off without duplicating work.
- **Idempotent Steps**: Steps are structured to be safely re-runnable upon recovery.

---

## Setup

1. **Node.js**: Node.js `>= 22.18` (ESM modules, `"type": "module"`).
2. **Dependencies**: 
   - `@future-agi/omega-core@1.9.0`
   - `@future-agi/omega-sdk@1.9.0`
   - `@future-agi/omega-memory@1.9.0`
   (No other runtime dependencies; uses `node:child_process`, `node:fs`, global `fetch`, `node:test`).
3. **Tools**: 
   - GitHub CLI (`gh`) authenticated with repository write access.
   - SonarQube Cloud project configured.
   - Tirion CLI installed and available in PATH.
4. **Configuration (`.env` & `migration.json`)**:
   Copy `.env.example` to `.env` and fill in credentials (Sonar token, GitHub token, target repo paths).

---

## Running a Shift

Start the night shift crew:
```bash
node bin/night-shift.js
```
Or with custom limits:
```bash
node bin/night-shift.js --max-files 5 --hours 2
```

---

## Running the Plug Test
To verify crash safety and recovery using the pull-the-plug script:
```bash
bash scripts/plug-test.sh
```
*(Note: `scripts/plug-test.sh` is provided for inspection and testing; check syntax with `bash -n scripts/plug-test.sh`).*

---

## Reading the Morning Report
Each morning, the Reporter generates summary reports in `runs/` (Markdown and HTML formats), detailing:
- Total items migrated vs. skipped/refused.
- Lodash calls removed and quality metrics.
- Timeline of events and crash survivals.

---

## Safety Caps
- Max files per shift (`--max-files`).
- Max execution duration (`--hours`).
- Automatic circuit breakers on repeated failures.

---

## Honest Limitations
- Relies on external SonarQube Cloud API availability and webhook/analysis completion timing.
- Requires pre-configured GitHub CLI credentials and local target repository clone.

---

## Tools Used
- **Tirion**: Main builder and refactoring execution engine.
- **Claude Code**: Assisted with planning, prompts, and code review.

---

## License
MIT

Work in progress.
