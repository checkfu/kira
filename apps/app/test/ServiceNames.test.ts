import { globSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { assert, describe, it } from "vitest"

// The app's services are kept by name in one map: two of one name are one service, whichever came
// last. SEEN: "kira/RemoveSecret" was both an automation's secret's removal and a project's, so
// either page's Remove would have run the one the app was given last.

const SRC = join(import.meta.dirname, "../src")
const NAMED = /Service<[^()]*>\(\)\(\s*"(kira\/[^"]+)"/gu

describe("the app's services", () => {
	it("have a name each", () => {
		const names = globSync("**/*.ts", { cwd: SRC }).flatMap((file) =>
			Array.from(readFileSync(join(SRC, file), "utf8").matchAll(NAMED), (found) => found[1]),
		)
		// the matcher reads what it is meant to
		assert.isAbove(names.length, 100)
		assert.deepStrictEqual(
			names.filter((name, at) => names.indexOf(name) !== at),
			[],
		)
	})
})
