# Weaver web

Weaver web is an invite-only team workspace with email sign-in. The repository and shipping features were removed; the workspace page is empty until a new purpose is chosen. The macOS app remains available.

## Run locally

Use Node 22.18 or newer. Run `npm install` first.

1. Copy `.env.example` to `.env` and set `FIRST_MEMBER_EMAIL` to the first person's email address.
2. Load the environment: `set -a; source .env; set +a`.
3. Start with `npm start` from `web/`, then open `http://localhost:3333`.
4. Sign in with an emailed link or six-digit code. Locally the email prints to the server log. The `FIRST_MEMBER_EMAIL` address opens the workspace; a workspace created before email sign-in attaches that address to its first member. Everyone in the workspace is equal: any member can invite teammates by email from the Team page, and invitations last seven days.

`npm test` runs the tests. `/health` reports process health. The SQLite database is stored at `DB_PATH` with WAL enabled; back up the database and its WAL file together or use SQLite's online backup facility.

## Cloudflare deployment

`weaver.passalong.dev` runs on a Cloudflare Worker with one SQLite-backed Durable Object for workspace state. `cloudflare.config.ts` declares the custom domain and bindings. Run `npm run build` to validate the Worker bundle. `npm run deploy` publishes it after `cf auth login`.

The deployed Worker requires `FIRST_MEMBER_EMAIL` and sends sign-in email through the `EMAIL` Cloudflare Email Service binding from `weaver@passalong.dev`; onboard the domain first with `wrangler email sending enable passalong.dev`. Set `FIRST_MEMBER_EMAIL` in the ignored `web/.env` file, then run `npm run secrets:first-member` from `web/`. The command uploads only that value to the `weaver-web` Worker through a temporary, mode-0600 request file and does not print it.

Databases from the earlier release keep their repository, run and connected-account tables; nothing reads them any more.
