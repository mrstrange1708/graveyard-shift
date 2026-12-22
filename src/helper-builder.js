import path from 'node:path';

export async function buildHelper({ name, config, deps }) {
  const { log, git, tirion, inspector, gatekeeper, fileExists } = deps;
  const targetDir = config.targetDir;
  const baseBranch = config.baseBranch;
  const helper = config.helpers[name];

  if (!helper) {
    throw new Error(`Helper "${name}" not found in migration.json config`);
  }

  log.line("🧰", `checking helper ${name}`);

  // 1. check if file already on base
  await git.syncBase(targetDir, baseBranch);
  const fullHelperPath = path.join(targetDir, helper.path);
  if (fileExists(fullHelperPath)) {
    log.line("🧰", `helper ${name} already on ${baseBranch}`);
    return { status: "exists" };
  }

  // 2. branch
  const branch = `night/helper-${name}`;
  log.line("🧰", `creating branch ${branch}`);
  await git.freshBranch(targetDir, branch, baseBranch);

  try {
    // 3. Tirion prompt
    const prompt = `You are the night-shift coding agent of Undertaker. Create exactly two new files: ${helper.path} and ${helper.test}. Do not modify any other file.\n\nSpecification:\n${helper.spec}`;
  
    const promptDir = path.join(config.stateDir, "prompts");
    log.line("🔧", `Tirion is building helper ${name}`);
    const result = await tirion.runTirion({
      bin: config.tirionBin,
      cwd: targetDir,
      prompt,
      timeoutSec: config.tirionTimeoutSec,
      promptDir
    });

    if (!result.ok) {
      const errText = String(result.error || result.outcome || "unknown");
      log.line("🔧", `Tirion failed building helper ${name}: ${errText.slice(0, 150)}`);
      return { status: "refused", reason: `Tirion failed: ${errText}` };
    }

    // commit
    await git.commitAll(targetDir, `feat(helper): add ${name} helper [undertaker]`);

    // 4. filesChangedSince check
    const changed = await git.filesChangedSince(targetDir, `origin/${baseBranch}`);
    const expected = [helper.path, helper.test].sort((a, b) => a.localeCompare(b));
    const actual = [...changed].sort((a, b) => a.localeCompare(b));

    if (actual.length !== expected.length || !actual.every((f, i) => f === expected[i])) {
      log.line("🧰", `refusing helper ${name}: changed files ${JSON.stringify(actual)} did not match expected ${JSON.stringify(expected)}`);
      return { status: "refused", reason: `changed files ${JSON.stringify(actual)} did not match expected [${expected.join(', ')}]` };
    }

    // 5. proof
    log.line("🔬", `proving helper ${name}`);
    const proofResult = await inspector.proveChange({
      targetDir,
      file: helper.path,
      baseRef: `origin/${baseBranch}`,
      coverageCommand: config.coverageCommand
    });

    if (!proofResult.testsPassed || !proofResult.ok) {
      log.line("🧰", `refusing helper ${name}: proof failed (testsPassed=${proofResult.testsPassed}, ok=${proofResult.ok})`);
      return { status: "refused", reason: `proof failed: testsPassed=${proofResult.testsPassed}, ok=${proofResult.ok}` };
    }

    // 6. publish (push, openOrReusePr, waitForSonar, merge or close)
    log.line("🚀", `publishing helper ${name} PR`);
    await git.pushBranch(targetDir, branch);
    const headSha = await git.headSha(targetDir);
    const proofLine = `\n\n🔬 Proof: ${proofResult.covered.length} of ${proofResult.executable.length} changed executable lines are executed by the test suite.`;
    const pr = await gatekeeper.openOrReusePr({
      repo: config.repo,
      branch,
      base: baseBranch,
      title: `Undertaker: add ${name} helper (spec approved by a human)`,
      body: `Adds the shared helper ${name}. A human approved the specification below with \`npm run approve -- ${name}\`; the code itself was written by Tirion and, like every Undertaker change, merges only if the tests, the changed-lines proof and the SonarQube quality gate all pass.\n\nSpecification:\n${helper.spec}${proofLine}`
    });

    const sonar = await gatekeeper.waitForSonar({
      sonarUrl: config.sonarUrl,
      token: config.sonarToken,
      projectKey: config.sonarProjectKey,
      prNumber: pr.number,
      headSha
    });

    if (sonar.analyzed && sonar.passed) {
      log.line("✅", `merging helper ${name} PR #${pr.number}`);
      await gatekeeper.mergePr({ repo: config.repo, number: pr.number, headSha });
      return { status: "merged", prUrl: pr.url };
    } else {
      const reason = sonar.analyzed ? `Sonar Quality Gate failed: ${sonar.status}` : (sonar.reason || "Sonar analysis timeout");
      log.line("❌", `closing helper ${name} PR #${pr.number} — ${reason}`);
      await gatekeeper.closePr({
        repo: config.repo,
        number: pr.number,
        comment: `Closing PR because SonarQube quality gate did not pass: ${reason}`
      });
      return { status: "refused", prUrl: pr.url, reason };
    }
  } finally {
    await git.checkoutBase(targetDir, baseBranch);
  }
}
