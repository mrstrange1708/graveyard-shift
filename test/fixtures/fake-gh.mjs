#!/usr/bin/env node
import { appendFileSync } from 'node:fs';
const logPath = process.env.FAKE_GH_LOG;

if (logPath) {
  appendFileSync(logPath, JSON.stringify({ argv: process.argv.slice(2) }) + '\n');
}

const command = process.argv[2];
const subCommand = process.argv[3];

if (command === 'pr' && subCommand === 'list') {
  console.log(process.env.FAKE_GH_LIST || '[]');
} else if (command === 'pr' && subCommand === 'create') {
  console.log('https://github.com/o/r/pull/7');
}
process.exit(0);
