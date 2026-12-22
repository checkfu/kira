#!/bin/bash
set -eu
changed=$(mktemp)
trap 'rm -f "$changed"' EXIT
git diff --name-only -z --diff-filter=d "${PR_BASE_SHA:?missing pull request base}" HEAD -- '*.ts' '*.tsx' >"$changed"
if [ -s "$changed" ]; then
	GOMEMLIMIT=6GiB GOGC=40 GOMAXPROCS=1 xargs -0 bun x effect-tsgo oxlint --type-aware --deny-warnings --threads=1 -- <"$changed"
fi
