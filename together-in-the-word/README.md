# Together in the Word

A private app for a small group reading the whole Bible together over two years. It runs on Cloudflare (one Worker, one D1 database) and works on any phone.

Live: https://together-in-the-word.fmatioli06.workers.dev

## Start your group (admin)

1. Open the live address. You will see "Set up your group".
2. Enter the setup code, a group name, the first day of reading and your own details. This page closes for good after that, so do it before sharing the address.
3. Group page, "Invite a friend". Choose one friend, one email address, or a link for several friends. The link is shown once, so copy it right away.

Links expire (3 days, 2 weeks or 60 days), and you can cancel one from the Group page. You can also remove someone, let them back in, make another admin, change the first day of reading, and delete any comment.

If someone forgets their password: Group page, Manage, "Create a password reset link". If the only admin forgets theirs, nobody in the group can make that link, so make a second admin.

## Put it on a phone

- iPhone: open the address in Safari, tap Share, then Add to Home Screen. You may have to sign in once more the first time.
- Android: open it in Chrome, tap the three dots, then Add to Home screen.

## Work on it

Needs Node 22 or later.

    npm install
    echo 'SETUP_CODE=any-local-code' > .dev.vars
    npm run dev        # http://localhost:8787, with its own local database
    npm test           # API and browser tests, each on a throwaway database (needs Playwright)

| Folder | What it is |
| --- | --- |
| `web/` | The app people see (Preact, TypeScript) |
| `src/worker.ts` | The API: accounts, invitations, progress, comments |
| `migrations/` | Database tables, then the 730 days |
| `data/` | The plan as printed, corrections with reasons, video schedule |
| `scripts/` | Rebuilds plan, Scripture and icons, and checks the videos |

## Publish a change

    npx wrangler login     # once
    npm run deploy

In a Claude Code cloud session, use `npm run deploy:packed` instead. The proxy there blocks Cloudflare's separate file upload, so this packs the files into the Worker. That is how the live version was published. The app is the same either way.

With an API token instead of a login: creating the Worker the first time takes the Admin role on Workers. After that, Editor on this one Worker plus D1 Edit is enough.

New migrations are applied first, then the app is published. To add a table or column, add a new numbered file in `migrations/`. Never edit one that has already run.

The videos are chosen by hand in `data/video-schedule.json`, each with its reason, and listed in `VIDEO-SCHEDULE.md`. After a change run `npm run videos`. It checks every link with YouTube and refuses a schedule that breaks the rules: Old Testament in year 1, New Testament in year 2 along with the Old Testament books first read then, nothing twice, and never more than two videos a day. `plan` names the official BibleProject reading plan (on YouVersion) that pairs the video with the same chapter.

## Back up and restore

    npm run backup         # writes backup.sql

That file holds comments, email addresses and any private reflection written before that feature was removed. Keep it somewhere safe and never commit it. To restore, create a new empty D1 database, run `npx wrangler d1 execute <name> --remote --file backup.sql`, then put its ID in `wrangler.jsonc` and deploy.

The person who owns the Cloudflare account can technically read the database. Members should know that. No screen in the app shows it.

## Email (optional, off)

The app works without email: invitations and password resets are links you send yourself. To have it confirm new addresses and send reset links, create a Resend account, verify a domain, then:

    npx wrangler secret put RESEND_API_KEY
    npx wrangler secret put EMAIL_FROM      # e.g. Together in the Word <hello@yourdomain.com>

## Cost

$0 a month for a small group, inside Cloudflare's free plan. On that plan, going over a daily limit makes requests fail until the next day. It does not create a bill.

## Sources

- Plan: Riverside Church Two Year Bible Reading Plan. Six printed days were clear misprints. They are fixed in `data/corrections.json`, with the reason for each.
- Scripture: World English Bible, public domain.
- Videos: made and owned by BibleProject, played from their YouTube channel. Which day each one sits on was chosen for this app. It is not BibleProject's own schedule.
- Fonts: Newsreader and Instrument Sans, SIL Open Font License.
