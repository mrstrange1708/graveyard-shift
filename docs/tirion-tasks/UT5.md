Task UT5 — turn on Omega's durable tool journal so a resume never repeats a merge/close. Do not create notes/todo
files. Read src/file-workflow.js, src/state.js, bin/night-shift.js first. Never run bin/ scripts, gh or git push;
verify with `npm test`.

Background (from @future-agi/omega-core 1.9.0): when env OMEGA_TOOL_JOURNAL_DIR is set, AgentWorkflowRunner journals
every workflow `tool` node call (started → succeeded/failed). On resume a succeeded call is REPLAYED from the journal
instead of re-run, and a started-but-unfinished call of a tool that is not read-only/idempotent is REFUSED (the side
effect may or may not have happened). Tools that declare `annotations: { readOnly: true }` or
`annotations: { idempotent: true }` simply run again. ToolDefinition takes `annotations` as a top-level property of
the object passed to `tool({...})`.

1. src/file-workflow.js — add annotations to the tools registered in createCrewTools:
   - read_file: `annotations: { readOnly: true }`
   - migrate, inspect, gate, repair: `annotations: { idempotent: true }` (each resets/reuses its branch or PR, so
     running it again is safe) — add a one-line comment saying so.
   - decide: `annotations: { idempotent: false, destructive: true }` plus a comment: it merges or closes a PR, so
     Omega's journal must replay it, never repeat it. Use the actual tool names in the file (check them).
   If `destructive: true` makes the runtime require an approval for the tool, also set
   `approval: { mode: "never" }` in its annotations (check dist/types.d.ts ToolApprovalPolicy in
   node_modules/@future-agi/omega-core for the exact shape) — the crew runs unattended and the SonarQube gate is the
   approval.
2. bin/night-shift.js — before any runner is created:
     process.env.OMEGA_TOOL_JOURNAL_DIR ??= path.resolve(config.stateDir, "tool-journal");
     log.line("📒", `Omega tool journal: ${process.env.OMEGA_TOOL_JOURNAL_DIR} — finished steps replay, never repeat`);
   and when `--fresh` archives/reset state, also remove that directory (fs.rmSync(dir, { recursive: true, force: true })).
3. Test in test/file-workflow.test.js (fakes, tmp dir): set process.env.OMEGA_TOOL_JOURNAL_DIR to a tmp dir for the
   test (restore after), run a file workflow with fakes (model the existing resume test) where the run is stopped
   right after `decide` succeeded but resumed from a checkpoint taken BEFORE decide (i.e. completedNodeIds without
   decide) — assert the fake gatekeeper.mergePr was called exactly once in total. If the existing resume test helpers
   make that hard, instead assert that createCrewTools(...) registers decide with annotations.idempotent === false
   and read_file with readOnly === true, and that a full run with OMEGA_TOOL_JOURNAL_DIR set still merges and writes a
   file under that dir. All tests must pass: `npm test`.
