#!/usr/bin/env node
import { writeFileSync, readFileSync } from 'node:fs';

const exitCode = Number(process.env.FAKE_TIRION_EXIT || 0);

if (exitCode === 75 && process.env.FAKE_TIRION_COUNTER) {
  try {
    const count = Number.parseInt(readFileSync(process.env.FAKE_TIRION_COUNTER, 'utf8') || '0', 10);
    if (count === 0) {
      writeFileSync(process.env.FAKE_TIRION_COUNTER, '1');
      process.stderr.write('retryable failure\n');
      process.exit(75);
    }
  } catch (e) {}
}

process.stderr.write((process.env.SONAR_TOKEN ?? 'none') + '\n');
process.stdout.write('{"outcome":{"status":"completed"},"final_text":"done","session_id":"s1","usage":{}}\n');
process.exit(0);
