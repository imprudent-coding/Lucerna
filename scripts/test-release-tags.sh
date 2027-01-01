#!/usr/bin/env bash
# Checks release-tags.sh in a temporary repository. Needs only Git.
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/release-tags.sh"
repository=$(mktemp -d)
trap 'rm -rf "$repository"' EXIT
cd "$repository"

export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
commit() {
  git -c user.name=test -c user.email=test@example.com commit -q --allow-empty -m "$1"
}
fail() {
  echo "FAILED: $*" >&2
  exit 1
}
accepts() {
  local output
  output=$("$script" "$1") || fail "$1 was refused"
  [ "$output" = "$(printf 'version=%s\ntags=%s' "${1#v}" "$2")" ] || fail "$1: expected tags '$2', got: $output"
  echo "ok: $1: $2"
}
refuses() {
  local output
  if output=$("$script" "$1" 2>&1); then fail "$1 was accepted"; fi
  [[ $output == *"$2"* ]] || fail "$1: expected '$2', got: $output"
  echo "ok: $1 refused: $2"
}

git init -q -b main
commit first
git update-ref refs/remotes/origin/main HEAD

accepts v0.1.0 "0.1.0 0.1 latest"
git tag v0.1.0
accepts v0.1.0 "0.1.0 0.1 latest"
accepts v0.2.0-rc.1 "0.2.0-rc.1"
accepts v0.2.0-0a "0.2.0-0a"
git tag v1.2.9
git tag v1.2.10
git tag v1.10.0
git tag v2.0.0-rc.1
git tag vnext
accepts v1.2.9 "1.2.9"
accepts v1.2.10 "1.2.10 1.2"
accepts v1.10.0 "1.10.0 1.10 latest"
accepts v1.1.0 "1.1.0 1.1"
accepts v2.0.0 "2.0.0 2.0 latest"

for tag in 1.2.3 v1.2 v1.2.3.4 v01.2.3 v1.2.3- v1.2.3-rc..1 v1.2.3-01 v1.2.3+build 'v1.2.3-$(id)' $'v1.2.3\nx=y'; do
  refuses "$tag" "is not a version"
done

git checkout -q -b other
commit second
git tag v3.0.0
refuses v3.0.0 "is not on main"
git checkout -q main
accepts v2.0.0 "2.0.0 2.0 latest"
