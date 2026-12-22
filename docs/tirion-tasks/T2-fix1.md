Review feedback on T2 (fix only these):
1. src/state.js readJson: do NOT swallow JSON parse errors. Only a missing file returns the fallback; a corrupt file must
   throw an Error that names the path (silently returning an empty ledger would make the crew redo finished work).
   Remove the try/catch. Add a test: corrupt file → throws.
2. counts(): use Object.hasOwn(counts, status) instead of counts.hasOwnProperty.
3. add(files) must call save() after adding so a crash right after a survey does not lose the queue. Test it by
   re-opening the ledger from disk after add().
4. src/log.js: use the LOCAL date for the log file name (YYYY-MM-DD from getFullYear/getMonth/getDate, zero padded),
   computed once at createLog time so one night stays in one file. Keep everything else.
Run `npm test` until green. Do not commit.
