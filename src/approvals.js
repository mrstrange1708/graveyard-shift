import fs from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic, readJson } from './state.js';

export function readApprovals(stateDir) {
  const filePath = path.join(stateDir, 'approvals.json');
  if (!fs.existsSync(filePath)) {
    return {};
  }
  try {
    return readJson(filePath);
  } catch {
    return {};
  }
}

export function approve(stateDir, name) {
  const filePath = path.join(stateDir, 'approvals.json');
  const approvals = readApprovals(stateDir);
  approvals[name] = {
    approvedAt: new Date().toISOString()
  };
  writeJsonAtomic(filePath, approvals);
  return approvals[name];
}
