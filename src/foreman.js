import fs from 'node:fs';
import path from 'node:path';

import { isQuotaError } from './errors.js';

const MAX_QUOTA_RETRIES = 6;

export async function runShift({
  config,
  ledger,
  log,
  survey,
  makeRunner,
  report,
  readCheckpoint,
  removeCheckpoint,
  syncBase = config.syncBase,
  now = () => Date.now(),
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  patrolMs = 20 * 60e3,
  quotaWaitMs = 15 * 60e3
}) {
  const endAt = now() + config.shiftHours * 3600e3;
  const endAtDate = new Date(endAt);
  const timeStr = `${String(endAtDate.getHours()).padStart(2, '0')}:${String(endAtDate.getMinutes()).padStart(2, '0')}`;

  log.line("🌙", `clocked in — ${config.name} on ${config.repo}; shift ends at ${timeStr}`);
  log.event("shift.start", { endAt });

  async function surveyAndQueue() {
    if (typeof syncBase === 'function') {
      await syncBase();
    }
    const items = survey(config);
    const helper = config.helpers?.["deep-merge"];
    if (config.targetDir && helper && fs.existsSync(path.join(config.targetDir, helper.path))) {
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
    const before = Object.keys(ledger.data.items).length;
    
    const newItems = items.filter(i => !ledger.data.items[i.file]);
    ledger.add(items.map(i => i.file));
    
    for (const item of items) {
      if (newItems.some(ni => ni.file === item.file)) {
        ledger.set(item.file, { calls: item.calls, functions: item.functions });
      }
    }
    
    const added = Object.keys(ledger.data.items).length - before;
    log.line("🗺️", `surveyor: ${items.length} files still use ${config.subject} (${added} new)`);
    return items;
  }

  let consecutiveErrors = 0;

  async function runItem(file, startRunner) {
    let errorText = "";
    try {
      const runner = makeRunner(file);
      const result = await startRunner(runner);
      if (result && result.status === "failed") {
        const failedStep = result.steps?.find((s) => s.status === "failed");
        const nodeId = failedStep?.nodeId ?? "workflow";
        errorText = String(failedStep?.error ?? "unknown");
        log.line("💥", `${file}: ${nodeId} step failed — ${errorText.slice(0, 200)}`);
        ledger.set(file, {
          status: "error",
          reason: `${nodeId} step failed: ${errorText}`.slice(0, 300)
        });
      }
    } catch (e) {
      errorText = e.message;
      ledger.set(file, { status: "error", reason: e.message.slice(0, 300) });
      log.line("💥", `${file} failed: ${e.message.slice(0, 200)}`);
    }
    await settle(file, errorText);
  }

  // 3. Resume
  const inProgressFile = ledger.inProgress();
  if (inProgressFile) {
    const cp = readCheckpoint(inProgressFile);
    if (cp) {
      const completed = (cp.completedNodeIds || []).filter(id => id !== "input").join(", ");
      const next = (cp.nextNodeIds || []).join(", ");
      log.line("🔁", `RESUMED ${inProgressFile} after a crash — already done: [${completed}], next: ${next}`);
      log.event("resume", { file: inProgressFile, completed: cp.completedNodeIds, next: cp.nextNodeIds });
      await runItem(inProgressFile, (runner) => runner.resume(cp));
    } else {
      log.line("🔁", `restarting ${inProgressFile} from the top (no checkpoint)`);
      await runItem(inProgressFile, (runner) => runner.run(inProgressFile));
    }
  }

  await surveyAndQueue();

  async function settle(file, errorText) {
    const item = ledger.data.items[file] ?? {};
    // Only a provider error can send a file back to the queue: the step's own error text, or a reason the crew wrote
    // itself (status "error", or a refusal because Tirion could not run) — never free text like test output.
    const providerReason = item.status === "error" || String(item.reason ?? "").startsWith("Tirion could not complete the change")
      ? String(item.reason ?? "") : "";
    const failed = ["error", "refused", "in_progress"].includes(item.status);
    if (failed && (item.attempts ?? 1) < MAX_QUOTA_RETRIES && isQuotaError(`${errorText} ${providerReason}`)) {
      ledger.set(file, { status: "pending", reason: "waiting for model quota" });
      log.line("⏳", `model provider busy or out of free quota — sleeping ${Math.round(quotaWaitMs / 60000)} min, then retrying ${file}`);
      log.event("quota.wait", { file });
      removeCheckpoint(file);
      await nap(Math.min(quotaWaitMs, Math.max(0, endAt - now())));
      return;
    }
    if (ledger.data.items[file]?.status === "in_progress") {
      ledger.set(file, { status: "error", reason: "workflow returned without deciding" });
    }
    consecutiveErrors = ledger.data.items[file]?.status === "error" ? consecutiveErrors + 1 : 0;
    finishFile(file);
  }

  // Timers pause while a laptop sleeps; wall-clock does not. Nap in short chunks against the wall clock and
  // report any chunk that took far longer than asked — that gap is time the computer was asleep.
  async function nap(ms) {
    const startWall = now();
    while (now() - startWall < ms && now() < endAt) {
      const chunkStart = now();
      await sleep(Math.min(60e3, ms - (chunkStart - startWall)));
      const gap = now() - chunkStart;
      if (gap > 5 * 60e3) {
        const minutes = Math.round(gap / 60e3);
        log.line("💤", `the computer was asleep for ~${minutes} min — no work happened meanwhile`);
        log.event("host.sleep", { minutes, from: new Date(chunkStart).toISOString(), to: new Date(now()).toISOString() });
      }
    }
  }

  function finishFile(f) {
    const itemData = ledger.data.items[f];
    if (itemData && itemData.startedAt) {
      const durationMs = now() - Date.parse(itemData.startedAt);
      ledger.set(f, { durationMs });
    }
    removeCheckpoint(f);
  }

  // 4. Main loop
  while (now() < endAt) {
    const counts = ledger.counts();
    const handled = counts.merged + counts.refused + (counts.held ?? 0) + counts.skipped + counts.error;
    const reachedCap = handled >= config.maxFilesPerNight;

    if (reachedCap) {
      const countsNow = ledger.counts();
      log.line("🧱", `reached the cap of ${config.maxFilesPerNight} files for tonight`);
      const { merged, refused, skipped } = countsNow;
      log.line("👀", `patrol: all quiet — ${merged} merged, ${refused} refused, ${skipped} skipped`);
      await nap(Math.min(patrolMs, Math.max(0, endAt - now())));
      await surveyAndQueue();
      continue;
    }

    const f = ledger.next();
    if (f) {
      const item = ledger.data.items[f] || {};
      ledger.set(f, {
        status: "in_progress",
        reason: "",
        startedAt: new Date(now()).toISOString(),
        attempts: (item.attempts || 0) + 1
      });
      const remaining = Object.values(ledger.data.items).filter(i => i.status === "pending").length;
      log.line("📂", `picked up ${f} (${remaining} left)`);

      await runItem(f, (runner) => runner.run(f));

      if (consecutiveErrors >= 3) {
        log.line("🛑", "3 failures in a row — stopping the night so a human can look");
        break;
      }
    } else {
      const countsNow = ledger.counts();
      const { merged, refused, skipped } = countsNow;
      log.line("👀", `patrol: all quiet — ${merged} merged, ${refused} refused, ${skipped} skipped`);
      const sleepTime = Math.min(patrolMs, Math.max(0, endAt - now()));
      await nap(sleepTime);
      await surveyAndQueue();
    }
  }

  const finalCounts = ledger.counts();
  const { merged, refused, skipped, error } = finalCounts;
  log.line("☀️", `clocked out — ${merged} merged, ${refused} refused, ${skipped} skipped, ${error} errors`);
  log.event("shift.end", finalCounts);
  
  try {
    await report();
  } catch (e) {
    log.line("📝", `morning report failed: ${e.message}`);
  }

  return finalCounts;
}
