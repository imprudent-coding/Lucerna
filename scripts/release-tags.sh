#!/usr/bin/env bash
# Checks that the commit checked out can be released as the version tag given, such as v1.2.3 or
# v1.2.3-rc.1. Prints the version and the tags of its image, in the format of GITHUB_OUTPUT.
# Needs the full history and all the tags.
set -euo pipefail

fail() {
  echo "FAILED: $*" >&2
  exit 1
}

number='(0|[1-9][0-9]*)'
stable="v$number\.$number\.$number"
# The rules of semver.org, without build metadata: an image tag cannot contain "+".
identifier='(0|[1-9][0-9]*|[0-9]*[a-zA-Z-][0-9a-zA-Z-]*)'

tag=${1:?usage: release-tags.sh <tag>}
[[ $tag =~ ^$stable(-$identifier(\.$identifier)*)?$ ]] || fail "$tag is not a version like v1.2.3 or v1.2.3-rc.1"
minor="${BASH_REMATCH[1]}.${BASH_REMATCH[2]}"
git merge-base --is-ancestor HEAD origin/main || fail "$tag is not on main"

version=${tag#v}
tags=$version
if [ "$version" = "${version%%-*}" ]; then
  # Releasing an older version again must not move the shared tags back to it.
  released=$(git tag --merged origin/main | grep -Ex "$stable" | sort -V) || true
  is_newest() { [ "$(printf '%s\n' "$1" "$tag" | sort -V | tail -n 1)" = "$tag" ]; }
  if is_newest "$(grep -F "v$minor." <<<"$released" | tail -n 1)"; then tags="$tags $minor"; fi
  if is_newest "$(tail -n 1 <<<"$released")"; then tags="$tags latest"; fi
fi

echo "version=$version"
echo "tags=$tags"
