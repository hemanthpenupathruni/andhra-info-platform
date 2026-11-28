# Andhra Info Platform

A digital information platform for Andhra Pradesh.

## Our Vision

To build a useful platform where people across Andhra Pradesh can easily find reliable and helpful information.

## Planned Features

- Temple timings and information
- Tourist attractions and travel guides
- Local updates and useful information
- Bus tracking and transport updates
- Job postings
- Government and public service information

## Project Status

Currently in the initial development stage.

We are building this platform step by step.

## Latest Andhra Pradesh Updates

The latest-updates page combines Andhra Pradesh RSS feeds from The Hindu and
Deccan Chronicle with posts from the configured Instagram account. The
Cloudflare Worker caches each source separately in KV for five minutes and can
serve its saved copy for up to 24 hours if that source is temporarily
unavailable. If one source is down, the page still displays updates from the
sources that responded. The page also keeps a browser-side copy for up to seven
days if the Worker cannot be reached.

The homepage also shows a compact preview of the same feed, with a link to the
full Latest Updates page.

### Setup

For a new Cloudflare environment:

1. In Cloudflare, create a KV namespace (for example, `ANDHRA_NEWS_CACHE`).
2. Create a Worker and paste in the contents of `cloudflare-worker.js`.
3. In the Worker settings, add a KV namespace binding named `NEWS_CACHE` and
   connect it to the namespace you created, then deploy the Worker.
4. The deployed Worker URL is
   `https://andhra-info-updates.phemanthkumar30.workers.dev/`. It is already
   configured in `latest-updates.js`.
5. Serve the site over HTTP or HTTPS and open `latest-updates.html`.

The existing production Worker is configured in `wrangler.toml`. Deploy updates
from this directory with `wrangler deploy --keep-vars --strict`; `--keep-vars`
preserves dashboard-managed variables, while strict mode stops if remote settings
have drifted.

The static site is published separately through Cloudflare Pages at
`https://andhra-info-platform.pages.dev/`. Worker and Pages deployments are
independent.

The Worker only serves the configured RSS feeds and Instagram media; it does
not act as a general-purpose proxy. The page shows headlines and short
descriptions, not full publisher articles. Instagram summaries link to their
original post or Reel; RSS summaries remain unlinked.

### Instagram updates

The deployed Worker exposes `?source=instagram` for the Vizagviharii
professional account. The endpoint returns normalized post captions and
timestamps with permalinks as JSON; the Latest Updates page merges these with
both RSS sources and lets visitors load older accessible posts and Reels in
pages. The page interleaves the sources in randomized, balanced rounds while
keeping each source newest-first. Broadcast channel messages are not returned
by the account media endpoint. The Instagram endpoint has been verified against
the Meta API. The Meta access token is stored only as an encrypted Cloudflare
Worker secret.

For a new Cloudflare environment:

1. Add `INSTAGRAM_ACCOUNT_ID` as a Worker variable and
   `INSTAGRAM_ACCESS_TOKEN` as an encrypted Worker secret. Bind the existing
   `NEWS_CACHE` KV namespace. Never put the token in source files, browser
   code, URLs, logs, or chat.
2. The current Meta app uses Instagram API with Unified Login. The selected
   configuration includes `ads_management`, `ads_read`, `instagram_basic`,
   `instagram_content_publish`, `instagram_manage_comments`, and
   `instagram_manage_messages`, and requests access to Instagram and ad
   accounts. This is broader than reading posts alone; the account owner
   explicitly approved these bundled permissions for the test integration.
   The `instagram_business_basic` permission is for Instagram Login and is not
   used by this setup.
3. Generate a test token from the Instagram API setup in Meta for Developers
   and enter it directly into the Cloudflare secret form. The token is only
   shown once in Meta's test flow; never paste it into chat. Test the endpoint at
   `https://andhra-info-updates.phemanthkumar30.workers.dev/?source=instagram`.
4. The Instagram API setup page says App Review and Live mode are required to
   access accounts beyond people with roles on the app.