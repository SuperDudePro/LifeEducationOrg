import { writeCommentsManifest } from './comments-manifest.mjs';
import { readFileSync, readdirSync, writeFileSync } from "fs";
import { join } from "path";

const BASE = "https://www.lifeeducation.org";

// Use explicit post modification dates. Do not claim unchanged pages were modified at build time.
const overrideDate = process.env.SITEMAP_LASTMOD || undefined;

const staticPages = [
  { path: "/", freq: "weekly", pri: "1.0" },
  { path: "/why", freq: "monthly", pri: "0.8" },
  { path: "/floor", freq: "monthly", pri: "0.8" },
  { path: "/by-18", freq: "monthly", pri: "0.8" },
  { path: "/domains", freq: "monthly", pri: "0.8" },
  { path: "/posts", freq: "weekly", pri: "0.7" },
  { path: "/qa", freq: "monthly", pri: "0.7" },
  { path: "/ask", freq: "monthly", pri: "0.5" },
  { path: "/contact", freq: "monthly", pri: "0.6" },
];

function matchRequired(source, pattern, label) {
  const match = source.match(pattern);
  if (!match) {
    throw new Error(`Could not read ${label}`);
  }

  return match[1];
}

const domainSlugs = Array.from(
  readFileSync("src/data/domainsData.ts", "utf8").matchAll(/"slug": "([^"]+)"/g),
  (match) => match[1],
);

if (!domainSlugs.length) {
  throw new Error("No domain slugs found for sitemap generation.");
}

// Discover published posts from the content folder. `meta.ts` stays lightweight
// enough for this script to validate slugs without importing TSX post bodies.
const postDirs = readdirSync("src/content/posts", { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => {
    const metaSource = readFileSync(join("src/content/posts", d.name, "meta.ts"), "utf8");
    const slug = matchRequired(metaSource, /slug:\s*"([^"]+)"/, `${d.name} slug`);
    const status = matchRequired(metaSource, /status:\s*"([^"]+)"/, `${d.name} status`);

    if (slug !== d.name) {
      throw new Error(`Post folder "${d.name}" does not match metadata slug "${slug}".`);
    }

    const modifiedAt = metaSource.match(/modifiedAt:\s*"([0-9]{4}-[0-9]{2}-[0-9]{2})"/)?.[1];
    const publishedAt = metaSource.match(/publishedAt:\s*"([0-9]{4}-[0-9]{2}-[0-9]{2})"/)?.[1];
    return { slug, status, lastmod: modifiedAt || publishedAt };
  })
  .filter((post) => post.status !== "Draft" && post.status !== "Coming Soon")
  .sort((a, b) => a.slug.localeCompare(b.slug));

const urls = [
  ...staticPages.map((p) => ({ loc: BASE + p.path, freq: p.freq, pri: p.pri })),
  ...postDirs.map(({ slug, lastmod }) => ({ loc: `${BASE}/posts/${slug}`, freq: "monthly", pri: "0.6", lastmod })),
  ...domainSlugs.map((slug) => ({ loc: `${BASE}/domains/${slug}`, freq: "monthly", pri: "0.7" })),
];

const seenUrls = new Set();
for (const { loc } of urls) {
  if (seenUrls.has(loc)) throw new Error(`Duplicate sitemap URL: ${loc}`);
  seenUrls.add(loc);
}

const body = urls.map((u) =>
  `  <url>\n    <loc>${u.loc}</loc>${overrideDate || u.lastmod ? `\n    <lastmod>${overrideDate || u.lastmod}</lastmod>` : ""}\n    <changefreq>${u.freq}</changefreq>\n    <priority>${u.pri}</priority>\n  </url>`
).join("\n");

const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
writeFileSync("public/sitemap.xml", xml);
writeCommentsManifest(xml, { origin: 'https://www.lifeeducation.org', prefix: '/posts/' });
console.log(`sitemap.xml written: ${urls.length} URLs`);
