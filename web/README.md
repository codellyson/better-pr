# better-pr web

better-pr web is for opening and reviewing GitHub pull requests and GitLab merge requests, merging them into the branch they target, optionally carrying on into a second branch, and tracking durable runs. It is the first implementation of [the migration plan](../WEB_APP_PLAN.md). The original Weaver macOS app remains available.

## Run locally

Use Node 22.13 or newer. Run `npm install` first.

1. Copy `.env.example` to `.env` and set values. Generate the token key with `openssl rand -base64 32`.
2. Create GitHub and/or GitLab OAuth applications. Use `http://localhost:3333/auth/github/callback` and `http://localhost:3333/auth/gitlab/callback` respectively. Request GitHub `read:user repo` and GitLab `read_user api` scopes.
3. Load the environment: `set -a; source .env; set +a`.
4. Start with `npm start` from `web/`, then open `http://localhost:3333`.
5. Continue with GitHub or GitLab, then pick the repositories you review.

## Who can do what

Anyone with a GitHub or GitLab account can sign in. There are no invitations or roles: the provider decides, through each person's own account.

- Each person has their own list of repositories.
- A repository's requests and runs are visible to people who can open that repository on the provider. Activity lists your own runs and those in repositories on your list.
- A run can be stopped or rechecked by the person who started it, or by anyone who can merge to the repository (GitLab Developer role, GitHub push access). Only the person who started it can continue it into the second branch.
- Permissions are remembered for up to five minutes when listing or stopping runs. Reviewing and merging always ask the provider.

## Tests and the interface

`npm test` runs the server tests. `/health` reports process health. The SQLite database is stored at `DB_PATH` with WAL enabled; back up the database and its WAL file together or use SQLite's online backup facility.

The UI lives in [`../client/`](../client/) and is shared with the desktop app. Run `pnpm install` there once, then `npm run build:ui` from `web/`; the server serves `client/app/dist`. `npm run dev:ui` proxies `/api` and `/auth` to `http://127.0.0.1:3334`; set `PORT=3334` for the server during UI development.

To try everything without real accounts, run `npm run demo` and open `http://localhost:3340`. It signs in to a pretend GitLab, where you can choose a person or cancel, and nothing is kept when it stops. Open `http://localhost:4444/expire` to make everyone's access expire.

## Cloudflare deployment

`better-pr.kreativekorna.com` is set up to run on a Cloudflare Worker with one SQLite-backed Durable Object for workspace state and run alarms. `cloudflare.config.ts` declares the custom domain and bindings. Run `npm run build` to validate the Worker bundle. `npm run deploy` publishes it after `cf auth login`; production secrets can be supplied with `cf deploy --secrets-file /path/to/secrets.json`.

The deployed Worker requires `TOKEN_ENCRYPTION_KEY` (32 random bytes in base64). To let people connect a code host, create a [GitHub OAuth app](https://github.com/settings/applications/new) or open [GitLab Applications](https://gitlab.com/-/user_settings/applications) and add a new application. Use `https://better-pr.kreativekorna.com` as the homepage and the matching callback below:

| Provider | Callback URL | Worker secrets | OAuth scopes |
| --- | --- | --- | --- |
| GitHub | `https://better-pr.kreativekorna.com/auth/github/callback` | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | `read:user`, `repo` |
| GitLab | `https://better-pr.kreativekorna.com/auth/gitlab/callback` | `GITLAB_CLIENT_ID`, `GITLAB_CLIENT_SECRET` | `read_user`, `api` |

Add the provider's client ID and secret to the matching entries in the ignored `web/.env` file, then run `npm run secrets:gitlab` or `npm run secrets:github` from `web/`. The command uploads only that provider's two values to the `better-pr` Worker through the project's authenticated Cloudflare CLI. It uses a temporary, mode-0600 request file that is deleted after the command and does not print the secret values. Sign in with `cf auth login` if needed. Reload better-pr afterward. Keep these values out of source control. OAuth access and refresh tokens are encrypted in Durable Object storage and never sent to the browser.

Optional signed webhook endpoints are `https://better-pr.kreativekorna.com/webhooks/github` and `https://better-pr.kreativekorna.com/webhooks/gitlab`, with matching `GITHUB_WEBHOOK_SECRET` or `GITLAB_WEBHOOK_SECRET`. Webhooks speed up polling; alarms still reconcile after missed deliveries. GitLab signed webhooks require a GitLab version that supports signing tokens. The server rejects unsigned webhooks.

Merges use the OAuth identity of the person who starts a run. If that authorization expires or loses access, the run stops and better-pr shows a Reconnect button. An outage on the provider's side does not ask for a reconnect. The provider's branch rules and merge permissions remain the final authority. A stop prevents future steps and cannot reverse a provider merge that has already been accepted.

## First-release limits

- GitHub.com, and GitLab.com or the one GitLab in `GITLAB_URL`; a request merges into its own target branch, and can carry on into any second branch you pick.
- Existing requests can be reviewed and shipped. Creating requests and a precreation diff preview are follow-up work.
- A change the provider leaves out for size is marked as too large; open it on the provider.
- Comments, approvals and summaries are not in the review screen yet.
- The interface polls while open; the server worker continues while browsers are closed. Browser notifications and external alerts are not part of this first release.
- Carrying on into a second branch is blocked when either branch moves after confirmation. The user must review a new preview and start a new run.
