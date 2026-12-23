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
    const sentences = wrong.slice(0, 2).map(s => s.split(/[.:;] | \(/)[0].replace(/ min\b/g, ' minutes').replace(/[^a-zA-Z0-9 ,:'%\-/]/g, ''));
    parts.push(`Here is what went wrong. ${sentences.join('. ')}.`);
  }

  parts.push(stillUsing === 1 ? `One file is still on ${subject}.` : `${stillUsing} files are still on ${subject}.`);

  if (facts?.needsYouGroups?.length > 0) {
    const { reason, files } = facts.needsYouGroups[0];
    const spoken = reason.replace(/_\.(\w+)/g, '$1').replace(/ \([^)]*\)/g, '').replace(/ ?[—–] ?/g, ' and ');
    parts.push(`What I need from you, for ${files.length === 1 ? 'one file' : `${files.length} files`}: ${spoken}.`);
  }

  parts.push("That's all — have a good day.");
  return parts.join(" ");
}

// Words a voice engine gets wrong, spelled the way they sound.
const SAY_AS = [[/SonarQube/g, 'Sonar Cube'], [/\blodash\b/g, 'low dash'], [/\b(\d{1,2}):(\d{2})\b/g, clock]];
export const speakable = (text) => SAY_AS.reduce((t, [re, say]) => t.replace(re, say), text);

// "23:05" → "11:05 PM"
function clock(_, h, m) {
  const hour = Number(h) % 12 || 12;
  return `${hour}:${m} ${Number(h) < 12 ? 'AM' : 'PM'}`;
}

// engine 'say' (macOS built-in) or 'kokoro' (a local Kokoro-82M voice through the HyperFrames CLI — far more natural)
const ENGINES = {
  say: (txt, audio) => ['say', ['-v', 'Samantha', '-r', '175', '-f', txt, '-o', audio]],
  kokoro: (txt, audio) => ['npx', ['--yes', 'hyperframes@0.10.51', 'tts', '--text-file', txt, '--voice', 'af_heart', '-o', audio]]
};

export async function synthesizeBriefing({ text, outPath, runFn, platform = process.platform, engine = 'say' }) {
  if (engine === 'say' && platform !== 'darwin') {
    return { ok: false, reason: 'voice note needs macOS say' };
  }
  const base = outPath.replace(nodePath.extname(outPath), '');
  const txtPath = `${base}.txt`;
  const rawPath = `${base}.${engine === 'say' ? 'aiff' : 'wav'}`;

  try {
    nodeFs.writeFileSync(txtPath, speakable(text));
    const [cmd, args] = (ENGINES[engine] ?? ENGINES.say)(txtPath, rawPath);
    let res = await runFn(cmd, args);
    if (res.code !== 0) return { ok: false, reason: `${cmd} failed: ${res.stderr.split('\n')[0]}` };

    res = await runFn('ffmpeg', ['-y', '-loglevel', 'error', '-i', rawPath, '-ac', '1', '-b:a', '64k', outPath]);
    if (res.code !== 0) return { ok: false, reason: `ffmpeg failed: ${res.stderr.split('\n')[0]}` };

    return { ok: true, path: outPath };
  } finally {
    if (nodeFs.existsSync(txtPath)) nodeFs.unlinkSync(txtPath);
    if (nodeFs.existsSync(rawPath)) nodeFs.unlinkSync(rawPath);
  }
}
