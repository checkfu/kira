#!/bin/bash
# Each part of tools/quick.ts goes red on its own small fault, in a miniature workspace with the real
# tools, and says what is wrong, where, and what it left unchecked.
set -eEu
root=$(cd "$(mktemp -d)" && pwd -P)
trap 'rm -rf "$root"' EXIT
# a command that fails with no word of its own is named, with what the check said last
trap 'echo "tools/quick.test.sh stopped at line $LINENO: $BASH_COMMAND" >&2; cat "$root/.git/output" >&2' ERR
real=$PWD
export PATH="$real/node_modules/.bin:$PATH"
mkdir -p "$root/tools" "$root/apps/one/src" "$root/apps/one/node_modules/@kira" "$root/packages/board/src" "$root/packages/board/test"
cp tools/quick.ts tools/quick-lint.json tools/exports.ts "$root/tools"
cp .oxfmtrc.json "$root"
ln -s "$real/node_modules" "$root/node_modules"
ln -s "$real/packages/board/node_modules" "$root/packages/board/node_modules"
ln -s "$root/packages/board" "$root/apps/one/node_modules/@kira/board"
cd "$root"
echo node_modules >.gitignore
echo '{ "name": "@kira/board", "type": "module", "exports": { "./*": "./src/*.ts" } }' >packages/board/package.json
echo 'export const one = 1' >packages/board/src/One.ts
echo 'import { one } from "@kira/board/One"

export const two = () => one + 1' >apps/one/src/Two.ts
echo 'import { two } from "./Two.ts"

two()' >apps/one/src/main.ts
# suite <file> <name> <body>: a test file of the board with one test in it
suite() {
	printf 'import { it } from "vitest"\n\nit("%s", () => {\n\t%s\n})\n' "$2" "$3" >"packages/board/test/$1.test.ts"
	oxfmt "packages/board/test/$1.test.ts" >/dev/null
}
FIRST="the first use of a workspace"
MERGED="never change once merged"
suite FirstUse "$FIRST" ""
suite Migrations "$MERGED" ""
oxfmt >/dev/null
git init -q
git add -A
git -c user.name=test -c user.email=test@example.org commit -qm base

bun tools/quick.ts >.git/output 2>&1 || {
	cat .git/output
	exit 1
}
grep -q '^Quick check well in .*Not checked: types, ' .git/output

# red <part> <what it says>...: the check fails by that part alone, says each, and the fault is taken back
red() {
	local part=$1 said
	shift
	if bun tools/quick.ts >.git/output 2>&1; then
		echo "$part was not found wrong" >&2
		exit 1
	fi
	for said in "Quick check failed in [0-9]* s: $part. Not checked: types, " "$@"; do
		grep -q -- "$said" .git/output || {
			echo "$part did not say: $said" >&2
			cat .git/output >&2
			exit 1
		}
	done
	git reset -q --hard
	git clean -qfd
}

echo 'export   const one = 1' >packages/board/src/One.ts
red format 'packages/board/src/One.ts' 'What to do: bun run format'

echo 'export const one = () => lost' >packages/board/src/One.ts
red 'names and circles' "One.ts:1:.*'lost' is not defined"

echo 'import { late } from "./Late.ts"

export const one = late + 1' >packages/board/src/One.ts
echo 'import { one } from "./One.ts"

export const late = one + 1' >packages/board/src/Late.ts
red 'names and circles' 'One.ts:1:.*cycle'

# as a merge leaves it: renamed here, and still asked for by its old name there
echo 'export const uno = 1' >packages/board/src/One.ts
echo 'import { uno } from "@kira/board/One"

export const three = uno' >apps/one/src/Three.ts
echo 'import { three } from "./Three.ts"
import { two } from "./Two.ts"

two(three)' >apps/one/src/main.ts
red imports 'apps/one/src/Two.ts:1: No matching export in "packages/board/src/One.ts" for import "one"'

git rm -q --cached packages/board/src/One.ts
rm packages/board/src/One.ts
red imports 'apps/one/src/Two.ts:1: Could not resolve: "@kira/board/One"'

echo 'export const one = 1
export const spare = 2' >packages/board/src/One.ts
red 'unused exports' 'packages/board/src/One.ts:2 spare'

suite FirstUse "$FIRST" 'throw new Error("no such column: gone")'
red "the board's first use and its migrations" 'no such column: gone'

suite Migrations "$MERGED" 'throw new Error("entry 3 changed after it was merged")'
red "the board's first use and its migrations" 'entry 3 changed after it was merged'

# a renamed test is not run, and that is no pass
suite Migrations "stay as they are" ""
red "the board's first use and its migrations" "No test is called \"$MERGED\""

# nor is a machine with nothing installed
rm node_modules
if bun tools/quick.ts >.git/output 2>&1; then
	exit 1
fi
grep -q 'run bun install' .git/output
