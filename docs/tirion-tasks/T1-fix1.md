Review feedback on T1 (fix only these, change nothing else):
1. The Omega dependencies are NOT installed: node_modules/@future-agi does not exist and there is no package-lock.json.
   Run `npm install` in the repo root (network is allowed; npm cache is set via npm_config_cache) and make sure
   node_modules/@future-agi/omega-core exists and package-lock.json is created. If npm fails, show the exact error.
2. .gitignore must NOT ignore `runs/` (the night logs are committed). Remove that line.
3. Add a test in test/config.test.js asserting `config.plannerModel` defaults to "google:gemini-3.5-flash-lite" and that
   `import("@future-agi/omega-core")` resolves and exports `defineWorkflow` (proves the dependency is installed).
Run `npm test` until green.
