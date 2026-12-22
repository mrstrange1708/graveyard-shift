Do task T9 only (BRIEF.md pasted below). You WRITE scripts/plug-test.sh but must NEVER run it (it acts on real
GitHub repos); check it only with `bash -n scripts/plug-test.sh`.
Start the crew in the script with: node --env-file-if-exists="${ENV_FILE:-.env}" bin/night-shift.js --max-files 2 --hours 1
(and the restart the same way). The kill moment: poll state/checkpoints/*.json every second until one has
completedNodeIds containing "inspect" (the crew is then waiting on SonarQube), then kill -9 the node process.
The assertion: in runs/events.jsonl, count events {kind:"step", step:"migrate", file:<that file>} written AFTER the
script started — it must be exactly 1 (Tirion was not re-run after the crash), and a {kind:"resume"} event for that
file must exist. Print ✅ PASS / ❌ FAIL and exit 0/1. Also print the checkpoint (completed/next) at the kill moment.
Use node -e one-liners for JSON (no jq).
Also fix one thing in src/report-facts.js: sort timeline entries by their event timestamp ascending (forced-keep
entries are currently prepended).

T9 — The pull-the-plug test and README.
- scripts/plug-test.sh: proves crash safety on a REAL shift with a demo-friendly transcript:
  1. starts `node bin/night-shift.js --max-files 2` in the background (env from .env), tees output to runs/plug-test-<ts>.log
  2. waits until state/checkpoints/ contains a checkpoint whose completedNodeIds includes "migrate"
  3. prints "🔌 PULLING THE PLUG (kill -9 <pid>) at step <next>" and kill -9s the process
  4. prints the ledger status + checkpoint (completed / next nodes) with jq-free node one-liners
  5. restarts the shift; waits for "RESUMED" in the log and prints the matching line
  6. at the end asserts from runs/events.jsonl that the "migrate" step for that file ran exactly once
     (Tirion was not re-run) and prints ✅ PASS or ❌ FAIL.
- README.md (full): what it is and why (the migration nobody finishes), the crew table, an ASCII/mermaid architecture
  diagram (Foreman → Planner → Tirion → Inspector → SonarQube gate → Repairer → Decider → Reporter), how the "nothing
  merges until SonarQube passes" rule is enforced, durability design (ledger + Omega checkpoints, idempotent steps),
  setup (Node 22.18+, Tirion, gh, SonarQube Cloud project, .env), running a shift, running the plug test, reading the
  morning report, safety caps, honest limitations, tools used (Tirion = main builder; Claude Code assisted with
  planning, prompts and review), license MIT.
Run `npm test` and `bash -n scripts/plug-test.sh`.
