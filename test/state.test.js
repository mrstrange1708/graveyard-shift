import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { writeJsonAtomic, readJson, openLedger, checkpointPath } from '../src/state.js';

describe('state.js', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'state-test-'));

  it('writeJsonAtomic leaves valid JSON', () => {
    const file = path.join(tmpDir, 'test.json');
    const data = { foo: 'bar' };
    writeJsonAtomic(file, data);
    assert.deepEqual(readJson(file), data);
  });

  it('openLedger add() does not reset existing items', () => {
    const ledger = openLedger(tmpDir);
    ledger.add(['a.js']);
    ledger.set('a.js', { status: 'merged' });
    ledger.add(['a.js', 'b.js']);
    assert.equal(ledger.data.items['a.js'].status, 'merged');
    assert.equal(ledger.data.items['b.js'].status, 'pending');
  });

  it('openLedger next()/inProgress()', () => {
    const tmpDirLocal = fs.mkdtempSync(path.join(os.tmpdir(), 'state-test-next-'));
    const ledger = openLedger(tmpDirLocal);
    ledger.add(['c.js']);
    assert.equal(ledger.next(), 'c.js');
    ledger.set('c.js', { status: 'in_progress' });
    assert.equal(ledger.inProgress(), 'c.js');
    assert.equal(ledger.next(), undefined);
  });

  it('readJson throws on corrupt JSON', () => {
    const file = path.join(tmpDir, 'corrupt.json');
    fs.writeFileSync(file, '{ invalid');
    assert.throws(() => readJson(file), SyntaxError);
  });

  it('add() persists to disk', () => {
    const tmpDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'state-persist-'));
    const ledger = openLedger(tmpDir2);
    ledger.add(['d.js']);
    const ledgerOnDisk = JSON.parse(fs.readFileSync(path.join(tmpDir2, 'ledger.json'), 'utf8'));
    assert.equal(ledgerOnDisk.items['d.js'].status, 'pending');
  });

  it('checkpointPath handles special characters', () => {
    assert.ok(checkpointPath(tmpDir, 'a/b.js').includes('a-b-js'));
  });
});
