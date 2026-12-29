import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { root, here, work, dist, candidate, rollback, command, read, json, save, inventory, digest, hash, sourceCheck, validators, routeFile, pin, files } from './common.mjs';
import { sitemap, planFor, assertHosting } from './prepare.mjs';
import { leTransform } from './transform.mjs';
import { verify } from './verify.mjs';
import { browserTests } from './browser.mjs';
import {emitLogin,siteLoginOptions} from '../scripts/shared-comments/emit-login.mjs';
const requireRoot = createRequire(path.join(root, 'package.json'));
command(process.execPath,['--test','lib/shared-comments/site-runtime/site-runtime.test.mjs','lib/shared-comments/site-runtime/deployment.test.mjs','lib/shared-comments/site-runtime/reader-client.test.mjs'],root);
const vite = await import(pathToFileURL(requireRoot.resolve('vite')).href);
const viteBuild = vite.build || vite.default?.build;
assert.equal(typeof viteBuild, 'function', 'Root project Vite build API unavailable');
sourceCheck();
assert(!fs.existsSync(rollback), 'A staged release is active');
assert(!fs.existsSync(path.join(work, 'validation-baseline')), 'Recover interrupted validation before rebuilding');
if (fs.existsSync(work)) fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
fs.mkdirSync(path.join(work, 'empty-public'));
const main = read(path.join(root, 'src/main.tsx'));
assert(/global\.css/.test(main) && /share\.css/.test(main), 'Expected original global/share CSS imports');
const scripts = json(path.join(root, 'package.json')).scripts;
assert(scripts.build && scripts.check, 'Original build/check script unavailable');
const browserRequired = process.argv.includes('--browser');
console.log('1. Running unchanged original Vite build');
command('npm', ['run', 'build']);
sourceCheck();
assert(fs.statSync(dist).isDirectory());
const baseline = inventory(dist);
const baselineDigest = digest(dist);
save(path.join(work, 'baseline-files.json'), baseline);
const routes = sitemap();
assertHosting();
save(path.join(work, 'routes.json'), routes);
const appRoutes = new Set(routes.map(r => r.path));
const postRoutes = new Set(routes.filter(r => r.path.startsWith('/posts/')).map(r => r.path.slice('/posts/'.length)));
const shared = {
  root,
  configFile: false,
  publicDir: false,
  envFile: false,
  // Keep SSR and hydrated client on the same explicit public UI build mode.
  define: { 'import.meta.env.VITE_COMMENTS_ENABLED': JSON.stringify(process.env.VITE_COMMENTS_ENABLED==='true'?'true':'false') },
  mode: 'production',
  base: '/',
  resolve: { alias: { '@': path.join(root, 'src') }, dedupe: ['react', 'react-dom'] },
  logLevel: 'warn'
};
process.env.NODE_ENV = 'production';
console.log('2. Compiling request-local React server adapter');
await viteBuild({
  ...shared,
  plugins: [leTransform({ label: 'server' })],
  build: {
    outDir: path.join(work, 'ssr'),
    emptyOutDir: true,
    ssr: path.join(here, 'server.jsx'),
    target: 'node24',
    minify: false,
    sourcemap: false,
    rollupOptions: { output: { format: 'es', entryFileNames: 'render.mjs', chunkFileNames: 'chunks/[name]-[hash].mjs' } }
  }
});
const renderer = await import(pathToFileURL(path.join(work, 'ssr/render.mjs')).href);
const catalog = renderer.catalog();
assert(catalog.length, 'Empty metadata glob');
const seen = new Set();
const excluded = [];
for (const meta of catalog) {
  assert(/^[A-Za-z0-9._~-]+$/.test(meta.dir) && /^[A-Za-z0-9._~-]+$/.test(meta.slug), 'Unsupported content directory or slug');
  assert(!seen.has(meta.slug), 'Duplicate metadata slug ' + meta.slug);
  seen.add(meta.slug);
  if (meta.draft) assert(!postRoutes.has(meta.slug), 'Draft in sitemap: ' + meta.slug);
  if (meta.draft || !postRoutes.has(meta.slug)) excluded.push(meta.dir);
  else assert(meta.hasBody, 'Published body missing: ' + meta.slug);
}
for (const slug of postRoutes) assert(seen.has(slug), 'Sitemap post absent from explicit metadata glob: ' + slug);
assert(await renderer.unknown('__le_candidate_missing__'), 'Unknown slug resolves to content');
for (const meta of catalog.filter(m => m.draft)) assert(await renderer.unknown(meta.slug), 'Original loader resolves draft ' + meta.slug);
save(path.join(work, 'catalog.json'), catalog);
console.log('3. Compiling hydrated client without unpublished post glob entries');
const clientOut = path.join(work, 'client');
await viteBuild({
  ...shared,
  plugins: [leTransform({ label: 'client', excluded })],
  build: {
    outDir: clientOut,
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    manifest: 'manifest.json',
    cssCodeSplit: true,
    assetsInlineLimit: 0,
    rollupOptions: {
      input: path.join(here, 'client.jsx'),
      output: { entryFileNames: 'le-assets/[name]-[hash].js', chunkFileNames: 'le-assets/[name]-[hash].js', assetFileNames: 'le-assets/[name]-[hash][extname]' }
    }
  }
});
const manifest = json(path.join(clientOut, 'manifest.json'));
const entries = Object.values(manifest).filter(value => value.isEntry);
assert.equal(entries.length, 1, 'Expected one candidate client entry');
const client = entries[0].file;
assert(client.startsWith('le-assets/'));
for (const [name, record] of Object.entries(manifest)) {
  for (const dir of excluded) assert(!name.includes('/posts/' + dir + '/'), 'Excluded client module ' + name);
  assert(fs.existsSync(path.join(clientOut, record.file)), 'Missing manifest asset');
  for (const dependency of [...(record.imports || []), ...(record.dynamicImports || [])]) assert(manifest[dependency], 'Missing manifest import ' + dependency);
  for (const css of record.css || []) assert(fs.existsSync(path.join(clientOut, css)), 'Missing manifest stylesheet');
}
save(path.join(work, 'client-manifest.json'), manifest);
const plan = planFor(routes, client);
console.log('4. Running Astro static page generation for', plan.length, 'discovered application/404 routes');
command(path.join(here, 'node_modules/.bin/astro'), ['build'], here);
assert.equal(digest(dist), baselineDigest, 'Baseline changed during candidate build');
fs.cpSync(dist, candidate, { recursive: true, errorOnExist: true, force: false });
for (const prefix of ['le-assets', 'le-media']) assert(!fs.existsSync(path.join(candidate, prefix)), 'Staging namespace already exists: ' + prefix);
fs.cpSync(path.join(clientOut, 'le-assets'), path.join(candidate, 'le-assets'), { recursive: true });
if (fs.existsSync(path.join(work, 'media'))) fs.cpSync(path.join(work, 'media'), path.join(candidate, 'le-media'), { recursive: true });
const astroOut = path.join(work, 'astro');
for (const item of plan) {
  const generated = routeFile(astroOut, item.path);
  assert(generated, 'Astro did not emit ' + item.path);
  const target = path.join(candidate, item.file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(astroOut, generated), target);
}
const expectedAstroHtml = new Set(plan.map(item => routeFile(astroOut, item.path)));
for (const file of files(astroOut).filter(name => name.endsWith('.html'))) assert(expectedAstroHtml.has(file), 'Unexpected Astro HTML ' + file);
console.log('5. Checking complete SSR bodies, canonical metadata, assets, links and discovery bytes');
emitLogin(siteLoginOptions(root,candidate));
const report = verify({ routes, plan, baseline, excluded, client, catalog });
assert.equal(report.filter(r => r.path.startsWith('/posts/')).length, postRoutes.size);
assert.equal(report.filter(r => r.path.startsWith('/domains/')).length, [...appRoutes].filter(p => p.startsWith('/domains/')).length);
const candidateDigest = digest(candidate);
console.log('6. Running mocked local Chromium hydration, 404, keyboard and mobile tests');
if (browserRequired) await browserTests(report, catalog.filter(m => excluded.includes(m.dir)).map(m => m.slug));
else console.log('Browser checks run in separate CI verification gate.');
assert.equal(digest(candidate), candidateDigest, 'Browser suite modified candidate');
console.log('7. Running existing validators against the actual candidate mounted at dist');
const validationBaseline = path.join(work, 'validation-baseline');
fs.renameSync(dist, validationBaseline);
try {
  fs.renameSync(candidate, dist);
  try {
    validators();
    assert.equal(digest(dist), candidateDigest, 'Validator changed candidate bytes');
  } finally {
    if (fs.existsSync(dist) && !fs.existsSync(candidate)) fs.renameSync(dist, candidate);
  }
} finally {
  if (!fs.existsSync(dist)) fs.renameSync(validationBaseline, dist);
}
assert.equal(digest(dist), baselineDigest, 'Rollback baseline was not restored');
sourceCheck();
const approval = {
  pin,
  candidate: candidateDigest,
  baseline: baselineDigest,
  lock: hash(fs.readFileSync(path.join(here, 'package-lock.json'))),
  source: hash(fs.readFileSync(path.join(here, 'SOURCE.sha256'))),
  rootLock: hash(fs.readFileSync(path.join(root, 'package-lock.json'))),
  routes: routes.length,
  posts: postRoutes.size,
  domains: routes.filter(r => r.path.startsWith('/domains/')).length,
  candidatePages: plan.length,
  client,
  validatorsPassed: true,
  browserPassed: browserRequired
};
save(path.join(work, 'candidate-files.json'), inventory(candidate));
save(path.join(work, 'approved.json'), approval);
console.log(JSON.stringify(approval, null, 2));
console.log('Baseline remains in dist. Candidate is in le-astro/.work/candidate.');
console.log('After independent review only: bash le-astro/run stage ' + approval.candidate);
