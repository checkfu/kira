#!/bin/sh
# changed-tests.sh <package dir> [vitest options]: the tests of one package that the branch's change
# can reach, read against where the branch left main: a test runs when it, or anything it imports
# (a package's own files or another package's), is among the files the branch changes, or when it
# reads a file or the source tree as text, which no import says. So a pull request cannot break a test it did
# not touch. When the change cannot be read (no main to compare, or vitest cannot read the graph)
# every test of the package runs instead, and it says so.
set -u
dir=$1
shift
base=$(git merge-base origin/main HEAD 2>/dev/null) || base=
cd "$dir" || exit 1
if [ -n "$base" ] && reached=$(bun x vitest list --changed "$base" --filesOnly 2>/dev/null); then
	# SEEN: an autofocus the tree's own rule refuses passed its pull request and turned main red. Which
	# file each one reads is not worked out: they are few and quick, so all of them run
	reads=$(grep -lE 'readdirSync|readFileSync' test/*.test.ts 2>/dev/null)
	count=$(printf '%s\n' $reached | grep -c .)
	readers=$(printf '%s\n' $reads | grep -c .)
	# said each time: a graph that stopped following imports between packages would reach nothing, and pass
	said="$dir: $count test files import what changed, $readers read files as text"
	echo "$said"
	[ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "$said" >>"$GITHUB_STEP_SUMMARY"
	if [ -z "$reached$reads" ]; then
		echo "No test of $dir is reached"
		exit 0
	fi
	# one path a word: no test's name has a space
	# shellcheck disable=SC2086
	exec bun x vitest run $reached $reads --passWithNoTests "$@"
fi
echo "::warning title=Every test of $dir runs::the change could not be read against main"
exec bun x vitest run "$@"
