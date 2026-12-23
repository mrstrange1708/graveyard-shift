# Nine Migrated, Nineteen Stalled: A Long Night of Quota Wars

*The shift saw nine successful merges despite repeated model quota exhaustion and forced downtime. Nineteen files remain locked in queue awaiting a shared deep-merge utility.*

## Night at a glance

| Metric | Count |
|---|---|
| Merged | 9 |
| Refused | 0 |
| Held | 0 |
| Skipped | 19 |
| Errors | 0 |
| Files still on lodash | 19 |
| lodash calls removed | 47 |
| Hours worked | 3.66 |
| Crashes survived | 0 |


_Worked on files for 2 h 0 min, then patrolled every 20 minutes until the shift ended (1 h 40 min)._
## Shipped

- **lib/deploy/stepFunctions/iamStrategies/sqs.js** — PR #5 — 73s — lodash: has
- **lib/deploy/stepFunctions/notificationStrategies/kinesis.js** — PR #6 — 102s — lodash: get, has
- **lib/yamlParser.js** — PR #7 — 311s — lodash: isEmpty
- **lib/deploy/events/apiGateway/requestValidators.js** — PR #8 — 86s — lodash: get, isObject
- **lib/deploy/stepFunctions/iamStrategies/lambda.js** — PR #9 — 102s — lodash: has, isString
- **lib/deploy/stepFunctions/notificationStrategies/sqs.js** — PR #10 — 111s — lodash: get, has, isString, last
- **lib/deploy/stepFunctions/iamStrategies/redshiftData.js** — PR #11 — 66s — lodash: has
- **lib/deploy/events/apiGateway/validate.js** — PR #12 — 235s — lodash: forEach, get, has, isString, union
- **lib/utils/aws.js** — PR #13 — 233s — lodash: get, has, isObjectLike

## Held for a human — unproven changes

*None tonight.*

## Refused by SonarQube

*None tonight.*

## Skipped — needs a human

- **lib/deploy/events/apiGateway/authorizers.js**: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it
- **lib/deploy/events/apiGateway/deployment.js**: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it
- **lib/deploy/stepFunctions/compileActivities.js**: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it
- **lib/deploy/events/apiGateway/apiKeys.js**: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it
- **lib/deploy/events/apiGateway/usagePlanKeys.js**: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it
- **lib/deploy/events/cloudWatchEvent/compileCloudWatchEventEvents.js**: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it
- **lib/deploy/events/schedule/compileScheduledEvents.js**: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it
- **lib/index.js**: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it
- **lib/deploy/events/apiGateway/restApi.js**: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it
- **lib/deploy/events/apiGateway/iamRole.js**: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it
- **lib/deploy/events/apiGateway/cors.js**: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it
- **lib/deploy/events/apiGateway/lambdaPermissions.js**: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it
- **lib/deploy/events/apiGateway/usagePlan.js**: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it
- **lib/deploy/events/apiGateway/resources.js**: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it
- **lib/deploy/stepFunctions/compileStateMachines.js**: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it
- **lib/deploy/stepFunctions/compileNotifications.js**: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it
- **lib/deploy/stepFunctions/compileIamRole.js**: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it
- **lib/deploy/events/apiGateway/methods.js**: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it
- **lib/deploy/stepFunctions/compileAlarms.js**: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it

## What went wrong

- The free model quota ran dry 6 times; each time I slept 15 minutes and picked the same file back up — nothing was lost.
- No sign of life from 23:05 to 00:24 (~79 min): the computer was asleep, so I was too.
- I went silent at 00:24 and never clocked out — the computer went to sleep or I was stopped. 170 minutes of the shift were lost; no work was done or faked while asleep.
- After 2 h I had no safe work left: the last 19 files need a human, so I patrolled for the remaining 1 h 40 min without spending model calls.

## What I need from you

- **needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it** (19 files: lib/deploy/events/apiGateway/authorizers.js, lib/deploy/events/apiGateway/deployment.js, lib/deploy/stepFunctions/compileActivities.js, lib/deploy/events/apiGateway/apiKeys.js, lib/deploy/events/apiGateway/usagePlanKeys.js, lib/deploy/events/cloudWatchEvent/compileCloudWatchEventEvents.js, lib/deploy/events/schedule/compileScheduledEvents.js, lib/index.js, lib/deploy/events/apiGateway/restApi.js, lib/deploy/events/apiGateway/iamRole.js, lib/deploy/events/apiGateway/cors.js, lib/deploy/events/apiGateway/lambdaPermissions.js, lib/deploy/events/apiGateway/usagePlan.js, lib/deploy/events/apiGateway/resources.js, lib/deploy/stepFunctions/compileStateMachines.js, lib/deploy/stepFunctions/compileNotifications.js, lib/deploy/stepFunctions/compileIamRole.js, lib/deploy/events/apiGateway/methods.js, lib/deploy/stepFunctions/compileAlarms.js)
  → Approve the shared deep-merge helper with `npm run approve -- deep-merge`; the next shift builds it as its own gated PR, then migrates these files.

## Timeline

- **20:44**: clocked in
- **20:45**: MERGED PR #5
- **20:47**: REFUSED: Tirion could not complete the change: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please c
- **20:47**: model provider busy or out of free quota — sleeping 15 min, then retrying lib/deploy/stepFunctions/notificationStrategies/kinesis.js
- **21:02**: REFUSED: Tirion could not complete the change: provider request failed: Google rejected request (RESOURCE_EXHAUSTED): You exceeded your current quota, please c
- **21:02**: model provider busy or out of free quota — sleeping 15 min, then retrying lib/deploy/stepFunctions/notificationStrategies/kinesis.js
- **21:19**: MERGED PR #6
- **21:19**: model provider busy or out of free quota — sleeping 15 min, then retrying lib/yamlParser.js
- **21:39**: MERGED PR #7
- **21:40**: model provider busy or out of free quota — sleeping 15 min, then retrying lib/deploy/events/apiGateway/requestValidators.js
- **21:57**: MERGED PR #8
- **21:58**: MERGED PR #9
- **22:00**: MERGED PR #10
- **22:01**: MERGED PR #11
- **22:05**: MERGED PR #12
- **22:09**: MERGED PR #13
- **22:09**: SKIPPED: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it (×13)
- **22:13**: model provider busy or out of free quota — sleeping 15 min, then retrying lib/deploy/events/apiGateway/resources.js
- **22:28**: SKIPPED: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it (×5)
- **22:29**: model provider busy or out of free quota — sleeping 15 min, then retrying lib/deploy/stepFunctions/compileAlarms.js
- **22:45**: SKIPPED: needs a shared deep-merge helper (lib/utils/deep-merge.js) — a human should approve adding it

> **Sign-off:** Coffee is empty, the server is quiet, and I'm officially clocking out to dream of higher quotas.
