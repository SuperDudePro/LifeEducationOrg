import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { root, here, work, hash, write } from './common.mjs';
const req = createRequire(path.join(root, 'package.json'));
const ts = req('typescript');
const slash = value => value.replaceAll('\\', '/');
const src = slash(path.join(root, 'src')) + '/';
const context = slash(path.join(here, 'context.js'));
const nameOf = node => ts.isIdentifier(node) ? node.text : ts.isPropertyAccessExpression(node) ? node.name.text : '';
function all(node, predicate) {
  const result = [];
  function visit(n) { if (predicate(n)) result.push(n); ts.forEachChild(n, visit); }
  visit(node);
  return result;
}
function parent(node, predicate) {
  let current = node.parent;
  while (current) { if (predicate(current)) return current; current = current.parent; }
  return null;
}
function call(node, name) { return ts.isCallExpression(node) && nameOf(node.expression) === name; }
function component(sf, name) {
  const found = all(sf, node => {
    if (ts.isFunctionDeclaration(node)) return node.name?.text === name;
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      return ts.isVariableDeclaration(node.parent) && node.parent.name.getText(sf) === name;
    }
    return false;
  });
  assert.equal(found.length, 1, 'Expected one component ' + name);
  assert(found[0].body && ts.isBlock(found[0].body), 'Expected block component ' + name);
  return found[0];
}
function jsxName(node, sf) {
  return ts.isJsxElement(node) ? node.openingElement.tagName.getText(sf) : ts.isJsxSelfClosingElement(node) ? node.tagName.getText(sf) : '';
}
function mediaFile(spec, id) {
  if (!/\.(?:png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|mp4|webm|pdf)(?:\?url)?$/i.test(spec)) return null;
  const raw = spec.replace(/\?url$/, '');
  if (raw.startsWith('@/')) return path.join(root, 'src', raw.slice(2));
  if (raw.startsWith('/src/')) return path.join(root, raw.slice(1));
  if (raw.startsWith('.')) return path.resolve(path.dirname(id), raw);
  return null;
}
export function leTransform({ excluded = [], label }) {
  const touched = new Set();
  return {
    name: 'lifeeducation-source-adapter-' + label,
    enforce: 'pre',
    transform(code, rawId) {
      const id = slash(rawId.split('?')[0]);
      if (!/\.[cm]?[jt]sx?$/.test(id)) return null;
      const owned = id.startsWith(src);
      const adapter = ['adapter.jsx', 'client.jsx', 'server.jsx'].some(file => id === slash(path.join(here, file)));
      if (!owned && !adapter) return null;
      const sf = ts.createSourceFile(id, code, ts.ScriptTarget.Latest, true, /x$/.test(id) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      assert.equal(sf.parseDiagnostics.length, 0, 'Unparseable source: ' + id);
      const edits = [];
      const replace = (node, value) => edits.push([node.getStart(sf), node.end, value]);
      const insert = (position, value) => edits.push([position, position, value]);
      const base = path.basename(id);
      if (owned) {
        for (const decl of sf.statements.filter(ts.isImportDeclaration)) {
          const spec = decl.moduleSpecifier.text;
          const file = mediaFile(spec, id);
          if (!file) continue;
          assert(file.startsWith(root + path.sep), 'Asset outside root: ' + spec);
          assert(decl.importClause?.name && !decl.importClause.namedBindings, 'Unsupported media import: ' + spec);
          assert(!fs.lstatSync(file).isSymbolicLink(), 'Asset symlink refused');
          const bytes = fs.readFileSync(file);
          const filename = hash(bytes) + path.extname(file).toLowerCase();
          const url = '/le-media/' + filename;
          write(path.join(work, 'media', filename), bytes);
          replace(decl, 'const ' + decl.importClause.name.text + ' = ' + JSON.stringify(url) + ';');
        }
      }
      if (id === src + 'content/loadPosts.ts') {
        const globs = all(sf, n => ts.isCallExpression(n) && n.expression.getText(sf) === 'import.meta.glob');
        for (const suffix of ['meta.ts', 'index.tsx']) {
          const expected = './posts/*/' + suffix;
          const matches = globs.filter(n => ts.isStringLiteral(n.arguments[0]) && n.arguments[0].text === expected);
          assert.equal(matches.length, 1, 'Expected original glob ' + expected);
          const glob = matches[0];
          if (suffix === 'meta.ts') {
            const options = glob.arguments[1]?.getText(sf) || '';
            assert(/eager\s*:\s*true/.test(options) && /import\s*:\s*['\x22]metadata['\x22]/.test(options), 'Metadata glob changed');
          }
          if (excluded.length) {
            const patterns = [expected, ...excluded.map(dir => '!./posts/' + dir + '/' + suffix)];
            replace(glob.arguments[0], JSON.stringify(patterns));
          }
        }
        touched.add('loadPosts.ts');
      }
      if (owned && (id === src + 'App.tsx' || base === 'PageShell.tsx' || base === 'PostPage.tsx')) {
        const name = base.replace(/\.tsx$/, '');
        const fn = component(sf, name);
        assert(!code.includes('__leRoute'), 'Reserved adapter identifier collision');
        insert(0, 'import { useLeRoute as __leUseRoute } from ' + JSON.stringify(context) + ';\n');
        insert(fn.body.getStart(sf) + 1, '\nconst __leRoute = __leUseRoute();\n');
        if (name === 'App' || name === 'PageShell') {
          const locations = all(fn.body, n => ts.isPropertyAccessExpression(n) && n.getText(sf).replace(/\s/g, '') === 'window.location.pathname');
          const selected = locations.filter(n => name === 'PageShell' || parent(n, p => call(p, 'useState')));
          assert(selected.length > 0, 'Expected pathname read in ' + name);
          const replaced = new Set();
          for (const n of selected) {
            const conditional = parent(n, p => ts.isConditionalExpression(p) && /typeof\s+window/.test(p.condition.getText(sf)));
            const target = conditional && conditional.getStart(sf) >= fn.body.getStart(sf) ? conditional : n;
            if (replaced.has(target)) continue;
            replaced.add(target);
            replace(target, name === 'App' ? '__leRoute.path' : '(typeof window === `undefined` ? __leRoute.path : window.location.pathname)');
          }
        }
        if (name === 'PostPage') {
          const properties = all(fn.body, n => ts.isPropertyAssignment(n) && n.name.getText(sf) === 'post' && n.initializer.getText(sf) === 'undefined' && parent(n, p => call(p, 'useState')));
          assert.equal(properties.length, 1, 'PostPage state initializer changed');
          const prop = properties[0];
          const declaration = parent(prop, ts.isVariableDeclaration);
          assert(declaration && ts.isArrayBindingPattern(declaration.name));
          const bindings = declaration.name.elements;
          assert.equal(bindings.length, 2);
          const state = bindings[0].getText(sf);
          const setter = bindings[1].getText(sf);
          assert(/^[A-Za-z_$][\w$]*$/.test(state) && /^[A-Za-z_$][\w$]*$/.test(setter), 'Unexpected post state binding');
          replace(prop.initializer, '(__leRoute.slug === slug ? __leRoute.post : undefined)');
          const effects = all(fn.body, n => call(n, 'useEffect') && all(n, m => call(m, 'loadPostBySlug')).length > 0);
          assert.equal(effects.length, 1, 'Post loading effect changed');
          const effect = effects[0].arguments[0];
          assert(effect.body && ts.isBlock(effect.body), 'Expected block post loading effect');
          insert(effect.body.getStart(sf) + 1, '\nif (__leRoute.post && __leRoute.slug === slug) { if (' + state + '.slug !== slug || ' + state + '.post !== __leRoute.post) ' + setter + '({slug, post: __leRoute.post}); return; }\n');
          const heroes = all(fn.body, n => jsxName(n, sf) === 'PostHero' && n.getText(sf).includes('post={post}')); 
          assert.equal(heroes.length, 1, 'Expected exactly one PostHero');
          const hero = heroes[0];
          const shell = parent(hero, n => jsxName(n, sf) === 'PageShell');
          assert(shell && ts.isJsxElement(shell), 'PostHero is not inside PageShell');
          const article = parent(hero, n => jsxName(n, sf) === 'article');
          const wrapsBody = article && /\.body\b/.test(article.getText(sf));
          if (wrapsBody) {
            assert(!article.openingElement.getText(sf).includes('data-static-post'));
            insert(article.openingElement.tagName.end, ' data-static-post={__leRoute.marker}');
          } else {
            insert(shell.openingElement.end, '<article data-static-post={__leRoute.marker} style={{display:`contents`}}>');
            insert(shell.closingElement.getStart(sf), '</article>');
          }
          const bodySection = all(article, n => ts.isJsxElement(n) && jsxName(n,sf) === 'section' && n.getText(sf).includes('{post.body}'));
          assert.equal(bodySection.length,1,'Expected semantic post body');
          insert(bodySection[0].openingElement.tagName.end, ' data-static-post-body=\"\"');
          const existingHeader = parent(hero, n => jsxName(n, sf) === 'header');
          if (!existingHeader && !/<header(?:\s|>)/.test(code.slice(0, fn.getStart(sf)))) {
            const parentNode = hero.parent;
            assert(ts.isJsxElement(parentNode) || ts.isJsxFragment(parentNode) || ts.isParenthesizedExpression(parentNode) || ts.isConditionalExpression(parentNode) || ts.isBinaryExpression(parentNode) || ts.isJsxExpression(parentNode), 'Unsupported PostHero placement');
            insert(hero.getStart(sf), '<header style={{display:`contents`}}>');
            insert(hero.end, '</header>');
          }
        }
        touched.add(base);
      }
      edits.sort((a,b) => b[0] - a[0] || b[1] - a[1]);
      let boundary = code.length + 1;
      for (const [start, end, value] of edits) {
        assert(end <= boundary, 'Overlapping source adaptations in ' + id);
        code = code.slice(0, start) + value + code.slice(end);
        boundary = start;
      }
      if (id.endsWith('x')) {
        const result = ts.transpileModule(code, {
          fileName: id,
          reportDiagnostics: true,
          compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX, isolatedModules: true, allowJs: true }
        });
        const errors = (result.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error);
        assert.equal(errors.length, 0, errors.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'));
        code = result.outputText;
      }
      return { code, map: null };
    },
    closeBundle() {
      for (const expected of ['App.tsx', 'PageShell.tsx', 'PostPage.tsx', 'loadPosts.ts']) {
        assert(touched.has(expected), label + ': adapter did not encounter ' + expected);
      }
    }
  };
}
