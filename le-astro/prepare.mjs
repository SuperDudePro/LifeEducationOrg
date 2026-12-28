import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { dist, work, origin, normalize, safePath, routeFile, read, hash, save, root } from './common.mjs';
const esc = text => String(text).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
export const supported = pathname => /^\/(?:why|by-18|floor|qa|contact|ask|posts(?:\/[^/]+)?|domains(?:\/[^/]+)?)?$/.test(pathname);
export function sitemap() {
  const visited = new Set();
  const routes = new Map();
  function parse(file) {
    assert(!visited.has(file), 'Sitemap cycle: ' + file);
    visited.add(file);
    const dom = new JSDOM(read(safePath(dist, file)), { contentType: 'application/xml' });
    const doc = dom.window.document;
    const type = doc.documentElement.localName;
    assert(['sitemapindex', 'urlset'].includes(type), 'Unexpected sitemap root');
    const entries = [...doc.documentElement.children];
    assert(entries.length > 0, 'Empty sitemap');
    for (const entry of entries) {
      const loc = [...entry.children].find(node => node.localName === 'loc');
      assert(loc, 'Missing sitemap location');
      const url = new URL(loc.textContent.trim());
      assert.equal(url.origin, origin, 'Noncanonical sitemap origin');
      assert(!url.search && !url.hash && !url.username && !url.password);
      if (type === 'sitemapindex') {
        const name = decodeURIComponent(url.pathname.slice(1));
        assert(name.endsWith('.xml'), 'Expected uncompressed local sitemap');
        parse(name);
      } else {
        const pathname = normalize(decodeURIComponent(url.pathname));
        assert(!routes.has(pathname), 'Duplicate sitemap route ' + pathname);
        const file = routeFile(dist, pathname);
        assert(file, 'Missing generated baseline route ' + pathname);
        routes.set(pathname, { path: pathname, canonical: url.href, file });
      }
    }
    dom.window.close();
  }
  parse('sitemap.xml');
  for (const pathname of ['/', '/why', '/by-18', '/floor', '/qa', '/contact', '/ask', '/posts', '/domains']) {
    assert(routes.has(pathname), 'Required canonical route missing: ' + pathname);
  }
  assert([...routes.keys()].some(p => p.startsWith('/posts/')), 'No published posts found');
  assert([...routes.keys()].some(p => p.startsWith('/domains/')), 'No published domains found');
  return [...routes.values()].sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}
export function assertHosting() {
  const config = path.join(root, 'vercel.json');
  if (!fs.existsSync(config)) return;
  const value = JSON.parse(read(config));
  const rewrites = Array.isArray(value.rewrites) ? value.rewrites : [];
  for (const rule of [...rewrites, ...(value.routes || [])]) {
    const destination = rule.destination || rule.dest || '';
    const source = rule.source || rule.src || '';
    if (/^\/(?:index\.html)?$/.test(destination) && (source.includes('.*') || source.includes(':path*') || source.includes(':slug*'))) {
      throw new Error('Existing catch-all SPA rewrite conflicts with a real 404; hosting review required');
    }
  }
}
function makeTemplate(route, client, fallback = false) {
  let html = read(path.join(dist, route.file));
  if (fallback) {
    const dom = new JSDOM(html);
    const doc = dom.window.document;
    for (const node of doc.querySelectorAll('link[rel=canonical],meta[property^="og:"],meta[name^="twitter:"],meta[name=description],meta[name=robots],script[type="application/ld+json"]')) node.remove();
    doc.title = 'Page not found | LifeEducation.org';
    const robots = doc.createElement('meta');
    robots.name = 'robots'; robots.content = 'noindex, nofollow';
    doc.head.append(robots);
    html = dom.serialize();
    dom.window.close();
  }
  const dom = new JSDOM(html, { includeNodeLocations: true, url: origin + route.path });
  const doc = dom.window.document;
  const roots = doc.querySelectorAll('#root');
  assert.equal(roots.length, 1, 'Expected a single baseline React root at ' + route.path);
  const mount = roots[0];
  const position = dom.nodeLocation(mount);
  assert(position?.startTag && position.endTag, 'Missing baseline root boundaries');
  assert(!mount.hasAttribute('data-le-path') && !mount.hasAttribute('data-le-marker'));
  const modules = [...doc.querySelectorAll('script[type=module][src]')].filter(script => {
    const url = new URL(script.src, origin);
    return url.origin === origin && url.pathname.startsWith('/assets/') && /\.m?js$/.test(url.pathname);
  });
  assert.equal(modules.length, 1, 'Expected one Vite entry at ' + route.path);
  const script = modules[0];
  const old = new URL(script.src).pathname;
  assert(fs.existsSync(safePath(dist, old.slice(1))), 'Missing original Vite entry');
  const scriptLoc = dom.nodeLocation(script);
  assert(scriptLoc?.attrs?.src && !script.hasAttribute('integrity'), 'Unsupported entry signature');
  assert([...doc.querySelectorAll('link[rel=stylesheet][href]')].some(node => new URL(node.href, origin).origin === origin), 'Expected retained Vite global/share stylesheet');
  const oldArticle = mount.querySelector('article[data-static-post]');
  const marker = oldArticle?.getAttribute('data-static-post') ?? '';
  if (!fallback) {
    const canonical = doc.querySelectorAll('link[rel=canonical]');
    assert.equal(canonical.length, 1, 'Canonical missing or duplicated: ' + route.path);
    assert.equal(new URL(canonical[0].href).href, route.canonical, 'Canonical/sitemap mismatch: ' + route.path);
  }
  const attr = scriptLoc.attrs.src;
  const edits = [
    [attr.startOffset, attr.endOffset, 'src="/' + esc(client) + '"'],
    [position.startTag.endOffset - 1, position.startTag.endOffset - 1, ' data-le-path="' + esc(route.path) + '" data-le-marker="' + esc(marker) + '"'],
    [position.startTag.endOffset, position.endTag.startOffset, '<!--LE_STATIC_ROOT_BOUNDARY-->']
  ];
  let previous = html.length + 1;
  for (const [start, end, replacement] of edits.sort((a,b) => b[0]-a[0])) {
    assert(end <= previous, 'Overlapping baseline edits');
    html = html.slice(0, start) + replacement + html.slice(end);
    previous = start;
  }
  const halves = html.split('<!--LE_STATIC_ROOT_BOUNDARY-->');
  assert.equal(halves.length, 2);
  dom.window.close();
  return { ...route, marker, originalEntry: old, key: hash(route.path), before: halves[0], after: halves[1] };
}
export function planFor(routes, client) {
  const plan = routes.filter(r => supported(r.path)).map(r => makeTemplate(r, client));
  assert(!routes.some(r => r.path === '/404'), '404 must not appear in sitemap');
  const fallback = makeTemplate({ path: '/404', file: 'index.html', canonical: null }, client, true);
  fallback.file = '404.html';
  plan.push(fallback);
  save(path.join(work, 'plan.json'), plan);
  return plan;
}
