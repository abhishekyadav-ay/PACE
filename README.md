# Pace

A standalone personal finance tracker (INR). Node + Express + SQLite, plain HTML/CSS/JS front end (no build step).

## Run
```
npm install
npm start            # http://localhost:3000
```
Data is stored in `data/pace.db` (override with `PACE_DB=/path/file.db`, port with `PORT`).

Behind HTTPS set `PACE_SECURE_COOKIE=1` (and `PACE_TRUST_PROXY=1` behind a reverse proxy).

## Test
```
npm test             # API + library unit tests (no browser)
npm run test:all     # also drives the real UI in Chromium (needs Playwright installed)
```

## How it works
- Auth: email + password (scrypt), random session tokens stored hashed, HttpOnly SameSite=Lax cookie, CSRF header check, login rate limit.
- Every query is scoped to the signed-in user. Money is stored as integer paise and shown in Indian format.
- Balances, monthly totals and budget progress are always calculated from stored entries.
- "Try the demo" creates a separate, flagged demo user with fictional data (auto-removed after 24 hours). Real accounts start empty.
- Deleting an entry is a soft delete so Undo works; soft-deleted rows are purged after 24 hours.

## Theme
`public/styles.css` has a single `:root` block of colour/font tokens. That is where the Figma theme goes later.
