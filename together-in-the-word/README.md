# Together in the Word

A private two-year Bible reading app for one group of friends. In progress: data and backend are finished, the app screens are not built yet.

## Done
- `data/riverside-plan.json`: Riverside Church's two-year plan, transcribed from their two PDFs (954church.com). `data/corrections.json` lists every change and why.
- `data/video-map.json` and `data/videos-verified.json`: 197 BibleProject videos, each confirmed through YouTube oEmbed as BibleProject's own and embeddable. Recheck with `npm run verify-videos`.
- `public/bible`: World English Bible (public domain), from the `world-english-bible` npm package.
- `scripts/build-data.mjs`: rebuilds `public/data` and `public/bible`, and stops if any verse is missing or read the wrong number of times.
- `src/worker.js`, `migrations/`: API on Cloudflare Workers with a D1 database. `npm test` runs 36 checks against the real runtime.

## Left to do
1. App screens in `public/`: Today/day page, reader, Plan calendar, Group, Profile, sign in, join, setup, reset. Manifest, icons and service worker for home screen install. `test/ui.test.cjs` does not exist yet.
2. Browser tests with two people at once.
3. Deploy to Cloudflare: needs the owner's account and API token, plus a `SETUP_CODE` secret (12+ characters).
4. Compare the six misprint days with the YouVersion app: Volume 1 day 244, Volume 2 days 142 to 146.

## Decisions to keep
- The browser sends PBKDF2-SHA256(password, salt `titw:` + lowercase email, 600,000 rounds, 256 bits, base64url), never the password.
- Invite and reset tokens go in the URL fragment (`/join#token`, `/reset#token`).
- YouTube embeds: `youtube-nocookie.com`, Referrer-Policy `strict-origin-when-cross-origin`, loaded on tap. Each video needs a visible BibleProject credit linking to bibleproject.com (their terms). `bibleproject.com` and YouVersion terms prohibit scraping, so do not crawl them.
- Overview videos sit above the readings on the first day of a book; other videos sit below.
- Design: ivory background, sage accents, Newsreader for headings and Scripture, Instrument Sans for controls (both OFL, in `public/fonts`). Signature element: a branch with 24 leaves, one per month of the plan, that fills with progress. No em dashes in copy.
- Do not merge to the site's live branch: this folder would be published on the business website.
