#!/bin/bash
# What tools/changed-tests.sh picks, in a miniature workspace of two packages, the one importing the
# other by its name through a workspace link, as kira's do. It rests on vitest following that link:
# if it ever stops, a pull request would run too little and be green.
set -eu
root=$(cd "$(mktemp -d)" && pwd -P)
trap 'rm -rf "$root"' EXIT
real=$PWD
mkdir -p "$root/tools" "$root/packages/low/src" "$root/apps/high/test" "$root/apps/high/node_modules/.bin" "$root/apps/high/node_modules/@mini"
cp tools/changed-tests.sh "$root/tools"
ln -s "$(cd packages/board/node_modules/vitest && pwd -P)" "$root/apps/high/node_modules/vitest"
ln -s "$real/packages/board/node_modules/.bin/vitest" "$root/apps/high/node_modules/.bin/vitest"
ln -s "$root/packages/low" "$root/apps/high/node_modules/@mini/low"
cd "$root"
echo node_modules >.gitignore
echo '{ "name": "@mini/low", "type": "module", "exports": { "./*": "./src/*.ts" } }' >packages/low/package.json
echo '{ "name": "@mini/high", "type": "module" }' >apps/high/package.json
echo 'export const one = 1' >packages/low/src/One.ts
echo 'export const two = 2' >packages/low/src/Two.ts
echo 'export const gone = 0' >packages/low/src/Gone.ts
echo plain >stack.txt
passes() {
	printf 'import { expect, it } from "vitest"\n%s\nit("runs", () => { expect(1).toBe(1) })\n' "$2" >"apps/high/test/$1.test.ts"
}
passes ImportsOne 'import { one } from "@mini/low/One"; void one'
passes ImportsTwo 'import { two } from "@mini/low/Two"; void two'
passes ReadsStack 'import { readFileSync } from "node:fs"; readFileSync("../../stack.txt", "utf8")'
passes Alone ''
git init -q
commit() {
	git add -A
	git -c user.name=test -c user.email=test@example.org commit -qm "$1"
}
commit base
git update-ref refs/remotes/origin/main HEAD

# ran <file>...: the script runs these test files and no others
ran() {
	sh tools/changed-tests.sh apps/high --reporter=verbose >.git/output 2>&1 || {
		cat .git/output
		exit 1
	}
	local found
	found=$(grep -oE '[A-Za-z]+\.test\.ts' .git/output | sort -u | tr '\n' ' ')
	if [ "$found" != "$*  " ] && [ "$found" != "$* " ]; then
		echo "Expected $*, ran $found"
		cat .git/output
		exit 1
	fi
}

echo 'export const one = 11' >packages/low/src/One.ts
commit "one changes"
# the importer in the other package, and the reader, whichever file it reads
ran ImportsOne.test.ts ReadsStack.test.ts
grep -q 'apps/high: 1 test files import what changed, 1 read files as text' .git/output

# a file nothing imports any more is taken away, and the choice still holds
git rm -q packages/low/src/Gone.ts
commit "one goes"
ran ImportsOne.test.ts ReadsStack.test.ts

git reset -q --hard origin/main
echo changed >stack.txt
commit "only a file read as text changes"
ran ReadsStack.test.ts
