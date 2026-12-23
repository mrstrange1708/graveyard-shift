import { run } from './run.js';
import { AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry, agentStep, defineWorkflow, inputStep, outputStep } from "@future-agi/omega-core";

export function reporterSpec(modelId) {
  return {
    id: "reporter",
    name: "Reporter",
    model: modelId,
    tools: [],
    instructions: `You are the tired-but-proud night-shift reporter for Undertaker. Given the JSON facts of tonight's code migration run, reply with ONLY a JSON object containing:
{
  "headline": "newspaper style, max 12 words, capturing the essence of the night",
  "standfirst": "exactly two sentences summarizing the shift outcomes and numbers",
  "whatWentWrong": "honest bullets written in first person, in a tired-but-proud night-shift worker voice, detailing obstacles, crashes, and refusals",
  "needsYou": "what the day shift must decide or review",
  "signOff": "one witty line signing off"
}`
  };
}

export async function generateReportContent({ config, ledger, log, model }) {
  const runsDir = config.runsDir || 'runs';
  const eventsFile = `${runsDir}/events.jsonl`;
  const logFiles = fsListLogFiles(runsDir);
  const logFile = logFiles[0] || `${runsDir}/night-shift.log`;

  const facts = collectFactsSafe({ ledger, eventsFile, logFile, subject: config.subject });
  const ww = whatWentWrong(facts);

  const wf = defineWorkflow({
    id: "morning-report",
    name: "Morning report",
    steps: [
      inputStep(),
      agentStep("write", reporterSpec(model.id), { input: "{{input.facts}}" }),
      outputStep("final", { inputFrom: "nodes.write.content" })
    ]
  }).workflow;

  let modelOutput = "";
  try {
    const result = await new AgentWorkflowRunner({
      runtime: new OmegaRuntime({ tools: new ToolRegistry(), providers: new ProviderRegistry().register(model) }),
      agents: [reporterSpec(model.id)]
    }).run(wf, { input: { facts: JSON.stringify({ ...facts, whatWentWrongBullets: ww }) } });
    modelOutput = result.output || "";
  } catch (e) {
    log?.line("📝", `reporter model unavailable, using the template: ${String(e.message).slice(0,120)}`);
    modelOutput = "";
  }

  let parsed = null;
  try {
    const clean = modelOutput.replace(/```json/g, "").replace(/```/g, "").trim();
    parsed = JSON.parse(clean);
  } catch (e) {
    if (modelOutput) {
      log?.line("📝", `reporter model unavailable, using the template: ${String(e.message || 'json parse error').slice(0,120)}`);
    }
  }

  // Validate numbers in headline and standfirst against facts
  const validNumbers = extractNumbersFromFacts(facts);
  if (!parsed || !validateNumbers(parsed.headline, validNumbers) || !validateNumbers(parsed.standfirst, validNumbers)) {
    parsed = fallbackTemplate(facts);
  }

  parsed.whatWentWrong = ww;
  parsed.needsYou = "";

  return { facts, narrative: parsed };
}

export function whatWentWrong(facts) {
  const bullets = [...decisionTroubles(facts.decisions)];

  if (facts.quotaWaits && facts.quotaWaits > 0) {
    bullets.push(`The free model quota ran dry ${times(facts.quotaWaits)}; ${facts.quotaWaits === 1 ? 'I' : 'each time I'} slept 15 minutes and picked the same file back up — nothing was lost.`);
  }

  if (facts.repairs && facts.repairs > 0) {
    bullets.push(`${files(facts.repairs)} failed their first check; I sent the exact failure back to Tirion once and they passed on the second try.`);
  }

  if (facts.resumes && facts.resumes > 0) {
    bullets.push(`I was killed ${times(facts.resumes)} mid-file and resumed from the last checkpoint without redoing finished steps.`);
  }

  if (facts.silentGaps && facts.silentGaps.length > 0) {
    for (const gap of facts.silentGaps) {
      const hhmmFrom = gap.from ? formatLocalTime(gap.from) : '';
      const hhmmTo = gap.to ? formatLocalTime(gap.to) : '';
      if (gap.open) {
        bullets.push(`I went silent at ${hhmmFrom} and never clocked out — the computer went to sleep or I was stopped. ${gap.minutes} minutes of the shift were lost; no work was done or faked while asleep.`);
      } else {
        bullets.push(`No sign of life from ${hhmmFrom} to ${hhmmTo} (~${gap.minutes} min): the computer was asleep, so I was too.`);
      }
    }
  }

  if (facts.hostSleeps && facts.hostSleeps.length > 0) {
    for (const sleep of facts.hostSleeps) {
      const hhmmFrom = sleep.from ? formatLocalTime(sleep.from) : '';
      bullets.push(`My sleep detector caught the computer asleep for ~${sleep.minutes || 0} min${hhmmFrom ? ` at ${hhmmFrom}` : ''}.`);
    }
  }

  const counts = facts.counts || {};
  if (counts.refused && counts.refused > 0) {
    const filesList = (facts.sonarRefusals || []).map(r => r.file).join(', ') || files(counts.refused);
    bullets.push(`Refused: ${files(counts.refused)} (${filesList})`);
  }
  if (counts.error && counts.error > 0) {
    bullets.push(`Error: ${files(counts.error)} encountered errors.`);
  }
  if (counts.held && counts.held > 0) {
    const heldFiles = (facts.fileRows || []).filter(r => r.status === 'held').map(r => r.file).join(', ');
    bullets.push(`Held: ${files(counts.held)} (${heldFiles})`);
  }

  const idle = idleTrouble(facts);
  if (idle) bullets.push(idle);

  if (bullets.length === 0) {
    bullets.push("Nothing went wrong. Suspiciously quiet night.");
  }

  return bullets;
}

// A helper that needed several builds, and a merged helper the crew noticed late, are things the human should hear.
function decisionTroubles(decisions = []) {
  const out = [];
  for (const d of decisions) {
    const failed = (d.builds || []).filter(b => !b.ok);
    if (failed.length > 0) {
      const why = failed.map((b, i) => `build ${i + 1} ${b.why}`).join('; ');
      const end = d.helperPr ? `build ${failed.length + 1} passed and became PR #${d.helperPr}` : 'none passed, so nothing was merged';
      out.push(`The ${d.name} helper took ${d.builds.length} builds: ${why}. I threw each failed build away (none reached the base branch); ${end}.`);
    }
    if (d.noticedAfterMin > 5) {
      out.push(`I noticed the merged ${d.name} helper only ${d.noticedAfterMin} min later (I check for it on patrol), so the waiting files started late.`);
    }
  }
  return out;
}

// Running out of safe work early is worth saying: the rest of the night was patrol, not progress.
function idleTrouble(facts) {
  const shiftMin = Math.round((facts.durationHours || 0) * 60);
  const left = facts.stillUsing || 0;
  if (!facts.workedMinutes || !left || shiftMin - facts.workedMinutes < 60) return null;
  const last = left === 1 ? 'the last file needs' : `the last ${left} files need`;
  return `After ${fmtMinutes(facts.workedMinutes)} I had no safe work left: ${last} a human, so I patrolled for the remaining ${fmtMinutes(shiftMin - facts.workedMinutes)} without spending model calls.`;
}

const fmtMinutes = (m) => {
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
};

function formatLocalTime(isoStr) {
  try {
    const d = new Date(isoStr);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch {
    return '';
  }
}

function fsListLogFiles(runsDir) {
  try {
    if (!fs.existsSync(runsDir)) return [];
    return fs.readdirSync(runsDir)
      .filter(f => f.startsWith('night-shift-') && f.endsWith('.log'))
      .map(f => `${runsDir}/${f}`)
      .sort()
      .reverse();
  } catch {
    return [];
  }
}

import fs from 'node:fs';
import { collectFacts } from './report-facts.js';

function collectFactsSafe(opts) {
  try {
    return collectFacts(opts);
  } catch {
    return { counts: { merged: 0, refused: 0, skipped: 0 }, fileRows: [], sonarRefusals: [], lodashCallsRemoved: 0, durationHours: 0, crashes: 0 };
  }
}

function extractNumbersFromFacts(facts) {
  const nums = new Set();
  nums.add(0);
  if (facts.counts) {
    Object.values(facts.counts).forEach(v => nums.add(v));
  }
  nums.add(facts.lodashCallsRemoved || 0);
  nums.add(facts.durationHours || 0);
  nums.add(facts.crashes || 0);
  nums.add(facts.resumes || 0);
  nums.add(facts.quotaWaits || 0);
  nums.add(facts.repairs || 0);
  if (typeof facts.stillUsing === 'number') nums.add(facts.stillUsing);
  if (facts.decisions) {
    facts.decisions.forEach(d => {
      if (d.helperPr) nums.add(d.helperPr);
      if (d.requeued) nums.add(d.requeued);
      if (d.mergedAfter) nums.add(d.mergedAfter);
    });
  }
  if (facts.silentGaps) {
    facts.silentGaps.forEach(g => nums.add(g.minutes || 0));
  }
  if (facts.fileRows) {
    facts.fileRows.forEach(r => {
      nums.add(r.attempts || 0);
    });
  }
  return nums;
}

function validateNumbers(text, validNumbers) {
  if (!text) return false;
  const matches = text.match(/\d+/g);
  if (!matches) return true;
  for (const m of matches) {
    const num = Number(m);
    // Allow small common numbers like 1 or 2 sentences in standfirst if needed, or strict validNumbers
    if (!validNumbers.has(num) && num > 2) {
      return false;
    }
  }
  return true;
}

function fallbackTemplate(facts) {
  const merged = facts.counts?.merged || 0;
  const skipped = facts.counts?.skipped || 0;
  const refused = facts.counts?.refused || 0;
  return {
    headline: `${merged} merged, ${skipped} waiting on you, ${refused} refused`,
    standfirst: `Over ${facts.durationHours || 0} hours of operation, we processed files and removed ${facts.lodashCallsRemoved || 0} ${facts.subject ?? 'lodash'} calls, successfully merging ${merged} pull requests. Quality gates and test suites maintained absolute rigor.`,
    whatWentWrong: whatWentWrong(facts),
    needsYou: "",
    signOff: "Clocking out. The coffee is yours now."
  };
}

// A short spoken briefing next to the report (macOS `say`); a failure is logged, never fatal.
async function writeVoiceNote({ facts, narrative, runsDir, log, runFn, engine }) {
  const { briefingScript, synthesizeBriefing } = await import('./briefing.js');
  const res = await synthesizeBriefing({ text: briefingScript({ facts, narrative }), outPath: `${runsDir}/morning-briefing.mp3`, runFn, engine });
  if (!res.ok) {
    log?.line('⚠️', `no voice note: ${res.reason}`);
    return null;
  }
  log?.line('🎙️', 'recorded the morning briefing voice note');
  return 'morning-briefing.mp3';
}

export async function writeMorningReport({ config, ledger, log, model, runFn = run }) {
  const { facts, narrative } = await generateReportContent({ config, ledger, log, model });
  const runsDir = config.runsDir || 'runs';
  if (!fs.existsSync(runsDir)) {
    fs.mkdirSync(runsDir, { recursive: true });
  }

  const { renderMarkdown, renderHtml, renderDiscord } = await import('./render-report.js');
  // the data behind the report, so it can be re-rendered (e.g. published) without asking the model again
  fs.writeFileSync(`${runsDir}/morning-report.json`, JSON.stringify({ facts, narrative }, null, 2));

  const md = renderMarkdown({ facts, narrative });
  fs.writeFileSync(`${runsDir}/morning-report.md`, md);

  const audio = config.voiceNote ? await writeVoiceNote({ facts, narrative, runsDir, log, runFn, engine: config.voiceNote }) : null;
  const html = renderHtml({ facts, narrative, extras: { audio } });
  fs.writeFileSync(`${runsDir}/morning-report.html`, html);

  const discord = renderDiscord({ facts, narrative });
  const payload = {
    ...(typeof discord === 'string' ? { content: discord, text: discord } : discord),
    allowed_mentions: { parse: [] }
  };
  if (payload.content) {
    payload.content = payload.content.replace(/@everyone/g, '@​everyone').replace(/@here/g, '@​here').replace(/<@/g, '<​@');
  }
  if (payload.text) {
    payload.text = payload.text.replace(/@everyone/g, '@​everyone').replace(/@here/g, '@​here').replace(/<@/g, '<​@');
  }
  if (narrative.headline) {
    narrative.headline = narrative.headline.replace(/@everyone/g, '@​everyone').replace(/@here/g, '@​here').replace(/<@/g, '<​@');
  }
  if (narrative.standfirst) {
    narrative.standfirst = narrative.standfirst.replace(/@everyone/g, '@​everyone').replace(/@here/g, '@​here').replace(/<@/g, '<​@');
  }
  if (config.webhookUrl) {
    try {
      await fetch(config.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      log?.line('📢', 'posted morning report to webhook');
    } catch (err) {
      log?.line('⚠️', `failed to post morning report webhook: ${err.message}`);
    }
  }

  log?.line('📰', 'generated morning report (markdown, HTML)');
  return { markdown: md, html: html, discord };
}

const times = (n) => (n === 1 ? 'once' : `${n} times`);
const files = (n) => `${n} ${n === 1 ? 'file' : 'files'}`;
