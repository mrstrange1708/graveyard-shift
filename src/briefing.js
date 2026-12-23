import nodeFs from 'node:fs';
import nodePath from 'node:path';

export function briefingScript({ facts, narrative }) {
  const { counts = {}, subject = "the old API", stillUsing = 0, durationHours = 0 } = facts || {};
  const { merged = 0, refused = 0, held = 0, skipped = 0 } = counts;

  const hours = Number(durationHours.toFixed(1));
  const hoursStr = `${hours} hour${hours === 1 ? '' : 's'}`;
  const pullRequestsStr = `${merged} pull request${merged === 1 ? "" : "s"}`;
  
  const parts = [
    `Good morning. Here is your Undertaker briefing. Overnight I worked ${hoursStr} and merged ${pullRequestsStr}, every one through the tests and the SonarQube gate.`
  ];

  if (refused > 0 || held > 0) {
    const r = [];
    if (refused > 0) r.push(`${refused} refused`);
    if (held > 0) r.push(`${held} held`);
    parts.push(`${r.join(" and ")}.`);
  }

  if (narrative?.whatWentWrong && (Array.isArray(narrative.whatWentWrong) ? narrative.whatWentWrong.length > 0 : narrative.whatWentWrong)) {
    const wrong = Array.isArray(narrative.whatWentWrong) ? narrative.whatWentWrong : [narrative.whatWentWrong];
    // spoken: keep the first clause of each, say "minutes", drop symbols a voice would read out
    const sentences = wrong.slice(0, 2).map(s => s.split(/[.:;] | \(/)[0].replace(/ min\b/g, ' minutes').replace(/[^a-zA-Z0-9 ,'%\-/]/g, ''));
    parts.push(`What went wrong: ${sentences.join('. ')}.`);
  }

  parts.push(stillUsing === 1 ? `1 file is still on ${subject}.` : `${stillUsing} files are still on ${subject}.`);

  if (facts?.needsYouGroups?.length > 0) {
    const { reason, files } = facts.needsYouGroups[0];
    const spoken = reason.replace(/_\.(\w+)/g, '$1').replace(/\s*[—–]\s*/g, ', ');
    parts.push(`What I need from you: ${spoken}, for ${files.length} file${files.length === 1 ? "" : "s"}.`);
  }

  parts.push("That's all — have a good day.");
  return parts.join(" ");
}

export async function synthesizeBriefing({ text, outPath, runFn, platform = process.platform }) {
  if (platform !== 'darwin') {
    return { ok: false, reason: 'voice note needs macOS say' };
  }

  const base = outPath.replace(nodePath.extname(outPath), '');
  const txtPath = `${base}.txt`;
  const aiffPath = `${base}.aiff`;

  try {
    nodeFs.writeFileSync(txtPath, text);
    
    let res = await runFn('say', ['-v', 'Samantha', '-r', '175', '-f', txtPath, '-o', aiffPath]);
    if (res.code !== 0) return { ok: false, reason: `say failed: ${res.stderr.split('\n')[0]}` };

    res = await runFn('ffmpeg', ['-y', '-loglevel', 'error', '-i', aiffPath, '-ac', '1', '-b:a', '64k', outPath]);
    if (res.code !== 0) return { ok: false, reason: `ffmpeg failed: ${res.stderr.split('\n')[0]}` };

    return { ok: true, path: outPath };
  } finally {
    if (nodeFs.existsSync(txtPath)) nodeFs.unlinkSync(txtPath);
    if (nodeFs.existsSync(aiffPath)) nodeFs.unlinkSync(aiffPath);
  }
}
