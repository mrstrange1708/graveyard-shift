import fs from 'node:fs';
import path from 'node:path';
import util from 'node:util';
import { loadConfig } from '../src/config.js';
import { approve } from '../src/approvals.js';
import { buildHelper } from '../src/helper-builder.js';
import { createLog } from '../src/log.js';

async function main() {
  const envPath = path.join(process.cwd(), '.env');
  if (fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }

  if (process.env.GEMINI_API_KEY && !process.env.GOOGLE_API_KEY) {
    process.env.GOOGLE_API_KEY = process.env.GEMINI_API_KEY;
  }

  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error('Usage: node bin/approve.js <helper-name>');
    process.exit(1);
  }

  const helperName = args[0];
  const config = loadConfig({});

  if (!config.helpers || !config.helpers[helperName]) {
    console.error(`Error: Helper "${helperName}" not found in migration.json helpers config.`);
    process.exit(1);
  }

  const log = createLog({ runsDir: config.runsDir });

  // 1. record approval
  approve(config.stateDir, helperName);
  log.line('✍️', `human approved the ${helperName} helper`);
  log.event('approval', { name: helperName });

  // 2. build deps
  const deps = {
    log,
    git: await import('../src/git.js'),
    tirion: await import('../src/tirion.js'),
    inspector: await import('../src/proof.js'), // buildHelper needs proveChange, which lives in proof.js
    gatekeeper: await import('../src/gatekeeper.js'),
    fileExists: (p) => fs.existsSync(p)
  };

  try {
    const result = await buildHelper({ name: helperName, config, deps });
    console.log(JSON.stringify(result, null, 2));
    if (result.status === 'refused') {
      process.exit(1);
    }
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
