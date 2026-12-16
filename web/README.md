# Weaver web

Weaver web is an invite-only team workspace for reviewing GitHub pull requests and GitLab merge requests, shipping requests into `dev`, optionally promoting `dev` into `prd`, and tracking durable runs. It is the first implementation of [the migration plan](../WEB_APP_PLAN.md). The macOS app remains available.

The folktales site that previously lived in this folder now lives in [`../tales/`](../tales/).

## Run locally

Use Node 22.13 or newer. Run `npm install` first.

1. Copy `.env.example` to `.env` and set values. Generate the token key with `openssl rand -base64 32` and the bootstrap code with `openssl rand -hex 16` (at least 16 characters).
2. Create GitHub and/or GitLab OAuth applications. Use `http://localhost:3333/auth/github/callback` and `http://localhost:3333/auth/gitlab/callback` respectively. Request GitHub `read:user repo` and GitLab `read_user api` scopes.
3. Load the environment: `set -a; source .env; set +a`.
4. Start with `npm start` from `web/`, then open `http://localhost:3333`.
5. Enter the bootstrap code to create the workspace and its first admin. Admins invite teammates (`/api/invites`) and manage watched repositories. After signing in, each person connects GitHub or GitLab through OAuth so Weaver can ship with their own account.

`npm test` runs the server tests. `/health` reports process health. The SQLite database is stored at `DB_PATH` with WAL enabled; back up the database and its WAL file together or use SQLite's online backup facility.

The UI lives in [`../client/`](../client/) and is shared with the desktop app. Run `pnpm install` there once, then `npm run build:ui` from `web/`; the server serves `client/app/dist`. `npm run dev:ui` proxies `/api` and `/auth` to `http://127.0.0.1:3334`; set `PORT=3334` for the server during UI development.

To try everything without real accounts, run `npm run demo` and open `http://localhost:3340` with the bootstrap code `demo-workspace-code`. It signs in to a pretend GitLab, and nothing is kept when it stops.

## Cloudflare deployment

`weaver.passalong.dev` runs on a Cloudflare Worker with one SQLite-backed Durable Object for workspace state and run alarms. `cloudflare.config.ts` declares the custom domain and bindings. Run `npm run build` to validate the Worker bundle. `npm run deploy` publishes it after `cf auth login`; production secrets can be supplied with `cf deploy --secrets-file /path/to/secrets.json`.

The deployed Worker requires `TOKEN_ENCRYPTION_KEY` (32 random bytes in base64) and `BOOTSTRAP_CODE`. To let people connect a code host, create a [GitHub OAuth app](https://github.com/settings/applications/new) or open [GitLab Applications](https://gitlab.com/-/user_settings/applications) and add a new application. Use `https://weaver.passalong.dev` as the homepage and the matching callback below:

| Provider | Callback URL | Worker secrets | OAuth scopes |
| --- | --- | --- | --- |
| GitHub | `https://weaver.passalong.dev/auth/github/callback` | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | `read:user`, `repo` |
| GitLab | `https://weaver.passalong.dev/auth/gitlab/callback` | `GITLAB_CLIENT_ID`, `GITLAB_CLIENT_SECRET` | `read_user`, `api` |

Add the provider's client ID and secret to the matching entries in the ignored `web/.env` file, then run `npm run secrets:gitlab` or `npm run secrets:github` from `web/`. The command uploads only that provider's two values to the existing `weaver-web` Worker through the project's authenticated Cloudflare CLI. It uses a temporary, mode-0600 request file that is deleted after the command and does not print the secret values. Sign in with `cf auth login` if needed. Reload Weaver afterward. Keep these values out of source control. OAuth access and refresh tokens are encrypted in Durable Object storage and never sent to the browser.

Optional signed webhook endpoints are `https://weaver.passalong.dev/webhooks/github` and `https://weaver.passalong.dev/webhooks/gitlab`, with matching `GITHUB_WEBHOOK_SECRET` or `GITLAB_WEBHOOK_SECRET`. Webhooks speed up polling; alarms still reconcile after missed deliveries. GitLab signed webhooks require a GitLab version that supports signing tokens. The server rejects unsigned webhooks.

Merges use the OAuth identity of the person who starts a run. If that authorization expires or loses access, the run stops with a reconnect instruction. The provider's branch rules and merge permissions remain the final authority. A stop prevents future steps and cannot reverse a provider merge that has already been accepted.

## First-release limits

- GitHub.com, and GitLab.com or the one GitLab in `GITLAB_URL`; the branch route is `feature → dev → prd`.
- Existing requests can be reviewed and shipped. Creating requests and a precreation diff preview are follow-up work.
- A change the provider leaves out for size is marked as too large; open it on the provider.
- Comments, approvals and summaries are not in the review screen yet.
- The interface polls while open; the server worker continues while browsers are closed. Browser notifications and external alerts are not part of this first release.
- Production promotion is blocked when `dev` or `prd` moves after confirmation. The user must review a new preview and start a new run.
