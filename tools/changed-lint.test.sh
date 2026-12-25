#!/bin/bash
set -eu
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
mkdir "$root/tools" "$root/bin"
cp tools/ci.sh "$root/tools"
touch "$root/tools/changed-lint.test.sh" "$root/tools/changed-tests.test.sh" "$root/tools/changed.test.sh" "$root/tools/quick.test.sh"
cp tools/changed-lint.sh "$root/tools"
cd "$root"
export PATH="$root/bin:$PATH" PR_BASE_SHA=missing
cat >bin/bun <<'STUB'
#!/bin/bash
if [ "$1" = x ]; then
	shift 7
	printf '%s\0' "$@" >> seen
	exit "${LINT_STATUS:-0}"
fi
STUB
printf '#!/bin/bash\nexit 1\n' >bin/gh
chmod +x bin/*
git init -q
commit() {
	git add -A -- '*.ts' '*.tsx' '*.md'
	git -c user.name=test -c user.email=test@example.org commit -qm test
}
lane() {
	rm -f seen
	bash tools/ci.sh "types, lint, conformance" >log 2>&1
}
if lane; then echo "Missing comparison passed"; exit 1; fi
touch old.ts deleted.ts keep.tsx readme.md
commit
PR_BASE_SHA=$(git rev-parse HEAD)
lane
test ! -e seen
echo docs >readme.md
commit
lane
test ! -e seen
git mv old.ts "renamed file.ts"
git rm -q deleted.ts
touch ./-flag.ts $'line\nbreak.ts'
echo changed >keep.tsx
touch code{1..350}.ts
commit
lane
git ls-files -z -- '*.ts' '*.tsx' >expected
cmp expected seen
if LINT_STATUS=1 lane; then echo "Lint failure passed"; exit 1; fi
cat >bin/git <<'STUB'
#!/bin/bash
printf 'partial.ts\0'
exit 1
STUB
chmod +x bin/git
if lane; then echo "Partial comparison passed"; exit 1; fi
test ! -e seen
