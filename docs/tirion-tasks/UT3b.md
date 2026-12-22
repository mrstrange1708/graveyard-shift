Task UT3b — "after the human approves the deep-merge helper, the crew finishes the `_.merge` files". Do not create
notes/todo files. Read src/file-workflow.js, src/foreman.js, test/file-workflow.test.js, test/foreman.test.js first.
Never run bin/ scripts, gh, or git push; verify only with `npm test` (fakes). Keep code Sonar-clean (no nested
ternaries, no empty catch).

1. src/file-workflow.js
   a. Add and export a pure helper:
      export function mergeHelperFor(config, fileExists) {
        const helper = config.helpers?.["deep-merge"];
        return helper && fileExists(path.join(config.targetDir, helper.path)) ? helper.path : null;
      }
      export function helperRequire(file, helperPath) {
        // posix relative require path from the migrated file to the helper, without ".js", always starting with "." 
        let rel = path.posix.relative(path.posix.dirname(file), helperPath).replace(/\.js$/, "");
        if (!rel.startsWith(".")) rel = "./" + rel;
        return rel;
      }
      e.g. helperRequire("lib/deploy/stepFunctions/compileX.js", "lib/utils/deep-merge.js") === "../../utils/deep-merge"
           helperRequire("lib/index.js", "lib/utils/deep-merge.js") === "./utils/deep-merge"
   b. plannerSpec(modelId, mergeHelper = null): when mergeHelper is null keep today's instructions exactly. When set,
      replace the `_.merge or _.chain` sentence with: Files that use _.chain must get verdict SKIP with reason
      "uses _.chain — needs a human rewrite". Files that use _.merge MAY get MIGRATE: the shared helper
      <mergeHelper> (deepMerge, same semantics as _.merge) is already on the base branch; tell the coding agent to use it.
   c. In createCrewTools: `const fileExists = deps.fileExists ?? fs.existsSync;` (import fs from "node:fs").
      In the migrate tool replace the hasMergeOrChain logic with:
        const usesChain = Boolean(source?.includes("_.chain("));
        const usesMerge = Boolean(source?.includes("_.merge("));
        const mergeHelper = mergeHelperFor(config, fileExists);
        let guardReason = "";
        if (usesChain) guardReason = "uses _.chain — needs a human rewrite";
        else if (usesMerge && !mergeHelper) guardReason = "needs a shared deep-merge helper (lib/utils/deep-merge.js) — approve it with: npm run approve -- deep-merge";
        if (parsed.verdict === "SKIP" || guardReason) { const reason = guardReason || parsed.reason; ...same SKIP log + return... }
      When usesMerge && mergeHelper, append to the brief instructions passed to tirion.migrationPrompt:
        `\nUse the shared helper already in the repo: add \`const deepMerge = require('${helperRequire(file, mergeHelper)}');\` and replace every _.merge(...) call with deepMerge(...) (same arguments). Do not copy, inline or modify the helper.`
      and log: log.line("🧰", `using the approved deep-merge helper for ${file}`).
   d. createFileRunner: compute `const mergeHelper = mergeHelperFor(deps.config, deps.fileExists ?? fs.existsSync);`
      once and use plannerSpec(model.id, mergeHelper) in all three places.

2. src/foreman.js — inside surveyAndQueue(), right after `const items = survey(config);`:
     const helper = config.helpers?.["deep-merge"];
     if (helper && fs.existsSync(path.join(config.targetDir, helper.path))) {
       const surveyed = new Set(items.map(i => i.file));
       const waiting = Object.entries(ledger.data.items)
         .filter(([f, it]) => it.status === "skipped" && String(it.reason ?? "").includes("deep-merge helper") && surveyed.has(f))
         .map(([f]) => f);
       for (const f of waiting) ledger.set(f, { status: "pending", reason: "" });
       if (waiting.length) {
         log.line("🧰", `the approved deep-merge helper is on ${config.baseBranch} — re-queued ${waiting.length} files that were waiting for it`);
         log.event("helper.requeue", { files: waiting });
       }
     }
   (fs and path are already imported; config.targetDir may be undefined in old tests — guard with `config.targetDir &&`.)

3. Tests (node:test, fakes only, tmp dirs via fs.mkdtempSync(os.tmpdir())):
   - test/file-workflow.test.js: helperRequire examples above; mergeHelperFor returns null without the file and the
     path with it; plannerSpec(m) unchanged text contains "needs a shared deep-merge helper"; plannerSpec(m, "lib/utils/deep-merge.js")
     mentions "_.chain" SKIP and "deepMerge".
   - test/foreman.test.js: one test — ledger with a skipped item whose reason contains "deep-merge helper", tmp
     targetDir containing lib/utils/deep-merge.js, config.helpers set → after runShift the item was picked up (makeRunner
     called for it). Model it on the existing foreman tests' fake ledger/runner/clock.
   Update any existing assertion that depends on the old reason text. All tests must pass: run `npm test`.
