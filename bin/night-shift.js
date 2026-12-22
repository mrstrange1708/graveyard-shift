import fs from 'node:fs';
import path from 'node:path';
import util from 'node:util';
import { loadConfig } from '../src/config.js';
import { openLedger, checkpointPath } from '../src/state.js';
import { createLog } from '../src/log.js';
import { survey } from '../src/surveyor.js';
import { createFileRunner } from '../src/file-workflow.js';
import { runShift } from '../src/foreman.js';
import { createProviderFromModel } from '@future-agi/omega-core';
import { run } from '../src/run.js';

async function main() {
  const envPath = path.join(process.cwd(), '.env');
  if (fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }

  if (process.env.GEMINI_API_KEY && !process.env.GOOGLE_API_KEY) {
    process.env.GOOGLE_API_KEY = process.env.GEMINI_API_KEY;
  }

  const { values } = util.parseArgs({
    options: {
      hours: { type: 'string' },
      'max-files': { type: 'string' },
      fresh: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' }
    },
    strict: true
  });
  if (values.help) {
    console.log(`Undertaker — the night shift.

Usage: node bin/night-shift.js [--hours N] [--max-files N] [--fresh]

  --hours N       length of the shift (default SHIFT_HOURS or 6)
  --max-files N   stop taking new files after N (default maxFilesPerNight in the migration file)
  --fresh         archive the ledger and start a new night instead of resuming

Environment (.env, see .env.example): TARGET_DIR, SONAR_TOKEN, GEMINI_API_KEY, optional MIGRATION
(default migration.json), OMEGA_MODEL, TIRION_TIMEOUT_SEC, REPORT_WEBHOOK_URL.
Morning report: node bin/morning-report.js [--runs runs/night-N]   One decision: npm run approve -- <helper>`);
    return;
  }

  const config = loadConfig({});
  const log = createLog({ runsDir: config.runsDir });

  try {
    const pkillRes = await run('pkill', ['-f', '--', `--prompt @${path.resolve(config.stateDir, "prompts")}/`]);
    if (pkillRes.code === 0) {
      log.line('🧹', 'stopped an orphaned Tirion left over from the crash');
    }
  } catch (error) {
    log.event("pkill.unavailable", { message: error.message });
    void error;
  }

  if (values.hours) {
    config.shiftHours = Number(values.hours);
  }
  if (values['max-files']) {
    config.maxFilesPerNight = Number(values['max-files']);
  }

  if (values.fresh) {
    const ledgerFile = path.join(config.stateDir, 'ledger.json');
    if (fs.existsSync(ledgerFile)) {
      const nowVal = new Date();
      const ts = nowVal.toISOString().replace(/[:.]/g, '-');
      const archiveDir = path.join(config.stateDir, 'archive');
      if (!fs.existsSync(archiveDir)) {
        fs.mkdirSync(archiveDir, { recursive: true });
      }
      fs.renameSync(ledgerFile, path.join(archiveDir, `ledger-${ts}.json`));
    }
    const toolJournalDir = process.env.OMEGA_TOOL_JOURNAL_DIR ?? path.resolve(config.stateDir, "tool-journal");
    fs.rmSync(toolJournalDir, { recursive: true, force: true });
  }

  process.env.OMEGA_TOOL_JOURNAL_DIR ??= path.resolve(config.stateDir, "tool-journal");
  log.line("📒", `Omega tool journal: ${process.env.OMEGA_TOOL_JOURNAL_DIR} — finished steps replay, never repeat`);

  const ledger = openLedger(config.stateDir);
  const model = createProviderFromModel(config.plannerModel, { providerDefaults: false });

  const deps = {
    config,
    ledger,
    log,
    tirion: await import('../src/tirion.js'),
    git: await import('../src/git.js'),
    inspector: await import('../src/inspector.js'),
    gatekeeper: await import('../src/gatekeeper.js'),
    readFile: (f) => fs.promises.readFile(path.join(config.targetDir, f), 'utf8')
  };

  const makeRunner = (file) => createFileRunner({
    deps,
    model,
    checkpointFile: checkpointPath(config.stateDir, file)
  });

  const readCheckpoint = (file) => {
    const cpPath = checkpointPath(config.stateDir, file);
    if (fs.existsSync(cpPath)) {
      try {
        return JSON.parse(fs.readFileSync(cpPath, 'utf8'));
      } catch {
        return null;
      }
    }
    return null;
  };

  const removeCheckpoint = (file) => {
    const cpPath = checkpointPath(config.stateDir, file);
    fs.rmSync(cpPath, { force: true });
  };

  const report = async () => {
    try {
      const m = await import('../src/reporter.js');
      await m.writeMorningReport({ config, ledger, log, model });
    } catch (e) {
      log.line('📝', `morning report not available yet: ${e.message}`);
    }
  };

  process.on('SIGINT', () => {
    log.line('🛑', 'stopped by signal — progress is saved, next start resumes');
    process.exit(130);
  });
  process.on('SIGTERM', () => {
    log.line('🛑', 'stopped by signal — progress is saved, next start resumes');
    process.exit(130);
  });

  await runShift({
    config,
    ledger,
    log,
    survey: (c) => survey(c),
    makeRunner,
    report,
    readCheckpoint,
    removeCheckpoint,
    syncBase: () => deps.git.syncBase(config.targetDir, config.baseBranch)
  });
}

main().catch(err => {
  // a configuration mistake gets one readable line; anything else keeps its stack for debugging
  console.error(/required|not found|Unknown option/.test(err.message) ? `night-shift: ${err.message} (try --help)` : err);
  process.exit(1);
});
