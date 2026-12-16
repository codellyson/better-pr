# Weaver client

One Vue app for the Weaver website and the Weaver desktop app. The review screen is adapted from [pulls.review](https://github.com/codellyson/pulls.review) (MIT, see `LICENSE.pulls-review`).

- `core/`: diff parsing and scope grouping, from pulls.review.
- `app/`: the interface. Everything specific to Weaver is in `app/src/weaver/`.
- `src-tauri/`: the desktop shell. It sends API calls to the Weaver server and keeps the session in the macOS Keychain; GitHub and GitLab tokens never leave the server.

## Desktop app

```
pnpm install
pnpm tauri build
```

The app talks to `https://weaver.passalong.dev`. Set `WEAVER_SERVER` while building to use another server, such as `WEAVER_SERVER=http://localhost:3340` with `npm run demo` in `../web`.

Signing in opens the browser and comes back through a `weaver://` link, which macOS only delivers to a built `.app`, not to `pnpm tauri dev`. The first member creates the workspace on the website, and so do new teammates with an invitation code; after that they can sign in from the app.

`pnpm test` and `pnpm typecheck` cover the interface, `cargo test` in `src-tauri/` covers the shell.
