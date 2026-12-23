#!/bin/sh
# usage: run-task.sh <TASK.md|text-file> [timeoutSec]  — runs Tirion headless on the undertaker repo
# Run this script from OUTSIDE the checkout the agent works in (the agent must not be able to edit it).
main() {
  set -u
  HERE=$(cd "$(dirname "$0")" && pwd -P)
  REPO="${REPO:?set REPO to your undertaker checkout}"
  REPO=$(cd "$REPO" && pwd -P) || exit 2
  case "$HERE/" in "$REPO"/*) echo "refusing to run from inside the agent's checkout ($REPO)" >&2; exit 2;; esac
  export PATH="$HOME/.local/bin:$PATH"
  # Read ONLY the model key from the secrets file — nothing else (no SonarQube or GitHub tokens) reaches the agent.
  ENVF="${SECRETS_ENV:?set SECRETS_ENV to an env file OUTSIDE the repo}"
  KEY=$(sed -n 's/^GEMINI_API_KEY_2=//p' "$ENVF" | tail -1)
  [ -n "$KEY" ] || KEY=$(sed -n 's/^GEMINI_API_KEY=//p' "$ENVF" | tail -1)
  mkdir -p "$HERE/out"
  NAME=$(basename "$1" .md)
  P="$HERE/out/$NAME.prompt.md"
  { cat "$1"; printf '\n\n---\n# BRIEF.md\n\n'; cat "$HERE/BRIEF.md"; } > "$P"
  SAFE_GIT='git --no-pager -c core.fsmonitor=false -c core.pager=cat -c core.hooksPath=/dev/null'
  gitstate() {
    cat "$REPO/.git/config" "$REPO/.git/config.worktree" "$REPO/.git/commondir" "$HOME/.gitconfig" 2>/dev/null
    ls -lA "$REPO/.git/hooks"; find -L "$REPO/.git/hooks" -type f -exec shasum -a 256 {} + 2>/dev/null | sort
  }
  CFG_BEFORE=$(gitstate | shasum)
  BEFORE=$($SAFE_GIT -C "$REPO" rev-parse HEAD)
  # Tirion starts from an empty environment plus the few variables it needs.
  env -i PATH="$PATH" HOME="$HOME" TMPDIR="${TMPDIR:-/tmp}" LANG="${LANG:-en_US.UTF-8}" \
    GOOGLE_API_KEY="$KEY" npm_config_cache="$REPO/.npm-cache" \
    tirion --prompt "@$P" --cd "$REPO" --allow-network --prompt-permission-mode fail-on-ask --format result-json --timeout "${2:-1500}" \
    >"$HERE/out/$NAME.result.json" 2>"$HERE/out/$NAME.stderr.txt"
  code=$?
  # the parent reviews and commits; a session that committed on its own is flagged for review
  # the agent must not touch git's own config or hooks: those would run programs in the parent's next git command
  [ "$(gitstate | shasum)" = "$CFG_BEFORE" ] || { echo "🛑 .git/config or .git/hooks changed during the session — do NOT run git here until reviewed"; exit 3; }
  AFTER=$($SAFE_GIT -C "$REPO" rev-parse HEAD)
  [ "$BEFORE" = "$AFTER" ] || { echo "⚠️  Tirion committed by itself — review before pushing:"; $SAFE_GIT -C "$REPO" log --no-show-signature --oneline "$BEFORE..$AFTER"; }
  (cd / && python3 -I -c '
import json,sys
try:
  d=json.loads(open(sys.argv[1]).read().strip().splitlines()[-1])
  print("outcome",d.get("outcome"),"| steps",d.get("model_steps"),"| tools",d.get("tools"),"| attempts",d.get("usage",{}).get("session",{}).get("provider_request_attempts"))
  print((d.get("final_text") or d.get("error") or "")[-1500:])
except Exception as e: print("no result json", e)' "$HERE/out/$NAME.result.json")
  echo "exit=$code"; tail -3 "$HERE/out/$NAME.stderr.txt"

}
main "$@"; exit $?
