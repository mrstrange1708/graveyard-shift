import path from "node:path";
import fs from "node:fs";
import { AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry, agentStep, defineWorkflow,
         inputStep, outputStep, tool, toolStep, createProviderFromModel } from "@future-agi/omega-core";
import { writeJsonAtomic } from "./state.js";
import { isQuotaError } from "./errors.js";

export function mergeHelperFor(config, fileExists) {
  const helper = config.helpers?.["deep-merge"];
  return helper && fileExists(path.join(config.targetDir, helper.path)) ? helper.path : null;
}

export function helperRequire(file, helperPath) {
  let rel = path.posix.relative(path.posix.dirname(file), helperPath).replace(/\.js$/, "");
  if (!rel.startsWith(".")) rel = "./" + rel;
  return rel;
}

// The _.merge/_.chain rules belong to the lodash migration: they apply only when the migration declares the
// deep-merge helper (config.helpers["deep-merge"]); another migration gets the generic planner.
export const plannerSpec = (modelId, mergeHelper = null, { lodashRules = true, subject = "lodash" } = {}) => ({
  id: "planner",
  name: "Planner",
  model: modelId,
  tools: [],
  instructions: plannerInstructions(mergeHelper, lodashRules, subject)
});

function plannerInstructions(mergeHelper, lodashRules, subject) {
  if (!lodashRules) {
    return `you are the Planner of a night-shift migration crew; given one file's source and the migration guidelines, reply with ONLY a JSON object {"verdict":"MIGRATE"|"SKIP","risk":"low"|"medium"|"high","reason":"…", "instructions":"concrete notes for the coding agent"} Never answer MIGRATE while telling the coding agent to keep a ${subject} call.`;
  }
  if (mergeHelper) {
    return `you are the Planner of a night-shift migration crew; given one file's source and the migration guidelines, reply with ONLY a JSON object {"verdict":"MIGRATE"|"SKIP","risk":"low"|"medium"|"high","reason":"…", "instructions":"concrete notes for the coding agent"}. Files that use _.chain must get verdict SKIP with reason "uses _.chain — needs a human rewrite". Files that use _.merge MAY get MIGRATE: the shared helper ${mergeHelper} (deepMerge, same semantics as _.merge) is already on the base branch; tell the coding agent to use it. Never answer MIGRATE while telling the coding agent to keep a lodash call.`;
  }
  return `you are the Planner of a night-shift migration crew; given one file's source and the migration guidelines, reply with ONLY a JSON object {"verdict":"MIGRATE"|"SKIP","risk":"low"|"medium"|"high","reason":"…", "instructions":"concrete notes for the coding agent"}. Files that use _.merge or _.chain must get verdict SKIP with reason "needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it". Never answer MIGRATE while telling the coding agent to keep a lodash call.`;
}

export const parseBrief = (text) => {
  try {
    const clean = text.replace(/```json/g, "").replace(/```/g, "").trim();
    return JSON.parse(clean);
  } catch (e) {
    return { verdict: "SKIP", risk: "high", reason: "planner reply was not valid JSON", instructions: "" };
  }
};

export const createCrewTools = (deps) => {
  const { config, ledger, log, tirion, git, inspector, gatekeeper, readFile } = deps;
  const targetDir = config.targetDir;
  const baseBranch = config.baseBranch;
  const fileExists = deps.fileExists ?? fs.existsSync;

  const tirionCall = (prompt) => tirion.runTirion({
      bin: config.tirionBin,
      cwd: targetDir,
      prompt,
      timeoutSec: config.tirionTimeoutSec,
      promptDir: path.join(config.stateDir, "prompts")
  });

  const publish = async ({ file, branch, message, body, proof }) => {
      await git.checkoutBranch(targetDir, branch);
      await git.commitAll(targetDir, message);
      await git.pushBranch(targetDir, branch);
      const sha = await git.headSha(targetDir);
      const proofLine = proof && proof.executable.length > 0 ? `\n\n🔬 Proof: ${proof.covered.length} of ${proof.executable.length} changed executable lines are executed by the test suite.` : '';
      const pr = await gatekeeper.openOrReusePr({ repo: config.repo, branch, base: baseBranch, title: `Undertaker: drop ${config.subject} from ${file}`, body: body + proofLine });
      const sonar = await gatekeeper.waitForSonar({ 
          sonarUrl: config.sonarUrl, 
          token: config.sonarToken, 
          projectKey: config.sonarProjectKey, 
          prNumber: pr.number, 
          headSha: sha 
      });
      return { ran: true, prNumber: pr.number, prUrl: pr.url, headSha: sha, ...sonar };
  };


  const registry = new ToolRegistry();
  registry.register(tool({
      name: "read_file",
      description: "Read a file",
      annotations: { readOnly: true },
      inputSchema: { type: "object", properties: { file: { type: "string" } }, required: ["file"] },
      execute: async ({ file }) => {
        log.event("step", { file, step: "read" });
        log.line("🧭", "reading " + file);
        return { file, source: await readFile(file) };
      }
    }));
  registry.register(tool({
      name: "migrate",
      description: "Migrate a file",
      annotations: { idempotent: true }, // each resets/reuses its branch or PR, so running it again is safe
      inputSchema: { type: "object", properties: { file: { type: "string" }, brief: { type: "string" }, source: { type: "string" } }, required: ["file", "brief"] },
      execute: async ({ file, brief, source }) => {
        log.event("step", { file, step: "migrate" });
        const parsed = parseBrief(brief);
        const lodashRules = Boolean(config.helpers?.["deep-merge"]);
        const usesChain = lodashRules && Boolean(source?.includes("_.chain("));
        const usesMerge = lodashRules && Boolean(source?.includes("_.merge("));
        const mergeHelper = mergeHelperFor(config, fileExists);
        let guardReason = "";
        if (usesChain) guardReason = "uses _.chain — needs a human rewrite";
        else if (usesMerge && !mergeHelper) guardReason = "needs a shared deep-merge helper (lib/utils/deep-merge.js) — approve it with: npm run approve -- deep-merge";
        if (parsed.verdict === "SKIP" || guardReason) {
          const reason = guardReason || parsed.reason;
          log.line("🧭", `planner: SKIP (${parsed.risk || "high"} risk) — ${reason}`);
          return { skipped: true, reason };
        }
        log.line("🧭", `planner: MIGRATE (${parsed.risk || "low"} risk) — ${parsed.reason}`);
        let instructions = parsed.instructions;
        if (usesMerge && mergeHelper) {
          instructions += `\nUse the shared helper already in the repo: add \`const deepMerge = require('${helperRequire(file, mergeHelper)}');\` and replace every _.merge(...) call with deepMerge(...) (same arguments). Do not copy, inline or modify the helper.`;
          log.line("🧰", `using the approved deep-merge helper for ${file}`);
        }
        log.line("🔧", `Tirion is migrating ${file}`);
        const branch = "night/" + file.replace(/[^a-zA-Z0-9]/g, "-");
        await git.freshBranch(targetDir, branch, baseBranch);
        const result = await tirionCall(tirion.migrationPrompt({ migration: config, file, brief: instructions }));
        if (result.ok) {
          log.line("🔧", `Tirion finished (completed)`);
          // Make the change durable in git right away: a crash after this point must not lose Tirion's work.
          await git.commitAll(targetDir, `refactor(${file}): replace ${config.subject} [undertaker]`);
        } else {
          const errText = String(result.error || result.outcome || "unknown");
          if (isQuotaError(errText)) {
            log.line("⏳", "model provider unavailable — the Foreman will retry this file later");
            ledger.set(file, { status: "error", reason: `model unavailable: ${errText.substring(0, 150)}` });
          } else {
            log.line("🔧", `Tirion failed: ${errText.slice(0, 150)}`);
          }
        }
        return { skipped: false, branch, ...result, plannerReason: parsed.reason };
      }
    }));

  registry.register(tool({
      name: "inspect",
      description: "Inspect migrated file",
      annotations: { idempotent: true }, // each resets/reuses its branch or PR, so running it again is safe
      inputSchema: { type: "object", properties: { file: { type: "string" }, migrate: { type: "object" } }, required: ["file", "migrate"] },
      execute: async ({ file, migrate }) => {
        log.event("step", { file, step: "inspect" });
        if (migrate.skipped) return { skipped: true };
        log.line("🧪", `inspecting ${file}`);
        const insp = await inspector.inspect({ targetDir, file, testCommand: config.testCommand, coverageCommand: config.coverageCommand, detect: config.detect, baseRef: "origin/" + baseBranch });
        log.line("🧪", `tests ${insp.testsPassed ? "passed" : "FAILED"}, ${config.subject} ${insp.stillDetected ? "still there" : "gone"}, only target changed: ${insp.onlyTargetChanged ? "yes" : "no"}, proof ${insp.proof?.covered?.length ?? 0}/${insp.proof?.executable?.length ?? 0} changed lines executed by tests`);
        return insp;
      }
    }));
  registry.register(tool({
      name: "gate",
      description: "Gatekeeper check",
      annotations: { idempotent: true }, // each resets/reuses its branch or PR, so running it again is safe
      inputSchema: { type: "object", properties: { file: { type: "string" }, migrate: { type: "object" }, inspect: { type: "object" } }, required: ["file", "migrate", "inspect"] },
      execute: async ({ file, migrate, inspect }) => {
        log.event("step", { file, step: "gate" });
        if (migrate.skipped || !migrate.ok || !inspect.ok) return { ran: false, passed: false };
        log.line("🚦", `gatekeeper checking ${file}`);
        const pub = await publish({
            file,
            branch: migrate.branch,
            message: `refactor(${file}): replace ${config.subject} [undertaker]`,
            body: migrate.plannerReason,
            proof: inspect.proof
        });
        const gateOk = pub.passed ? "OK" : "ERROR";
        log.line("🚦", `PR #${pub.prNumber} opened → SonarQube gate ${gateOk} (${pub.dashboardUrl ?? "no dashboard link"})`);
        return pub;
      }
    }));
  registry.register(tool({
      name: "repair",
      description: "Repair if needed",
      annotations: { idempotent: true }, // each resets/reuses its branch or PR, so running it again is safe
      inputSchema: { type: "object", properties: { file: { type: "string" }, migrate: { type: "object" }, inspect: { type: "object" }, gate: { type: "object" } }, required: ["file", "migrate", "inspect", "gate"] },
      execute: async ({ file, migrate, inspect, gate }) => {
        log.event("step", { file, step: "repair" });
        if (migrate.skipped || (inspect.ok && gate.passed)) return { ran: false };
        if (!migrate.ok) return { ran: false };
        
        const effectiveInspect = inspect;
        const effectiveGate = gate;

        const numIssues = (effectiveGate.issues ? effectiveGate.issues.length : 0) + (!effectiveInspect.ok ? 1 : 0);
        log.line("🩹", `repairing with ${numIssues} Sonar issues / test output`, { file });
        const result = await tirionCall(tirion.repairPrompt({ 
            migration: config, 
            file, 
            testOutputTail: effectiveInspect.testOutputTail ?? "",
            sonarIssues: effectiveGate.issues ?? [] 
        }));
        
        const newInspect = await inspector.inspect({ targetDir, file, testCommand: config.testCommand, coverageCommand: config.coverageCommand, detect: config.detect, baseRef: "origin/" + baseBranch });
        
        if (newInspect.ok) {
            const pub = await publish({
                file,
                branch: migrate.branch,
                message: `refactor(${file}): repair ${config.subject} removal`,
                body: "Repair: " + (result.finalText ?? "none"),
                proof: newInspect.proof
            });
            return { ...pub, ran: true, inspect: newInspect, gate: pub };
        }
        return { ran: true, passed: false, inspect: newInspect };
      }
    }));
  registry.register(tool({
      name: "decide",
      description: "Final decision",
      annotations: {
        idempotent: false,
        destructive: true,
        approval: { mode: "never" }
      }, // it merges or closes a PR, so Omega's journal must replay it, never repeat it
      inputSchema: { type: "object", properties: { file: { type: "string" }, migrate: { type: "object" }, inspect: { type: "object" }, gate: { type: "object" }, repair: { type: "object" } }, required: ["file", "migrate", "inspect", "gate", "repair"] },
      execute: async ({ file, migrate, inspect, gate, repair }) => {
        log.event("step", { file, step: "decide" });
        const finalInspect = repair.ran ? repair.inspect : inspect;
        const final = repair.ran ? repair : gate;
        log.line("⚖️", `deciding fate of ${file}`);
        
        try {
            if (migrate.skipped) {
                ledger.set(file, { status: "skipped", reason: migrate.reason, finishedAt: Date.now() });
                log.line("⚖️", `SKIPPED: ${String(migrate.reason).slice(0, 150)}`);
                return { status: "skipped", reason: migrate.reason };
            }
            
            const isPassed = repair.ran ? (repair.passed !== false) : gate.passed;
            const proofOk = finalInspect?.proof?.ok !== false;

            if (isPassed && finalInspect?.ok === true && proofOk) {
                await gatekeeper.mergePr({ repo: config.repo, number: final.prNumber, headSha: final.headSha ?? (await git.headSha(targetDir)) });
                ledger.set(file, { status: "merged", prUrl: final.prUrl, prNumber: final.prNumber, finishedAt: Date.now() });
                const cov = finalInspect?.proof?.covered?.length ?? 0;
                const exe = finalInspect?.proof?.executable?.length ?? 0;
                log.line("⚖️", `MERGED PR #${final.prNumber} — proof ${cov}/${exe} lines`);
                return { status: "merged", prUrl: final.prUrl };
            }

            if (isPassed && finalInspect?.ok === true && !proofOk) {
                const uncoveredLines = finalInspect.proof.uncovered.join(", ");
                const commentText = `Held for a human: lines ${uncoveredLines} of ${file} changed but no test executes them. Merge manually if you are happy, or add a test.`;
                if (final.prNumber && final.analyzed !== false) {
                    await gatekeeper.commentPr({ repo: config.repo, number: final.prNumber, body: commentText });
                }
                ledger.set(file, { status: "held", reason: `unproven lines: ${uncoveredLines}`, prUrl: final.prUrl, prNumber: final.prNumber, finishedAt: Date.now() });
                log.line("🔬", `HELD PR #${final.prNumber}: ${finalInspect.proof.uncovered.length} changed line(s) not executed by any test`);
                return { status: "held", reason: `unproven lines: ${uncoveredLines}` };
            }

            let reason = "Tests failed";
            if (migrate.ok === false) {
                reason = "Tirion could not complete the change: " + (migrate.error ?? migrate.outcome ?? "unknown");
            } else if (finalInspect && !finalInspect.ok) {
                reason = inspectionReason(finalInspect, file, config.subject);
            } else if (final.analyzed === false) {
                reason = "SonarQube analysis did not arrive within the time limit — PR left open for a human";
            } else if (!isPassed) {
                reason = "Sonar checks failed:\n" + (final.failedConditions ?? []).map(c => `${c.metricKey} = ${c.actual} (limit ${c.errorThreshold})`).join('\n') + 
                         "\nIssues:\n" + (final.issues ?? []).slice(0,5).map(i => i.message).join('\n');
            } else if (!finalInspect?.ok) {
                reason = "Tests failed:\n" + (finalInspect?.testOutputTail ? finalInspect.testOutputTail.split('\n').slice(-5).join('\n') : "unknown");
            }

            if (final.prNumber && final.analyzed !== false) {
                await gatekeeper.closePr({ repo: config.repo, number: final.prNumber, comment: reason.substring(0, 300) });
            }
            ledger.set(file, { status: "refused", reason: reason.substring(0, 300), finishedAt: Date.now() });
            log.line("⚖️", final.analyzed === false ? `SonarQube analysis did not arrive in time` : `REFUSED: ${reason.slice(0, 150)}`);
            return { status: "refused", reason };
        } finally {
            await git.checkoutBase(targetDir, baseBranch);
        }
      }
    }));
  return registry;
};

export const fileWorkflow = (planner) => {
  return defineWorkflow({
    id: "file-migration",
    name: "File Migration",
    steps: [
      inputStep(),
      toolStep("read", "read_file", { arguments: { file: "{{input.file}}" } }),
      agentStep("plan", planner, { input: "Migration: {{input.migrationName}}\nGuidelines:\n{{input.guidelines}}\nFile: {{input.file}}\n\n{{nodes.read.content.source}}" }),
      toolStep("migrate", "migrate", { arguments: { file: "{{input.file}}", brief: "{{nodes.plan.content}}", source: "{{nodes.read.content.source}}" } }),
      toolStep("inspect", "inspect", { arguments: { file: "{{input.file}}", migrate: "{{nodes.migrate.content}}", testCommand: "{{input.testCommand}}", coverageCommand: "{{input.coverageCommand}}", detect: "{{input.detect}}", baseRef: "{{input.baseRef}}" } }),
      toolStep("gate", "gate", { arguments: { file: "{{input.file}}", migrate: "{{nodes.migrate.content}}", inspect: "{{nodes.inspect.content}}" } }),
      toolStep("repair", "repair", { arguments: { file: "{{input.file}}", migrate: "{{nodes.migrate.content}}", inspect: "{{nodes.inspect.content}}", gate: "{{nodes.gate.content}}" } }),
      toolStep("decide", "decide", { arguments: { file: "{{input.file}}", migrate: "{{nodes.migrate.content}}", inspect: "{{nodes.inspect.content}}", gate: "{{nodes.gate.content}}", repair: "{{nodes.repair.content}}" } }),
      outputStep("final", { inputFrom: "nodes.decide.content" })
    ]
  }).workflow;
};

export const createFileRunner = ({ deps, model, checkpointFile }) => {
  const mergeHelper = mergeHelperFor(deps.config, deps.fileExists ?? fs.existsSync);
  const currentPlannerSpec = plannerSpec(model.id, mergeHelper, { lodashRules: Boolean(deps.config.helpers?.["deep-merge"]), subject: deps.config.subject });
  const tools = createCrewTools(deps);
  const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry().register(model) });
  
  const runner = new AgentWorkflowRunner({
    runtime,
    agents: [currentPlannerSpec],
    onEvent: async (event) => {
      if (event.kind === "workflow.checkpointed") {
        await writeJsonAtomic(checkpointFile, event.checkpoint);
        deps.log.line("💾", `checkpoint: done [${(event.checkpoint.completedNodeIds || []).join(",")}] next [${(event.checkpoint.nextNodeIds || []).join(",")}]`);
      }
    }
  });

  return {
    run: (file) => runner.run(fileWorkflow(currentPlannerSpec), { 
      input: { 
        file, 
        migrationName: deps.config.name, 
        guidelines: deps.config.guidelines.join("\n"),
        testCommand: deps.config.testCommand,
        coverageCommand: deps.config.coverageCommand,
        detect: deps.config.detect,
        baseRef: "origin/" + deps.config.baseBranch
      } 
    }),
    resume: (checkpoint) => runner.resume(fileWorkflow(currentPlannerSpec), { input: checkpoint.state.input }, { checkpoint })
  };
};

// Why the inspection failed, in the order the inspector checks: scope first, then tests, then the old API.
function inspectionReason(insp, file, subject = "the old API") {
  if (insp.onlyTargetChanged === false) {
    return `Tirion changed files other than ${file}: ${(insp.changed ?? []).join(", ")} — refused without running the tests`;
  }
  if (!insp.testsPassed) {
    return "Tests failed:\n" + String(insp.testOutputTail ?? "unknown").split("\n").slice(-5).join("\n");
  }
  return `${file} still uses ${subject}`;
}
