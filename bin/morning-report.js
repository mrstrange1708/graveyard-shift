import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { openLedger } from '../src/state.js';
import { createLog } from '../src/log.js';
import { createProviderFromModel } from '@future-agi/omega-core';
import { writeMorningReport } from '../src/reporter.js';

async function main() {
  const envPath = path.join(process.cwd(), '.env');
  if (fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
  if (process.env.GEMINI_API_KEY && !process.env.GOOGLE_API_KEY) {
    process.env.GOOGLE_API_KEY = process.env.GEMINI_API_KEY;
  }

  const config = loadConfig({});
  // accept an optional `--runs <dir>` argument that overrides config.runsDir (so an archived night like runs/night-1 can be reported). Outputs land in that dir.
  const args = process.argv.slice(2);
  let runsOverride = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--runs' && args[i + 1]) {
      runsOverride = args[i + 1];
      break;
    }
  }
  if (args.includes('--voice')) config.voiceNote = 'say';
  if (args.includes('--voice=kokoro')) config.voiceNote = 'kokoro';
  if (runsOverride) {
    config.runsDir = runsOverride;
  }

  const log = createLog({ runsDir: config.runsDir });
  // an archived night keeps its own ledger.json next to its logs
  const ledgerDir = fs.existsSync(path.join(config.runsDir, 'ledger.json')) ? config.runsDir : config.stateDir;
  const ledger = openLedger(ledgerDir);
  const model = createProviderFromModel(config.plannerModel, { providerDefaults: false });

  await writeMorningReport({ config, ledger, log, model });
  console.log('Morning report generated successfully.');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
