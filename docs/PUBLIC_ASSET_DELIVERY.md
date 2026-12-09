# Public asset delivery

`npm run build` and `npm run dev` generate fingerprinted WebP candidates from the
original Ribo, scene, generated project and published raster cover artwork. Source
artwork stays in Git. Generated files in `public/assets/responsive/` are ignored;
the build recreates them before TypeScript and Vite run. The tracked manifest
provides editor types and source/candidate provenance. The optimizer skips an
unchanged source only when its hash, encoder version and output sizes still match.

Use `OptimizedImage` with a truthful `sizes` value. Below-fold artwork defaults to
lazy loading. Above-fold artwork must explicitly use eager loading; only critical
images should request high priority. When changing a hero, update its preload in
`scripts/postbuild.js` to the same source and sizes. Build checks verify candidate
dimensions and critical preload parity, and reject eager Firebase/Office imports
from the public routes.

Fonts are local Latin subsets of DM Sans and Space Grotesk, with their OFL licenses
in `public/assets/fonts/`. System fallbacks handle other scripts and monospace text.
They use `font-display: swap`; the body font is preloaded. Replacing a font requires
a new fingerprinted filename and a matching update to `index.html` and `fonts.css`.

NewsTicker and Home consume a three-item `blog/feed.json`. Blog's catalog contains
public summaries; each `blog/data/:slug.json` contains just that requested article
body plus summaries for related navigation. These files are emitted together with
the prerendered pages. Draft/ungated notes remain excluded. Archived Pollinations
generation URLs use the existing local studio scene as a dependable fallback;
duplicate real covers are preserved without requesting new generated imagery.

`infra/public-assets-cache-rule.json` is the reviewed Cloudflare response-header
rule for successful fingerprinted assets on **lorapok.tech only**. Append it to the
existing `http_response_headers_transform` ruleset after the code deployment, then
read back the rule and check asset, HTML, release marker and missing-asset headers.
It adds one-year immutable **browser** caching; it does not change Cloudflare's
edge-cache behavior. It excludes failed responses, HTML, JSON, API routes, private
applications, other hostnames and unversioned original images. Do not broaden the
asset directories to include unversioned JavaScript or CSS.

For verification run `npm run validate`, then audit the built public pages with a
fresh-consent browser at mobile and desktop widths. Local Lighthouse scores are
diagnostics; live PageSpeed measurements and the `/release.json` commit must be
reported separately. Do not substitute a local score for a production result.
