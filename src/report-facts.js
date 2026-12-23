import fs from 'node:fs';
import path from 'node:path';

export function collectFacts({ ledger, eventsFile, logFile, subject = 'lodash' }) {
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
      const ev = JSON.parse(l);
      // the reporter's own lines are not part of the night (re-rendering a report must not extend it)
      if (!/^(generated|posted) morning report|^failed to post morning report|^reporter model unavailable|^recorded the morning briefing|^no voice note/.test(ev.message ?? '')) events.push(ev);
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

  const decisions = collectDecisions(shiftEvents, items);
  // a fresh shift's ledger lists every file that still used the old API at clock-in, so what is not merged is still on it
  const stillUsing = files.length ? files.filter(f => items[f].status !== 'merged').length : lastStillUsing(shiftEvents);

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
  const proofs = mergeProofs(shiftEvents);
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
      proof: item.prNumber ? proofs.get(item.prNumber) ?? null : null,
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

  // 4. Timeline: the milestones of this shift, oldest first, identical consecutive lines collapsed ("×N").
  const timeline = buildTimeline(shiftEvents);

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
    workedMinutes: workedMinutes(shiftEvents),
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
    subject,
    decisions,
    stillUsing,
    totalUsage: {}
  };
}

// The human decisions of this shift: approval → helper PR → files re-queued → how many of those merged.
function collectDecisions(shiftEvents, items) {
  const approvals = shiftEvents.filter(ev => ev.kind === 'approval');
  const requeuedFiles = shiftEvents.filter(ev => ev.kind === 'helper.requeue' && Array.isArray(ev.files)).flatMap(ev => ev.files);
  return [...new Set(approvals.map(ev => ev.name))].map(name => {
    const prefix = `merging helper ${name} PR #`;
    const mergeLine = shiftEvents.find(ev => ev.kind === 'line' && ev.message?.startsWith(prefix));
    const helperPr = mergeLine ? Number.parseInt(mergeLine.message.slice(prefix.length), 10) : null;
    const requeue = shiftEvents.find(ev => ev.kind === 'helper.requeue');
    return {
      name,
      approvedAt: approvals.find(ev => ev.name === name).ts,
      helperPr: Number.isNaN(helperPr) ? null : helperPr,
      builds: helperBuilds(shiftEvents, name),
      noticedAfterMin: mergeLine && requeue ? Math.round((Date.parse(requeue.ts) - Date.parse(mergeLine.ts)) / 60000) : null,
      requeued: requeuedFiles.length,
      mergedAfter: requeuedFiles.filter(f => items[f]?.status === 'merged').length
    };
  });
}

// Each approval starts one helper build; a build either ends in the helper's merge or is thrown away.
function helperBuilds(shiftEvents, name) {
  const starts = [];
  shiftEvents.forEach((ev, i) => { if (ev.kind === 'approval' && ev.name === name) starts.push(i); });
  return starts.map((start, n) => {
    const lines = shiftEvents.slice(start, starts[n + 1] ?? shiftEvents.length)
      .filter(ev => ev.kind === 'line').map(ev => ev.message ?? '');
    if (lines.some(m => m.startsWith(`merging helper ${name} PR #`))) return { ok: true };
    return { ok: false, why: buildFailure(lines) };
  });
}

function buildFailure(lines) {
  const contract = lines.map(m => /contract: (\d+)\/(\d+) cases agree with (.+)$/.exec(m)).filter(Boolean).at(-1);
  if (contract && contract[1] !== contract[2]) {
    return `disagreed with ${contract[3]} on ${contract[2] - contract[1]} of ${contract[2]} contract cases`;
  }
  const unproven = lines.map(m => /unproven lines \[([\d,]+)\]/.exec(m)).filter(Boolean).at(-1);
  if (unproven) return `left ${unproven[1].split(",").length} lines the tests never ran`;
  return 'did not pass its checks';
}

// "MERGED PR #15 — proof 2/2 lines" → 15 → { covered: 2, total: 2 }
function mergeProofs(shiftEvents) {
  const proofs = new Map();
  for (const ev of shiftEvents) {
    const m = /^MERGED PR #(\d+) — proof (\d+)\/(\d+) lines/.exec(ev.kind === 'line' ? ev.message ?? '' : '');
    if (m) proofs.set(Number(m[1]), { covered: Number(m[2]), total: Number(m[3]) });
  }
  return proofs;
}

function lastStillUsing(shiftEvents) {
  const lines = shiftEvents.filter(ev => ev.kind === 'line' && /^surveyor: \d+ files still use/.test(ev.message ?? ''));
  return lines.length ? Number.parseInt(lines.at(-1).message.slice('surveyor: '.length), 10) : null;
}

const MILESTONES = ["clocked in", "human approved", "merging helper", "refusing helper", "the approved", "MERGED",
  "REFUSED", "HELD", "SKIPPED", "RESUMED", "stopped by signal", "model provider busy", "the computer was asleep",
  "reached the cap", "3 failures", "clocked out"];

function hhmm(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function buildTimeline(shiftEvents, limit = 30) {
  const entries = [];
  if (shiftEvents[0]?.kind === 'shift.start') entries.push({ time: hhmm(shiftEvents[0].ts), message: 'clocked in', count: 1 });
  for (const ev of shiftEvents) {
    const msg = ev.kind === 'line' ? ev.message ?? '' : '';
    if (!MILESTONES.some(m => msg.startsWith(m))) continue;
    const last = entries.at(-1);
    if (last && last.message === msg) {
      last.count++;
    } else {
      entries.push({ time: hhmm(ev.ts), message: msg, count: 1 });
    }
  }
  // keep the newest entries when there are too many, but always keep the clock-in line
  const kept = entries.length > limit ? [entries[0], ...entries.slice(-(limit - 1))] : entries;
  return kept.map(e => ({ time: e.time, text: e.count > 1 ? `${e.message} (×${e.count})` : e.message }));
}

// Minutes from the first file picked up to the last file decided; the rest of the shift was patrol (or sleep).
function workedMinutes(shiftEvents) {
  const at = (re) => shiftEvents.filter(ev => ev.kind === 'line' && re.test(ev.message ?? '')).map(ev => Date.parse(ev.ts));
  const starts = at(/^picked up /);
  const ends = at(/^(MERGED|REFUSED|SKIPPED|HELD)/);
  if (!starts.length || !ends.length) return 0;
  return Math.max(0, Math.round((Math.max(...ends) - Math.min(...starts)) / 60000));
}
