#!/usr/bin/env bash
# Put a folder of pictures or video on the repository's "media" branch, replacing the last
# one of that name. The branch has no history, so it stays small.
#   bash tools/keep.sh <folder> <name>      (in GitHub Actions, with contents: write)
set -euo pipefail
folder=$(realpath "$1")
work=$(mktemp -d)
remote="https://x-access-token:${GITHUB_TOKEN}@github.com/${GITHUB_REPOSITORY}.git"
git clone -q --depth 1 --branch media "$remote" "$work" 2>/dev/null || git init -q "$work"
rm -rf "${work:?}/$2"
mkdir -p "$work/$2"
find "$folder" -maxdepth 1 -type f -size -60M ! -name 'raw.mkv' -exec cp {} "$work/$2/" \;
cd "$work"
git checkout -q --orphan fresh
git add -A
git -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" commit -qm "Pictures and video from ${GITHUB_SHA:0:7}"
git push -qf "$remote" fresh:media
