import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { root, here, work, dist, candidate, rollback, pin, sourceCheck, validators, json, digest, hash, save } from './common.mjs';
const action = process.argv[2];
const reviewed = process.argv[3];
const approvalFile = path.join(work, 'approved.json');
const active = path.join(work, 'active.json');
const interrupted = path.join(work, 'validation-baseline');
sourceCheck();
if (action === 'rollback' && fs.existsSync(interrupted)) {
  assert(!fs.existsSync(rollback), 'Ambiguous recovery state');
  if (fs.existsSync(dist)) {
    assert(!fs.existsSync(candidate), 'Refusing to overwrite candidate');
    fs.renameSync(dist, candidate);
  }
  fs.renameSync(interrupted, dist);
  console.log('Restored baseline after interrupted candidate validation');
  process.exit(0);
}
assert(fs.existsSync(approvalFile), 'No reviewed candidate is available');
const approved = json(approvalFile);
assert.equal(approved.pin, pin);
if (action === 'rollback') {
  if (!fs.existsSync(rollback)) {
    assert(fs.existsSync(dist) && digest(dist) === approved.baseline, 'No known rollback baseline');
    console.log('Original Vite baseline already active');
    process.exit(0);
  }
  assert.equal(digest(rollback), approved.baseline, 'Rollback baseline digest mismatch');
  if (fs.existsSync(dist)) {
    assert.equal(digest(dist), approved.candidate, 'Active release changed; manual recovery required');
    assert(!fs.existsSync(candidate));
    fs.renameSync(dist, candidate);
  }
  fs.renameSync(rollback, dist);
  fs.rmSync(active, { force: true });
  console.log('Original Vite dist restored:', approved.baseline);
} else if (action === 'stage') {
  assert(/^[a-f0-9]{64}$/.test(reviewed || ''), 'Exact reviewed digest required');
  assert.equal(reviewed, approved.candidate, 'Digest was not approved');
  assert(approved.validatorsPassed && approved.browserPassed);
  assert.equal(hash(fs.readFileSync(path.join(here, 'package-lock.json'))), approved.lock, 'Candidate lock changed');
  assert.equal(hash(fs.readFileSync(path.join(root, 'package-lock.json'))), approved.rootLock);
  assert.equal(hash(fs.readFileSync(path.join(here, 'SOURCE.sha256'))), approved.source, 'Candidate source changed');
  if (fs.existsSync(rollback)) {
    assert.equal(digest(rollback), approved.baseline);
    assert.equal(digest(dist), reviewed);
    console.log('Reviewed candidate already staged');
    process.exit(0);
  }
  assert.equal(digest(dist), approved.baseline, 'Original build changed since validation');
  assert.equal(digest(candidate), reviewed, 'Candidate bytes changed since validation');
  fs.renameSync(dist, rollback);
  try {
    fs.renameSync(candidate, dist);
    validators();
    assert.equal(digest(dist), reviewed, 'Staged bytes changed');
    sourceCheck();
    save(active, { candidate: reviewed, baseline: approved.baseline });
    console.log('Reviewed static candidate staged locally in dist. No deployment performed.');
    console.log('Rollback: bash le-astro/run rollback');
  } catch (error) {
    if (fs.existsSync(dist) && !fs.existsSync(candidate)) fs.renameSync(dist, candidate);
    if (!fs.existsSync(dist)) fs.renameSync(rollback, dist);
    throw error;
  }
} else throw new Error('Unknown release action');
