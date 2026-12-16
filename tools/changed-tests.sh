#!/bin/sh
# changed-tests.sh <package dir> [vitest options]: the tests of one package that the branch's change
# can reach, read against where the branch left main: a test runs when it, or anything it imports
# (a package's own files or another package's), is among the files the branch changes. So a pull
# request cannot break a test it did not touch. When the change cannot be read (no main to compare,
# or vitest cannot read the graph) every test of the package runs instead, and it says so.
set -u
dir=$1
shift
base=$(git merge-base origin/main HEAD 2>/dev/null) || base=
cd "$dir" || exit 1
if [ -n "$base" ] && bun x vitest list --changed "$base" --filesOnly >/dev/null 2>&1; then
	exec bun x vitest run --changed "$base" --passWithNoTests "$@"
fi
echo "::warning title=Every test of $dir runs::the change could not be read against main"
exec bun x vitest run "$@"
