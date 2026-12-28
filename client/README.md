# better-pr client

One Vue app for the better-pr website and the better-pr desktop app. The review screen is adapted from [pulls.review](https://github.com/codellyson/pulls.review) (MIT, see `LICENSE.pulls-review`).

- `core/`: diff parsing and scope grouping, from pulls.review.
- `app/`: the interface. Everything specific to better-pr is in `app/src/better-pr/`.
- `src-tauri/`: the desktop shell. It sends API calls to the better-pr server and keeps the session in the macOS Keychain; GitHub and GitLab tokens never leave the server.

## Desktop app

```
pnpm install
pnpm tauri build
```

The app talks to `https://better-pr.kreativekorna.com`. Set `BETTER_PR_SERVER` while building to use another server, such as `BETTER_PR_SERVER=http://localhost:3340` with `npm run demo` in `../web`.

Installed apps look for a new version when they open and every six hours, and offer to update and restart. Every merge to `main` that changes something inside the app is released as the next patch version, after the website is deployed; `.github/version.sh` picks the number, so the version in `src-tauri/` stays behind the released one. For a bigger step, such as `0.3.0`, set it in `src-tauri/tauri.conf.json`. GitHub builds the app, signs the update with the `TAURI_SIGNING_PRIVATE_KEY` secret and publishes the release with its tag. A local `pnpm tauri build` needs that key in the environment too, or `--config '{"bundle":{"createUpdaterArtifacts":false}}'` to build without it.

Signing in opens the browser and comes back through a `better-pr://` link, which macOS only delivers to a built `.app`, not to `pnpm tauri dev`. Cancelling in the browser comes back the same way. Connecting or reconnecting an account from the app joins it to the person already signed in.

`pnpm test` and `pnpm typecheck` cover the interface, `cargo test` in `src-tauri/` covers the shell.
