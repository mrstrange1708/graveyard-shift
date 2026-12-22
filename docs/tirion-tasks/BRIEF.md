# Undertaker — build brief for Tirion

You are building **Undertaker** (formerly Graveyard Shift): a crew of AI agents (on the Omega framework) that finishes a
code migration overnight, one file per pull request, while nobody watches. Every code change in the
target repo is made by Tirion (you, run headless), and nothing merges until the target repo's tests
pass and SonarQube Cloud's quality gate passes on that PR.

## Hard rules
- Node.js >= 22.18, ESM (`"type": "module"`), no TypeScript, no build step.
- Dependencies: ONLY `@future-agi/omega-core@1.9.0`, `@future-agi/omega-sdk@1.9.0`,
  `@future-agi/omega-memory@1.9.0`. Never install anything from the `@omega/*` scope.
  No other runtime deps: use `node:child_process`, `node:fs`, global `fetch`, `node:test`.
- Tests: `node --test` with `node:assert/strict`. Each module gets a small test file in `test/`.
  Tests must not call real networks, real Tirion, real git remotes or real models: inject fakes.
- Small, readable functions. No classes unless they hold state. No speculative options.
- Never commit secrets. Config comes from env (see `.env.example`) + `migration.json`.
- Sonar-clean code: no unused vars, no empty catch blocks, no nested ternaries, cognitive complexity < 15.

## Concepts
- **Target repo**: a local clone (env `TARGET_DIR`) of a GitHub repo (`migration.json.repo`) whose
  base branch is `migration.json.baseBranch`.
- **Item**: one file in the target that still matches `migration.json.detect`.
- **Ledger** `state/ledger.json`: `{ night, startedAt, items: { "<file>": { status, attempts, prUrl,
  prNumber, reason, startedAt, finishedAt, durationMs } } }` where status is
  `pending | in_progress | merged | refused | skipped | error`.
- **Checkpoint** `state/checkpoints/<slug>.json`: the latest Omega workflow checkpoint for the item in
  progress (written from the `workflow.checkpointed` event, tmp-file + rename).
- **Logs**: `runs/night-shift-<YYYY-MM-DD>.log` (human lines `[HH:MM:SS] <emoji> <message>`) and
  `runs/events.jsonl` (one JSON object per event with `ts`, `kind`, `file`, data).

## The crew
| Role | Implementation |
|---|---|
| Foreman | `src/foreman.js` loop: clock in, resume in-progress item from checkpoint, then next pending item; caps; patrol mode; clock out → Reporter. |
| Surveyor | `src/surveyor.js`: find items, rank by fewest lodash calls first. |
| Planner | Omega `agentStep` (LLM): reads the file, outputs a JSON brief `{ verdict: "MIGRATE"|"SKIP", risk, reason, instructions }`. |
| Migrator | tool → `src/tirion.js` runs `tirion --prompt @<brief file> --cd <TARGET_DIR> --format result-json --prompt-permission-mode fail-on-ask --timeout <s>` on a fresh branch `night/<slug>`. |
| Inspector | tool → `src/inspector.js`: run `testCommand`, check the file no longer matches `detect`. |
| Gatekeeper | tool → `src/gatekeeper.js`: commit, push, open/reuse PR (`gh` CLI, always `--repo <repo>`), wait for SonarQube Cloud analysis of the head commit, read quality gate + new issues. |
| Repairer | tool → Tirion again with the exact failing test output / Sonar issues; no-op if everything passed. |
| Decider | tool: pass → `gh pr merge --squash --delete-branch`; fail → `gh pr close` with a comment explaining why. Updates ledger. |
| Reporter | Omega agent: writes the morning report from ledger + events. |

## Builder safety rules (you are BUILDING the crew, not running it)
- NEVER run `bin/night-shift.js`, `npm run shift`, `scripts/plug-test.sh`, `gh`, or `git push` — they act on real
  GitHub repositories. Verify only with `npm test` (all tests use fakes).
- Never read files outside this repository.
