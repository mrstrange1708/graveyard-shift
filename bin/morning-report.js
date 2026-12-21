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
  const log = createLog({ runsDir: config.runsDir });
  const ledger = openLedger(config.stateDir);
  const model = createProviderFromModel(config.plannerModel, { providerDefaults: false });

  await writeMorningReport({ config, ledger, log, model });
  console.log('Morning report generated successfully.');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
