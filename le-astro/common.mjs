import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
export const here = path.dirname(fileURLToPath(import.meta.url));
export const root = path.resolve(here, '..');
export const work = path.join(here, '.work');
export const dist = path.join(root, 'dist');
export const origin = 'https://www.lifeeducation.org';
export const candidate = path.join(work, 'candidate');
export const rollback = path.join(work, 'rollback');
const checkout = spawnSync('git', ['rev-parse','HEAD'], {cwd:root,encoding:'utf8'});
export const pin = checkout.status === 0 ? checkout.stdout.trim() : (process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || '');
assert(/^[0-9a-f]{40}$/.test(pin), 'Missing checkout identity');
export const hash = data => createHash('sha256').update(data).digest('hex');
export const read = file => fs.readFileSync(file, 'utf8');
export const json = file => JSON.parse(read(file));
export function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}
export function save(file, value) { write(file, JSON.stringify(value, null, 2) + '\n'); }
export function command(exe, args, cwd = root, env = {}) {
  const result = spawnSync(exe, args, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, [exe, ...args].join(' ') + ' failed');
}
export function files(directory, prefix = '') {
  const result = [];
  for (const entry of fs.readdirSync(path.join(directory, prefix), { withFileTypes: true }).sort((a,b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    const name = path.posix.join(prefix, entry.name);
    assert(!entry.isSymbolicLink(), 'Symlink refused: ' + name);
    if (entry.isDirectory()) result.push(...files(directory, name));
    else { assert(entry.isFile(), 'Non-file refused: ' + name); result.push(name); }
  }
  return result;
}
export function inventory(directory) {
  return Object.fromEntries(files(directory).map(name => [name, hash(fs.readFileSync(path.join(directory, name)))]));
}
export const digest = directory => hash(JSON.stringify(inventory(directory)));
export function safePath(base, relative) {
  assert(relative && !relative.includes('\\') && !relative.includes('\0'), 'Invalid relative path');
  const target = path.resolve(base, relative);
  assert(target.startsWith(path.resolve(base) + path.sep), 'Path escaped output: ' + relative);
  return target;
}
export function normalize(value) {
  const pathname = value.replace(/\/+$/, '') || '/';
  assert(/^\/(?:[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)*)?$/.test(pathname), 'Unsupported canonical path: ' + value);
  assert(!pathname.split('/').some(x => x === '.' || x === '..'));
  return pathname;
}
export function routeFile(directory, pathname) {
  const relative = normalize(pathname).slice(1);
  const options = relative ? [relative + '/index.html', relative + '.html', relative] : ['index.html'];
  for (const option of options) {
    const file = safePath(directory, option);
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return option;
  }
  return null;
}
export function sourceCheck() {
  if (checkout.status === 0) {
    command('git', ['diff', '--exit-code', '--quiet', pin, '--', '.', ':(exclude)public/sitemap.xml', ':(exclude)api/ask/corpus.generated.mjs']);
    const extra = spawnSync('git', ['ls-files', '--others', '--exclude-standard'], {cwd:root,encoding:'utf8'});
    assert.equal(extra.status, 0);
    // The Vercel build wrapper emits these exact two metadata files before our build.
    // Never allow any other untracked path or relax the tracked-source check.
    const platformFiles = new Set(process.env.VERCEL === '1' ? [
      '.vercel/project.json', '.vercel/static-build/package-manifest.json'
    ] : []);
    const unexpected = extra.stdout.split('\n').filter(name => name && !platformFiles.has(name));
    assert.deepEqual(unexpected, [], 'Unexpected untracked source');
  } else assert(process.env.VERCEL_GIT_COMMIT_SHA === pin, 'Unverified source checkout');
  command('sha256sum', ['-c', 'SOURCE.sha256', '--quiet'], here);
}
export function validators() {
  const scripts = json(path.join(root, 'package.json')).scripts;
  for (const name of ['validate:site', 'validate:discovery', 'validate:llms-integrity', 'validate:post-contract']) {
    assert(scripts[name], 'Required baseline validator unavailable: ' + name);
    command('npm', ['run', name]);
  }
}
