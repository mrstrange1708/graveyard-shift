# 🪦 Graveyard Shift

**The migration nobody finishes, finished overnight.**

Every team has a half-done migration — `moment` → `dayjs`, `request` → `fetch`, lodash → native JavaScript.
It is boring, risky, and nobody gets credit for it, so it sits at 60% for a year.

Graveyard Shift is a small crew of AI agents on **[Omega](https://github.com/future-agi/omega)** that grinds through
that migration **one file per pull request while you sleep**. Every code change is written by
**[Tirion](https://www.tirioncode.com/)**, and **nothing merges until the tests and the SonarQube quality gate pass
on that exact commit**. In the morning you get an honest newspaper-style report: what shipped, what SonarQube
refused and why, what was skipped because it needs a human, and what went wrong during the night.

> Night Shift hackathon (WeMakeDevs × Sonar × Future AGI). Target used for the real runs:
> a fork of [serverless-operations/serverless-step-functions](https://github.com/mrstrange1708/serverless-step-functions)
> (MIT, 618 tests, lodash in 30 source files).

---

## How a file goes through the night

```
            ┌──────────── Foreman (night loop · ledger · caps · patrol) ────────────┐
            │                                                                        │
 Surveyor ──► read ──► 🧭 Planner ──► 🔧 Migrator ──► 🧪 Inspector ──► 🚦 Gatekeeper ──► 🩹 Repairer ──► ⚖️ Decider
 (finds the   (file)   Omega agent     Tirion          tests · lodash   commit · push ·    Tirion, fed the   merge at the
  queue)               MIGRATE/SKIP    headless        gone · only      PR · SonarQube     exact Sonar       approved SHA,
                       + brief         edit + commit   this file        gate on head SHA   issues / tests    or close with
                                                                                                             the reasons
            └──────── 💾 Omega checkpoint after every step ─────────────────► 📰 Reporter (Omega agent) ─┘
```

| Role | Where | What it does |
|---|---|---|
| **Foreman** | `src/foreman.js` | Clocks in, resumes a crashed file first, then works the queue; caps files per night; stops after 3 failures in a row; patrols (re-surveys every 20 min) until the shift ends; clocks out and calls the Reporter. |
| **Surveyor** | `src/surveyor.js` | Finds files still requiring lodash; easiest first, `_.merge`/`_.chain` files last. |
| **Planner** | `src/file-workflow.js` (Omega `agentStep`) | Reads the file, answers `MIGRATE` or `SKIP` with risk, reason and instructions for Tirion. A deterministic guard forces `SKIP` for `_.merge`/`_.chain` (they need a shared deep-merge helper a human should approve). |
| **Migrator** | `src/tirion.js` | Runs Tirion headless on a fresh `night/<file>` branch, then commits immediately. |
| **Inspector** | `src/inspector.js` | Refuses to run tests if anything other than the target file changed (diffed against the base, so agent commits count); runs the target's tests with a secret-free environment; checks lodash is gone. |
| **Gatekeeper** | `src/gatekeeper.js` | Pushes, opens or reuses the PR, waits until SonarQube Cloud has analysed **that head SHA**, reads the quality gate and new issues. |
| **Repairer** | `src/file-workflow.js` | One repair attempt: Tirion gets the failing test output / SonarQube issues (fenced as untrusted data), then inspect + gate again. |
| **Decider** | `src/file-workflow.js` | Merges only when the gate is `OK` and tests passed (`gh pr merge --match-head-commit <sha>`); otherwise closes the PR with the failed conditions — or leaves it open if SonarQube never answered. |
| **Reporter** | `src/reporter.js` · `src/report-facts.js` · `src/render-report.js` | Omega agent writes the narrative from facts of the latest shift; numbers it invents are rejected; renders `runs/morning-report.{md,html}` and posts to a Discord/Slack webhook. |

### "Nothing merges until SonarQube passes" — how it is enforced
1. The Gatekeeper polls `api/project_pull_requests/list` until the PR's analysed commit **equals the SHA we pushed**.
2. It reads `api/qualitygates/project_status?projectKey=…&pullRequest=…`; anything but `OK` is a failure.
3. The merge is pinned with `--match-head-commit <sha>`, so a later push can never slip in.
4. Tirion never merges, never pushes, and never sees the SonarQube or GitHub tokens (it runs with an allow-listed environment).

### Pull the plug — durability
- **Ledger** `state/ledger.json` (atomic tmp + rename): every file's status, PR, reason, timings.
- **Omega checkpoint** `state/checkpoints/<file>.json`, written from the `workflow.checkpointed` event after **every** step (the runner awaits it before the next step).
- **Git as durable state**: Tirion's change is committed the moment it succeeds, so a crash never loses work.
- On restart the Foreman stops any orphaned Tirion, resumes the in-progress file from its checkpoint (`runner.resume`) **before** touching the repo, and only then surveys again. Every step is idempotent (branch reset by name, PR reuse by branch, merge pinned to SHA).

```bash
ENV_FILE=.env bash scripts/plug-test.sh
# 🌙 starts a real shift → waits until a file is migrated + tested → 🔌 kill -9
# 🔁 restarts → "RESUMED … already done: [read, plan, migrate, inspect], next: gate"
# ✅ PASS only if Tirion ran exactly once for that file and SonarQube judged the resumed commit
```

---

## Run it

Requirements: Node ≥ 22.18, [Tirion](https://www.tirioncode.com/docs/quickstart/) on `PATH` with a provider
configured, `gh` authenticated, a SonarQube Cloud project for the target repo, and a local clone of the target.

```bash
npm install
cp .env.example .env          # TARGET_DIR, SONAR_TOKEN, GEMINI_API_KEY, optional REPORT_WEBHOOK_URL
npm test                      # 40+ unit tests, all with fakes — no network
node bin/night-shift.js --hours 6            # a real night (add --fresh to start a new ledger)
node bin/night-shift.js --hours 1 --max-files 2
node bin/morning-report.js    # re-render the report from the current state
```

`migration.json` describes the migration (detect regex, test command, guidelines, SonarQube project, caps).
Change it and the same crew works on a different migration.

## The morning report
`runs/morning-report.html` — *The Graveyard Shift Gazette*: headline, stat tiles (merged · refused · skipped ·
lodash calls removed · hours · crashes survived), Shipped / Refused by SonarQube / Skipped — needs a human, a
"What went wrong" box, "What I need from you", and a timeline of the night. Every number comes from the ledger and
`runs/events.jsonl` of the latest shift; the model only writes the words.

## Safety caps
Files per night · shift hours · one repair attempt · Tirion timeout · stop after 3 consecutive failures ·
never pushes to the base branch · PRs only on the fork (`--repo` on every `gh` call) · tests run without secrets.

## Honest limitations
- `_.merge` / `_.chain` files are skipped on purpose; they need a shared helper a human should approve first.
- One file per PR is slow by design; SonarQube analysis takes ~40 s per push.
- Tirion's replacements can be narrower than lodash (e.g. a local `setDeep` that assumes the path exists). Tests and
  the gate catch regressions they cover — not ones they don't.
- Free-tier model quotas (Gemini) cap how many files fit in one night.

## Built with
- **Tirion** — main builder of this repository (headless sessions driven task by task, each reviewed and tested)
  and the crew's only code-writer at night.
- **Omega** (`@future-agi/omega-core` 1.9.0) — agents, workflow, checkpoints, resume.
- **SonarQube Cloud** — quality gate on this repo and on every crew PR.
- **Claude Code** — planning, task prompts, code review, the plug-test script, this README, and a few one-line fixes.

MIT licensed.
