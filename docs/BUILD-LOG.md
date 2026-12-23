# How Undertaker was built — with Tirion as the main builder

The crew's code was written mostly by **Tirion**, run headless, one task at a time. Claude Code (the "parent")
planned, wrote each task spec, reviewed every result, and decided what to keep.

## The loop

```
spec (docs/tirion-tasks/<task>.md + BRIEF.md)
  → tirion --prompt @spec --cd undertaker --prompt-permission-mode fail-on-ask --format result-json
  → review the diff + npm test (all fakes, no network)
  → accept and commit  |  write a fix spec (<task>-fixN.md) and run again  |  revert and do it by hand
```

- **49 headless Tirion sessions** on **44 task specs** (all in [`tirion-tasks/`](tirion-tasks/)), free-tier Gemini models.
- The brief's builder rules: only the Omega packages as dependencies, tests use fakes, never run the real crew,
  `gh` or `git push`, never read outside the repo. A builder session once ran the real crew and opened a stray PR
  anyway — after that, secrets moved out of the repo and builds run with `fail-on-ask`.
- Commits say who wrote them: *(built by Tirion)*, *(Tirion + Claude)*, *(fixed by Tirion)*, *(Claude)*.

## What Tirion built

T1–T9: config, ledger and checkpoints, logs, the safe process runner, the surveyor, Tirion and git wrappers, the
gatekeeper (PRs + SonarQube gate), the Omega per-file workflow with checkpoints, the Foreman night loop, the Reporter
and the Gazette. Day 2: quota waits, the sleep detector, the rebrand, the proof gate, the approve-helper flow, the
helper re-queue, the honest morning report, the Omega tool journal, the spoken morning briefing (UT10), the "decision you made" section, and the fixes
for this repo's SonarQube findings (the gate went red twice; Tirion fixed the findings both times, Claude one
shell-script finding).

## Where Tirion fell short (and what we did)

| Task | What happened | Outcome |
|---|---|---|
| T5–T8 | Hallucinated APIs, shell-string `execSync`, `gh pr create --json`, missing `await`s | fix specs with exact failures → fixed by Tirion |
| UT7 (helper repair) | Moved the first commit after the proof; weak untrusted-data fencing; no tests | reverted; written by Claude |
| UT9 (migration-agnostic) | 23 min, committed half-finished work with failing tests and a bug that would add `deepMerge` to every file | reverted without touching the live logs; minimal version by Claude |

## At night

The same Tirion is the crew's only code-writer: every change on the fork — 51 merged pull requests across two
migrations — was written by Tirion, gated by tests, the changed-lines proof and SonarQube Cloud.
