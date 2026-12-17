import { readFileSync } from "node:fs"

// Every package's tests start here (`globalSetup` in its vitest.config.ts). An older Node takes the
// test database's limits (sqlite.ts) without a word and leaves them out: the tests of the limits
// then fail with no reason given, and every other test runs without them.

const partsOf = (version: string): ReadonlyArray<number> => version.trim().split(".").map(Number)

/** Why `running` can't run the tests, in a line; undefined when it is `wanted` or newer. */
export const nodeRefusal = (running: string, wanted: string): string | undefined => {
	const has = partsOf(running)
	const needs = partsOf(wanted)
	const at = needs.findIndex((part, place) => part !== has[place])
	return at === -1 || (has[at] ?? 0) > (needs[at] ?? 0)
		? undefined
		: `kira's tests need Node ${wanted.trim()} or newer (.node-version): this is Node ${running}.`
}

export const wantedNode = readFileSync(new URL("../../../.node-version", import.meta.url), "utf8")

export default () => {
	const refusal = nodeRefusal(process.versions.node, wantedNode)
	if (refusal !== undefined) {
		// said and ended here: thrown, the line is lost in the runner's own stack
		process.stderr.write(`${refusal}\n`)
		process.exit(1)
	}
}
