# Weaver web

Weaver web is an invite-only team workspace for reviewing GitHub pull requests and GitLab merge requests, shipping requests into `dev`, optionally promoting `dev` into `prd`, and tracking durable runs. It is the first implementation of [the migration plan](../WEB_APP_PLAN.md). The macOS app remains available.

## Run locally

Use Node 22.18 or newer. Run `npm install` first.

1. Copy `.env.example` to `.env` and set values. Generate the token key with `openssl rand -base64 32`, and set `FIRST_MEMBER_EMAIL` to the first person's email address.
2. Create GitHub and/or GitLab OAuth applications. Use `http://localhost:3333/auth/github/callback` and `http://localhost:3333/auth/gitlab/callback` respectively. Request GitHub `read:user repo` and GitLab `read_user api` scopes.
3. Load the environment: `set -a; source .env; set +a`.
4. Start with `npm start` from `web/`, then open `http://localhost:3333`.
5. Sign in with an emailed link or six-digit code. Locally the email prints to the server log. The `FIRST_MEMBER_EMAIL` address opens the workspace; a workspace created before email sign-in attaches that address to its first member. Everyone in the workspace is equal: any member can invite teammates by email (invitations last seven days) and add or remove repositories. After signing in, each person connects GitHub or GitLab under Accounts so Weaver can ship with their own account.

`npm test` runs the safety tests. `/health` reports process health. The SQLite database is stored at `DB_PATH` with WAL enabled; back up the database and its WAL file together or use SQLite's online backup facility.

## Cloudflare deployment

`weaver.passalong.dev` runs on a Cloudflare Worker with one SQLite-backed Durable Object for workspace state and run alarms. `cloudflare.config.ts` declares the custom domain and bindings. Run `npm run build` to validate the Worker bundle. `npm run deploy` publishes it after `cf auth login`; production secrets can be supplied with `cf deploy --secrets-file /path/to/secrets.json`.

The deployed Worker requires `TOKEN_ENCRYPTION_KEY` (32 random bytes in base64) and `FIRST_MEMBER_EMAIL`, and sends sign-in email through the `EMAIL` Cloudflare Email Service binding from `weaver@passalong.dev`; onboard the domain first with `wrangler email sending enable passalong.dev`. To let people connect a code host, create a [GitHub OAuth app](https://github.com/settings/applications/new) or open [GitLab Applications](https://gitlab.com/-/user_settings/applications) and add a new application. Use `https://weaver.passalong.dev` as the homepage and the matching callback below:

| Provider | Callback URL | Worker secrets | OAuth scopes |
| --- | --- | --- | --- |
| GitHub | `https://weaver.passalong.dev/auth/github/callback` | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | `read:user`, `repo` |
| GitLab | `https://weaver.passalong.dev/auth/gitlab/callback` | `GITLAB_CLIENT_ID`, `GITLAB_CLIENT_SECRET` | `read_user`, `api` |

Add the provider's client ID and secret to the matching entries in the ignored `web/.env` file, then run `npm run secrets:gitlab` or `npm run secrets:github` from `web/`. The command uploads only that provider's two values to the existing `weaver-web` Worker through the project's authenticated Cloudflare CLI. It uses a temporary, mode-0600 request file that is deleted after the command and does not print the secret values. Sign in with `cf auth login` if needed. Reload Weaver afterward. Keep these values out of source control. OAuth access and refresh tokens are encrypted in Durable Object storage and never sent to the browser. The public website only shows a brief unavailable state until a provider is configured; operator setup instructions stay here.

Optional signed webhook endpoints are `https://weaver.passalong.dev/webhooks/github` and `https://weaver.passalong.dev/webhooks/gitlab`, with matching `GITHUB_WEBHOOK_SECRET` or `GITLAB_WEBHOOK_SECRET`. Webhooks speed up polling; alarms still reconcile after missed deliveries. GitLab signed webhooks require a GitLab version that supports signing tokens. The server rejects unsigned webhooks.

Merges use the OAuth identity of the person who starts a run. If that authorization expires or loses access, the run stops with a reconnect instruction. The provider's branch rules and merge permissions remain the final authority. A stop prevents future steps and cannot reverse a provider merge that has already been accepted.

## First-release limits

- GitHub.com and GitLab.com only; the branch route is `feature → dev → prd`.
- Existing requests can be reviewed and shipped. Creating requests and a precreation diff preview are follow-up work.
- Request file and commit lists read the first 100 items returned by the provider. Large requests should be inspected on the provider.
- The interface polls while open; the server worker continues while browsers are closed. Browser notifications and external alerts are not part of this first release.
- Production promotion is blocked when `dev` or `prd` moves after confirmation. The user must review a new preview and start a new run.
