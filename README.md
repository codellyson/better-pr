# Weaver

Weaver is a macOS menu bar app for merging GitLab merge requests and GitHub pull requests. It waits for checks, merges into the target branch, and can promote `dev` to production when you choose that route. The activity view shows each step and any reason a run stopped.

This describes the original SwiftUI app. Its successor is better-pr, one interface for the web and a desktop app with browser sign-in. It lives in [`client/`](client/) and runs on the server in [`web/`](web/).

## Requirements

- macOS 14 or later
- `glab` for GitLab, `gh` for GitHub, and `jq` for the merge engine
- Your own `glab auth login` and/or `gh auth login` session

Open **Accounts** in Weaver to choose which GitLab groups and GitHub organisations to watch. Weaver uses the CLI sessions on your Mac and stores run logs in `~/.ship`.

## Build locally

Run `./build.sh` to install an ad hoc signed app in `~/Applications/Weaver.app`. This replaces an existing local installation. Run `./release.sh` to run the tests and build a verified, versioned archive and SHA-256 checksum in `dist/` without changing the installed app.

The archive produced without a Developer ID identity is for local review. For a distributable archive, set `WEAVER_SIGN_IDENTITY` to a Developer ID Application identity and `WEAVER_NOTARY_PROFILE` to a stored `notarytool` keychain profile before running `./release.sh`. The script signs, submits for notarization, staples the ticket, verifies the bundle, and creates the final archive.

## Release checks

The release script reads the version and build number from `Resources/Info.plist`. Before distributing, verify the version, update the release notes, run `./release.sh` with signing credentials, and check the archive on a clean Mac with macOS 14 or later. Keep the `.sha256` file next to the archive so recipients can verify the download.
