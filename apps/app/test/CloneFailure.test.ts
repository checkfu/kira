import { assert, describe, it } from "vitest"
import { failureSaid } from "../src/CloneFailure.ts"

// SEEN on a fresh stage: a workspace on a repository that does not exist answered with git's login prompt.
describe("what a failed session says", () => {
	it("says a repository that could not be read is wrong or private, with its address", () => {
		const said = failureSaid(
			"Could not clone https://github.com/octocat/nope: fatal: could not read Username for 'https://github.com': No such device or address (Exit code 128)",
		)
		assert.include(said, "kira could not open https://github.com/octocat/nope.")
		assert.include(said, "private")
		assert.notInclude(said, "Username")
	})

	it("leaves every other failure as it was said", () => {
		const other = "Could not clone https://github.com/a/b: fatal: unable to access: timeout"
		assert.strictEqual(failureSaid(other), other)
		assert.strictEqual(failureSaid("The model refused."), "The model refused.")
	})
})
