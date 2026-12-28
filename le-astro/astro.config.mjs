import { defineConfig } from 'astro/config';
export default defineConfig({
  site: 'https://www.lifeeducation.org',
  output: 'static',
  outDir: './.work/astro',
  publicDir: './.work/empty-public',
  cacheDir: './.work/astro-cache',
  build: { format: 'directory' },
  compressHTML: false,
  vite: { server: { hmr: false } }
});
