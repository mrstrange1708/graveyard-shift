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

export async function changedFiles(cwd) {
  const { stdout } = await git(cwd, ['status', '--porcelain', '--untracked-files=all']);
  return stdout.split('\n')
    .map(line => line.trim().split(' ').slice(-1)[0])
    .filter(Boolean);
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

export async function checkoutBase(cwd, base) {
  await git(cwd, ['checkout', base]);
}
