import { renderToString, renderToStaticMarkup } from 'react-dom/server';
import { resolveRoute, tree } from './adapter.jsx';
import { loadPostBySlug } from '../src/content/loadPosts.ts';
// Explicit literal globs: Vite must expand these, never a runtime filesystem shim.
const metadata = import.meta.glob('../src/content/posts/*/meta.ts', { eager: true, import: 'metadata' });
const bodies = import.meta.glob('../src/content/posts/*/index.tsx');
export function catalog() {
  return Object.entries(metadata).map(([file, value]) => {
    const dir = file.split('/').at(-2);
    const body = file.replace(/meta\.ts$/, 'index.tsx');
    return { dir, slug: String(value?.slug || dir), status: String(value?.status || value?.publicationStatus || ''), draft: value?.draft === true || value?.published === false || /^draft$/i.test(String(value?.status || value?.publicationStatus || '')), hasBody: Object.hasOwn(bodies, body) };
  });
}
export async function unknown(slug) { return await loadPostBySlug(slug) == null; }
export async function render(path, marker) {
  const route = await resolveRoute(path, marker);
  const html = renderToString(tree(route));
  const body = route.post ? renderToStaticMarkup(<>{route.post.body}</>) : '';
  return { html, body };
}
