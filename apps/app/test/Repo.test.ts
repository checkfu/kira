import { execSync } from "node:child_process"
import { assert, describe, it } from "vitest"

// The repository keeps source, tests and docs. Pictures people took while checking a screen
// belong on the pull request that shows them, not in the repo: they are big, they are binary,
// and nothing here reads them.

/** Pictures a page may load for real: the app's own public files, and the design goldens the
 * goldens workflow compares against. */
const SANCTIONED = /^(?:apps\/app\/public\/|scenes\/goldens\/)/u

const tracked = execSync("git ls-files", { encoding: "utf8" })
	.split("\n")
	.filter((line) => line !== "")

describe("the repository", () => {
	it("keeps no picture files outside the app's own public files", () => {
		const pictures = tracked.filter(
			(path) => /\.(png|webp|jpe?g|gif|avif|ico)$/iu.test(path) && !SANCTIONED.test(path),
		)
		assert.deepStrictEqual(pictures, [])
	})
})
