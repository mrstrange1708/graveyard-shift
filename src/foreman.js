import fs from 'node:fs';
import path from 'node:path';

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
  patrolMs = 20 * 60e3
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
    const before = Object.keys(ledger.data.items).length;
    
    const newItems = items.filter(i => !ledger.data.items[i.file]);
    ledger.add(items.map(i => i.file));
    
    for (const item of items) {
      if (newItems.some(ni => ni.file === item.file)) {
        ledger.set(item.file, { calls: item.calls, functions: item.functions });
      }
    }
    
    const added = Object.keys(ledger.data.items).length - before;
    log.line("🗺️", `surveyor: ${items.length} files still use lodash (${added} new)`);
    return items;
  }

  let consecutiveErrors = 0;

  // 3. Resume
  const inProgressFile = ledger.inProgress();
  if (inProgressFile) {
    const cp = readCheckpoint(inProgressFile);
    if (cp) {
      const completed = (cp.completedNodeIds || []).filter(id => id !== "input").join(", ");
      const next = (cp.nextNodeIds || []).join(", ");
      log.line("🔁", `RESUMED ${inProgressFile} after a crash — already done: [${completed}], next: ${next}`);
      log.event("resume", { file: inProgressFile, completed: cp.completedNodeIds, next: cp.nextNodeIds });
      try {
        const runner = makeRunner(inProgressFile);
        await runner.resume(cp);
      } catch (e) {
        ledger.set(inProgressFile, { status: "error", reason: e.message.slice(0, 300) });
        log.line("💥", `${inProgressFile} failed: ${e.message.slice(0, 200)}`);
        consecutiveErrors++;
      }
    } else {
      log.line("🔁", `restarting ${inProgressFile} from the top (no checkpoint)`);
      try {
        const runner = makeRunner(inProgressFile);
        await runner.run(inProgressFile);
      } catch (e) {
        ledger.set(inProgressFile, { status: "error", reason: e.message.slice(0, 300) });
        log.line("💥", `${inProgressFile} failed: ${e.message.slice(0, 200)}`);
        consecutiveErrors++;
      }
    }

    if (ledger.data.items[inProgressFile] && ledger.data.items[inProgressFile].status === "in_progress") {
      ledger.set(inProgressFile, { status: "error", reason: "workflow returned without deciding" });
    }

    finishFile(inProgressFile);
  }

  await surveyAndQueue();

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
    const handled = counts.merged + counts.refused + counts.skipped + counts.error;
    const reachedCap = handled >= config.maxFilesPerNight;

    if (reachedCap) {
      const countsNow = ledger.counts();
      log.line("🧱", `reached the cap of ${config.maxFilesPerNight} files for tonight`);
      const { merged, refused, skipped } = countsNow;
      log.line("👀", `patrol: all quiet — ${merged} merged, ${refused} refused, ${skipped} skipped`);
      await sleep(Math.min(patrolMs, Math.max(0, endAt - now())));
      await surveyAndQueue();
      continue;
    }

    const f = ledger.next();
    if (f) {
      const item = ledger.data.items[f] || {};
      ledger.set(f, {
        status: "in_progress",
        startedAt: new Date(now()).toISOString(),
        attempts: (item.attempts || 0) + 1
      });
      const remaining = Object.values(ledger.data.items).filter(i => i.status === "pending").length;
      log.line("📂", `picked up ${f} (${remaining} left)`);

      try {
        const runner = makeRunner(f);
        const result = await runner.run(f);
        if (result && result.status === "failed") {
          const failedStep = result.steps?.find((s) => s.status === "failed");
          const nodeId = failedStep?.nodeId ?? "workflow";
          const errorMsg = String(failedStep?.error ?? "unknown");
          log.line("💥", `${f}: ${nodeId} step failed — ${errorMsg.slice(0, 200)}`);
          ledger.set(f, {
            status: "error",
            reason: `${nodeId} step failed: ${errorMsg}`.slice(0, 300)
          });
        }
        consecutiveErrors = 0;
      } catch (e) {
        ledger.set(f, { status: "error", reason: e.message.slice(0, 300) });
        log.line("💥", `${f} failed: ${e.message.slice(0, 200)}`);
        consecutiveErrors++;
      }

      if (ledger.data.items[f] && ledger.data.items[f].status === "in_progress") {
        ledger.set(f, { status: "error", reason: "workflow returned without deciding" });
      }

      finishFile(f);

      if (consecutiveErrors >= 3) {
        log.line("🛑", "3 failures in a row — stopping the night so a human can look");
        break;
      }
    } else {
      const countsNow = ledger.counts();
      const { merged, refused, skipped } = countsNow;
      log.line("👀", `patrol: all quiet — ${merged} merged, ${refused} refused, ${skipped} skipped`);
      const sleepTime = Math.min(patrolMs, Math.max(0, endAt - now()));
      await sleep(sleepTime);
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
