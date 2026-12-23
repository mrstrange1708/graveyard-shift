# Lodash Migration Marathon: 18 PRs Merged, One Human Rewrite Required

*We successfully migrated 18 modules to native code after ironing out a stubborn deep-merge helper. One file remains on the bench awaiting a manual intervention.*

## Night at a glance

| Metric | Count |
|---|---|
| Merged | 18 |
| Refused | 0 |
| Held | 0 |
| Skipped | 1 |
| Errors | 0 |
| Files still on lodash | 1 |
| lodash calls removed | 144 |
| Hours worked | 6.5 |
| Crashes survived | 0 |


_Worked on files for 1 h 7 min, then patrolled every 20 minutes until the shift ended (5 h 23 min)._
## The decision you made

- ✍️ You approved the **deep-merge** helper at 12:12 → built and merged as PR #14 → 18 waiting files re-queued → 18 merged.

## Shipped

- **lib/deploy/events/apiGateway/authorizers.js** — PR #15 — 60s — lodash: merge — proof 2/2 lines
- **lib/deploy/events/apiGateway/deployment.js** — PR #16 — 72s — lodash: merge — proof 3/3 lines
- **lib/deploy/stepFunctions/compileActivities.js** — PR #17 — 101s — lodash: merge — proof 10/10 lines
- **lib/deploy/events/apiGateway/apiKeys.js** — PR #18 — 129s — lodash: forEach, get, merge — proof 5/5 lines
- **lib/deploy/events/apiGateway/usagePlanKeys.js** — PR #19 — 84s — lodash: forEach, get, merge — proof 5/5 lines
- **lib/deploy/events/cloudWatchEvent/compileCloudWatchEventEvents.js** — PR #20 — 69s — lodash: forEach, get, merge — proof 7/7 lines
- **lib/deploy/events/schedule/compileScheduledEvents.js** — PR #21 — 70s — lodash: forEach, get, merge — proof 5/5 lines
- **lib/index.js** — PR #22 — 83s — lodash: forEach, isArray, isEmpty, merge — proof 5/5 lines
- **lib/deploy/events/apiGateway/restApi.js** — PR #23 — 88s — lodash: get, includes, isEmpty, merge — proof 10/10 lines
- **lib/deploy/events/apiGateway/iamRole.js** — PR #24 — 87s — lodash: get, has, merge — proof 6/6 lines
- **lib/deploy/events/apiGateway/cors.js** — PR #25 — 131s — lodash: forEach, has, includes, isInteger, mapKeys, merge — proof 9/9 lines
- **lib/deploy/events/apiGateway/lambdaPermissions.js** — PR #26 — 68s — lodash: get, has, isEmpty, merge, uniq, values, zipObject — proof 17/17 lines
- **lib/deploy/events/apiGateway/usagePlan.js** — PR #27 — 78s — lodash: get, has, merge — proof 10/10 lines
- **lib/deploy/events/apiGateway/resources.js** — PR #28 — 97s — lodash: every, find, keys, merge, reduce, some, sortBy — proof 14/14 lines
- **lib/deploy/stepFunctions/compileStateMachines.js** — PR #29 — 101s — lodash: cloneDeep, concat, forEach, get, has, isArray, isEmpty, mapValues, merge — proof 20/20 lines
- **lib/deploy/stepFunctions/compileNotifications.js** — PR #30 — 107s — lodash: cloneDeep, flatMap, get, isArray, isEmpty, isObject, isPlainObject, mapValues, merge, sortBy — proof 15/15 lines
- **lib/deploy/events/apiGateway/methods.js** — PR #31 — 311s — lodash: forOwn, get, has, mapKeys, merge, toInteger, toString — proof 31/31 lines
- **lib/deploy/stepFunctions/compileAlarms.js** — PR #32 — 75s — lodash: flatMap, get, has, isEmpty, isNil, isObject, keyBy, mapValues, merge, partition, uniq — proof 34/34 lines

## Held for a human — unproven changes

*None tonight.*

## Refused by SonarQube

*None tonight.*

## Skipped — needs a human

- **lib/deploy/stepFunctions/compileIamRole.js**: uses _.chain — needs a human rewrite

## What went wrong

- The deep-merge helper took 4 builds: build 1 left 9 lines the tests never ran; build 2 left 5 lines the tests never ran; build 3 disagreed with lodash _.merge on 13 of 13 contract cases. I threw each failed build away (none reached the base branch); build 4 passed and became PR #14.
- I noticed the merged deep-merge helper only 26 min later (I check for it on patrol), so the waiting files started late.
- The free model quota ran dry once; I slept 15 minutes and picked the same file back up — nothing was lost.
- After 1 h 7 min I had no safe work left: the last file needs a human, so I patrolled for the remaining 5 h 23 min without spending model calls.

## What I need from you

- **uses _.chain — needs a human rewrite** (1 file: lib/deploy/stepFunctions/compileIamRole.js)
  → Rewrite by hand: _.chain pipelines have no safe one-to-one native replacement.

## Timeline

- **12:08**: clocked in
- **12:08**: SKIPPED: needs a shared deep-merge helper (lib/utils/deep-merge.js) — approve it with: npm run approve -- deep-merge (×11)
- **12:08**: model provider busy or out of free quota — sleeping 15 min, then retrying lib/deploy/events/apiGateway/lambdaPermissions.js
- **12:12**: human approved the deep-merge helper (×4)
- **12:19**: merging helper deep-merge PR #14
- **12:23**: SKIPPED: needs a shared deep-merge helper (lib/utils/deep-merge.js) — approve it with: npm run approve -- deep-merge (×5)
- **12:25**: SKIPPED: uses _.chain — needs a human rewrite
- **12:25**: SKIPPED: needs a shared deep-merge helper (lib/utils/deep-merge.js) — approve it with: npm run approve -- deep-merge (×2)
- **12:45**: the approved deep-merge helper is on master — re-queued 18 files that were waiting for it
- **12:46**: MERGED PR #15 — proof 2/2 lines
- **12:47**: MERGED PR #16 — proof 3/3 lines
- **12:49**: MERGED PR #17 — proof 10/10 lines
- **12:51**: MERGED PR #18 — proof 5/5 lines
- **12:52**: MERGED PR #19 — proof 5/5 lines
- **12:54**: MERGED PR #20 — proof 7/7 lines
- **12:55**: MERGED PR #21 — proof 5/5 lines
- **12:56**: MERGED PR #22 — proof 5/5 lines
- **12:58**: MERGED PR #23 — proof 10/10 lines
- **12:59**: MERGED PR #24 — proof 6/6 lines
- **13:01**: MERGED PR #25 — proof 9/9 lines
- **13:02**: MERGED PR #26 — proof 17/17 lines
- **13:04**: MERGED PR #27 — proof 10/10 lines
- **13:05**: MERGED PR #28 — proof 14/14 lines
- **13:07**: MERGED PR #29 — proof 20/20 lines
- **13:09**: MERGED PR #30 — proof 15/15 lines
- **13:14**: MERGED PR #31 — proof 31/31 lines
- **13:15**: MERGED PR #32 — proof 34/34 lines
- **18:38**: clocked out — 18 merged, 0 refused, 1 skipped, 0 errors

> **Sign-off:** Logging off before my coffee turns into pure code, see you in the daylight.
