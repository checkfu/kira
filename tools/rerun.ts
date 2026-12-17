// What a change to one of these does to every test of a package, though no test imports it.
// `vitest --changed` follows imports and nothing else (tools/changed-tests.sh), so a change to the
// lockfile, a compiler setting, the Node version or the selection script itself ran almost no
// tests. Each package's vitest.config.ts adds these, and its own tsconfig.json, to vitest's own
// list (a package.json, a vitest or vite config), which already covers the root's package.json.
//
// Absolute, because vitest matches them against the absolute paths of the files that changed.

const at = (path: string) => new URL(`../${path}`, import.meta.url).pathname

export const RERUN_ON_ROOT: ReadonlyArray<string> = [
	"bun.lock",
	"tsconfig.json",
	".node-version",
	"tools/changed-tests.sh",
].map(at)
