import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { APPROVED_SOURCES } from '../api/ask/source-manifest.mjs';
import { validateLeLlms } from './lellm.mjs';

const origin = 'https://www.lifeeducation.org';
const postRoot = 'src/content/posts';
const readRequired = (source, field, file) => {
  const matches = [...source.matchAll(new RegExp('^\\s*' + field + ':\\s*"([^"]+)"\\s*,', 'gm'))];
  if (matches.length !== 1) throw new Error(`Expected exactly one ${field} in ${file}`);
  return matches[0][1];
};
const postUrls = [];
for (const entry of readdirSync(postRoot, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const path = join(postRoot, entry.name, 'meta.ts');
  const source = readFileSync(path, 'utf8');
  const slug = readRequired(source, 'slug', path);
  const status = readRequired(source, 'status', path);
  if (slug !== entry.name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error(`Invalid post slug in ${path}`);
  if (status !== 'Draft' && status !== 'Coming Soon') postUrls.push(`${origin}/posts/${slug}`);
}
const domains = [...readFileSync('src/data/domainsData.ts', 'utf8').matchAll(/^\s*"slug":\s*"([^"]+)"\s*,/gm)].map(match => match[1]);
if (domains.length === 0 || domains.some(slug => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))) throw new Error('Missing or invalid domain slugs');
const expectedBySection = {
  'Core framework': APPROVED_SOURCES.map(source => source.publicUrl),
  'The 10 Domains': domains.map(slug => `${origin}/domains/${slug}`),
  'Posts': postUrls,
  'Other': [`${origin}/ask`, `${origin}/contact`, `${origin}/sitemap.xml`],
};
const result = validateLeLlms({
  expectedBySection,
  publicLlmsBytes: readFileSync('public/llms.txt'),
  distLlmsBytes: readFileSync('dist/llms.txt'),
});
if (!result.ok) {
  for (const diagnostic of result.diagnostics) console.error(diagnostic);
  process.exitCode = 1;
} else console.log(`LLM index verified: ${postUrls.length} published posts, ${domains.length} domains, ${expectedBySection['Core framework'].length} core URLs, 3 other links; exact public/dist parity.`);
