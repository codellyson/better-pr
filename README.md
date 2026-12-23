# better-pr

Review and merge GitHub pull requests and GitLab merge requests from one inbox, without opening either site. Use it at [better-pr.kreativekorna.com](https://better-pr.kreativekorna.com) or as a [Mac app](https://github.com/codellyson/better-pr/releases/latest).

- See every open request in the repositories you follow, and pin the ones you use most.
- Read a request by what it changes, comment and approve.
- Merge into its branch, and carry on into a second branch if you want. better-pr waits for the checks.
- Open and close requests.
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

## The original app, Weaver

better-pr began as Weaver, a macOS menu bar app that merges through the `glab` and `gh` command-line tools. Its code is still here in `Sources/`, `Resources/` and `Tests/`.

### Requirements

- macOS 14 or later
- `glab` for GitLab, `gh` for GitHub, and `jq` for the merge engine
- Your own `glab auth login` and/or `gh auth login` session

Open **Accounts** in Weaver to choose which GitLab groups and GitHub organisations to watch. Weaver uses the CLI sessions on your Mac and stores run logs in `~/.ship`.

### Build locally

Run `./build.sh` to install an ad hoc signed app in `~/Applications/Weaver.app`. This replaces an existing local installation. Run `./release.sh` to run the tests and build a verified, versioned archive and SHA-256 checksum in `dist/` without changing the installed app.

The archive produced without a Developer ID identity is for local review. For a distributable archive, set `WEAVER_SIGN_IDENTITY` to a Developer ID Application identity and `WEAVER_NOTARY_PROFILE` to a stored `notarytool` keychain profile before running `./release.sh`. The script signs, submits for notarization, staples the ticket, verifies the bundle, and creates the final archive.

### Release checks

The release script reads the version and build number from `Resources/Info.plist`. Before distributing, verify the version, update the release notes, run `./release.sh` with signing credentials, and check the archive on a clean Mac with macOS 14 or later. Keep the `.sha256` file next to the archive so recipients can verify the download.
