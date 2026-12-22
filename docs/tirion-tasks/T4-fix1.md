Review feedback on T4: rewrite src/tirion.js `runTirion` to this exact contract (keep the two prompt functions):

export async function runTirion({ bin, cwd, prompt, timeoutSec, promptDir, sleep = (ms) => new Promise(r => setTimeout(r, ms)) })
  - mkdirSync(promptDir, { recursive: true }); write the prompt to `${promptDir}/${Date.now()}.md`.
  - args = ['--prompt', '@' + promptPath, '--cd', cwd, '--format', 'result-json',
            '--prompt-permission-mode', 'fail-on-ask', '--timeout', String(timeoutSec)]
  - use the existing `run(bin, args, { timeoutMs: (timeoutSec + 60) * 1000 })` from ./run.js
    (NO execSync, NO shell string — paths may contain spaces).
  - parse: the LAST line of stdout that starts with "{" → JSON (if none or invalid JSON, result = {}).
  - normalized return:
    { ok: code === 0, retryable: code === 75, code, outcome: result.outcome?.status ?? 'unknown',
      finalText: result.final_text ?? '', sessionId: result.session_id ?? null, usage: result.usage ?? null,
      error: result.error ?? '', stderrTail: stderr.split('\n').slice(-20).join('\n') }
  - if code === 75: await sleep(30000) and try exactly once more; return the second result.
  - async; never throws for a non-zero exit (run() only rejects when the binary is missing — let that propagate).

repairPrompt: handle sonarIssues undefined/empty and testOutputTail empty: only include each section when it has content.
Both prompts must start with: "You are the night-shift coding agent of Graveyard Shift. Edit ONLY the file <file> in this repository."

test/tirion.test.js must use test/fixtures/fake-tirion.mjs (a node script with a `#!/usr/bin/env node` shebang,
chmod +x) that: prints one stderr line, prints `{"outcome":{"status":"completed"},"final_text":"done","session_id":"s1","usage":{}}`
to stdout, then exits with Number(process.env.FAKE_TIRION_EXIT || 0). For the 75 case the fake reads a counter file
(path in env FAKE_TIRION_COUNTER) so the first call exits 75 and the second exits 0; pass a no-op sleep.
Tests: ok path normalized fields; exit 1 → ok false; 75 then 0 → ok true and called twice; prompt dir created;
repairPrompt with no sonar issues does not throw. Run `npm test` until green. Do not commit.
