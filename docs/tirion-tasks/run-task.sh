#!/bin/sh
# usage: run-task.sh <TASK.md|text-file> [timeoutSec]  — runs Tirion headless on the undertaker repo
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
REPO="${REPO:?set REPO to your undertaker checkout}"
export PATH="$HOME/.local/bin:$PATH"
# Read ONLY the model key from the secrets file — nothing else (no SonarQube or GitHub tokens) reaches the agent.
ENVF="${SECRETS_ENV:?set SECRETS_ENV to an env file OUTSIDE the repo}"
KEY=$(sed -n 's/^GEMINI_API_KEY_2=//p' "$ENVF" | tail -1)
[ -n "$KEY" ] || KEY=$(sed -n 's/^GEMINI_API_KEY=//p' "$ENVF" | tail -1)
mkdir -p "$HERE/out"
NAME=$(basename "$1" .md)
P="$HERE/out/$NAME.prompt.md"
{ cat "$1"; printf '\n\n---\n# BRIEF.md\n\n'; cat "$HERE/BRIEF.md"; } > "$P"
BEFORE=$(git -C "$REPO" rev-parse HEAD)
# Tirion starts from an empty environment plus the few variables it needs.
env -i PATH="$PATH" HOME="$HOME" TMPDIR="${TMPDIR:-/tmp}" LANG="${LANG:-en_US.UTF-8}" \
  GOOGLE_API_KEY="$KEY" npm_config_cache="$REPO/.npm-cache" \
  tirion --prompt "@$P" --cd "$REPO" --allow-network --prompt-permission-mode fail-on-ask --format result-json --timeout "${2:-1500}" \
  >"$HERE/out/$NAME.result.json" 2>"$HERE/out/$NAME.stderr.txt"
code=$?
# the parent reviews and commits; a session that committed on its own is flagged for review
AFTER=$(git -C "$REPO" rev-parse HEAD)
[ "$BEFORE" = "$AFTER" ] || { echo "⚠️  Tirion committed by itself — review before pushing:"; git -C "$REPO" log --oneline "$BEFORE..$AFTER"; }
python3 -c "
import json,sys
try:
  d=json.loads(open('$HERE/out/$NAME.result.json').read().strip().splitlines()[-1])
  print('outcome',d.get('outcome'),'| steps',d.get('model_steps'),'| tools',d.get('tools'),'| attempts',d.get('usage',{}).get('session',{}).get('provider_request_attempts'))
  print((d.get('final_text') or d.get('error') or '')[-1500:])
except Exception as e: print('no result json', e)"
echo "exit=$code"; tail -3 "$HERE/out/$NAME.stderr.txt"
