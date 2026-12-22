import { run } from './run.js';

async function git(cwd, args) {
  const result = await run('git', args, { cwd });
  if (result.code !== 0) {
    throw new Error(`Git command failed: git ${args.join(' ')} (code ${result.code})\n${result.stderr}`);
  }
  return result;
}

export async function freshBranch(cwd, branch, base) {
  await git(cwd, ['fetch', 'origin', base]);
  await git(cwd, ['checkout', '-B', branch, `origin/${base}`]);
  await git(cwd, ['reset', '--hard', `origin/${base}`]);
  await git(cwd, ['clean', '-fd']);
}

export async function filesChangedSince(cwd, baseRef) {
  const { stdout: diffStdout } = await git(cwd, ['diff', '--name-only', baseRef]);
  const { stdout: lsStdout } = await git(cwd, ['ls-files', '--others', '--exclude-standard']);
  const files = new Set([...diffStdout.split('\n'), ...lsStdout.split('\n')].filter(Boolean));
  return Array.from(files).sort((a, b) => a.localeCompare(b));
}

export async function commitAll(cwd, message) {
  const status = await git(cwd, ['status', '--porcelain']);
  if (!status.stdout.trim()) return false;
  await git(cwd, ['add', '.']);
  await git(cwd, ['commit', '-m', message]);
  return true;
}

export async function pushBranch(cwd, branch) {
  await git(cwd, ['push', '-f', '-u', 'origin', branch]);
}

export async function headSha(cwd) {
  const { stdout } = await git(cwd, ['rev-parse', 'HEAD']);
  return stdout.trim();
}

export async function checkoutBranch(cwd, branch) {
  await git(cwd, ['checkout', branch]);
}

export async function checkoutBase(cwd, base) {
  await git(cwd, ['checkout', base]);
}

export async function syncBase(cwd, base) {
  await git(cwd, ['fetch', 'origin', base]);
  await git(cwd, ['checkout', base]);
  await git(cwd, ['reset', '--hard', `origin/${base}`]);
}

export async function discardChanges(cwd) {
  await git(cwd, ['reset', '--hard']);
  await git(cwd, ['clean', '-fd']);
}
