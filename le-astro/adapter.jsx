import * as application from '../src/App.tsx';
import { loadPostBySlug } from '../src/content/loadPosts.ts';
import { LeRoute } from './context.js';
const App = Reflect.get(application, 'default') || Reflect.get(application, 'App');
if (typeof App !== 'function') throw new Error('Unsupported App export');
export async function resolveRoute(path, marker = '') {
  const match = /^\/posts\/([^/]+)$/.exec(path);
  const slug = match ? decodeURIComponent(match[1]) : undefined;
  const post = slug ? await loadPostBySlug(slug) : undefined;
  if (slug && !post) throw new Error('Missing published body for ' + slug);
  if (post && (post.body === undefined || post.body === null)) throw new Error('Empty published body for ' + slug);
  return { path, slug, post, marker };
}
export function tree(route) {
  return <LeRoute.Provider value={route}><App /></LeRoute.Provider>;
}
