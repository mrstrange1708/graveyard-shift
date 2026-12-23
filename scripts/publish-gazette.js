// Publishes the archived morning reports to docs/gazette (GitHub Pages): one page per night, the newest one also as
// the front page, each with an editions switcher and its voice note. Uses the saved report data — no model calls.
// Run: node scripts/publish-gazette.js
import fs from 'node:fs';
import path from 'node:path';
import { renderHtml } from '../src/render-report.js';

const OUT = 'docs/gazette';
const nights = fs.readdirSync('runs')
  .filter(d => /^night-\d+$/.test(d) && fs.existsSync(path.join('runs', d, 'morning-report.json')))
  .sort((a, b) => Number(b.slice(6)) - Number(a.slice(6)));

const label = (night, facts) => `Night ${night.slice(6)} · ${new Date(`${facts.nightDate}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`;
const reports = nights.map(night => ({ night, ...JSON.parse(fs.readFileSync(path.join('runs', night, 'morning-report.json'), 'utf8')) }));

fs.mkdirSync(OUT, { recursive: true });
for (const r of reports) {
  const voice = path.join('runs', r.night, 'morning-briefing.mp3');
  const audio = fs.existsSync(voice) ? `${r.night}-briefing.mp3` : null;
  if (audio) fs.copyFileSync(voice, path.join(OUT, audio));
  const editions = reports.map(e => ({ label: label(e.night, e.facts), href: `${e.night}.html`, current: e.night === r.night }));
  const html = renderHtml({ facts: r.facts, narrative: r.narrative, extras: { audio, editions } });
  fs.writeFileSync(path.join(OUT, `${r.night}.html`), html);
  if (r === reports[0]) fs.writeFileSync(path.join(OUT, 'index.html'), html);
}
console.log(`published ${reports.length} editions to ${OUT} (front page: ${reports[0]?.night})`);
