import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {live as publisher} from '../publisher/announce/site-binding.mjs';
import { root, origin, work, candidate, read, json, inventory, safePath, hash, normalize, routeFile, save } from './common.mjs';
import {verifyLogin,siteLoginOptions} from '../scripts/shared-comments/emit-login.mjs';
import {verifyCommentInventory,verifyArticleCommentMount} from '../scripts/shared-comments/verify-article-mounts.mjs';
export const clean = value => (value || '').replace(/[\u200b\u00ad]/g, '').replace(/\s+/g, ' ').trim();
function text(node) {
  const copy = node.cloneNode(true);
  for (const el of copy.querySelectorAll('script,style,template,noscript,svg,[hidden],[aria-hidden=true]')) el.remove();
  return clean(copy.textContent);
}
function localUrl(raw, base) {
  if (!raw || /^(?:mailto:|tel:|data:|blob:|sms:)/i.test(raw)) return null;
  assert(!/^javascript:/i.test(raw), 'JavaScript URL refused');
  const url = new URL(raw, base);
  if (url.origin !== origin) return null;
  return url;
}
function getFile(url) {
  const decoded = decodeURIComponent(url.pathname);
  if (decoded === '/') return 'index.html';
  const file = safePath(candidate, decoded.slice(1));
  if (fs.existsSync(file) && fs.statSync(file).isFile()) return decoded.slice(1);
  if (/^\/[A-Za-z0-9._~\/-]+$/.test(decoded)) return routeFile(candidate, decoded);
  return null;
}
export function verify({ routes, plan, baseline, excluded, client, catalog }) {
  const loginFiles=new Set(verifyLogin(siteLoginOptions(root,candidate)));
  assert(!routes.some(route=>route.path==='/comments-login'),'Login is not an editorial route');
  const output = inventory(candidate);
  const changed = new Set(plan.map(item => item.file));
  for (const [file, sum] of Object.entries(baseline)) {
    assert(output[file], 'Deleted baseline output: ' + file);
    if (!changed.has(file)) assert.equal(output[file], sum, 'Baseline byte change: ' + file);
  }
  for (const file of Object.keys(output)) {
    if (!(file in baseline) && !changed.has(file)) assert(loginFiles.has(file)||/^le-(?:assets|media)\//.test(file), 'Unexpected generated file ' + file);
    if (file.startsWith('le-media/')) assert.equal(path.basename(file).split('.')[0], output[file], 'Media hash mismatch');
  }
  assert(output[client], 'Missing hydration entry');
  const published = new Set(routes.map(route => route.path));
  const commentEligible=verifyCommentInventory({site:'le',root,paths:routes.map(r=>r.path)});
  const commentsEnabled=process.env.VITE_COMMENTS_ENABLED==='true';
  const drafts = new Set(catalog.filter(m => m.draft).map(m => m.slug));
  const IDs = new Map();
  const fragments = [];
  const report = [];
  const planned = new Map(plan.map(item => [item.path, item]));
  const all = [...routes, { path: '/404', file: '404.html' }];
  for (const route of all) {
    const file = path.join(candidate, route.file);
    const html = read(file);
    const dom = new JSDOM(html, { url: origin + route.path });
    const doc = dom.window.document;
    verifyArticleCommentMount({site:'le',path:route.path,doc,eligible:commentEligible,enabled:commentsEnabled});
    const item = planned.get(route.path);
    assert(doc.body && clean(doc.body.textContent), 'Empty HTML body: ' + route.path);
    const ids = new Set();
    for (const node of doc.querySelectorAll('[id]')) {
      if (!node.id) continue;
      assert(!ids.has(node.id), 'Duplicate id ' + node.id + ' at ' + route.path);
      ids.add(node.id);
    }
    for (const node of doc.querySelectorAll('a[name]')) ids.add(node.getAttribute('name'));
    IDs.set(route.file, ids);
    if (item) {
      const proof = json(path.join(work, 'proofs', item.key + '.json'));
      assert.equal(html, item.before + proof.html + item.after, 'Astro changed the baseline template or renderer output: ' + route.path);
      assert.equal(doc.querySelectorAll('#root').length, 1);
      const mount = doc.querySelector('#root');
      assert.equal(mount.getAttribute('data-le-path'), route.path);
      const content = text(mount);
      assert(content.length > 0, 'Empty React SSR');
      assert(!/\b(?:loading (?:post|article)|failed to load post|loading\.\.\.)\b/i.test(content), 'Loading placeholder in SSR: ' + route.path);
      assert(!proof.html.includes('<!--$!-->'), 'SSR Suspense bailout: ' + route.path);
      const heading = mount.querySelector('h1');
      assert(heading && clean(heading.textContent), 'Missing visible h1 at ' + route.path);
      assert.equal(mount.querySelectorAll('h1').length, 1, 'Duplicate h1 at ' + route.path);
      assert(!heading.closest('[hidden],[aria-hidden=true]'));
      assert.equal(doc.querySelectorAll('script[type=module][src="/' + client + '"]').length, 1);
      assert(![...doc.scripts].some(s => s.getAttribute('src') === item.originalEntry), 'Original boot script still active');
      if (route.path !== '/404') {
        assert.equal(doc.querySelector('link[rel=canonical]')?.href, route.canonical);
        assert(!/noindex/i.test(doc.querySelector('meta[name=robots]')?.content || ''));
      } else {
        assert(/noindex/i.test(doc.querySelector('meta[name=robots]')?.content || ''));
        assert(/404|not found|couldn.t find|doesn.t exist/i.test(content), 'NotFoundPage was not rendered');
      }
      for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) JSON.parse(script.textContent);
      const analytics = [...doc.scripts].filter(s => /googletagmanager\.com\/gtag\/js|google-analytics\.com\/analytics\.js/.test(s.src));
      assert(analytics.length <= 1, 'Duplicate analytics bootstrap');
      if (/^\/posts\//.test(route.path)) {
        const slug = route.path.slice('/posts/'.length);
        assert(!drafts.has(slug), 'Draft rendered');
        assert.match(read(path.join(candidate, item.file)), /<article\s+data-static-post(?:\s[^>]*)?>/, 'Publisher static article marker missing');
        assert.equal(publisher.article(html,route.canonical).title,clean(heading.textContent),'Existing announcement verifier rejected the article title');
        const article = mount.querySelector('article[data-static-post]');
        assert(article && mount.querySelectorAll('article[data-static-post]').length === 1, 'Missing semantic article: ' + route.path);
        assert.equal(article.querySelector('header h1'), heading, 'PostHero must supply the visible semantic heading: ' + route.path);
        const body = JSDOM.fragment(proof.body);
        const expected = text(body);
        const actual = text(article);
        assert(expected.length > 0, 'Empty actual TSX post body: ' + route.path);
        assert(actual.replace(/\s/g, '').includes(expected.replace(/\s/g, '')), 'Incomplete SSR post body: ' + route.path);
        for (const img of body.querySelectorAll('img[src]')) {
          assert([...article.querySelectorAll('img[src]')].some(n => n.getAttribute('src') === img.getAttribute('src')), 'Post body image missing');
        }
      }
      report.push({ path: route.path, file: route.file, text: content, h1: clean(heading.textContent), assetHash: output[route.file] });
    }
    for (const node of doc.querySelectorAll('a[href],area[href],img[src],script[src],link[href],source[src],video[poster],audio[src],video[src]')) {
      const attr = node.hasAttribute('href') ? 'href' : node.hasAttribute('src') ? 'src' : 'poster';
      const raw = node.getAttribute(attr);
      const url = localUrl(raw, origin + route.path);
      if (!url || url.pathname.startsWith('/api/')) continue;
      if (node.tagName === 'LINK' && /^(?:preconnect|dns-prefetch)$/i.test(node.rel)) continue;
      const target = getFile(url);
      assert(target, 'Broken local reference ' + raw + ' at ' + route.path);
      if (url.pathname.startsWith('/posts/')) {
        const slug = normalize(url.pathname).slice('/posts/'.length);
        assert(!drafts.has(slug), 'Draft link: ' + url.pathname);
        if (!path.extname(slug)) assert(published.has(normalize(url.pathname)), 'Unpublished post link: ' + url.pathname);
      }
      if (url.hash && url.hash !== '#' && !url.hash.startsWith('#:~:text=')) {
        fragments.push({ target, id: decodeURIComponent(url.hash.slice(1)), from: route.path });
      }
    }
    for (const node of doc.querySelectorAll('[srcset]')) {
      const raw = node.getAttribute('srcset');
      if (raw.includes('data:')) continue;
      for (const piece of raw.split(',')) {
        const url = localUrl(piece.trim().split(/\s+/)[0], origin + route.path);
        if (url) assert(getFile(url), 'Broken srcset reference at ' + route.path);
      }
    }
    dom.window.close();
  }
  for (const { target, id, from } of fragments) {
    if (!IDs.has(target)) {
      if (!target.endsWith('.html')) continue;
      const dom = new JSDOM(read(path.join(candidate, target)));
      IDs.set(target, new Set([...dom.window.document.querySelectorAll('[id],a[name]')].map(n => n.id || n.getAttribute('name'))));
      dom.window.close();
    }
    assert(IDs.get(target).has(id), 'Dangling fragment #' + id + ' in ' + from + ' targeting ' + target);
  }
  for (const dir of excluded) {
    for (const item of catalog.filter(m => m.dir === dir)) {
      assert(!published.has('/posts/' + item.slug), 'Excluded post in sitemap');
      assert(!routeFile(candidate, '/posts/' + item.slug), 'Excluded post HTML exists: ' + item.slug);
    }
  }
  for (const [file, value] of Object.entries(output)) {
    if (file.startsWith('le-assets/')) assert.equal(hash(fs.readFileSync(safePath(candidate, file))), value);
  }
  console.log('Comments mounts verified: '+commentEligible.size+' canonical articles, public build '+(commentsEnabled?'enabled':'disabled'));
  save(path.join(work, 'static-report.json'), report);
  return report;
}
