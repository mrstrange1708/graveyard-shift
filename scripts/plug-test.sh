#!/usr/bin/env bash
# Pull-the-plug test: start a real shift, kill -9 it while it waits on SonarQube,
# restart it, and prove the crew resumes mid-file without re-running Tirion.
#   ENV_FILE=path/to/.env scripts/plug-test.sh
set -uo pipefail
cd "$(dirname "$0")/.."

ENV_FILE="${ENV_FILE:-.env}"
EVENTS=runs/events.jsonl
LOG="runs/plug-test-$(date +%Y%m%d-%H%M%S).log"
mkdir -p runs state
SINCE=$(node -p 'new Date().toISOString()')

crew() { node --env-file-if-exists="$ENV_FILE" bin/night-shift.js --max-files 1 --hours 1 "$@" >>"$LOG" 2>&1 & echo $!; }
say() { printf '\n\033[1m%s\033[0m\n' "$*"; }

rm -rf state/checkpoints   # only checkpoints written by this run may trigger the kill

say "🌙 Starting a real night shift (1 file)…   log: $LOG"
PID=$(crew --fresh)

say "⏳ Waiting until the crew has migrated and tested a file and is waiting on SonarQube…"
CP=""
for _ in $(seq 1 900); do
  kill -0 "$PID" 2>/dev/null || { echo "❌ crew exited before the kill point — see $LOG"; exit 1; }
  CP=$(node -e '
    const fs = require("fs"), dir = "state/checkpoints";
    if (!fs.existsSync(dir)) process.exit(1);
    for (const f of fs.readdirSync(dir)) {
      try {
        const c = JSON.parse(fs.readFileSync(`${dir}/${f}`, "utf8"));
        if ((c.completedNodeIds || []).includes("inspect")) { console.log(`${dir}/${f}`); process.exit(0); }
      } catch { /* checkpoint mid-rename: try again next second */ }
    }
    process.exit(1);' 2>/dev/null) && break
  sleep 1
done
[[ -n "$CP" ]] || { echo "❌ never reached the kill point"; kill -9 "$PID"; exit 1; }

FILE=$(node -p 'Object.entries(JSON.parse(require("fs").readFileSync("state/ledger.json", "utf8")).items).find(([, v]) => v.status === "in_progress")?.[0] ?? ""')
node -e '
  const c = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  console.log(`   file:      ${process.argv[2]}`);
  console.log(`   done:      ${c.completedNodeIds.filter(n => n !== "input").join(" → ")}`);
  console.log(`   next:      ${c.nextNodeIds.join(", ")}`);' "$CP" "$FILE"

say "🔌 PULLING THE PLUG — kill -9 $PID"
kill -9 "$PID"
sleep 2

say "🔁 Restarting the crew…"
PID=$(crew)
for _ in $(seq 1 120); do grep -q "RESUMED" "$LOG" && break; sleep 1; done
grep "RESUMED" "$LOG" | tail -1

say "⏳ Letting it finish the file…"
for _ in $(seq 1 1200); do
  node -e '
    const s = JSON.parse(require("fs").readFileSync("state/ledger.json","utf8")).items[process.argv[1]]?.status;
    process.exit(["merged","refused","skipped","error"].includes(s) ? 0 : 1);' "$FILE" && break
  sleep 2
done
kill "$PID" 2>/dev/null; sleep 1

say "🔎 Verdict (from $EVENTS, events since $SINCE)"
node -e '
  const [since, file] = process.argv.slice(1);
  const ev = require("fs").readFileSync("runs/events.jsonl", "utf8").split("\n").filter(Boolean)
    .map(l => { try { return JSON.parse(l); } catch { return {}; } }).filter(e => e.ts >= since);
  const migrates = ev.filter(e => e.kind === "step" && e.step === "migrate" && e.file === file).length;
  const resumed = ev.some(e => e.kind === "resume" && e.file === file);
  const item = JSON.parse(require("fs").readFileSync("state/ledger.json", "utf8")).items[file] ?? {};
  const status = item.status;
  // A refusal only counts when SonarQube really judged the resumed commit (not a lost change or a timeout).
  const judged = status === "merged" || (status === "refused" && !/did not arrive/.test(item.reason ?? ""));
  console.log(`   Tirion migrate runs for ${file}: ${migrates} (must be 1)`);
  console.log(`   resumed after the crash:  ${resumed}`);
  console.log(`   final status:             ${status}${item.prUrl ? `  ${item.prUrl}` : ""}`);
  if (status === "refused") console.log(`   reason:                   ${item.reason}`);
  const ok = migrates === 1 && resumed && judged;
  console.log(ok ? "\n✅ PASS — the crew resumed mid-file and did not redo finished work" : "\n❌ FAIL");
  process.exit(ok ? 0 : 1);' "$SINCE" "$FILE"
