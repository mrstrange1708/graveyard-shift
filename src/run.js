import { spawn } from 'node:child_process';
import { env as processEnv } from 'node:process';

export function run(cmd, args, { cwd, input, timeoutMs, env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      env: { ...processEnv, ...env },
      stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          child.kill('SIGTERM');
        }, timeoutMs)
      : null;

    child.stdout.on('data', (data) => stdout += data);
    child.stderr.on('data', (data) => stderr += data);

    child.on('error', (err) => {
      if (timer) clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      if (timedOut) {
        resolve({ code: 124, stdout, stderr: stderr + '\nTimed out' });
      } else {
        resolve({ code, stdout, stderr });
      }
    });

    if (input) {
      child.stdin.write(input);
      child.stdin.end();
    }
  });
}
