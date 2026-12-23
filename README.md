# ⚰️ Undertaker

[![Quality Gate](https://sonarcloud.io/api/project_badges/measure?project=mrstrange1708_graveyard-shift&metric=alert_status)](https://sonarcloud.io/summary/overall?id=mrstrange1708_graveyard-shift) · MIT · 70 tests

<a href="https://mrstrange1708.github.io/undertaker/gazette/"><img src="docs/img/gazette-night-2.png" alt="The Undertaker's Gazette — the morning report of the qualifying night" width="560" align="right"></a>

**Buries your deprecated code overnight — one proven, SonarQube-approved pull request at a time.**

🎥 **[Watch the 2:39 demo video](https://youtu.be/4GUhcSXW73I)** · 📰 **[Read the morning Gazette](https://mrstrange1708.github.io/undertaker/gazette/)**

Every team has a half-done migration — `moment` → `dayjs`, `request` → `fetch`, lodash → native JavaScript.
It is boring, risky, and nobody gets credit for it, so it sits at 60% for a year.

Undertaker is a crew of AI agents on **[Omega](https://github.com/future-agi/omega)** that grinds through that
migration **one file per pull request while you sleep**. Every code change is written by
**[Tirion](https://www.tirioncode.com/)**. **Nothing merges unless** the target's tests pass, **the tests actually
execute every line Tirion changed**, and the **SonarQube Cloud quality gate passes on that exact commit**. In the
morning you get *The Undertaker's Gazette*: what shipped, what was refused or held and why, what went wrong in the
night — and the **one decision** it needs from you to finish the job.

> Night Shift hackathon (WeMakeDevs × Sonar × Future AGI). Real target: a fork of
> [serverless-operations/serverless-step-functions](https://github.com/mrstrange1708/serverless-step-functions)
> (MIT, 618 tests, lodash in 30 source files). Every PR the crew opened is on that fork.

## For judges — where to look

| Criterion | Evidence |
|---|---|
| **Demo video** (2:39) | 🎥 [youtu.be/4GUhcSXW73I](https://youtu.be/4GUhcSXW73I) |
| **Tirion** builds it, and writes every change at night | [`docs/BUILD-LOG.md`](docs/BUILD-LOG.md) · 44 task specs in [`docs/tirion-tasks/`](docs/tirion-tasks/) · commit messages say *(built by Tirion)* · every PR on the [fork](https://github.com/mrstrange1708/serverless-step-functions/pulls?q=is%3Apr+is%3Amerged) |
| **SonarQube** gate on this repo and on every crew PR | badge above (default "Sonar way" gate) · each PR's SonarQube check, e.g. [PR #15](https://github.com/mrstrange1708/serverless-step-functions/pull/15) · gate wait pinned to the head SHA in [`src/gatekeeper.js`](src/gatekeeper.js) |
| **Omega**: roles, handoffs, checkpoint/resume, long run | [`src/file-workflow.js`](src/file-workflow.js) (Planner agent + tool steps, checkpoint per step, tool journal) · [`src/foreman.js`](src/foreman.js) · 6.5 h unattended log: [`runs/night-2/night-shift-2026-12-22.log`](runs/night-2/night-shift-2026-12-22.log) |
| **Pull the plug** | [`scripts/plug-test.sh`](scripts/plug-test.sh) · PASS logs: [`runs/plug-test-2026-12-22/terminal.out`](runs/plug-test-2026-12-22/terminal.out), [`runs/plug-test-20261221-185501.log`](runs/plug-test-20261221-185501.log) |
| **Would a team leave it running?** | proof gate ([`src/proof.js`](src/proof.js)), only-this-file check, one repair, caps, fail-closed coverage, secrets never reach Tirion or the target's tests, honest refusals ([`runs/bluebird-2/`](runs/bluebird-2/)) |
| **Morning report** | 📰 **[read the Gazette online](https://mrstrange1708.github.io/undertaker/gazette/)** — a front-page summary (shipped · what went wrong · what I need from you), an honest *What went wrong* built from the event log (e.g. the helper that took 4 builds), every PR with its changed-lines proof, and a 🎙️ **spoken briefing** (`--voice=kokoro`, a local Kokoro voice; module written by Tirion) · republish with `node scripts/publish-gazette.js` · [`runs/night-2/morning-report.md`](runs/night-2/morning-report.md) (+ `.html`) · night 1: [`runs/night-1/morning-report.md`](runs/night-1/morning-report.md) |

---

## How a file goes through the night

```
            ┌──────────── Foreman (night loop · ledger · caps · patrol · sleep detector) ─────────────┐
            │                                                                                          │
 Surveyor ──► read ──► 🧭 Planner ──► 🔧 Migrator ──► 🧪 Inspector + 🔬 Proof ──► 🚦 Gatekeeper ──► 🩹 Repairer ──► ⚖️ Decider
 (queue)      file     Omega agent    Tirion,         tests pass · lodash gone   push · PR ·        Tirion gets   merge at the
                       MIGRATE/SKIP   headless,       · only this file · every   SonarQube gate     the exact     approved SHA,
                       + brief        commit at once  changed line executed      on the head SHA    failures      hold, or close
            └──── 💾 Omega checkpoint after every step · 📒 Omega tool journal ──────► 📰 Reporter (Omega agent) ─┘
```

| Role | Where | What it does |
|---|---|---|
| **Foreman** | `src/foreman.js` | Clocks in, resumes a crashed file first, then works the queue; caps files per night; stops after 3 failures in a row; waits out exhausted model quota (15 min) instead of failing; patrols every 20 min; notices when the computer slept; clocks out and calls the Reporter. |
| **Surveyor** | `src/surveyor.js` | Finds files still requiring lodash; easiest first. |
| **Planner** | `src/file-workflow.js` (Omega `agentStep`) | `MIGRATE` or `SKIP` with risk, reason and instructions. A deterministic guard skips `_.chain` (needs a human) and `_.merge` until the approved shared helper exists — then tells Tirion to use it. |
| **Migrator** | `src/tirion.js` | Tirion headless on a fresh `night/<file>` branch; the change is committed the moment it succeeds. |
| **Inspector + Proof** | `src/inspector.js` · `src/proof.js` | Refuses if anything but the target file changed; runs the tests with a secret-free environment; checks lodash is gone; runs the suite under coverage and **proves every changed executable line is executed by a test** (fails closed if coverage is missing). |
| **Gatekeeper** | `src/gatekeeper.js` | Push, open/reuse the PR, wait until SonarQube Cloud has analysed **that head SHA**, read the gate and new issues. |
| **Repairer** | `src/file-workflow.js` | One attempt: Tirion gets the failing tests / SonarQube issues, fenced as untrusted data; then inspect + gate again. |
| **Decider** | `src/file-workflow.js` | **Merge** only when tests, proof and gate all pass (`gh pr merge --match-head-commit <sha>`); **HOLD** (open PR + comment naming the unproven lines) when only the proof fails; **close** with reasons otherwise; leave open if SonarQube never answered. |
| **Reporter** | `src/reporter.js` · `src/report-facts.js` · `src/render-report.js` | Builds every fact from the ledger and `runs/events.jsonl` (quota waits, repairs, resumes, silent gaps, sleeps, one action per decision); the Omega agent only writes the headline, standfirst and sign-off, and numbers it invents are rejected. |

### "Nothing merges until SonarQube passes" — how it is enforced
1. The Gatekeeper polls `api/project_pull_requests/list` until the PR's analysed commit **equals the SHA we pushed**.
2. It reads `api/qualitygates/project_status?projectKey=…&pullRequest=…`; anything but `OK` is a failure.
3. The merge is pinned with `--match-head-commit <sha>`, so a later push can never slip in.
4. Tirion never merges, never pushes, and never sees the SonarQube or GitHub tokens (allow-listed environment).

### The proof gate — "did the tests even run this?"
Green tests prove little if they never execute the new code. `src/proof.js` parses `git diff -U0` for the changed
lines, runs the suite under `c8`, and requires every changed *executable* line to have a hit. A change that passes
tests and SonarQube but isn't executed by any test is **held** for a human, not merged.

### One human decision finishes the migration
Some files can't be migrated safely one at a time: 18 files use `_.merge`, and replacing a deep merge with
`Object.assign` or spread silently breaks behaviour. So the crew **skips them and asks**:

```
What I need from you
- needs a shared deep-merge helper (19 files)
  → Approve the shared deep-merge helper with `npm run approve -- deep-merge`
```

`npm run approve -- deep-merge` records the approval of the **spec** in `migration.json`; the crew then builds the
helper as its own PR. Because the agent writes both the helper *and* its tests, its own tests are not the only judge:

- **the proof gate** — every helper line executed (one repair pass if not);
- **a human-owned contract** — `contracts/deep-merge.contract.cjs` runs Tirion's helper and the real lodash `_.merge`
  side by side (deep copies, `Date`/class instances by reference, prototype-pollution keys) and must agree case by case;
- **SonarQube** on the PR.

On 22 Dec the contract caught Tirion's first helper sharing nested objects by reference (8/13), then a wrong export
shape (0/13); the third attempt agreed 13/13, got one repair to cover 7 unexecuted lines, passed SonarQube and merged
([PR #14](https://github.com/mrstrange1708/serverless-step-functions/pull/14)). At its next patrol (12:45) the running shift
re-queued the 18 waiting `_.merge` files; the first one merged a minute later
([PR #15](https://github.com/mrstrange1708/serverless-step-functions/pull/15), proof 2/2 lines).

### Pull the plug — durability
- **Ledger** `state/ledger.json` (atomic tmp + rename): every file's status, PR, reason, timings.
- **Omega checkpoint** `state/checkpoints/<file>.json`, written from `workflow.checkpointed` after **every** step.
- **Omega durable tool journal** (`OMEGA_TOOL_JOURNAL_DIR=state/tool-journal`): tools are annotated — `read_file`
  read-only; migrate/inspect/gate/repair idempotent (they reset or reuse their branch and PR); `decide` (merge/close)
  is journaled, so a resume **replays** a finished merge instead of repeating it.
- **Git as durable state**: Tirion's change is committed the moment it succeeds.
- On restart the Foreman kills orphaned Tirion processes, resumes the in-progress file from its checkpoint **before**
  touching the repo, and only then surveys again.
- **Laptop sleep is reported, not hidden**: naps track the wall clock; a gap means the computer slept, and the
  report says how long and that no work was done meanwhile.

```bash
bash scripts/plug-test.sh
# 🌙 starts a real shift → waits until a file is migrated + tested → 🔌 kill -9
# 🔁 restarts → "RESUMED … already done: [read, plan, migrate, inspect], next: gate"
# ✅ PASS only if Tirion ran exactly once for that file and SonarQube judged the resumed commit
```

---

## Results so far (real runs, $0 — Gemini free tier)

| Run | When | Result |
|---|---|---|
| Plug test | 21 Dec 18:55 | ✅ PASS — killed mid-file, resumed at `gate`, PR #3 merged; Tirion ran once |
| Night 1 | 21 Dec 20:44 → laptop slept 23:24 | 9 merged (PRs #5–#13), 19 skipped for a human, 0 refused; survived 6 quota exhaustions. Report: [`runs/night-1/morning-report.md`](runs/night-1/morning-report.md) |
| Helper | 22 Dec 12:17 | deep-merge helper merged after contract 13/13 + proof + SonarQube (PR #14) |
| Night 2 (qualifying) | 22 Dec 12:08 → 18:38, 6.5 h unattended | 18 merged (PRs #15–#32) after the helper, 0 refused, 0 errors; lodash left in 1 of 30 files (`_.chain`, for a human). Report: [`runs/night-2/morning-report.md`](runs/night-2/morning-report.md) |
| Plug test 2 | 22 Dec 18:40 | ✅ PASS on a second migration (bluebird → native Promise) with the Omega tool journal on — killed mid-file, resumed at `gate`, Tirion ran once, PR #33 merged ([`runs/plug-test-2026-12-22/`](runs/plug-test-2026-12-22/)) |
| Bluebird | 22 Dec 18:41 → 19:32 | 21 of 22 files merged (PRs #33–#53) from `migration-bluebird.json` alone; `lib/index.js` refused twice — Tirion also edited test files, and the only-this-file check stopped it |

**Totals: 51 pull requests merged on the fork, $0.**

## Run it

Requirements: Node ≥ 22.18, [Tirion](https://www.tirioncode.com/docs/quickstart/) on `PATH` with a provider
configured, `gh` authenticated, a SonarQube Cloud project for the target repo, and a local clone of the target.

```bash
npm install
cp .env.example .env          # TARGET_DIR, SONAR_TOKEN, GEMINI_API_KEY, optional REPORT_WEBHOOK_URL
npm test                      # 70 unit tests, all with fakes — no network
node bin/night-shift.js --hours 6            # a real night (--fresh starts a new ledger)
node bin/morning-report.js [--runs runs/night-1]
npm run approve -- deep-merge                # the one human decision
```

`migration.json` describes the migration (detect regex, test + coverage commands, guidelines, SonarQube project,
caps, approvable helpers with their spec and contract). Change it and the same crew works on another migration.

## Safety caps
Files per night · shift hours · one repair · Tirion timeout · stop after 3 consecutive failures · never pushes to the
base branch · PRs only on the fork (`--repo` on every `gh` call) · tests run without secrets · Tirion runs with
`--prompt-permission-mode fail-on-ask` · secrets live outside the repo.

## Honest limitations
- `_.chain` files are left for a human. So is `lib/index.js` on the bluebird job: its `BbPromise.bind(this)` chains made
  Tirion edit test files twice, and the crew refused both attempts.
- Proof = every changed line *executed*, not every behaviour *asserted*.
- The helper contract runs in the same process as the helper and uses the target's installed lodash as the oracle. It
  catches an agent's mistakes, not deliberate sabotage; Tirion is confined to the target workspace by its permission
  mode. The merged helper's `deepClone` does not skip a nested own `__proto__` key (it cannot pollute the global
  prototype, but differs from lodash) — the next contract revision should cover it.
- Tirion's replacements can be narrower than lodash (e.g. a local `setDeep` that assumes the path exists).
- Free-tier quotas cap a night; the crew waits them out. A laptop that sleeps stops the crew — the report says so.

## Built with
- **Tirion** — main builder of this repository (headless sessions, task by task, each reviewed and tested; it also
  fixed this repo's SonarQube findings) and the crew's only code-writer at night.
- **Omega** (`@future-agi/omega-core` 1.9.0) — agents, workflow, checkpoints, resume, durable tool journal.
- **SonarQube Cloud** — quality gate on this repo and on every crew PR.
- **Claude Code** — planning, task specs, code review, security fixes, the plug-test script, the contract, this README.

MIT licensed.
