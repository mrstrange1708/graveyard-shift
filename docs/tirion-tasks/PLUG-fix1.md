The real pull-the-plug test exposed a durability bug. Fix exactly these (keep all tests green, add the named tests):

ROOT CAUSE: after kill -9 between "inspect" and "gate", Tirion's change was still UNCOMMITTED in the target working
tree. On restart the Foreman called syncBase() (checkout base + reset --hard) BEFORE resuming, which wiped it; the
resumed gate step then committed nothing, used the BASE branch's head sha, and waited 15 min for a SonarQube analysis
that could never come.

1. src/file-workflow.js migrate: right after a successful Tirion run (result.ok), commit the change on the night branch:
   git.commitAll(targetDir, "refactor(<file>): replace lodash with native JS [graveyard-shift]"). The work is now durable
   in git. publish() must first `await git.checkoutBranch(targetDir, branch)` (new helper below), then commitAll (it
   returns false when there is nothing new — fine), pushBranch, headSha (now the night branch head).
   repair: also checkoutBranch before running Tirion, and commit after it.
2. src/git.js: add checkoutBranch(cwd, branch) → git checkout <branch> (throwing helper).
3. src/foreman.js ORDER at clock-in: clock in → RESUME the in-progress file (if any) → only then syncBase + survey.
   syncBase must never run while a file is in_progress. Foreman test: with an in_progress file + checkpoint, resume
   is called BEFORE syncBase (record call order).
4. Sonar timeout is not a gate failure: in gate/repair, if the sonar result has analyzed === false, the log line must
   say `SonarQube analysis did not arrive in time` (not "ERROR") and decide's refusal reason must be
   "SonarQube analysis did not arrive within the time limit — PR left open for a human" and in that case do NOT close
   the PR (leave it open; ledger status "refused"). When the gate really failed, the reason must list the failed
   conditions as "<metricKey> = <actualValue> (limit <errorThreshold>)" from failedConditions — never an empty list.
5. src/file-workflow.js createFileRunner checkpoint log: log.line("💾", `checkpoint: done [...] next [...]`) — two args
   (it currently prints "undefined").
6. src/reporter.js webhook payload: add allowed_mentions: { parse: [] } and replace "@everyone"/"@here" and any
   "<@" in narrative text with a harmless form (e.g. "@​everyone"), so a model reply can never mass-ping.
Test for 1: a workflow test where the second runner resumes from a checkpoint after "inspect": publish calls
checkoutBranch with the night branch BEFORE commitAll/pushBranch.
Run `npm test` until green. Do not commit.
