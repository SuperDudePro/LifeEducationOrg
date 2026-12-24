# LifeEducation.org site

Vite + React source project. This keeps the same deployment shape as the original working site: the repo root contains `package.json`, `vite.config.ts`, `index.html`, `src/`, and `public/`.

## Source layout

```text
src/
  App.tsx                 # route selection, document titles, internal navigation handling
  main.tsx                # React entrypoint + shared CSS import
  components/             # reusable layout and document components
  content/                # post metadata, TSX post bodies, and post loader
  data/                   # page/domain/Q&A content objects
  pages/                  # one file per site page
  styles/global.css       # universal stylesheet for the whole site
  types.ts
  utils/routing.ts
```

## Local commands

Use Node 24.x to match the configured Vercel production runtime and site CI.
Run `npm ci --engine-strict` to fail on incompatible dependency engines.

```bash
npm ci --engine-strict
npm run dev
npm run check
npm run build
npm run lint
npm run sitemap
npm run test:ask
```

## Dependency maintenance

Keep Dependabot security proposals grouped by development vs production impact.
Routine dependency version updates are manually batched when there is a concrete
maintenance benefit; no new scheduled CI job or automatic merge is enabled.
Use the existing site validation, quality, and production smoke checks; do not
bypass release approval or security checks. Before opening a batch, run a fresh
lockfile audit, a clean engine-strict install and the affected local checks.
Review the lockfile diff for unrelated upgrades. The existing PR audit gate is
unchanged; investigate moderate findings rather than silently dismissing them.

## Ask LifeEducation public beta

`/ask` is a quiet public beta. It is linked at the end of the Floor, Domains,
Q&A, domain detail pages, and published posts, with a secondary footer link
across the site. It is deliberately absent from the homepage feature flow and
top navigation so it rewards readers who are already exploring the framework.
The route is indexable, included in `public/sitemap.xml`, and eligible for
IndexNow submission.

The serverless answer endpoint retrieves only from the approved corpus generated
from the public LifeEducation data modules. The model must return a strict
structured result, and the server rejects any citation that was not in the
retrieved source packet. The current model floor is `gpt-5.6-sol` with medium
reasoning. Answers lead with a direct response, synthesize source material into
connected prose, reserve lists for genuine steps, checklists, or comparisons,
and never expose retrieval mechanics to the visitor. The endpoint returns plain
text because citations are rendered separately by the interface. It does not
browse or read private Drive files.

Copy `.env.example` to your local environment or add the same server-side
variables to Vercel. `OPENAI_API_KEY` is required for model-backed answers.
Resend and the Ask/contact email variables enable “Send to Will” and the
privacy-noticed internal beta question record. These values must not use the
`VITE_` prefix.

The beta can run on Vercel’s current plan. OpenAI API usage and billing are
separate from the Vercel plan.

## File Explorer upload rule

Copy the CONTENTS of this folder into the GitHub repo root.

The repo root should directly show:

```text
package.json
package-lock.json
vite.config.ts
index.html
src/
public/
```

Do not copy the enclosing folder itself.
Do not upload `.git`, `node_modules`, `dist`, or any old ZIPs into the repo.

## Posts workflow

Posts use a lightweight folder model under `src/content/posts`. Each post keeps
metadata separate from the full TSX body so list pages can stay fast as the
content library grows.

Add a new post by creating a folder under `src/content/posts`:

```text
src/content/posts/my-post-slug/
  meta.ts
  index.tsx
  images/
    optional-image.webp
```

Each `meta.ts` exports `metadata` with one `LifeEducationPostMeta` object. Each
`index.tsx` imports that metadata and exports one `LifeEducationPost` object with
the full `body`. The post list is discovered automatically through
`src/content/loadPosts.ts`, so no separate registry needs to be maintained.

Folder names must match `metadata.slug`; the loader and sitemap generator both
validate that. Set `status: "Draft"` to keep a post out of public lists, or
`status: "Coming Soon"` for a public placeholder that stays out of the sitemap.

```text
src/content/posts/coming-soon/
  meta.ts
  index.tsx
```

Run `npm run sitemap` after adding or renaming posts or domains.
