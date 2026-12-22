Review feedback on T5: rewrite src/gatekeeper.js to this exact design. No execSync, no shell strings, no empty catch.

import { run } from './run.js';

async function gh(args, { ghBin = 'gh' } = {})  → const r = await run(ghBin, args); if r.code !== 0 throw
  new Error(`gh ${args[0]} ${args[1]} failed: ${r.stderr.trim()}`); return r.stdout;

export async function openOrReusePr({ repo, branch, base, title, body, ghBin = 'gh' })
  1. out = await gh(['pr','list','--repo',repo,'--head',branch,'--state','open','--json','number,url'], { ghBin })
     list = JSON.parse(out || '[]'); if list.length → return { number: list[0].number, url: list[0].url, reused: true }
  2. out = await gh(['pr','create','--repo',repo,'--base',base,'--head',branch,'--title',title,'--body',body], { ghBin })
     NOTE: `gh pr create` has NO --json flag; it prints the PR URL. url = the last line of out matching /\/pull\/(\d+)/;
     return { number: Number(match[1]), url, reused: false }. Throw if no URL is found.

function sonarHeaders(token) → { Authorization: 'Basic ' + Buffer.from(`${token}:`).toString('base64') }
async function sonarGet({ sonarUrl, token, fetchFn }, path, params) → builds the URL with URLSearchParams,
  res = await fetchFn(url, { headers: sonarHeaders(token) }); if (!res.ok) throw new Error(`SonarQube ${path} HTTP ${res.status}`); return res.json()

export async function waitForSonar({ sonarUrl, token, projectKey, prNumber, headSha, timeoutMs = 15 * 60e3,
                                     pollMs = 15e3, fetchFn = fetch, sleep = (ms) => new Promise(r => setTimeout(r, ms)), now = Date.now })
  loop until now() - start >= timeoutMs:
    data = sonarGet('/api/project_pull_requests/list', { project: projectKey })
    pr = data.pullRequests?.find(p => p.key === String(prNumber))
    if pr?.analysisDate && pr.commit?.sha === headSha → break and evaluate; else await sleep(pollMs)
  on timeout return { analyzed: false, passed: false, reason: 'timeout', dashboardUrl }
  evaluate: gate = sonarGet('/api/qualitygates/project_status', { projectKey, pullRequest: String(prNumber) })
    status = gate.projectStatus.status; failed = gate.projectStatus.conditions.filter(c => c.status !== 'OK')
    issues = [] unless status !== 'OK', then sonarGet('/api/issues/search', { componentKeys: projectKey,
      pullRequest: String(prNumber), resolved: 'false', ps: '50' }).issues.map(i => ({ rule: i.rule,
      severity: i.severity, line: i.line ?? null, message: i.message, component: i.component }))
    return { analyzed: true, passed: status === 'OK', status, failedConditions: failed, issues, dashboardUrl }
  dashboardUrl = `${sonarUrl}/dashboard?id=${encodeURIComponent(projectKey)}&pullRequest=${prNumber}`

export async function mergePr({ repo, number, ghBin = 'gh' }) → gh(['pr','merge',String(number),'--repo',repo,'--squash','--delete-branch'])
export async function closePr({ repo, number, comment, ghBin = 'gh' }) → gh(['pr','close',String(number),'--repo',repo,'--comment',comment,'--delete-branch'])

Update test/gatekeeper.test.js + test/fixtures/fake-gh.mjs accordingly: fake gh (executable node script, path passed
as ghBin) records its argv to a JSON-lines file given by env FAKE_GH_LOG; for `pr list` prints the contents of env
FAKE_GH_LIST (default "[]"); for `pr create` prints "https://github.com/o/r/pull/7". Tests: reuse existing PR;
create parses number 7; a title containing quotes and $(rm -rf) is passed verbatim as one argv entry; waitForSonar
polls until sha matches (fake fetch: first no analysisDate, then analyzed) and maps issues on ERROR; timeout path
with a fake `now`. Run `npm test` until green. Do not commit.
