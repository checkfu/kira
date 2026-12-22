#!/bin/bash
set -eu
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
export PATH="$PWD/node_modules/.bin:$PATH"
mkdir -p "$root/tools" "$root/apps/connector/test"
cp tools/changed.ts "$root/tools"
ln -s "$PWD/apps/connector/node_modules" "$root/apps/connector/node_modules"
cd "$root"
git init -q
git config core.quotePath true
echo node_modules >.gitignore
echo 'import { Thing } from "@kira/wire/Thing"' >apps/connector/base.ts
# Only the real formatter and test runner need to run in this miniature workspace.
touch tools/parts.ts
git add .
git -c user.name=test -c user.email=test@example.org commit -qm base
git update-ref refs/remotes/origin/main HEAD

testfile=apps/connector/test/café.test.ts
cat >"$testfile" <<'TS'
import { expect, it } from "vitest"
it("fails in the changed file", () => {
  expect(1).toBe(2)
})
TS
oxfmt "$testfile" >/dev/null

check_failure() {
    if node tools/changed.ts >".git/output" 2>&1; then
        cat ".git/output"
        exit 1
    fi
    grep -q 'fails in the changed file' ".git/output"
    grep -q 'changed tests of connector: .*failed' ".git/output"
}
check_failure
git add "$testfile"
check_failure
