import { hydrateRoot } from 'react-dom/client';
import { useEffect } from 'react';
import { resolveRoute, tree } from './adapter.jsx';
function HydrationSignal() {
  useEffect(() => { document.documentElement.dataset.leHydrated = 'true'; }, []);
  return null;
}
async function start() {
  const mount = document.getElementById('root');
  if (!mount) throw new Error('Missing root');
  const path = mount.getAttribute('data-le-path');
  if (!path) throw new Error('Missing static route');
  const marker = mount.getAttribute('data-le-marker') || '';
  const route = await resolveRoute(path, marker);
  hydrateRoot(mount, <>{tree(route)}<HydrationSignal /></>, {
    onRecoverableError(error) {
      document.documentElement.dataset.leHydrationError = 'true';
      console.error('LE_HYDRATION_FAILURE', error);
    }
  });
}
start().catch(error => {
  document.documentElement.dataset.leHydrationError = 'true';
  console.error('LE_HYDRATION_FAILURE', error);
});
