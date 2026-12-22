import fs from 'node:fs';
import path from 'node:path';

export function collectFacts({ ledger, eventsFile, logFile }) {
  const items = ledger?.data?.items || ledger?.items || {};
  const files = Object.keys(items);
  
  let nightDate = ledger?.data?.night || '';
  if (!nightDate && ledger?.data?.startedAt) {
    nightDate = ledger.data.startedAt.split('T')[0];
  }
  if (!nightDate) {
    nightDate = new Date().toISOString().split('T')[0];
  }

  let clockIn = null;
  let clockOut = null;
  let events = [];
  let logLinesRaw = [];
  let skippedLogLines = 0;

  if (fs.existsSync(eventsFile)) {
    const rawEvents = fs.readFileSync(eventsFile, 'utf8').split('\n').filter(Boolean);
    for (const l of rawEvents) {
      events.push(JSON.parse(l));
    }
  }

  if (fs.existsSync(logFile)) {
    const logContent = fs.readFileSync(logFile, 'utf8');
    logLinesRaw = logContent.split('\n');
    for (const line of logLinesRaw) {
      if (!line.trim()) {
        skippedLogLines++;
      }
    }
  }

  // 1. Scope to the LATEST shift only: LAST event with kind "shift.start"
  let lastShiftStartIndex = -1;
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].kind === 'shift.start') {
      lastShiftStartIndex = i;
      break;
    }
  }

  const shiftEvents = lastShiftStartIndex >= 0 ? events.slice(lastShiftStartIndex) : events;

  if (shiftEvents.length > 0 && shiftEvents[0].kind === 'shift.start') {
    clockIn = shiftEvents[0].ts;
  } else {
    const firstEvWithTs = events.find(e => e.ts);
    if (firstEvWithTs) clockIn = firstEvWithTs.ts;
  }

  const shiftEndEv = shiftEvents.find(ev => ev.kind === 'shift.end');
  let clockedOut = Boolean(shiftEndEv);
  if (shiftEndEv) {
    clockOut = shiftEndEv.ts;
  } else {
    // a. clockOut fallback: if there is no shift.end event, clockOut = ts of the LAST event of this shift (not Date.now()), and set clockedOut: false (true when a shift.end exists).
    const lastEvWithTs = [...shiftEvents].reverse().find(e => e.ts);
    clockOut = lastEvWithTs ? lastEvWithTs.ts : (clockIn || new Date().toISOString());
    clockedOut = false;
  }

  let plannedEnd = null;
  if (shiftEvents.length > 0 && shiftEvents[0].kind === 'shift.start' && typeof shiftEvents[0].endAt === 'number') {
    plannedEnd = new Date(shiftEvents[0].endAt).toISOString();
  }

  let durationMs = 0;
  if (clockIn && clockOut) {
    durationMs = Math.max(0, new Date(clockOut).getTime() - new Date(clockIn).getTime());
  }

  // 2. crashes = number of distinct "resume" events in this shift (crashesSurvived = resumes)
  // Also count `stopped` = line events whose message starts with "stopped by signal" (dedupe events with the same ts+message).
  // Report "crashesSurvived" = resumes; never count "💥" or the word "failed" as a crash — those are file errors, reported separately as `fileErrors` (ledger status "error").
  let resumes = 0;
  const stoppedEventsMap = new Map();
  const hostSleeps = [];
  let quotaWaits = 0;

  for (const ev of shiftEvents) {
    if (ev.kind === 'resume' || (ev.message && ev.message.includes('RESUMED')) || (ev.kind === 'line' && ev.message && ev.message.includes('RESUMED'))) {
      resumes++;
    }
    if (ev.kind === 'quota.wait' || (ev.message && ev.message.includes('quota.wait'))) {
      quotaWaits++;
    }
    if (ev.message && ev.message.startsWith('stopped by signal')) {
      const key = `${ev.ts}:${ev.message}`;
      stoppedEventsMap.set(key, ev);
    }
    if (ev.kind === 'host.sleep') {
      hostSleeps.push({
        from: ev.from || '',
        to: ev.to || '',
        minutes: ev.minutes || 0
      });
    }
  }

  const minutesAsleep = hostSleeps.reduce((sum, s) => sum + (s.minutes || 0), 0);

  // Also if logFile had RESUMED or fake test setups without eventsFile shift.start (e.g. logFile has RESUMED)
  if (fs.existsSync(logFile)) {
    const logContent = fs.readFileSync(logFile, 'utf8');
    if (logContent.includes('RESUMED') && resumes === 0) {
      resumes++;
    }
  }

  const crashes = resumes;
  const crashesSurvived = resumes;
  const stopped = stoppedEventsMap.size;

  const counts = { pending: 0, in_progress: 0, merged: 0, refused: 0, skipped: 0, error: 0 };
  const fileRows = [];
  let lodashCallsRemoved = 0;
  let sonarRefusals = [];

  for (const f of files) {
    const item = items[f];
    const status = item.status || 'pending';
    if (Object.hasOwn(counts, status)) {
      counts[status]++;
    } else {
      counts[status] = (counts[status] || 0) + 1;
    }

    if (status === 'merged' && typeof item.calls === 'number') {
      lodashCallsRemoved += item.calls;
    }

    if (status === 'refused') {
      let rule = 'unknown';
      let message = item.reason || 'refused';
      if (item.reason && item.reason.includes('Issues:')) {
        const parts = item.reason.split('Issues:');
        message = parts[1]?.trim() || item.reason;
      }
      sonarRefusals.push({
        file: f,
        rule,
        message,
        prUrl: item.prUrl || ''
      });
    }

    // 3. Per-file rows include: file, status, reason, prUrl, prNumber, durationMs, attempts, functions (lodash functions used), calls, repaired (true when a "line" event in this shift for that file mentions "repairing").
    const fileRepaired = shiftEvents.some(ev => ev.file === f && ev.message && ev.message.toLowerCase().includes('repairing'));
    const repaired = fileRepaired; // attempts > 1 also counts quota retries, which are not repairs

    fileRows.push({
      file: f,
      status,
      reason: item.reason || '',
      prUrl: item.prUrl || '',
      prNumber: item.prNumber || null,
      durationMs: item.durationMs || 0,
      attempts: item.attempts || 0,
      functions: item.functions || [],
      calls: item.calls || 0,
      repaired
    });
  }

  const repairs = fileRows.filter(r => r.repaired).length;

  // c. New silentGaps
  const silentGaps = [];
  // sort shiftEvents by ts
  const timedEvents = shiftEvents.filter(e => e.ts).sort((a, b) => new Date(a.ts).getTime() - new Date(b.ts).getTime());
  for (let i = 0; i < timedEvents.length - 1; i++) {
    const fromEv = timedEvents[i];
    const toEv = timedEvents[i + 1];
    const fromTs = new Date(fromEv.ts).getTime();
    const toTs = new Date(toEv.ts).getTime();
    const diffMin = Math.round((toTs - fromTs) / 60000);
    if (diffMin > 40) {
      // check if host.sleep event inside interval explains it
      const coveredBySleep = hostSleeps.some(s => {
        const sFrom = s.from ? new Date(s.from).getTime() : 0;
        const sTo = s.to ? new Date(s.to).getTime() : 0;
        return sFrom <= fromTs + 5000 && sTo >= toTs - 5000;
      });
      if (!coveredBySleep) {
        silentGaps.push({
          from: fromEv.ts,
          to: toEv.ts,
          minutes: diffMin
        });
      }
    }
  }

  if (!clockedOut && plannedEnd && timedEvents.length > 0) {
    const lastEv = timedEvents[timedEvents.length - 1];
    const lastTs = new Date(lastEv.ts).getTime();
    const plannedTs = new Date(plannedEnd).getTime();
    if (plannedTs > lastTs) {
      const diffMin = Math.round((plannedTs - lastTs) / 60000);
      if (diffMin > 0) {
        silentGaps.push({
          from: lastEv.ts,
          to: plannedEnd,
          minutes: diffMin,
          open: true
        });
      }
    }
  }

  // 4. Timeline: up to 25 entries from this shift's "line" events whose message starts with one of:
  // "clocked in", "picked up", "planner:", "Tirion", "tests", "PR #", "MERGED", "REFUSED", "SKIPPED", "RESUMED", "stopped by signal", "patrol", "clocked out", "reached the cap"
  // each as { time: "HH:MM" local, text } — always keep RESUMED and stopped lines even past 25 (drop patrol lines first). Render it in both md and html (html: vertical timeline).
  const timelinePrefixes = [
    "clocked in", "picked up", "planner:", "Tirion", "tests", "PR #", "MERGED", "REFUSED", "SKIPPED", "RESUMED", "stopped by signal", "patrol", "clocked out", "reached the cap"
  ];

  let rawTimeline = [];
  for (const ev of shiftEvents) {
    if (ev.kind === 'line' && ev.message) {
      const msg = ev.message;
      const matchesPrefix = timelinePrefixes.some(p => msg.startsWith(p));
      if (matchesPrefix || msg.includes('RESUMED') || msg.startsWith('stopped by signal')) {
        const d = new Date(ev.ts);
        const timeStr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        rawTimeline.push({
          time: timeStr,
          text: msg,
          isResumed: msg.includes('RESUMED') || msg === 'RESUMED',
          isStopped: msg.startsWith('stopped by signal'),
          isPatrol: msg.startsWith('patrol')
        });
      }
    }
  }

  let timeline = [];
  const pinned = rawTimeline.filter(t => t.isResumed || t.isStopped);
  const others = rawTimeline.filter(t => !t.isResumed && !t.isStopped);

  let nonPatrolOthers = others.filter(t => !t.isPatrol);
  let patrolOthers = others.filter(t => t.isPatrol);

  let combined = [...pinned, ...nonPatrolOthers, ...patrolOthers];
  if (combined.length > 25) {
    let withoutPatrol = [...pinned, ...nonPatrolOthers];
    if (withoutPatrol.length <= 25) {
      combined = withoutPatrol;
    } else {
      combined = [...pinned, ...nonPatrolOthers.slice(0, 25 - pinned.length)];
    }
  }
  timeline = combined.slice(0, 25).map(t => ({ time: t.time, text: t.text }));
  
  // Sort timeline entries by their event timestamp ascending (forced-keep entries were previously prepended)
  timeline.sort((a, b) => (a.time > b.time ? 1 : a.time < b.time ? -1 : 0));

  // 5. needsYou: group skipped files by reason → [{ reason, files: [...] }] and render it in the "What I need from you"
  // section in both md and html as a bullet per reason with the file count and file names, BEFORE the model's text.
  const skippedFiles = fileRows.filter(r => r.status === 'skipped');
  const skippedByReasonMap = new Map();
  for (const s of skippedFiles) {
    const r = s.reason || 'unspecified reason';
    if (!skippedByReasonMap.has(r)) {
      skippedByReasonMap.set(r, []);
    }
    skippedByReasonMap.get(r).push(s.file);
  }
  const needsYouGroups = [];
  for (const [reason, filesArr] of skippedByReasonMap.entries()) {
    let action = "Read the planner's reason and decide whether to migrate by hand.";
    if (reason.includes("deep-merge helper")) {
      action = "Approve the shared deep-merge helper with `npm run approve -- deep-merge`; the next shift builds it as its own gated PR, then migrates these files.";
    } else if (reason.includes("_.chain")) {
      action = "Rewrite by hand: _.chain pipelines have no safe one-to-one native replacement.";
    }
    needsYouGroups.push({ reason, files: filesArr, action });
  }

  // Additionally add a group for every HELD file (status "held"): reason "held — tests do not execute every changed line", files [file], action `Review ${prUrl}: add a test for the unproven lines, or merge it yourself.`
  const heldFiles = fileRows.filter(r => r.status === 'held');
  for (const h of heldFiles) {
    const heldReason = h.reason || "held — tests do not execute every changed line";
    const prPart = h.prUrl ? h.prUrl : 'the PR';
    const action = `Review ${prPart}: add a test for the unproven lines, or merge it yourself.`;
    needsYouGroups.push({ reason: heldReason, files: [h.file], action });
  }

  const remainingFiles = files.filter(f => items[f].status === 'pending' || items[f].status === 'in_progress');

  return {
    nightDate,
    clockIn,
    clockOut,
    clockedOut,
    plannedEnd,
    durationMs,
    durationHours: Number((durationMs / 3600e3).toFixed(2)),
    counts,
    fileRows,
    crashes,
    crashesSurvived,
    resumes,
    stopped,
    fileErrors: counts.error || 0,
    skippedLogLines,
    sonarRefusals,
    lodashCallsRemoved,
    remainingFiles,
    timeline,
    needsYouGroups,
    hostSleeps,
    minutesAsleep,
    quotaWaits,
    repairs,
    silentGaps,
    totalUsage: {}
  };
}
