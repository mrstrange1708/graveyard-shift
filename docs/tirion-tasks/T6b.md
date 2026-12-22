Do task T6 only (BRIEF.md pasted below). This is the Omega heart of the project; follow the API exactly.
Your ONLY deliverables are two NEW files: src/file-workflow.js and test/file-workflow.test.js. Do not edit other files except to fix an import. Do not stop until both files exist and `npm test` is green.

T6 — The per-file Omega workflow with crash-safe checkpoints.
Omega API (from `@future-agi/omega-core@1.9.0`, verified):
  import { AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry, agentStep, defineWorkflow,
           inputStep, outputStep, tool, toolStep, createProviderFromModel } from "@future-agi/omega-core";
  - provider = createProviderFromModel("google:gemini-3.5-flash-lite", { providerDefaults: false }); provider.id is the full spec.
  - tool({ name, description, inputSchema: { arg: "string", n: "number" }, execute: async (args) => result })
  - toolStep(id, toolName, { arguments: { file: "{{input.file}}", brief: "{{nodes.plan.content}}" }, retry: { maxAttempts, backoffMs } })
    Templates read `input.*` and earlier `nodes.<id>.content` (a tool's return value; objects are accessible by path,
    e.g. "{{nodes.gate.content.passed}}").
  - agentStep(id, agentSpec, { input: "text with {{templates}}" }) where agentSpec =
    { id, name, instructions, model: provider.id, tools: [] }  (tools: [] is REQUIRED so the agent can call no tools).
  - outputStep("final", { inputFrom: "nodes.decide.content" })
  - wf = defineWorkflow({ id, name, steps: [...] }).workflow  — steps run in order, one per superstep.
  - runtime = new OmegaRuntime({ tools: toolRegistry, providers: new ProviderRegistry().register(provider) })
  - runner = new AgentWorkflowRunner({ runtime, agents: [plannerSpec], onEvent })
  - runner.run(wf, { input }) ; runner.resume(wf, { input: checkpoint.state.input }, { checkpoint })
  - onEvent(event): when event.kind === "workflow.checkpointed", event.checkpoint is the checkpoint; the runner AWAITS
    onEvent before the next superstep, so write it to disk there (writeJsonAtomic). checkpoint.completedNodeIds,
    checkpoint.nextNodeIds, checkpoint.superstep describe progress.
  - A step that was running when the process died runs again on resume, so every tool must be idempotent.

VERIFIED Omega behaviour (tested against 1.9.0): when a toolStep argument is exactly one template such as
"{{nodes.migrate.content}}" or "{{nodes.gate.content.passed}}", the tool receives the real value (object/boolean),
not a string — declare those args with inputSchema type "object" / "boolean". A checkpoint event fires after every
step. The scripted model for tests:
  import { liveOrScripted } from "@future-agi/omega-core/testing";
  const model = liveOrScripted({ scripted: { id: "scripted-planner", turns: [() => ({ content: '{"verdict":"MIGRATE","risk":"low","reason":"simple","instructions":"use Object.hasOwn"}' })] }, maxCalls: 10 });
  // model.id === "scripted-planner"; register it with new ProviderRegistry().register(model); planner spec model: model.id

Build src/file-workflow.js exporting:
- `plannerSpec(modelId)`: agent { id: "planner", name: "Planner", model: modelId, tools: [], instructions } where
  instructions: you are the Planner of a night-shift migration crew; given one file's source and the migration
  guidelines, reply with ONLY a JSON object {"verdict":"MIGRATE"|"SKIP","risk":"low"|"medium"|"high","reason":"…",
  "instructions":"concrete notes for the coding agent"}. SKIP when the file uses _.chain, or a replacement would need
  a new shared helper file, or behaviour cannot be kept identical.
- `parseBrief(text)`: strips ```json fences, JSON.parse; on failure returns { verdict: "SKIP", risk: "high",
  reason: "planner reply was not valid JSON", instructions: "" } (no empty catch: return from the catch).
- `createCrewTools(deps)` where deps = { config, ledger, log, tirion: { runTirion, migrationPrompt, repairPrompt },
  git, inspector: { inspect }, gatekeeper, readFile }. Tools (each logs one human line via deps.log.line, emoji per
  role: 🧭 planner 🔧 migrator 🧪 inspector 🚦 gatekeeper 🩹 repairer ⚖️ decider; each also records
  deps.log.event("step", { file, step }) at its start):
    read_file { file }                         → { file, source } (source truncated to 20000 chars)
    migrate   { file, brief: string }          → brief = parseBrief(brief); if SKIP → { skipped: true, reason }.
              else git.freshBranch(targetDir, branch, baseBranch) (branch = "night/" + slug) then runTirion with
              migrationPrompt → { skipped: false, branch, ok, outcome, finalText, error, usage }
    inspect   { file, migrate: object }        → if migrate.skipped → { skipped: true }; else
              inspector.inspect({ targetDir, file, testCommand, detect, baseRef: "origin/" + baseBranch })
    gate      { file, migrate: object, inspect: object } → skip unless migrate ok-ish and inspect.ok; else
              commitAll(targetDir, "refactor(" + file + "): replace lodash with native JS [graveyard-shift]"),
              pushBranch, headSha, openOrReusePr (title "Graveyard Shift: drop lodash from <file>", body listing the
              planner reason + "Written by Tirion overnight; merges only if tests and SonarQube pass."),
              waitForSonar(...) → { ran: true, prNumber, prUrl, ...sonarResult }
    repair    { file, migrate, inspect, gate: objects } → no-op { ran: false } when migrate skipped, or when
              inspect.ok && gate.passed. Otherwise ONE runTirion with repairPrompt (tests tail from inspect,
              issues from gate), then inspect again; if ok: commitAll + pushBranch + headSha + openOrReusePr (reuses
              the PR) + waitForSonar → { ran: true, inspect, ...gateShape }; if still not ok → { ran: true, inspect, passed: false }
    decide    { file, migrate, inspect, gate, repair: objects } → final = repair.ran ? repair : gate.
              merged when final.passed && (repair.ran ? repair.inspect.ok : inspect.ok) → gatekeeper.mergePr;
              skipped when migrate.skipped (reason from planner); otherwise refused → closePr (if a PR exists) with a
              comment listing failed Sonar conditions / issues or "tests failed". Ledger.set(file, { status, reason,
              prUrl, prNumber, finishedAt }). git.checkoutBase(targetDir, baseBranch). Return { status, reason, prUrl }.
- `fileWorkflow(planner)`: steps in order: inputStep(), toolStep("read","read_file",{arguments:{file:"{{input.file}}"}}),
  agentStep("plan", planner, { input: "Migration: {{input.migrationName}}\nGuidelines:\n{{input.guidelines}}\nFile: {{input.file}}\n\n{{nodes.read.content.source}}" }),
  toolStep("migrate","migrate",{arguments:{file:"{{input.file}}",brief:"{{nodes.plan.content}}"}}),
  toolStep("inspect","inspect",{arguments:{file:"{{input.file}}",migrate:"{{nodes.migrate.content}}"}}),
  toolStep("gate", …), toolStep("repair", …), toolStep("decide", …), outputStep("final",{inputFrom:"nodes.decide.content"}).
- `createFileRunner({ deps, model, checkpointFile })` → { run(file), resume(checkpoint) }: builds ToolRegistry from
  createCrewTools(deps), OmegaRuntime, AgentWorkflowRunner({ runtime, agents:[plannerSpec(model.id)], onEvent })
  where onEvent writes event.checkpoint to checkpointFile with writeJsonAtomic when event.kind ===
  "workflow.checkpointed" and logs "💾 checkpoint: done [<completedNodeIds without input>] next [<nextNodeIds>]".
  run(file) input = { file, migrationName: config.name, guidelines: config.guidelines.join("\n") }.
  resume(checkpoint) = runner.resume(wf, { input: checkpoint.state.input }, { checkpoint }).
- test/file-workflow.test.js (scripted model, fake deps recording calls to an effects array):
  1. happy path → mergePr called once, ledger status merged.
  2. SKIP verdict (second scripted model) → runTirion never called, status skipped.
  3. gate fails then repair passes → runTirion called twice, merged.
  4. resume: run with a fake gatekeeper whose waitForSonar throws "simulated crash" → run rejects/fails; read the
     checkpoint file (completedNodeIds includes "migrate" and "inspect"); resume with a working gatekeeper →
     runTirion total calls === 1 (migrate NOT redone) and status merged.
Run `npm test` until green. Do not commit.
