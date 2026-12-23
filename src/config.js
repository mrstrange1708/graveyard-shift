import fs from 'node:fs';
import path from 'node:path';

export function loadConfig({ env = process.env, cwd = process.cwd() } = {}) {
  if (!env.TARGET_DIR) {
    throw new Error('TARGET_DIR is required');
  }

  const targetDir = path.resolve(cwd, env.TARGET_DIR);
  const migrationPath = path.resolve(cwd, env.MIGRATION || 'migration.json');
  
  if (!fs.existsSync(migrationPath)) {
    throw new Error(`Migration config not found at ${migrationPath}`);
  }

  const migration = JSON.parse(fs.readFileSync(migrationPath, 'utf8'));

  return {
    subject: 'the old API',
    ...migration,
    targetDir,
    stateDir: 'state',
    runsDir: 'runs',
    sonarToken: env.SONAR_TOKEN,
    sonarUrl: env.SONAR_URL || 'https://sonarcloud.io',
    plannerModel: env.OMEGA_MODEL || 'google:gemini-3.5-flash-lite',
    tirionBin: env.TIRION_BIN || 'tirion',
    tirionTimeoutSec: Number(env.TIRION_TIMEOUT_SEC || 900),
    shiftHours: Number(env.SHIFT_HOURS || 6),
    webhookUrl: env.REPORT_WEBHOOK_URL || '',
    // REPORT_VOICE: 1 or say = macOS voice, kokoro = local Kokoro voice; empty = no voice note
    voiceNote: voiceEngine(env.REPORT_VOICE)
  };
}

function voiceEngine(value) {
  if (!value) return null;
  return value === 'kokoro' ? 'kokoro' : 'say';
}
