# better-pr

Review and merge GitHub pull requests and GitLab merge requests from one inbox, without opening either site. Use it at [better-pr.kreativekorna.com](https://better-pr.kreativekorna.com) or as a [Mac app](https://github.com/codellyson/better-pr/releases/latest).

- See every open request in the repositories you follow, and pin the ones you use most.
- Read a request by what it changes, comment and approve.
- Merge into its branch, and carry on into a second branch if you want. better-pr waits for the checks.
- Run a GitLab pipeline on any branch, or run a request's pipeline again.
- Open and close requests, and mark drafts ready.
- Get notified about new requests, comments, approvals and merges.

You sign in with GitHub or GitLab, which still decide what you can see and merge.

## Mac app

Download the `.dmg` for Apple silicon and drag better-pr into Applications. macOS blocks the first open, because the app has no Apple Developer ID. Run this once:

```bash
xattr -dr com.apple.quarantine /Applications/better-pr.app
```

From 0.2.0 on, the app offers new versions itself.

## Code

- [`client/`](client/README.md): the interface, shared by the website and the Mac app, and the Mac shell.
- [`web/`](web/README.md): the server. `npm run demo` there tries everything against a pretend GitLab.

The review screen is adapted from [pulls.review](https://github.com/antfu/pulls.review) by Anthony Fu ([MIT](client/LICENSE.pulls-review)).
