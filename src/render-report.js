export function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function renderMarkdown({ facts, narrative }) {
  const counts = facts.counts || {};
  let out = `# ${narrative.headline}\n\n`;
  out += `*${narrative.standfirst}*\n\n`;
  out += `## Night at a glance\n\n`;
  out += `| Metric | Count |\n|---|---|\n`;
  out += `| Merged | ${counts.merged || 0} |\n`;
  out += `| Refused | ${counts.refused || 0} |\n`;
  out += `| Held | ${counts.held || 0} |\n`;
  out += `| Skipped | ${counts.skipped || 0} |\n`;
  out += `| Errors | ${counts.error || 0} |\n`;
  if (typeof facts.stillUsing === 'number') out += `| Files still on ${facts.subject ?? 'lodash'} | ${facts.stillUsing} |\n`;
  out += `| ${facts.subject ?? 'lodash'} calls removed | ${facts.lodashCallsRemoved || 0} |\n`;
  out += `| Hours worked | ${facts.durationHours || 0} |\n`;
  out += `| Crashes survived | ${facts.crashes || 0} |\n\n`;
  if (facts.workedMinutes) out += `\n_${facts.workedMinutes ? `Worked on files for ${fmtMin(facts.workedMinutes)}, then patrolled every 20 minutes until the shift ended (${fmtMin(Math.max(0, Math.round(facts.durationHours * 60) - facts.workedMinutes))}).` : ''}_\n`;

  // 1. Add "The decision you made" if facts.decisions is non-empty
  if (facts.decisions && facts.decisions.length > 0) {
    out += `## The decision you made\n\n`;
    for (const d of facts.decisions) {
      const dDate = new Date(d.approvedAt);
      const timeStr = `${String(dDate.getHours()).padStart(2, '0')}:${String(dDate.getMinutes()).padStart(2, '0')}`;
      let line = `- ✍️ You approved the **${d.name}** helper at ${timeStr}`;
      if (d.helperPr) {
        line += ` → built and merged as PR #${d.helperPr}`;
      }
      if (d.requeued > 0) {
        line += ` → ${d.requeued} waiting files re-queued`;
      }
      line += ` → ${d.mergedAfter} merged.`;
      out += `${line}\n`;
    }
    out += `\n`;
  }
  out += `## Shipped\n\n`;
  const shipped = (facts.fileRows || []).filter(r => r.status === 'merged');
  if (shipped.length === 0) {
    out += `*None tonight.*\n\n`;
  } else {
    for (const s of shipped) {
      const link = s.prUrl ? `[PR](${s.prUrl})` : '';
      const prNumStr = s.prNumber ? `PR #${s.prNumber}` : (s.prUrl ? 'PR' : '');
      const durStr = s.durationMs ? `${Math.round(s.durationMs / 1000)}s` : '';
      const funcsStr = s.functions && s.functions.length > 0 ? `${facts.subject ?? 'lodash'}: ${s.functions.join(', ')}` : '';
      const repairedMark = s.repaired ? ' — 🩹 repaired' : '';
      const proofStr = s.proof && s.proof.executable.length > 0 ? ` — proof ${s.proof.covered}/${s.proof.executable.length} lines` : '';
      
      let details = [prNumStr, durStr, funcsStr].filter(Boolean).join(' — ');
      out += `- **${s.file}** — ${details}${repairedMark}${proofStr}\n`;
    }
    out += `\n`;
  }

  out += `## Held for a human — unproven changes\n\n`;
  const held = (facts.fileRows || []).filter(r => r.status === 'held');
  if (held.length === 0) {
    out += `*None tonight.*\n\n`;
  } else {
    for (const h of held) {
      const link = h.prUrl ? `[PR](${h.prUrl})` : '';
      out += `- **${h.file}** (${link}): ${h.reason}\n`;
    }
    out += `\n`;
  }

  out += `## Refused by SonarQube\n\n`;
  const refused = facts.sonarRefusals || [];
  if (refused.length === 0) {
    out += `*None tonight.*\n\n`;
  } else {
    for (const r of refused) {
      out += `- **${escapeHtml(r.file)}** (Rule: \`${escapeHtml(r.rule)}\`): ${escapeHtml(r.message)} ${r.prUrl ? `[PR](${r.prUrl})` : ''}\n`;
    }
    out += `\n`;
  }

  out += `## Skipped — needs a human\n\n`;
  const skipped = (facts.fileRows || []).filter(r => r.status === 'skipped');
  if (skipped.length === 0) {
    out += `*None tonight.*\n\n`;
  } else {
    for (const s of skipped) {
      out += `- **${s.file}**: ${s.reason}\n`;
    }
    out += `\n`;
  }

  out += `## What went wrong\n\n`;
  const ww = Array.isArray(narrative.whatWentWrong) ? narrative.whatWentWrong : [narrative.whatWentWrong];
  for (const w of ww) {
    out += `- ${w}\n`;
  }
  if (facts.hostSleeps && facts.hostSleeps.length > 0) {
    for (const sleepEvent of facts.hostSleeps) {
      let hhmm = '';
      if (sleepEvent.from) {
        const d = new Date(sleepEvent.from);
        hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      }
      out += `- 💤 my laptop fell asleep${hhmm ? ` at ${hhmm}` : ''} for ${sleepEvent.minutes} min — no work happened while it slept\n`;
    }
  }
  if (facts.crashes > 0 || facts.resumes > 0) {
    out += `- Survived ${facts.crashes} crashes and performed ${facts.resumes} resumptions.\n`;
  }
  out += `\n`;

  // 5. needsYou: group skipped files by reason -> [{ reason, files: [...] }] and render it in the "What I need from you"
  // section in both md and html as a bullet per reason with the file count and file names, BEFORE the model's text.
  out += `## What I need from you\n\n`;
  if (facts.needsYouGroups && facts.needsYouGroups.length > 0) {
    for (const group of facts.needsYouGroups) {
      out += `- **${escapeHtml(group.reason)}** (${group.files.length} ${group.files.length === 1 ? 'file' : 'files'}: ${group.files.map(f => escapeHtml(f)).join(', ')})\n`;
      if (group.action) {
        out += `  → ${group.action}\n`;
      }
    }
    out += `\n`;
  }
  if (narrative.needsYou) {
    out += `${narrative.needsYou}\n\n`;
  }

  // 4. Timeline: up to 25 entries... render in both md and html (html: vertical timeline)
  out += `## Timeline\n\n`;
  const timeline = facts.timeline || [];
  if (timeline.length === 0) {
    out += `- **${facts.nightDate} ${facts.clockIn || ''}**: Clocked in\n`;
    out += `- **Shift completed**: ${facts.clockOut || ''}\n\n`;
  } else {
    for (const t of timeline) {
      out += `- **${t.time}**: ${t.text}\n`;
    }
    out += `\n`;
  }

  out += `> **Sign-off:** ${narrative.signOff}\n`;
  return out;
}

export function renderHtml({ facts, narrative }) {
  const counts = facts.counts || {};
  const shipped = (facts.fileRows || []).filter(r => r.status === 'merged');
  const held = (facts.fileRows || []).filter(r => r.status === 'held');
  const refused = facts.sonarRefusals || [];
  const skipped = (facts.fileRows || []).filter(r => r.status === 'skipped');
  const ww = Array.isArray(narrative.whatWentWrong) ? narrative.whatWentWrong : [narrative.whatWentWrong];
  const timeline = facts.timeline || [];
  const needsYouGroups = facts.needsYouGroups || [];

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>The Undertaker's Gazette - Night Edition</title>
<style>
:root {
  --bg: #fdfbf7;
  --text: #1a1a1a;
  --accent: #8b0000;
  --border: #2c2c2c;
  --card-bg: #f4f0eb;
  --tile-bg: #ece6df;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #121212;
    --text: #e0e0e0;
    --accent: #ff6b6b;
    --border: #444;
    --card-bg: #1e1e1e;
    --tile-bg: #2a2a2a;
  }
}
body {
  font-family: "Georgia", serif;
  background-color: var(--bg);
  color: var(--text);
  max-width: 1000px;
  margin: 0 auto;
  padding: 20px;
  line-height: 1.5;
}
header {
  text-align: center;
  border-bottom: 3px double var(--border);
  padding-bottom: 15px;
  margin-bottom: 20px;
}
.masthead-info {
  display: flex;
  justify-content: space-between;
  font-size: 0.9rem;
  text-transform: uppercase;
  letter-spacing: 1px;
  border-bottom: 1px solid var(--border);
  border-top: 1px solid var(--border);
  padding: 5px 0;
  margin-bottom: 15px;
}
h1.gazette-title {
  font-size: 3rem;
  font-family: "Times New Roman", serif;
  text-transform: uppercase;
  margin: 10px 0;
  letter-spacing: 2px;
}
h2.headline {
  font-size: 1.8rem;
  line-height: 1.2;
  margin: 15px 0;
  color: var(--accent);
  text-align: center;
}
.standfirst {
  font-size: 1.1rem;
  font-style: italic;
  text-align: center;
  max-width: 800px;
  margin: 0 auto 25px auto;
  border-bottom: 1px solid var(--border);
  padding-bottom: 15px;
}
.worked { font-style: italic; color: #555; margin: 8px 0 14px; }
.stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 12px;
  margin-bottom: 30px;
}
.stat-tile {
  background: var(--tile-bg);
  border: 1px solid var(--border);
  padding: 12px;
  text-align: center;
}
.stat-tile .num {
  font-size: 1.8rem;
  font-weight: bold;
  display: block;
}
.stat-tile .label {
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}
.columns {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 20px;
  margin-bottom: 30px;
}
@media (max-width: 768px) {
  .columns { grid-template-columns: 1fr; }
}
.column {
  background: var(--card-bg);
  border: 1px solid var(--border);
  padding: 15px;
}
.column h3 {
  border-bottom: 2px solid var(--border);
  padding-bottom: 5px;
  margin-top: 0;
  text-transform: uppercase;
  font-size: 1rem;
  letter-spacing: 1px;
}
.ww-box {
  background: var(--card-bg);
  border-left: 5px solid var(--accent);
  border-top: 1px solid var(--border);
  border-right: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
  padding: 20px;
  margin-bottom: 30px;
}
.ww-box h3 {
  margin-top: 0;
  color: var(--accent);
  text-transform: uppercase;
  letter-spacing: 1px;
}
.needs-you-box {
  background: var(--card-bg);
  border: 1px solid var(--border);
  padding: 20px;
  margin-bottom: 30px;
}
.needs-you-box h3 {
  margin-top: 0;
  text-transform: uppercase;
  letter-spacing: 1px;
  border-bottom: 2px solid var(--border);
  padding-bottom: 5px;
}
.timeline {
  margin-bottom: 30px;
  border-left: 3px solid var(--accent);
  padding-left: 20px;
  position: relative;
}
.timeline h3 {
  margin-top: 0;
  text-transform: uppercase;
  letter-spacing: 1px;
}
.timeline-item {
  margin-bottom: 15px;
  position: relative;
}
.timeline-item::before {
  content: '';
  position: absolute;
  left: -26.5px;
  top: 6px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--accent);
  border: 2px solid var(--bg);
}
.sign-off {
  text-align: center;
  font-style: italic;
  font-size: 1.1rem;
  border-top: 1px solid var(--border);
  padding-top: 15px;
  margin-top: 20px;
}
p.action {
  margin: 5px 0 0 0;
  color: var(--accent);
  font-style: italic;
}
a { color: inherit; }
</style>
</head>
<body>
<header>
  <div class="masthead-info">
    <span>Date: ${escapeHtml(facts.nightDate)}</span>
    <span>The Undertaker</span>
    <span>Night Edition</span>
  </div>
  <h1 class="gazette-title">The Undertaker's Gazette</h1>
</header>

<h2 class="headline">${escapeHtml(narrative.headline)}</h2>
<div class="standfirst">${escapeHtml(narrative.standfirst)}</div>

  ${facts.decisions && facts.decisions.length > 0 ? `<div class="ww-box"><h3>The decision you made</h3><ul>${facts.decisions.map(d => {
    const dDate = new Date(d.approvedAt);
    const timeStr = `${String(dDate.getHours()).padStart(2, '0')}:${String(dDate.getMinutes()).padStart(2, '0')}`;
    let line = `✍️ You approved the <strong>${escapeHtml(d.name)}</strong> helper at ${timeStr}`;
    if (d.helperPr) {
      line += ` &rarr; built and merged as PR #${d.helperPr}`;
    }
    if (d.requeued > 0) {
      line += ` &rarr; ${d.requeued} waiting files re-queued`;
    }
    line += ` &rarr; ${d.mergedAfter} merged.`;
    return `<li>${line}</li>`;
  }).join('')}</ul></div>` : ''}

${facts.workedMinutes ? `<p class="worked">${facts.workedMinutes ? `Worked on files for ${fmtMin(facts.workedMinutes)}, then patrolled every 20 minutes until the shift ended (${fmtMin(Math.max(0, Math.round(facts.durationHours * 60) - facts.workedMinutes))}).` : ''}</p>` : ""}
<div class="stats-grid">
    ${typeof facts.stillUsing === 'number' ? `<div class="stat-tile"><span class="num">${facts.stillUsing}</span><span class="label">Files still on ${facts.subject ?? 'lodash'}</span></div>` : ''}
  <div class="stat-tile"><span class="num">${counts.merged || 0}</span><span class="label">Merged</span></div>
  <div class="stat-tile"><span class="num">${counts.refused || 0}</span><span class="label">Refused</span></div>
  <div class="stat-tile"><span class="num">${counts.held || 0}</span><span class="label">Held</span></div>
  <div class="stat-tile"><span class="num">${counts.skipped || 0}</span><span class="label">Skipped</span></div>
  <div class="stat-tile"><span class="num">${facts.lodashCallsRemoved || 0}</span><span class="label">${facts.subject ?? 'lodash'} calls removed</span></div>
  <div class="stat-tile"><span class="num">${facts.durationHours || 0}</span><span class="label">Hours Worked</span></div>
  <div class="stat-tile"><span class="num">${facts.crashes || 0}</span><span class="label">Crashes Survived</span></div>
  ${facts.minutesAsleep > 0 ? `<div class="stat-tile"><span class="num">${facts.minutesAsleep}</span><span class="label">Minutes Asleep</span></div>` : ''}
</div>

<div class="columns">
  <div class="column">
    <h3>Shipped (${shipped.length})</h3>
    <ul>
      ${shipped.length === 0 ? '<li>None tonight.</li>' : shipped.map(s => {
        const link = s.prUrl ? `<a href="${escapeHtml(s.prUrl)}" target="_blank">${s.prNumber ? `PR #${s.prNumber}` : 'PR'}</a>` : '';
        const durStr = s.durationMs ? `${Math.round(s.durationMs / 1000)}s` : '';
        const funcsStr = s.functions && s.functions.length > 0 ? `${facts.subject ?? 'lodash'}: ${s.functions.join(', ')}` : '';
        const repairedMark = s.repaired ? ' — 🩹 repaired' : '';
        const proofStr = s.proof && s.proof.executable.length > 0 ? ` — proof ${s.proof.covered}/${s.proof.executable.length} lines` : '';
        const details = [link, durStr, funcsStr].filter(Boolean).join(' — ');
        return `<li><strong>${escapeHtml(s.file)}</strong> — ${details}${repairedMark}${proofStr}</li>`;
      }).join('')}
    </ul>
  </div>
  <div class="column">
    <h3>Held (${held.length})</h3>
    <ul>
      ${held.length === 0 ? '<li>None tonight.</li>' : held.map(h => {
        const link = h.prUrl ? `<a href="${escapeHtml(h.prUrl)}" target="_blank">PR #${h.prNumber || 'link'}</a>` : '';
        return `<li><strong>${escapeHtml(h.file)}</strong> (${link}): ${escapeHtml(h.reason)}</li>`;
      }).join('')}
    </ul>
  </div>
  <div class="column">
    <h3>Refused (${refused.length})</h3>
    <ul>
      ${refused.length === 0 ? '<li>None tonight.</li>' : refused.map(r => `<li><strong>${escapeHtml(r.file)}</strong>: ${escapeHtml(r.message)}</li>`).join('')}
    </ul>
  </div>
  <div class="column">
    <h3>Skipped (${skipped.length})</h3>
    <ul>
      ${skipped.length === 0 ? '<li>None tonight.</li>' : skipped.map(s => `<li><strong>${escapeHtml(s.file)}</strong>: ${escapeHtml(s.reason)}</li>`).join('')}
    </ul>
  </div>
</div>

<div class="ww-box">
  <h3>What Went Wrong</h3>
  <ul>
    ${ww.map(w => `<li>${escapeHtml(w)}</li>`).join('')}
    ${(facts.hostSleeps || []).map(sleepEvent => {
      let hhmm = '';
      if (sleepEvent.from) {
        const d = new Date(sleepEvent.from);
        hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      }
      return `<li>💤 my laptop fell asleep${hhmm ? ` at ${hhmm}` : ''} for ${sleepEvent.minutes} min — no work happened while it slept</li>`;
    }).join('')}
    ${facts.crashes > 0 ? `<li>Survived ${facts.crashes} unexpected crashes and resumed seamlessly.</li>` : ''}
  </ul>
</div>

<div class="needs-you-box">
  <h3>What I Need From You</h3>
  ${needsYouGroups.length > 0 ? `<ul>${needsYouGroups.map(g => `<li><strong>${escapeHtml(g.reason)}</strong> (${g.files.length} ${g.files.length === 1 ? 'file' : 'files'}: ${g.files.map(f => escapeHtml(f)).join(', ')})<br>${g.action ? `<p class="action">&rarr; ${escapeHtml(g.action)}</p>` : ''}</li>`).join('')}</ul>` : ''}
  ${narrative.needsYou ? `<p>${escapeHtml(narrative.needsYou)}</p>` : ''}
</div>

<div class="timeline">
  <h3>Night Timeline</h3>
  ${timeline.length === 0 ? `
    <div class="timeline-item"><strong>${escapeHtml(facts.nightDate)} ${escapeHtml(facts.clockIn || '')}</strong>: Clocked in for the night shift.</div>
    <div class="timeline-item"><strong>Shift Completed</strong>: ${escapeHtml(facts.clockOut || '')}</div>
  ` : timeline.map(t => `
    <div class="timeline-item"><strong>${escapeHtml(t.time)}</strong>: ${escapeHtml(t.text)}</div>
  `).join('')}
</div>

<div class="sign-off">
  &ldquo;${escapeHtml(narrative.signOff)}&rdquo;
</div>

</body>
</html>`;
}

export function renderDiscord({ facts, narrative }) {
  const counts = facts.counts || {};
  let text = `📰 **${narrative.headline}**\n`;
  text += `> ${narrative.standfirst}\n\n`;
  text += `📊 **Metrics:** ${counts.merged || 0} merged, ${counts.refused || 0} refused, ${counts.skipped || 0} skipped | 🧹 ${facts.lodashCallsRemoved || 0} ${facts.subject ?? 'lodash'} calls removed | ⏱️ ${facts.durationHours || 0}h\n\n`;
  text += `☕ *"${narrative.signOff}"*`;
  if (text.length > 1800) {
    text = text.substring(0, 1797) + '...';
  }
  return {
    content: text,
    text,
    allowed_mentions: { parse: [] }
  };
}

function fmtMin(m) { return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; }
