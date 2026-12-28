#!/usr/bin/env bash
# Works out the version being built and writes it into the app's files, for GitHub's builds only: nobody commits it.
# Anything new inside the Mac app since the last release makes the next patch version. For a bigger step, such as
# 0.3.0, set it in tauri.conf.json. Prints `release=v1.2.3` when that version still has to be released.
set -euo pipefail
cd "$(dirname "$0")/.."
conf=client/src-tauri/tauri.conf.json

last=$(git for-each-ref --count=1 --sort=-v:refname --format='%(refname:short)' 'refs/tags/v*')
[ -n "$last" ] || { echo "No release tags here. Fetch them first." >&2; exit 1; }
version=${last#v}
# An old commit that is built again must not become the newest release.
if git merge-base --is-ancestor "$last" HEAD && ! git diff --quiet "$last" HEAD -- client ':!*.md' ':!*.test.ts'; then
  version=$(printf '%s\n' "${version%.*}.$((${version##*.} + 1))" "$(jq -r .version "$conf")" | sort -V | tail -n 1)
  echo "release=v$version"
  git diff --quiet "$last" HEAD -- client/src-tauri || echo "shell=changed"
fi

jq --arg version "$version" '.version = $version' "$conf" > "$conf.new" && mv "$conf.new" "$conf"
version=$version perl -0pi -e 's/^version = "[^"]*"/version = "$ENV{version}"/m' client/src-tauri/Cargo.toml
echo "Building $version" >&2
