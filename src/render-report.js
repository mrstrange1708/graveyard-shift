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
      const proofStr = s.proof?.total ? ` — proof ${s.proof.covered}/${s.proof.total} lines` : '';
      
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

// extras: { audio?: 'file.mp3' next to the page, editions?: [{ label, href, current }] }
export function renderHtml({ facts, narrative, extras = {} }) {
  const subject = escapeHtml(facts.subject ?? 'lodash');
  const ww = [narrative.whatWentWrong].flat().filter(Boolean);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>The Undertaker's Gazette — ${escapeHtml(facts.nightDate)}</title>
<style>${GAZETTE_CSS}</style>
</head>
<body>
${editionsNav(extras.editions)}
<header class="masthead">
  <div class="masthead-info"><span>${escapeHtml(facts.nightDate)}</span><span>Night edition</span><span>Written by the crew</span></div>
  <h1>The Undertaker's Gazette</h1>
  <p class="tagline">The morning report of an AI night crew — every number below comes from the crew's own ledger and logs.</p>
</header>
<h2 class="headline">${escapeHtml(narrative.headline)}</h2>
<p class="standfirst">${escapeHtml(narrative.standfirst)}</p>
${audioCard(extras.audio)}
${briefCards(facts, ww)}
<section class="box wrong"><h3>What went wrong</h3><ul>${ww.map(w => `<li>${escapeHtml(w)}</li>`).join('')}</ul></section>
${needsYouBox(facts, narrative)}
${decisionsBox(facts.decisions)}
${numbersBox(facts, subject)}
${shippedTable(facts, subject)}
${otherFiles(facts)}
${timelineBox(facts.timeline)}
<footer><p class="sign-off">&ldquo;${escapeHtml(narrative.signOff)}&rdquo;</p>
<p class="colophon">Written by Undertaker's Reporter agent (Omega). Facts are computed from the ledger and event log; the model writes only the headline, standfirst and sign-off, and its numbers are checked against the facts.</p></footer>
</body>
</html>`;
}

function hhmmOf(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function editionsNav(editions) {
  if (!editions?.length) return '';
  const links = editions.map(e => (e.current
    ? `<span class="current">${escapeHtml(e.label)}</span>`
    : `<a href="${escapeHtml(e.href)}">${escapeHtml(e.label)}</a>`));
  return `<nav class="editions"><span class="lbl">Editions</span>${links.join('')}</nav>`;
}

function audioCard(audio) {
  if (!audio) return '';
  return `<section class="audio"><div><strong>🎙️ The morning briefing</strong><span>the crew reads you this report in under a minute</span></div>
<audio controls preload="none" src="${escapeHtml(audio)}"></audio></section>`;
}

function briefCards(facts, ww) {
  const counts = facts.counts || {};
  const groups = facts.needsYouGroups || [];
  const quiet = ww.length === 1 && /^Nothing went wrong/.test(ww[0]);
  const needs = groups.length
    ? `${groups.reduce((n, g) => n + g.files.length, 0)} ${groups.length === 1 && groups[0].files.length === 1 ? 'file needs' : 'files need'} you`
    : 'Nothing needed';
  const proven = (facts.fileRows || []).some(r => r.proof?.total);
  const gates = proven ? 'the tests, the changed-lines proof and the SonarQube gate' : 'the tests and the SonarQube gate';
  return `<section class="brief">
  <div class="card ok"><span class="k">Shipped</span><span class="v">${counts.merged || 0}</span><span class="d">PRs merged — each through ${gates}</span></div>
  <div class="card bad"><span class="k">Went wrong</span><span class="v">${quiet ? 0 : ww.length}</span><span class="d">${quiet ? 'a quiet night' : 'things I want you to know — read them first'}</span></div>
  <div class="card ask"><span class="k">Needs you</span><span class="v">${groups.length}</span><span class="d">${escapeHtml(needs)}</span></div>
</section>`;
}

function needsYouBox(facts, narrative) {
  const groups = facts.needsYouGroups || [];
  const items = groups.map(g => `<li><strong>${escapeHtml(g.reason)}</strong> — ${g.files.length} ${g.files.length === 1 ? 'file' : 'files'}: ${g.files.map(shortCode).join(', ')}${g.action ? `<p class="action">→ ${escapeHtml(g.action)}</p>` : ''}</li>`);
  const extra = narrative.needsYou ? `<p>${escapeHtml(narrative.needsYou)}</p>` : '';
  if (!items.length && !extra) return '';
  return `<section class="box ask"><h3>What I need from you</h3>${items.length ? `<ul>${items.join('')}</ul>` : ''}${extra}</section>`;
}

function decisionsBox(decisions) {
  if (!decisions?.length) return '';
  const rows = decisions.map(d => {
    const steps = [`✍️ You approved the <strong>${escapeHtml(d.name)}</strong> helper at ${hhmmOf(d.approvedAt)}`];
    if (d.builds?.length) steps.push(`it took ${d.builds.length} ${d.builds.length === 1 ? 'build' : 'builds'} to pass every check`);
    if (d.helperPr) steps.push(`merged as PR #${d.helperPr}`);
    if (d.requeued > 0) steps.push(`${d.requeued} waiting files re-queued`);
    steps.push(`${d.mergedAfter} merged`);
    return `<li>${steps.join(' → ')}</li>`;
  });
  return `<section class="box"><h3>The decision you made</h3><ul>${rows.join('')}</ul></section>`;
}

function numbersBox(facts, subject) {
  const counts = facts.counts || {};
  const tiles = [
    [typeof facts.stillUsing === 'number' ? facts.stillUsing : null, `files still on ${subject}`],
    [counts.merged || 0, 'merged'], [counts.refused || 0, 'refused'], [counts.held || 0, 'held'],
    [counts.skipped || 0, 'skipped'], [facts.lodashCallsRemoved || 0, `${subject} calls removed`],
    [facts.durationHours || 0, 'hours on shift'], [facts.crashes || 0, 'crashes survived'],
    [facts.minutesAsleep > 0 ? facts.minutesAsleep : null, 'minutes asleep']
  ].filter(([v]) => v !== null);
  const worked = facts.workedMinutes
    ? `<p class="worked">Worked on files for ${fmtMin(facts.workedMinutes)}, then patrolled every 20 minutes until the shift ended (${fmtMin(Math.max(0, Math.round(facts.durationHours * 60) - facts.workedMinutes))}).</p>`
    : '';
  return `<section class="numbers"><h3>The night in numbers</h3><div class="tiles">${tiles.map(([v, l]) => `<div class="tile"><span class="num">${v}</span><span class="lab">${l}</span></div>`).join('')}</div>${worked}</section>`;
}

function shippedTable(facts, subject) {
  const shipped = (facts.fileRows || []).filter(r => r.status === 'merged');
  if (!shipped.length) return `<section class="box"><h3>Shipped</h3><p>None tonight.</p></section>`;
  const proven = shipped.some(s => s.proof?.total);
  const rows = shipped.map(s => {
    const pr = s.prUrl ? `<a href="${escapeHtml(s.prUrl)}">#${s.prNumber || 'PR'}</a>` : '';
    const proof = s.proof?.total ? `${s.proof.covered}/${s.proof.total}` : '—';
    const secs = s.durationMs ? `${Math.round(s.durationMs / 1000)}s` : '';
    const fns = s.functions?.length ? escapeHtml(s.functions.join(', ')) : '';
    return `<tr><td><code title="${escapeHtml(s.file)}">${escapeHtml(s.file.split('/').slice(-2).join('/'))}</code>${s.repaired ? ' 🩹' : ''}</td><td>${pr}</td><td>${secs}</td>${proven ? `<td>${proof}</td>` : ''}<td class="fns">${fns}</td></tr>`;
  });
  return `<section class="box"><h3>Shipped (${shipped.length})</h3><div class="scroll"><table>
<thead><tr><th>File</th><th>PR</th><th>Time</th>${proven ? '<th>Proof</th>' : ''}<th>${subject} calls replaced</th></tr></thead>
<tbody>${rows.join('')}</tbody></table></div><p class="note">${proven ? 'Proof = changed lines the target\'s own tests actually executed. ' : ''}🩹 = passed after one repair.</p></section>`;
}

function otherFiles(facts) {
  const rows = facts.fileRows || [];
  const held = rows.filter(r => r.status === 'held');
  const skipped = rows.filter(r => r.status === 'skipped');
  const refused = facts.sonarRefusals || [];
  return `${skippedBox(skipped)}<section class="pair">${smallList('Held for a human', held, h => [h.file, h.reason])}${smallList('Refused by SonarQube', refused, r => [r.file, r.message])}</section>`;
}

// Skipped files, grouped by why, in a compact two-column list
function skippedBox(skipped) {
  if (!skipped.length) return '';
  const byReason = new Map();
  for (const s of skipped) byReason.set(s.reason, [...(byReason.get(s.reason) || []), s.file]);
  const groups = [...byReason].map(([reason, files]) => `<p class="why"><strong>${files.length} ${files.length === 1 ? 'file' : 'files'}</strong> — ${escapeHtml(reason)}</p><ul class="files">${files.map(f => `<li>${shortCode(f)}</li>`).join('')}</ul>`);
  return `<section class="box"><h3>Skipped (${skipped.length})</h3>${groups.join('')}</section>`;
}

function smallList(title, items, pick) {
  const body = items.length
    ? `<ul>${items.map(i => { const [file, why] = pick(i); return `<li>${shortCode(file)}: ${escapeHtml(why)}</li>`; }).join('')}</ul>`
    : '<p class="none">None tonight.</p>';
  return `<div class="box small"><h3>${title} (${items.length})</h3>${body}</div>`;
}

const shortCode = (file) => `<code title="${escapeHtml(file)}">${escapeHtml(file.split('/').slice(-2).join('/'))}</code>`;

function timelineBox(timeline = []) {
  if (!timeline.length) return '';
  return `<section class="timeline"><h3>Night timeline</h3>${timeline.map(t => `<div class="ti"><b>${escapeHtml(t.time)}</b> ${escapeHtml(t.text)}</div>`).join('')}</section>`;
}

const GAZETTE_CSS = `
:root { color-scheme:light; --bg:#ffffff; --paper:#ffffff; --text:#1f2328; --muted:#59636e; --rule:#1f2328; --accent:#b42318;
  --ok:#1a7f37; --ask:#9a6700; --card:#f6f8fa; --line:#d8dee4; }
* { box-sizing: border-box; }
body { margin:0 auto; max-width:920px; padding:28px 22px 60px; background:var(--bg); color:var(--text);
  font:18px/1.6 Charter, "Iowan Old Style", Georgia, serif; }
a { color:var(--accent); }
code { font:0.86em ui-monospace, SFMono-Regular, Menlo, monospace; overflow-wrap:anywhere; }
td code { white-space:nowrap; }
h3 { font:700 0.82rem/1.2 ui-sans-serif, system-ui, sans-serif; letter-spacing:0.12em; text-transform:uppercase; margin:0 0 12px; }
.editions { display:flex; flex-wrap:wrap; gap:8px; align-items:center; font:600 0.85rem ui-sans-serif, system-ui, sans-serif; margin-bottom:18px; }
.editions .lbl { color:var(--muted); margin-right:4px; text-transform:uppercase; letter-spacing:0.1em; font-size:0.75rem; }
.editions a, .editions .current { padding:5px 12px; border:1px solid var(--line); border-radius:999px; text-decoration:none; color:var(--text); }
.editions .current { background:var(--text); color:var(--bg); border-color:var(--text); }
.masthead { text-align:center; border-bottom:3px double var(--rule); padding-bottom:14px; }
.masthead-info { display:flex; justify-content:space-between; gap:10px; border-top:1px solid var(--rule); border-bottom:1px solid var(--rule);
  padding:5px 0; font:600 0.72rem ui-sans-serif, system-ui, sans-serif; letter-spacing:0.12em; text-transform:uppercase; }
.masthead h1 { font:900 clamp(2rem, 6vw, 3.4rem)/1.05 "Times New Roman", Georgia, serif; text-transform:uppercase; letter-spacing:0.02em; margin:16px 0 8px; }
.tagline { margin:0; color:var(--muted); font-style:italic; font-size:0.95rem; }
.headline { font:700 clamp(1.5rem, 4vw, 2.2rem)/1.2 Georgia, serif; color:var(--accent); text-align:center; margin:26px 0 10px; }
.standfirst { text-align:center; font-style:italic; font-size:1.1rem; max-width:720px; margin:0 auto 24px; color:var(--muted); }
.audio { display:flex; flex-wrap:wrap; gap:14px; align-items:center; justify-content:space-between; background:var(--paper);
  border:1px solid var(--line); border-radius:14px; padding:14px 18px; margin-bottom:22px; }
.audio div { display:flex; flex-direction:column; } .audio span { color:var(--muted); font-size:0.9rem; }
.audio audio { width:min(100%, 380px); }
.brief { display:grid; grid-template-columns:repeat(3, 1fr); gap:14px; margin-bottom:22px; }
.card { background:var(--paper); border:1px solid var(--line); border-top:5px solid var(--ok); border-radius:12px; padding:14px 16px;
  display:flex; flex-direction:column; gap:2px; }
.card.bad { border-top-color:var(--accent); } .card.ask { border-top-color:var(--ask); }
.card .k { font:700 0.72rem ui-sans-serif, system-ui, sans-serif; letter-spacing:0.12em; text-transform:uppercase; color:var(--muted); }
.card .v { font:800 2.6rem/1.1 ui-sans-serif, system-ui, sans-serif; }
.card .d { font-size:0.92rem; color:var(--muted); line-height:1.4; }
.box { background:var(--paper); border:1px solid var(--line); border-radius:12px; padding:18px 20px; margin-bottom:18px; }
.box ul { margin:0; padding-left:20px; } .box li { margin:6px 0; }
.box.wrong { border-left:6px solid var(--accent); } .box.wrong h3 { color:var(--accent); }
.box.ask { border-left:6px solid var(--ask); } .box.ask h3 { color:var(--ask); }
.action { margin:4px 0 0; color:var(--ask); font-style:italic; }
.numbers { margin:26px 0 18px; }
.tiles { display:grid; grid-template-columns:repeat(auto-fit, minmax(130px, 1fr)); gap:10px; }
.tile { background:var(--card); border-radius:10px; padding:12px; text-align:center; }
.tile .num { display:block; font:800 1.7rem ui-sans-serif, system-ui, sans-serif; }
.tile .lab { font:600 0.72rem ui-sans-serif, system-ui, sans-serif; text-transform:uppercase; letter-spacing:0.06em; color:var(--muted); }
.worked { color:var(--muted); font-style:italic; font-size:0.95rem; margin:10px 0 0; }
.scroll { overflow-x:auto; }
table { width:100%; border-collapse:collapse; font:0.88rem/1.4 ui-sans-serif, system-ui, sans-serif; }
th { text-align:left; font-size:0.72rem; text-transform:uppercase; letter-spacing:0.08em; color:var(--muted); border-bottom:2px solid var(--line); padding:6px 8px; }
td { border-bottom:1px solid var(--line); padding:7px 8px; vertical-align:top; }
td.fns { color:var(--muted); }
.note { color:var(--muted); font-size:0.85rem; margin:10px 0 0; }
.pair { display:grid; grid-template-columns:1fr 1fr; gap:14px; } .box.small { padding:12px 16px; }
.none { margin:0; color:var(--muted); font-size:0.95rem; } .why { margin:0 0 8px; }
ul.files { columns:2; column-gap:28px; list-style:none; padding:0; margin:0 0 14px; } ul.files li { break-inside:avoid; margin:3px 0; }
.timeline { border-left:3px solid var(--accent); padding-left:18px; margin:10px 0 24px; }
.ti { margin:6px 0; font-size:0.95rem; } .ti b { font-family:ui-monospace, Menlo, monospace; margin-right:6px; }
footer { border-top:3px double var(--rule); margin-top:28px; padding-top:14px; text-align:center; }
.sign-off { font-style:italic; font-size:1.1rem; margin:0 0 8px; }
.colophon { color:var(--muted); font-size:0.82rem; margin:0; }
@media (max-width: 720px) { body { font-size:17px; padding:18px 14px 40px; } .brief, .pair { grid-template-columns:1fr; } ul.files { columns:1; }
  .masthead-info { font-size:0.62rem; } }
`;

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

function fmtMin(m) {
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
}
