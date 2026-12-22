import fs from 'node:fs';
import path from 'node:path';

export function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tempPath = `${filePath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2));
  fs.renameSync(tempPath, filePath);
}

export function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export function checkpointPath(stateDir, file) {
  const slug = file.replace(/[^a-z0-9]/gi, '-');
  return path.join(stateDir, 'checkpoints', `${slug}.json`);
}

export function openLedger(stateDir) {
  const ledgerPath = path.join(stateDir, 'ledger.json');
  let data;
  if (!fs.existsSync(ledgerPath)) {
    data = {
      night: '',
      startedAt: new Date().toISOString(),
      items: {}
    };
  } else {
    data = readJson(ledgerPath);
  }

  return {
    data,
    save() {
      writeJsonAtomic(ledgerPath, this.data);
    },
    add(files) {
      for (const file of files) {
        if (!this.data.items[file]) {
          this.data.items[file] = {
            status: 'pending',
            attempts: 0,
            prUrl: '',
            prNumber: null,
            reason: '',
            startedAt: null,
            finishedAt: null,
            durationMs: null
          };
        }
      }
      this.save();
    },
    set(file, patch) {
      if (this.data.items[file]) {
        this.data.items[file] = { ...this.data.items[file], ...patch, updatedAt: new Date().toISOString() };
        this.save();
      }
    },
    next() {
      return Object.keys(this.data.items).find(f => this.data.items[f].status === 'pending');
    },
    inProgress() {
      return Object.keys(this.data.items).find(f => this.data.items[f].status === 'in_progress');
    },
    counts() {
      const counts = { pending: 0, in_progress: 0, merged: 0, refused: 0, held: 0, skipped: 0, error: 0 };
      for (const file in this.data.items) {
        const status = this.data.items[file].status;
        if (Object.hasOwn(counts, status)) {
          counts[status]++;
        }
      }
      return counts;
    }
  };
}
