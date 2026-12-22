import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createFileRunner, helperRequire, mergeHelperFor, plannerSpec } from "../src/file-workflow.js";
import { liveOrScripted } from "@future-agi/omega-core/testing";

const mockDeps = (dir) => {
  const effects = [];
  return {
    config: {
      name: "lodash → native",
      guidelines: ["rule 1"],
      targetDir: dir,
      baseBranch: "master",
      repo: "o/r",
      testCommand: "true",
      detect: "lodash",
      sonarUrl: "https://sonar.test",
      sonarToken: "t",
      sonarProjectKey: "k",
      tirionBin: "tirion",
      tirionTimeoutSec: 60,
      stateDir: dir
    },
    effects,
    ledger: {
      set: (file, patch) => effects.push({ kind: "ledger", file, status: patch.status })
    },
    log: {
      line() {},
      event() {}
    },
    tirion: {
      runTirion: async (opts) => {
        effects.push({ kind: "tirion" });
        return { ok: true, outcome: "completed", finalText: "ok" };
      },
      migrationPrompt: () => "migrate prompt",
      repairPrompt: () => "repair prompt"
    },
    git: {
      freshBranch: async () => {},
      commitAll: async () => true,
      pushBranch: async () => {},
      headSha: async () => "sha1",
      checkoutBase: async () => {},
      checkoutBranch: async (cwd, branch) => {
        effects.push({ kind: "checkoutBranch", branch });
      }
    },
    inspector: {
      inspect: async () => ({ ok: true, testsPassed: true, testOutputTail: "", stillDetected: false, onlyTargetChanged: true, proof: { changed: 1, executable: [1], covered: [1], uncovered: [], ok: true } })
    },
    gatekeeper: {
      openOrReusePr: async () => ({ number: 7, url: "https://github.com/o/r/pull/7" }),
      waitForSonar: async () => ({ analyzed: true, passed: true, status: "OK", failedConditions: [], issues: [] }),
      mergePr: async (args) => {
        effects.push({ kind: "merge", number: args.number, headSha: args.headSha });
      },
      closePr: async (args) => {
        effects.push({ kind: "close", number: args.number });
      }
    },
    readFile: async () => "const _ = require('lodash');"
  };
};

const BRIEF = '{"verdict":"MIGRATE","risk":"low","reason":"simple","instructions":"use Object.hasOwn"}';

test("1. happy path", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gs-wf-"));
  const checkpointFile = path.join(dir, "cp.json");
  const deps = mockDeps(dir);
  const model = liveOrScripted({
    scripted: { id: "scripted-planner", turns: [() => ({ content: BRIEF })] },
    maxCalls: 5
  });
  const runner = createFileRunner({ deps, model, checkpointFile });
  await runner.run("f1.js");

  assert.ok(deps.effects.find(e => e.kind === "merge" && e.number === 7));
  assert.ok(deps.effects.find(e => e.kind === "ledger" && e.file === "f1.js" && e.status === "merged"));
  const tirionCalls = deps.effects.filter(e => e.kind === "tirion");
  assert.equal(tirionCalls.length, 1);
});

test("2. SKIP brief", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gs-wf-"));
  const checkpointFile = path.join(dir, "cp.json");
  const deps = mockDeps(dir);
  const skipBrief = '{"verdict":"SKIP","risk":"low","reason":"skip","instructions":""}';
  const model = liveOrScripted({
    scripted: { id: "scripted-planner", turns: [() => ({ content: skipBrief })] },
    maxCalls: 5
  });
  const runner = createFileRunner({ deps, model, checkpointFile });
  await runner.run("f2.js");

  const tirionCalls = deps.effects.filter(e => e.kind === "tirion");
  assert.equal(tirionCalls.length, 0);
  assert.ok(deps.effects.find(e => e.kind === "ledger" && e.file === "f2.js" && e.status === "skipped"));
});

test("3. gate fails then repair passes", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gs-wf-"));
  const checkpointFile = path.join(dir, "cp.json");
  const deps = mockDeps(dir);
  let sonarCalls = 0;
  deps.gatekeeper.waitForSonar = async () => {
    sonarCalls++;
    if (sonarCalls === 1) {
      return { analyzed: true, passed: false, status: "ERROR", failedConditions: [], issues: [{ message: "issue 1" }] };
    }
    return { analyzed: true, passed: true, status: "OK", failedConditions: [], issues: [] };
  };

  const model = liveOrScripted({
    scripted: { id: "scripted-planner", turns: [() => ({ content: BRIEF }), () => ({ content: BRIEF })] },
    maxCalls: 10
  });
  const runner = createFileRunner({ deps, model, checkpointFile });
  await runner.run("f3.js");

  const tirionCalls = deps.effects.filter(e => e.kind === "tirion");
  assert.equal(tirionCalls.length, 2);
  assert.ok(deps.effects.find(e => e.kind === "merge" && e.number === 7));
});

test("4. sonar still failing after repair", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gs-wf-"));
  const checkpointFile = path.join(dir, "cp.json");
  const deps = mockDeps(dir);
  deps.gatekeeper.waitForSonar = async () => ({ analyzed: true, passed: false, status: "ERROR", failedConditions: [], issues: [{ message: "persistent issue" }] });

  const model = liveOrScripted({
    scripted: { id: "scripted-planner", turns: [() => ({ content: BRIEF }), () => ({ content: BRIEF })] },
    maxCalls: 10
  });
  const runner = createFileRunner({ deps, model, checkpointFile });
  await runner.run("f4.js");

  assert.ok(deps.effects.find(e => e.kind === "close" && e.number === 7));
  assert.ok(deps.effects.find(e => e.kind === "ledger" && e.file === "f4.js" && e.status === "refused"));
  assert.ok(!deps.effects.find(e => e.kind === "merge"));
});

test("6. publish calls checkoutBranch with night branch before commitAll/pushBranch", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gs-wf-"));
  const checkpointFile = path.join(dir, "cp.json");
  const deps = mockDeps(dir);
  const model = liveOrScripted({
    scripted: { id: "scripted-planner", turns: [() => ({ content: BRIEF })] },
    maxCalls: 5
  });
  const runner = createFileRunner({ deps, model, checkpointFile });
  await runner.run("f6.js");
  assert.ok(deps.effects.find(e => e.kind === "checkoutBranch" && e.branch === "night/f6-js"));
});

test("5. crash + resume", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gs-wf-"));
  const checkpointFile = path.join(dir, "cp.json");
  const deps = mockDeps(dir);
  deps.gatekeeper.waitForSonar = async () => {
    throw new Error("simulated crash");
  };

  const model = liveOrScripted({
    scripted: { id: "scripted-planner", turns: [() => ({ content: BRIEF }), () => ({ content: BRIEF })] },
    maxCalls: 10
  });
  const runner1 = createFileRunner({ deps, model, checkpointFile });
  try {
    await runner1.run("f5.js");
  } catch (e) {
    // expected crash or rejected
  }

  deps.gatekeeper.waitForSonar = async () => ({ analyzed: true, passed: true, status: "OK", failedConditions: [], issues: [] });
  const cpData = JSON.parse(fs.readFileSync(checkpointFile, "utf8"));

  const runner2 = createFileRunner({ deps, model, checkpointFile });
  await runner2.resume(cpData);

  const tirionCalls = deps.effects.filter(e => e.kind === "tirion");
  assert.equal(tirionCalls.length, 1);
  assert.ok(deps.effects.find(e => e.kind === "merge" && e.number === 7));
});

test("tool annotations and journal replay", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gs-wf-"));
  const toolJournalDir = path.join(dir, "tool-journal");
  const oldJournalDir = process.env.OMEGA_TOOL_JOURNAL_DIR;
  process.env.OMEGA_TOOL_JOURNAL_DIR = toolJournalDir;
  try {
    const checkpointFile = path.join(dir, "cp.json");
    const deps = mockDeps(dir);
    let mergeCount = 0;
    deps.gatekeeper.mergePr = async (args) => {
      mergeCount++;
      deps.effects.push({ kind: "merge", number: args.number, headSha: args.headSha });
    };

    const model = liveOrScripted({
      scripted: { id: "scripted-planner", turns: [() => ({ content: BRIEF })] },
      maxCalls: 5
    });

    const runner = createFileRunner({ deps, model, checkpointFile });
    await runner.run("fj1.js");
    assert.equal(mergeCount, 1);
    assert.ok(fs.existsSync(toolJournalDir));
  } finally {
    if (oldJournalDir === undefined) delete process.env.OMEGA_TOOL_JOURNAL_DIR;
    else process.env.OMEGA_TOOL_JOURNAL_DIR = oldJournalDir;
  }
});

test("helperRequire and mergeHelperFor and plannerSpec tests", () => {
  assert.equal(helperRequire("lib/deploy/stepFunctions/compileX.js", "lib/utils/deep-merge.js"), "../../utils/deep-merge");
  assert.equal(helperRequire("lib/index.js", "lib/utils/deep-merge.js"), "./utils/deep-merge");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gs-helper-"));
  try {
    const config = { targetDir: tmp, helpers: { "deep-merge": { path: "lib/utils/deep-merge.js" } } };
    assert.equal(mergeHelperFor(config, () => false), null);
    fs.mkdirSync(path.join(tmp, "lib", "utils"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "lib/utils/deep-merge.js"), "module.exports = {};");
    assert.equal(mergeHelperFor(config, fs.existsSync), "lib/utils/deep-merge.js");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  const spec1 = plannerSpec("model-id");
  assert.ok(spec1.instructions.includes("needs a shared deep-merge helper"));

  const spec2 = plannerSpec("model-id", "lib/utils/deep-merge.js");
  assert.ok(spec2.instructions.includes("uses _.chain"));
  assert.ok(spec2.instructions.includes("deepMerge"));
});

test('plannerSpec without lodash rules (another migration) never mentions _.merge or the deep-merge helper', async () => {
  const { plannerSpec } = await import('../src/file-workflow.js');
  const generic = plannerSpec('m', null, { lodashRules: false, subject: 'bluebird' }).instructions;
  assert.doesNotMatch(generic, /_\.merge|_\.chain|deep-merge/);
  assert.match(generic, /bluebird call/);
  assert.match(plannerSpec('m').instructions, /deep-merge helper/);
});

test('a refusal names the real failed check, not SonarQube, when the inspection failed', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../src/file-workflow.js', import.meta.url), 'utf8');
  const decideOrder = src.indexOf('finalInspect && !finalInspect.ok') < src.indexOf('reason = "Sonar checks failed');
  assert.ok(decideOrder, 'inspection failures are reported before SonarQube');
  assert.match(src, /changed files other than/);
});
