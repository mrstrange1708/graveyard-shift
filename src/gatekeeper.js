import { run } from './run.js';

async function gh(args, { ghBin = 'gh' } = {}) {
  const r = await run(ghBin, args);
  if (r.code !== 0) {
    throw new Error(`gh ${args[0]} ${args[1]} failed: ${r.stderr.trim()}`);
  }
  return r.stdout;
}

export async function openOrReusePr({ repo, branch, base, title, body, ghBin = 'gh' }) {
  const out = await gh(['pr', 'list', '--repo', repo, '--head', branch, '--state', 'open', '--json', 'number,url'], { ghBin });
  const list = JSON.parse(out || '[]');
  if (list.length > 0) {
    return { number: list[0].number, url: list[0].url, reused: true };
  }
  const createOut = await gh(['pr', 'create', '--repo', repo, '--base', base, '--head', branch, '--title', title, '--body', body], { ghBin });
  const match = createOut.match(/https?:\/\/\S+\/pull\/(\d+)/);
  if (!match) {
    throw new Error('Could not find PR URL in gh output');
  }
  return { number: Number(match[1]), url: match[0], reused: false };
}

function sonarHeaders(token) {
  return { Authorization: 'Basic ' + Buffer.from(`${token}:`).toString('base64') };
}

async function sonarGet({ sonarUrl, token, fetchFn }, path, params) {
  const url = new URL(`${sonarUrl}${path}`);
  Object.keys(params).forEach(k => url.searchParams.append(k, params[k]));
  const res = await fetchFn(url, { headers: sonarHeaders(token) });
  if (!res.ok) {
    throw new Error(`SonarQube ${path} HTTP ${res.status}`);
  }
  return res.json();
}

export async function waitForSonar({ sonarUrl, token, projectKey, prNumber, headSha, timeoutMs = 15 * 60e3,
  pollMs = 15e3, fetchFn = fetch, sleep = (ms) => new Promise(r => setTimeout(r, ms)), now = Date.now }) {
  const start = now();
  const dashboardUrl = `${sonarUrl}/dashboard?id=${encodeURIComponent(projectKey)}&pullRequest=${prNumber}`;
  while (now() - start < timeoutMs) {
    const listParams = { project: projectKey };
    const listData = await sonarGet({ sonarUrl, token, fetchFn }, '/api/project_pull_requests/list', listParams);
    const pr = listData.pullRequests?.find(p => String(p.key) === String(prNumber));
    if (pr?.analysisDate && pr.commit?.sha === headSha) {
      const statusParams = { projectKey, pullRequest: String(prNumber) };
      if (!projectKey) {
        delete statusParams.projectKey;
      }
      const gate = await sonarGet({ sonarUrl, token, fetchFn }, '/api/qualitygates/project_status', statusParams);
      const status = gate.projectStatus.status;
      const failed = gate.projectStatus.conditions.filter(c => c.status !== 'OK');
      let issues = [];
      if (status !== 'OK') {
        const issuesData = await sonarGet({ sonarUrl, token, fetchFn }, '/api/issues/search', { componentKeys: projectKey, pullRequest: String(prNumber), resolved: 'false', ps: '50' });
        issues = issuesData.issues.map(i => ({ rule: i.rule, severity: i.severity, line: i.line ?? null, message: i.message, component: i.component }));
      }
      return { analyzed: true, passed: status === 'OK', status, failedConditions: failed, issues, dashboardUrl };
    }
    await sleep(pollMs);
  }
  return { analyzed: false, passed: false, reason: 'SonarQube analysis did not arrive within the time limit — PR left open for a human', dashboardUrl };
}

export async function commentPr({ repo, number, body, ghBin = 'gh' }) {
  return gh(['pr', 'comment', String(number), '--repo', repo, '--body', body], { ghBin });
}

export async function mergePr({ repo, number, headSha, ghBin = 'gh' }) {
  const args = ['pr', 'merge', String(number), '--repo', repo, '--squash', '--delete-branch'];
  if (headSha) {
    args.push('--match-head-commit', headSha);
  }
  return gh(args, { ghBin });
}

export async function closePr({ repo, number, comment, ghBin = 'gh' }) {
  return gh(['pr', 'close', String(number), '--repo', repo, '--comment', comment, '--delete-branch'], { ghBin });
}
