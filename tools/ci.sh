#!/bin/bash
# ci.sh <part>: the work of one machine of the check workflow (.github/workflows/check.yml), by the
# name the workflow gives it. What goes on which machine, and what runs beside what, is decided
# here, so moving a check to another machine changes this file and the workflow's list of names.
#
# GitHub gives a repository 20 machines at once, and a run that takes many of them makes the runs
# beside it wait. So a run takes few machines and fills each: the type check and the lint use one
# core of a machine's four and at most 6 GB of its 15, so a machine that holds them runs two at a
# time. Each lane of a machine runs every command it has, and its output is shown when it ends, so
# one run names every failure.
set -u
cd "$(dirname "$0")/.." || exit 1

part=${1:?say which part}
pull_request=false
[ "${GITHUB_EVENT_NAME:-}" = pull_request ] && pull_request=true
types=$(mktemp)

# try <command>: the command, shown first; its status is the answer
try() {
	echo "\$ $1"
	(set -o pipefail && eval "$1")
}

# lane <command>...: each command after the one before, all of them even when one fails
lane() {
	local status=0 command
	for command in "$@"; do
		# one that fails in silence is named too
		try "$command" || {
			status=1
			echo "failed: $command"
		}
	done
	return "$status"
}

# together <lane function>...: the lanes at the same time
together() {
	local dir lane n=0 status=0 pids=()
	dir=$(mktemp -d)
	for lane in "$@"; do
		"$lane" >"$dir/$lane" 2>&1 &
		pids+=($!)
	done
	for lane in "$@"; do
		if wait "${pids[n]}"; then
			echo "::group::$lane"
			cat "$dir/$lane"
			echo "::endgroup::"
		else
			status=1
			echo "$lane failed:"
			cat "$dir/$lane"
		fi
		n=$((n + 1))
	done
	return "$status"
}

# GitHub shows a step's first ten errors, which may all be in files the branch never touched:
# one more note says which are in its own
own_type_errors() {
	gh api "repos/$GITHUB_REPOSITORY/compare/main...$GITHUB_SHA" \
		--jq '.files[] | select(.status != "removed") | .filename + "("' >"$types.changed" || return 0
	local own
	own=$(grep -F -f "$types.changed" "$types" | grep ': error' | cut -c1-400 | awk '{printf "%s%%0A", $0}' || true)
	echo "::error title=In this branch's own files::${own:-none}"
}

# the app's types take twice as long as all the others', and its lint as long as its types: on main
# those two have a machine, and the other types follow the short lint on the machine beside it
lane_app_types() {
	lane "bun run typecheck app --budget"
}

lane_types() {
	local status=0
	lane "bun run typecheck app --budget | tee -a $types" "bun run typecheck --except app --budget | tee -a $types" || status=1
	if [ "$status" = 1 ] && $pull_request; then
		own_type_errors
	fi
	return "$status"
}

lane_app_lint() {
	lane "bun run lint app --budget"
}

lane_tests_lint() {
	lane "bun run lint tests-a-d tests-e-z --budget"
}

# about a second for the format, so it runs first: an unformatted file is named even when the
# exports below fail
lane_lint_rest() {
	lane "bun run format:check" "bun tools/exports.ts" "bun run --cwd apps/www build" "bun run lint --except app tests-a-d tests-e-z --budget"
}

# a branch on its way to a merge: the files it changes, whose lines are its own to mend
lane_lint_changed() {
	lane "bun run format:check" "bun tools/exports.ts" "bun run --cwd apps/www build" "bash tools/changed.test.sh" "bash tools/quick.test.sh" "bash tools/changed-tests.test.sh" "bash tools/changed-lint.test.sh" "bash tools/changed-lint.sh"
}

# The official MCP conformance suite against the door on a local address (KIR-128): every server
# scenario passes but the reviewed list in apps/server/test/conformance/baseline.yml.
conformance() {
	lane "bun run --cwd apps/server conformance"
}

# How a message that waits reaches an agent on a machine, every order of events tried (specs/); the
# workflow has fetched the checked jar
specs() {
	lane "specs/check.sh \"\$RUNNER_TEMP/tla2tools.jar\""
}

lane_lint_and_conformance() {
	local status=0
	lane_lint_rest || status=1
	conformance || status=1
	return "$status"
}

# the types last: they need up to 5 GB, which is free once the specs beside them are done
lane_lint_conformance_and_types() {
	local status=0
	lane_lint_and_conformance || status=1
	lane "bun run typecheck --except app --budget" || status=1
	return "$status"
}

lane_lint_changed_and_conformance() {
	local status=0
	lane_lint_changed || status=1
	conformance || status=1
	return "$status"
}

# tests <package dir> <shard> <how>: how is test (all of it) or changed (what the branch reaches).
# The app's tests go a sixth faster with a worker for each of the machine's four cores and not the
# usual three (a share took 160 seconds in eight runs, against 190 in twelve). The board's showed
# no gain in the one run tried, so it keeps the usual.
tests() {
	local workers=
	[ "$1" = apps/app ] && workers=--maxWorkers=4
	if [ "$3" = changed ]; then
		try "tools/changed-tests.sh $1 --shard=$2 $workers"
	else
		try "bun run --cwd $1 test --shard=$2 $workers"
	fi
}

# the server's, the door's and the connector's, one after another
small_packages() {
	local status=0 dir
	if [ "$1" = changed ]; then
		for dir in apps/server apps/door apps/connector; do
			try "tools/changed-tests.sh $dir" || status=1
		done
	else
		for dir in apps/server apps/door apps/connector; do
			try "bun run --cwd $dir test" || status=1
		done
	fi
	return "$status"
}

case "$part" in
"test app "*) tests apps/app "${part#test app }" test ;;
"changed app "*) tests apps/app "${part#changed app }" changed ;;
"test board")
	status=0
	tests packages/board 1/1 test || status=1
	# each life the board's tests check, drawn from its table, on the run's page
	if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
		node tools/lives.ts >>"$GITHUB_STEP_SUMMARY"
	fi
	exit "$status"
	;;
"changed board") tests packages/board 1/1 changed ;;
"test server, door, connector") small_packages test ;;
"changed server, door, connector") small_packages changed ;;
"app types and lint") together lane_app_types lane_app_lint ;;
"other types and lint, specs, conformance") together lane_lint_conformance_and_types lane_tests_lint specs ;;
"types, lint, conformance") together lane_types lane_lint_changed_and_conformance ;;
*)
	echo "No part is called $part" >&2
	exit 2
	;;
esac
