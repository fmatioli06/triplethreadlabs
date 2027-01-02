# Plank Challenge

A two-person plank tracker: 3 minutes a day in total, any 5 days a week (Monday to Sunday, Eastern time), for 52 weeks from January 4, 2027. It opens on Friday, January 1 with a short starter week: that time counts toward the total, but the week is never marked hit or missed. Each person logs their own planks and sees the other's.

It is a Cloudflare Worker with a D1 database, separate from the Triple Thread Labs site.

- `public/logic.js`: the challenge rules, shared by the phone app and the server
- `public/app.js`, `styles.css`, `index.html`, `sw.js`: the phone app
- `src/worker.js`: the API and private links
- `schema.sql`: the database

## Private links

Each person opens `/u/<secret>`. The link is the login, so never commit one: this repo is public. The database keeps only the SHA-256 of each secret. To replace a link, make a new secret and update that person's `token_hash`:

```
TOKEN=$(openssl rand -hex 24)
HASH=$(printf %s "$TOKEN" | sha256sum | cut -d' ' -f1)
npx wrangler d1 execute plank-challenge --remote --command "UPDATE people SET token_hash='$HASH' WHERE name='<name>'"
```

## Commands

```
npm install
npm test
npm run deploy
```
