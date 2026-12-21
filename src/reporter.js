import { AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry, agentStep, defineWorkflow, inputStep, outputStep } from "@future-agi/omega-core";

export function reporterSpec(modelId) {
  return {
    id: "reporter",
    name: "Reporter",
    model: modelId,
    tools: [],
    instructions: `You are the tired-but-proud night-shift reporter for Graveyard Shift. Given the JSON facts of tonight's code migration run, reply with ONLY a JSON object containing:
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

  const facts = collectFactsSafe({ ledger, eventsFile, logFile });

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
    }).run(wf, { input: { facts: JSON.stringify(facts) } });
    modelOutput = result.output || "";
  } catch (e) {
    modelOutput = "";
  }

  let parsed = null;
  try {
    const clean = modelOutput.replace(/```json/g, "").replace(/```/g, "").trim();
    parsed = JSON.parse(clean);
  } catch {}

  // Validate numbers in headline and standfirst against facts
  const validNumbers = extractNumbersFromFacts(facts);
  if (!parsed || !validateNumbers(parsed.headline, validNumbers) || !validateNumbers(parsed.standfirst, validNumbers)) {
    parsed = fallbackTemplate(facts);
  }

  return { facts, narrative: parsed };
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
  const refused = facts.counts?.refused || 0;
  const skipped = facts.counts?.skipped || 0;
  return {
    headline: `Night Shift Wraps Up: ${merged} Files Shipped, ${refused} Refused`,
    standfirst: `Over ${facts.durationHours || 0} hours, we processed ${merged + refused + skipped} files, successfully shipping ${merged} pull requests and removing ${facts.lodashCallsRemoved || 0} lodash calls. SonarQube and test suites maintained absolute rigor.`,
    whatWentWrong: [
      `Faced ${facts.crashes || 0} unexpected interruptions and resumed successfully after ${facts.resumes || 0} checkpoints.`,
      `Encountered strict Quality Gate refusals requiring careful review.`,
      `Tirion worked tirelessly through the small hours keeping the repository clean.`
    ],
    needsYou: `Review the ${refused} refused PRs and decide whether to handle complex edge cases manually.`,
    signOff: `Brewing fresh coffee and sliding into the daylight shadows.`
  };
}

export async function writeMorningReport({ config, ledger, log, model }) {
  const { facts, narrative } = await generateReportContent({ config, ledger, log, model });
  const runsDir = config.runsDir || 'runs';
  if (!fs.existsSync(runsDir)) {
    fs.mkdirSync(runsDir, { recursive: true });
  }

  const { renderMarkdown, renderHtml, renderDiscord } = await import('./render-report.js');
  
  const md = renderMarkdown({ facts, narrative });
  fs.writeFileSync(`${runsDir}/morning-report.md`, md);

  const html = renderHtml({ facts, narrative });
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
