import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const here = dirname(fileURLToPath(import.meta.url));
for (const cwd of [resolve(here, '..'), here]) {
  const result = spawnSync('npm', ['audit', '--json', '--audit-level=low', '--include=dev'], { cwd, encoding: 'utf8', maxBuffer: 33554432 });
  if (result.error) throw result.error;
  let report;
  try { report = JSON.parse(result.stdout); } catch { throw new Error(result.stderr || 'npm audit returned invalid JSON'); }
  if (result.status !== 0 || report.error || report.metadata?.vulnerabilities?.total !== 0) {
    console.error(JSON.stringify(report, null, 2));
    throw new Error('Zero-vulnerability audit required for ' + cwd);
  }
  console.log('Verified zero npm audit findings:', cwd);
}
const expected = JSON.parse(readFileSync(resolve(here, 'package.json'))).dependencies;
for (const [name, version] of Object.entries(expected)) {
  const installed = JSON.parse(readFileSync(resolve(here, 'node_modules', name, 'package.json')));
  assert.equal(installed.version, version, 'Unexpected installed ' + name);
}
