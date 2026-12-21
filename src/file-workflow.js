import path from "node:path";
import { AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry, agentStep, defineWorkflow,
         inputStep, outputStep, tool, toolStep, createProviderFromModel } from "@future-agi/omega-core";
import { writeJsonAtomic } from "./state.js";

export const plannerSpec = (modelId) => ({
  id: "planner",
  name: "Planner",
  model: modelId,
  tools: [],
  instructions: `you are the Planner of a night-shift migration crew; given one file's source and the migration guidelines, reply with ONLY a JSON object {"verdict":"MIGRATE"|"SKIP","risk":"low"|"medium"|"high","reason":"…", "instructions":"concrete notes for the coding agent"}. SKIP when the file uses _.chain, or a replacement would need a new shared helper file, or behaviour cannot be kept identical.`
});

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

  const tirionCall = (prompt) => tirion.runTirion({
      bin: config.tirionBin,
      cwd: targetDir,
      prompt,
      timeoutSec: config.tirionTimeoutSec,
      promptDir: path.join(config.stateDir, "prompts")
  });

  const publish = async ({ file, branch, message, body }) => {
      await git.commitAll(targetDir, message);
      await git.pushBranch(targetDir, branch);
      const sha = await git.headSha(targetDir);
      const pr = await gatekeeper.openOrReusePr({ repo: config.repo, branch, base: baseBranch, title: "Graveyard Shift: drop lodash from " + file, body });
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
      inputSchema: { type: "object", properties: { file: { type: "string" } }, required: ["file"] },
      execute: async ({ file }) => {
        log.event("step", { file, step: "read" });
        log.line("🧭 Reading file " + file);
        return { file, source: await readFile(file) };
      }
    }));
  registry.register(tool({
      name: "migrate",
      description: "Migrate a file",
      inputSchema: { type: "object", properties: { file: { type: "string" }, brief: { type: "string" } }, required: ["file", "brief"] },
      execute: async ({ file, brief }) => {
        log.event("step", { file, step: "migrate" });
        const parsed = parseBrief(brief);
        if (parsed.verdict === "SKIP") {
          log.line("🔧 Skipping " + file + ": " + parsed.reason);
          return { skipped: true, reason: parsed.reason };
        }
        log.line("🔧 Migrating " + file);
        const branch = "night/" + file.replace(/[^a-zA-Z0-9]/g, "-");
        await git.freshBranch(targetDir, branch, baseBranch);
        const result = await tirionCall(tirion.migrationPrompt({ migration: config, file, brief: parsed.instructions }));
        return { skipped: false, branch, ...result, plannerReason: parsed.reason };
      }
    }));

  registry.register(tool({
      name: "inspect",
      description: "Inspect migrated file",
      inputSchema: { type: "object", properties: { file: { type: "string" }, migrate: { type: "object" } }, required: ["file", "migrate"] },
      execute: async ({ file, migrate }) => {
        log.event("step", { file, step: "inspect" });
        if (migrate.skipped) return { skipped: true };
        log.line("🧪 Inspecting " + file);
        return await inspector.inspect({ targetDir, file, testCommand: config.testCommand, detect: config.detect, baseRef: "origin/" + baseBranch });
      }
    }));
  registry.register(tool({
      name: "gate",
      description: "Gatekeeper check",
      inputSchema: { type: "object", properties: { file: { type: "string" }, migrate: { type: "object" }, inspect: { type: "object" } }, required: ["file", "migrate", "inspect"] },
      execute: async ({ file, migrate, inspect }) => {
        log.event("step", { file, step: "gate" });
        if (migrate.skipped || !migrate.ok || !inspect.ok) return { ran: false, passed: false };
        log.line("🚦 Gatekeeper checking " + file);
        return await publish({
            file,
            branch: migrate.branch,
            message: "refactor(" + file + "): replace lodash with native JS [graveyard-shift]",
            body: migrate.plannerReason
        });
      }
    }));
  registry.register(tool({
      name: "repair",
      description: "Repair if needed",
      inputSchema: { type: "object", properties: { file: { type: "string" }, migrate: { type: "object" }, inspect: { type: "object" }, gate: { type: "object" } }, required: ["file", "migrate", "inspect", "gate"] },
      execute: async ({ file, migrate, inspect, gate }) => {
        log.event("step", { file, step: "repair" });
        if (migrate.skipped || (inspect.ok && gate.passed)) return { ran: false };
        if (!migrate.ok) return { ran: false };
        
        log.line("🩹 Repairing " + file);
        const result = await tirionCall(tirion.repairPrompt({ 
            migration: config, 
            file, 
            testOutputTail: inspect.testOutputTail ?? "",
            sonarIssues: gate.issues ?? [] 
        }));
        
        const newInspect = await inspector.inspect({ targetDir, file, testCommand: config.testCommand, detect: config.detect, baseRef: "origin/" + baseBranch });
        
        if (newInspect.ok) {
            const pub = await publish({
                file,
                branch: migrate.branch,
                message: "refactor(" + file + "): repair lodash removal",
                body: "Repair: " + (result.finalText ?? "none")
            });
            const newSonar = await gatekeeper.waitForSonar({ 
                sonarUrl: config.sonarUrl, 
                token: config.sonarToken, 
                projectKey: config.sonarProjectKey, 
                prNumber: pub.prNumber, 
                headSha: pub.headSha 
            });
            return { ran: true, passed: newSonar.passed, ...pub, ...newSonar };
        }
        return { ran: true, passed: false, inspect: newInspect };
      }
    }));
  registry.register(tool({
      name: "decide",
      description: "Final decision",
      inputSchema: { type: "object", properties: { file: { type: "string" }, migrate: { type: "object" }, inspect: { type: "object" }, gate: { type: "object" }, repair: { type: "object" } }, required: ["file", "migrate", "inspect", "gate", "repair"] },
      execute: async ({ file, migrate, inspect, gate, repair }) => {
        log.event("step", { file, step: "decide" });
        const final = repair.ran ? repair : gate;
        log.line("⚖️ Deciding fate of " + file);
        
        try {
            if (migrate.skipped) {
                ledger.set(file, { status: "skipped", reason: migrate.reason, finishedAt: Date.now() });
                return { status: "skipped", reason: migrate.reason };
            }
            
            const isPassed = repair.ran ? (repair.passed !== false) : gate.passed;
            if (isPassed && (repair.ran ? repair.inspect.ok : inspect.ok)) {
                await gatekeeper.mergePr({ repo: config.repo, number: final.prNumber, headSha: final.headSha ?? (await git.headSha(targetDir)) });
                ledger.set(file, { status: "merged", prUrl: final.prUrl, prNumber: final.prNumber, finishedAt: Date.now() });
                return { status: "merged", prUrl: final.prUrl };
            }

            
        let reason = "Tests failed";
            if (!isPassed) {
                reason = "Sonar checks failed:\n" + (gate.failedConditions ?? []).map(c => `${c.metricKey}: ${c.actual} (threshold: ${c.errorThreshold})`).join('\n') + 
                         "\nIssues:\n" + (gate.issues ?? []).slice(0,5).map(i => i.message).join('\n');
            } else if (migrate.ok === false) {
                reason = "Tirion could not complete the change: " + (migrate.error ?? "unknown");
            }

            await gatekeeper.closePr({ repo: config.repo, number: final.prNumber, comment: reason.substring(0, 300) });
            ledger.set(file, { status: "refused", reason: reason.substring(0, 300), finishedAt: Date.now() });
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
      toolStep("migrate", "migrate", { arguments: { file: "{{input.file}}", brief: "{{nodes.plan.content}}" } }),
      toolStep("inspect", "inspect", { arguments: { file: "{{input.file}}", migrate: "{{nodes.migrate.content}}" } }),
      toolStep("gate", "gate", { arguments: { file: "{{input.file}}", migrate: "{{nodes.migrate.content}}", inspect: "{{nodes.inspect.content}}" } }),
      toolStep("repair", "repair", { arguments: { file: "{{input.file}}", migrate: "{{nodes.migrate.content}}", inspect: "{{nodes.inspect.content}}", gate: "{{nodes.gate.content}}" } }),
      toolStep("decide", "decide", { arguments: { file: "{{input.file}}", migrate: "{{nodes.migrate.content}}", inspect: "{{nodes.inspect.content}}", gate: "{{nodes.gate.content}}", repair: "{{nodes.repair.content}}" } }),
      outputStep("final", { inputFrom: "nodes.decide.content" })
    ]
  }).workflow;
};

export const createFileRunner = ({ deps, model, checkpointFile }) => {
  const tools = createCrewTools(deps);
  const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry().register(model) });
  
  const runner = new AgentWorkflowRunner({
    runtime,
    agents: [plannerSpec(model.id)],
    onEvent: async (event) => {
      if (event.kind === "workflow.checkpointed") {
        await writeJsonAtomic(checkpointFile, event.checkpoint);
        deps.log.line("💾 checkpoint: done [" + event.checkpoint.completedNodeIds.join(",") + "] next [" + event.checkpoint.nextNodeIds.join(",") + "]");
      }
    }
  });

  return {
    run: (file) => runner.run(fileWorkflow(plannerSpec(model.id)), { 
      input: { file, migrationName: deps.config.name, guidelines: deps.config.guidelines.join("\n") } 
    }),
    resume: (checkpoint) => runner.resume(fileWorkflow(plannerSpec(model.id)), { input: checkpoint.state.input }, { checkpoint })
  };
};
