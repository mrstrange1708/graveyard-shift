import fs from 'node:fs';
import path from 'node:path';

export function createLog({ runsDir, now = () => new Date() }) {
  if (!fs.existsSync(runsDir)) {
    fs.mkdirSync(runsDir, { recursive: true });
  }

  const nowVal = now();
  const dateStr = `${nowVal.getFullYear()}-${String(nowVal.getMonth() + 1).padStart(2, '0')}-${String(nowVal.getDate()).padStart(2, '0')}`;
  const logFilePath = path.join(runsDir, `night-shift-${dateStr}.log`);
  const eventsFilePath = path.join(runsDir, 'events.jsonl');

  function event(kind, data) {
    const entry = { ts: now().toISOString(), kind, ...data };
    fs.appendFileSync(eventsFilePath, JSON.stringify(entry) + '\n');
  }

  function line(emoji, message, data) {
    const timeStr = now().toTimeString().split(' ')[0];
    const logLine = `[${timeStr}] ${emoji} ${message}\n`;
    process.stdout.write(logLine);
    fs.appendFileSync(logFilePath, logLine);
    event('line', { message, ...data });
  }

  return { line, event };
}
