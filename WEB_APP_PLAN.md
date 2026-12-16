# better-pr web app plan

Status: first web implementation in `web/`; provider-connected pilot remains to be done.

## Confirmed scope and working boundaries

- A hosted workspace serves an engineering team, with each person signing in using their own GitHub or GitLab identity.
- Anyone with a GitHub or GitLab account can sign in. There are no invitations or roles: each person picks their own repositories, and the provider decides what they can see and merge.
- A merge runs under the provider identity of the person who clicked Ship.
- The first release focuses on reviewing open MRs and PRs, shipping them to their target or through dev to production, and tracking durable runs and history.
- Creating an MR or PR and previewing a pre-creation diff follow after the first release. Existing request details still show changed files and commits in the first release.
- Start with GitHub.com and GitLab.com, the two services the current app supports. Self-managed GitLab is a later decision.
- Keep the macOS app available during the transition. Retire it only after the web flow has proven parity on real repositories.

## Product job

An engineer opens better-pr from any device, sees the requests they can act on, chooses a destination, and can leave while better-pr waits for checks and finishes the merge. The result is a precise outcome: merged on dev, live on production, or stopped with a reason and a next action. Production is always an explicit choice.

## Experience direction

Mode: **Operate**. Carry the existing transit-line idea into the web app as a concise progress view. Use it where position through the workflow matters; keep ordinary lists, forms, and navigation familiar. The first viewport should answer three questions: what is moving, what needs me, and what can I ship now.

1. **Workspace:** Active runs first, then the user's actionable MRs and PRs, with the team's requests folded below. Filters for repository, host, author, and state; explicit refresh time and a manual refresh action.
2. **Request detail:** Title, repository, source and target, checks, approvals, conflicts, files, commits, and the destination choice. Show what else on dev would reach production before asking for production confirmation.
3. **Run detail:** A compact route with current station, elapsed time, latest event, and a plain-language stop reason. The full event log and retry or stop controls live here, with clear effects.
4. **Accounts and repositories:** Connect each provider, select watched groups or organisations and repositories, see permission and sync health, and recover from expired authorization.

The next release adds **Create request**: choose repository, source, target, and title; preview changed files and patches; show omitted or unavailable patches; then create. A failed submission keeps every field and the error on screen.

At narrow widths, use full pages for request and run details instead of a squeezed inspector. Keyboard and screen-reader users can reach every action and hear the same state shown by the route. Motion illustrates a changed station; reduced-motion settings remove travel animation.

## Server model

- A web UI calls a server API. GitHub and GitLab adapters translate provider-specific terms and statuses into one internal request/run model while retaining the original host link and exact provider status.
- A durable database stores users, connected provider identities or installations, watched repositories, requests, runs, run events, and audit records. Provider credentials stay encrypted on the server and never enter browser storage.
- Signed webhooks update request and pipeline state quickly. Scheduled reconciliation checks for missed or delayed events and verifies the provider's current state before every merge. The UI shows the last verified time when data is stale.
- A background worker owns each merge run. A unique run key prevents duplicate launches for the same request and destination. It rechecks authorization, current head SHA, draft/conflict/review/check status, and branch destination before changing anything.
- Promotion is a separate, explicit stage. Before promoting dev, show a snapshot of other commits that would ride along; recheck dev's head SHA before the production merge, and request renewed confirmation if it changed.
- Persist every transition and provider response needed to explain a stop. A browser closing or a worker restarting must not lose the run or silently repeat a merge.

The existing `Resources/ship` script is the behavioral reference, not a server executable to copy unchanged. Its merge and pipeline rules should become tested, provider-independent state transitions with GitHub and GitLab adapters.

## Human and failure states

- First visit, no connected provider, no watched repositories, and empty results each point to a next action.
- Pending, failed, skipped, manual, missing, and delayed checks remain distinct. Drafts, conflicts, missing approvals, stale heads, and lost permissions cannot appear as Ready.
- A ship action has an in-progress state, a persistent result, and duplicate-click protection. If the provider accepted an action but the response was lost, reconcile before offering a retry.
- Stopping a run explains whether only future steps stop or an in-flight provider merge can still complete. The UI never claims to undo an already completed merge.
- Notifications link to durable run details; the run remains visible if notifications are denied or the browser is closed.

## Delivery sequence

1. **Specify parity:** Turn the current script's routes and failure cases into a state-machine contract and fixtures. Record production confirmation, stop semantics, and permission rules.
2. **Foundation:** Build sign-in, provider connections, repository selection, persistent run records, verified webhooks, reconciliation, and a permission-aware API.
3. **Merge engine:** Implement one-provider-at-a-time worker flows, idempotent start/stop, check gates, target merge, optional dev-to-production promotion, and recovery after restart.
4. **Web experience:** Ship the workspace, request detail, run detail/history, accounts, responsive layouts, and accessible status updates against real data.
5. **Pilot:** Run both apps with a small set of repos, compare outcomes with provider truth, and test failed webhooks and worker restarts before expanding team access.
6. **Follow-up and cutover:** Add MR/PR creation and pre-creation diff preview, then close remaining parity gaps before retiring the desktop app.

## Release acceptance

- A team member can connect GitHub and GitLab, find a watched repo, inspect an existing request and its changed files, and start a permitted merge.
- A run completes while every browser tab is closed and is still correct after a worker restart or repeated webhook delivery.
- No duplicate provider merge occurs from repeated clicks or retries. A production merge always follows an explicit preview and confirmation.
- The displayed outcome matches provider state; stale or incomplete data is labeled. Every stop gives a next action, and a user can recover from expired access without losing run history.
- The primary flows work with keyboard, screen reader, reduced motion, and narrow mobile widths.

## Later implementation decisions

- The first implementation is a single Node server with SQLite WAL on persistent storage. Hosting remains unselected; multiple replicas require a shared database and distributed run lease.
- Browser notifications and external alerts remain unselected. Durable run history is the first-release record of outcomes.
- The first provider-connected pilot must validate OAuth app permissions, webhook setup, branch protection, and real pipeline timing on GitHub and GitLab before release.
