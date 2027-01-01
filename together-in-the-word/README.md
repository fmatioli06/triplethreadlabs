# Together in the Word

A private app for a group of friends reading the whole Bible together over two years, with The Bible Recap every other day. It runs on Cloudflare (one Worker, one D1 database) and works on any phone.

Live: https://together-in-the-word.fmatioli06.workers.dev

## Start your group (admin)

1. Open the live address. You will see "Set up your group".
2. Enter the setup code, a group name, the first day of reading and your own details. This page closes for good after that, so do it before sharing the address.
3. Community, "Invite a friend". Choose several friends, one friend or one email address. The link is shown once, so copy it right away.

Everything else is under Profile, "Manage the group": cancel invitations, remove someone or let them back in, make another admin, post announcements, change the start date, fix a recap link, correct a reading. Comments are deleted from the day they were posted on. Progress is private by default, and admins do not see it in the app either.

If someone forgets their password: Manage the group, Manage next to their name, "Create a password reset link". If the only admin forgets theirs, nobody in the group can make that link, so make a second admin.

## Recap videos and podcast

- New 2027 videos add themselves. YouTube tells the app when The Bible Recap uploads, and the title has to match the day and book.
- Podcast links refresh once a day from the public feed. Until the 2027 episode is out, the link is last season's for the same reading.
- To change one yourself: Manage the group, Recap links. Your link is never overwritten.

## Put it on a phone

- iPhone: open the address in Safari, tap Share, then Add to Home Screen. You may have to sign in once more the first time.
- Android: open it in Chrome, tap the three dots, then Add to Home screen.

## Work on it

Needs Node 22 or later.

    npm install
    echo 'SETUP_CODE=any-local-code' > .dev.vars
    npm run dev        # http://localhost:8787, with its own local database
    npm test           # plan, API and browser tests, each on a throwaway database (needs Playwright)

| Folder | What it is |
| --- | --- |
| `web/` | The app people see (React, TypeScript) |
| `src/worker.ts` | The API: accounts, invitations, progress, comments, admin, reminders |
| `src/recap.ts`, `src/push.ts` | Automatic recap links, phone notifications |
| `migrations/` | Database tables, then the 730 days |
| `data/` | The Bible Recap's 365 readings, and where single chapters split |
| `scripts/` | Rebuilds the plan, Scripture, icons and art |

`npm run plan` rebuilds the 730 days and refuses to finish unless all 1,189 chapters are read exactly once, in the original order. It rewrites migration 0004, which has already run on the live database. To change the live plan, use Correct a reading or add a new migration.

## Publish a change

    npx wrangler login     # once
    npm run deploy

In a Claude Code cloud session, use `npm run deploy:packed` instead. The proxy there blocks Cloudflare's separate file upload, so this packs the files into the Worker. That is how the live version was published. The app is the same either way.

With an API token instead of a login: creating the Worker the first time takes the Admin role on Workers. After that, Editor on this one Worker plus D1 Edit is enough.

New migrations are applied first, then the app is published. To add a table or column, add a new numbered file in `migrations/`. Never edit one that has already run.

Notifications need a VAPID key pair: the public half is in `wrangler.jsonc`, the private half is the secret `VAPID_PRIVATE`. Replacing them turns notifications off on every phone until people switch them on again.

## Back up and restore

    npm run backup         # writes backup.sql

That file holds comments, reading progress and email addresses. Keep it somewhere safe and never commit it. To restore, create a new empty D1 database, run `npx wrangler d1 execute <name> --remote --file backup.sql`, then put its ID in `wrangler.jsonc` and deploy.

The person who owns the Cloudflare account can technically read the database. Members should know that. No screen in the app shows it.

## Email (optional, off)

The app works without email: invitations and password resets are links you send yourself. To have it confirm new addresses and send reset links, create a Resend account, verify a domain, then:

    npx wrangler secret put RESEND_API_KEY
    npx wrangler secret put EMAIL_FROM      # e.g. Together in the Word <hello@yourdomain.com>

## Cost

$0 a month for a small group, inside Cloudflare's free plan. On that plan, going over a daily limit makes requests fail until the next day. It does not create a bill.

## Sources

- Plan: The Bible Recap's chronological plan by Tara-Leigh Cobble, each day split over two. Checked against their printed plan and their podcast feed, which agree on all 365 days.
- Videos and podcast: made and owned by The Bible Recap, played from their own channels. Nothing is copied or re-hosted.
- Scripture: World English Bible, public domain. Other translations open in YouVersion.
- Fonts: Newsreader and Instrument Sans, SIL Open Font License. Botanical art was drawn for this app by `scripts/art.cjs`.
