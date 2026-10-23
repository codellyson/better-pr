# Product

<!-- impeccable:product-schema 1 -->

## Platform

macos (native SwiftUI menu-bar app)

## Stack

SwiftUI (macOS 14+), built as a Swift Package with `build.sh`. The merge engine is a bash script (`Resources/ship`) that drives the official `glab` and `gh` command-line tools.

## Users

Engineers who merge GitLab merge requests and GitHub pull requests across several repos many times a day, often while working in another app. Each person uses their own GitLab and GitHub sign-in.

## Product Purpose

Merge a merge request in one click and stop babysitting pipelines. Weaver merges into the target branch once the pipeline passes, waits for that branch's pipeline, and, when asked, promotes dev to production (prd, or main/master where there is no prd) the same way. It tells you when it's done or exactly why it stopped.

## Capabilities

- Your merge requests first, the team's folded below, with age and plain status (Ready, Checking, Conflict, Draft).
- Two explicit actions per item: Merge to dev, or Dev, then production. Production is never the default.
- Live activity drawn as a line with stations, animated while moving.
- Details on demand: verdict, checks, files, commits, description.
- Repo pages with branches that have no merge request yet, and Open MR.
- Watched GitLab groups and GitHub organisations are chosen in Accounts; your own GitHub repos are always included.

## Product Principles

- One click, then hands off.
- The main screen does one job; everything else stays folded away.
- Never surprise production.
- Honest stops: say what failed and how to fix it.
