import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { collectFacts } from "../src/report-facts.js";
import { renderHtml, renderMarkdown } from "../src/render-report.js";
import { reporterSpec, writeMorningReport } from "../src/reporter.js";
import { liveOrScripted } from "@future-agi/omega-core/testing";

test("collectFacts processes ledger and events", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gs-report-"));
  const runsDir = path.join(dir, "runs");
  fs.mkdirSync(runsDir, { recursive: true });

  const eventsFile = path.join(runsDir, "events.jsonl");
  const logFile = path.join(runsDir, "night-shift-2026-12-21.log");

  fs.writeFileSync(eventsFile, JSON.stringify({ ts: "2026-12-21T10:00:00Z", kind: "shift.start" }) + "\n");
  fs.writeFileSync(eventsFile, JSON.stringify({ ts: "2026-12-21T12:00:00Z", kind: "shift.end" }) + "\n", { flag: "a" });
  fs.writeFileSync(logFile, "[10:05:00] 🔁 RESUMED file.js\n");

  const ledger = {
    data: {
      night: "2026-12-21",
      startedAt: "2026-12-21T10:00:00Z",
      items: {
        "lib/foo.js": { status: "merged", calls: 3, prUrl: "https://github.com/o/r/pull/1", durationMs: 5000, attempts: 1 },
        "lib/bar.js": { status: "refused", reason: "Issues:\n- [BLOCKER] rule 1 line 10: bug", prUrl: "https://github.com/o/r/pull/2", attempts: 2 }
      }
    }
  };

  const facts = collectFacts({ ledger, eventsFile, logFile });
  assert.equal(facts.nightDate, "2026-12-21");
  assert.equal(facts.counts.merged, 1);
  assert.equal(facts.counts.refused, 1);
  assert.equal(facts.lodashCallsRemoved, 3);
  assert.equal(facts.resumes, 1);
  assert.equal(facts.minutesAsleep, 0);
  assert.equal(facts.sonarRefusals.length, 1);
});

test("collectFacts collects hostSleeps and minutesAsleep", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gs-report-"));
  const runsDir = path.join(dir, "runs");
  fs.mkdirSync(runsDir, { recursive: true });

  const eventsFile = path.join(runsDir, "events.jsonl");
  const logFile = path.join(runsDir, "night-shift-2026-12-21.log");

  fs.writeFileSync(eventsFile, JSON.stringify({ ts: "2026-12-21T10:00:00Z", kind: "shift.start" }) + "\n");
  fs.writeFileSync(eventsFile, JSON.stringify({ ts: "2026-12-21T10:30:00Z", kind: "host.sleep", minutes: 30, from: "2026-12-21T10:00:00Z", to: "2026-12-21T10:30:00Z" }) + "\n", { flag: "a" });
  fs.writeFileSync(eventsFile, JSON.stringify({ ts: "2026-12-21T12:00:00Z", kind: "shift.end" }) + "\n", { flag: "a" });

  const ledger = { data: { items: {} } };
  const facts = collectFacts({ ledger, eventsFile, logFile });
  assert.equal(facts.minutesAsleep, 30);
  assert.equal(facts.hostSleeps.length, 1);
  assert.equal(facts.hostSleeps[0].minutes, 30);
});

test("collectFacts scopes to latest shift, counts crashesSurvived and handles resume / stopped by signal", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gs-report-"));
  const runsDir = path.join(dir, "runs");
  fs.mkdirSync(runsDir, { recursive: true });

  const eventsFile = path.join(runsDir, "events.jsonl");
  const logFile = path.join(runsDir, "night-shift-2026-12-21.log");

  // Two shifts in one events file -> only second counted
  const events = [
    { ts: "2026-12-21T08:00:00Z", kind: "shift.start" },
    { ts: "2026-12-21T09:00:00Z", kind: "shift.end" },
    { ts: "2026-12-21T10:00:00Z", kind: "shift.start" },
    { ts: "2026-12-21T10:05:00Z", kind: "resume", file: "a.js" },
    { ts: "2026-12-21T10:06:00Z", kind: "line", message: "stopped by signal — progress is saved" },
    { ts: "2026-12-21T10:07:00Z", kind: "line", message: "💥 file error" },
    { ts: "2026-12-21T12:00:00Z", kind: "shift.end" }
  ];
  fs.writeFileSync(eventsFile, events.map(e => JSON.stringify(e)).join("\n") + "\n");
  fs.writeFileSync(logFile, "test log\n");

  const ledger = {
    data: {
      night: "2026-12-21",
      startedAt: "2026-12-21T10:00:00Z",
      items: {
        "a.js": { status: "error", attempts: 1 }
      }
    }
  };

  const facts = collectFacts({ ledger, eventsFile, logFile });
  assert.equal(facts.crashesSurvived, 1);
  assert.equal(facts.stopped, 1);
  assert.equal(facts.fileErrors, 1); // 💥 counted as file error, not crash
});

test("renderMarkdown and renderHtml escape HTML and include every file row", () => {
  const facts = {
    nightDate: "2026-12-21",
    clockIn: "10:00:00Z",
    clockOut: "12:00:00Z",
    durationHours: 2,
    counts: { merged: 1, refused: 1, skipped: 0, error: 0 },
    fileRows: [
      { file: "lib/foo.js&<>\x27\"", status: "merged", prUrl: "https://github.com/o/r/pull/1", prNumber: 1, durationMs: 5000, functions: ["has", "get"], repaired: true },
      { file: "lib/bar.js", status: "refused", reason: "bad" },
      { file: "lib/baz.js", status: "skipped", reason: "needs human approval" }
    ],
    sonarRefusals: [{ file: "lib/bar.js", rule: "rule1", message: "bad", prUrl: "" }],
    lodashCallsRemoved: 3,
    crashes: 0,
    resumes: 0,
    needsYouGroups: [{ reason: "needs human approval", files: ["lib/baz.js"] }],
    timeline: [{ time: "10:00", text: "clocked in" }]
  };

  const narrative = {
    headline: "Great Night Shift <script>",
    standfirst: "Shipped 1 file and refused 1 file successfully.",
    whatWentWrong: ["Encountered strict sonar rules."],
    needsYou: "Review refused PRs.",
    signOff: "Resting well."
  };

  const md = renderMarkdown({ facts, narrative });
  assert.ok(md.includes("lib/foo.js"));
  assert.ok(md.includes("PR #1"));
  assert.ok(md.includes("lodash: has, get"));
  assert.ok(md.includes("repaired"));
  assert.ok(md.includes("needs human approval"));

  const html = renderHtml({ facts, narrative });
  assert.ok(html.includes("&lt;script&gt;") || !html.includes("<script>"));
  assert.ok(html.includes("lib/foo.js"));
  assert.ok(html.includes("lib/bar.js"));
  assert.ok(html.includes("needs human approval"));
});

test("reporter falls back to template when scripted model invents a number", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gs-report-"));
  const runsDir = path.join(dir, "runs");
  fs.mkdirSync(runsDir, { recursive: true });

  const config = { runsDir, webhookUrl: "" };
  const ledger = {
    data: {
      night: "2026-12-21",
      startedAt: "2026-12-21T10:00:00Z",
      items: {
        "lib/foo.js": { status: "merged", calls: 2, attempts: 1 }
      }
    }
  };
  const log = { line() {}, event() {} };

  // Scripted model invents number 999 which is not in facts
  const badHeadline = "Night 999 Shipped 999 files successfully";
  const badStandfirst = "We shipped 999 items.";
  const validJson = JSON.stringify({
    headline: badHeadline,
    standfirst: badStandfirst,
    whatWentWrong: ["none"],
    needsYou: "none",
    signOff: "bye"
  });

  const model = liveOrScripted({
    scripted: { id: "scripted-reporter", turns: [() => ({ content: validJson })] },
    maxCalls: 5
  });

  await writeMorningReport({ config, ledger, log, model });

  const reportMd = fs.readFileSync(path.join(runsDir, "morning-report.md"), "utf8");
  // Should have fallen back to template because 999 is invalid
  assert.ok(!reportMd.includes("999"));
});
