import { assert, describe, it } from "vitest"
import { fellBackWords } from "../src/FellBackWords.ts"

// KIR-1476: how a worktree that began where its folder stands says why, word for word

describe("a worktree that did not begin where it was asked to", () => {
	it("says why, and from where it began", () => {
		assert.strictEqual(
			fellBackWords({ why: "not_found", name: "release/2" }),
			"Started from where its folder stands: release/2 is nowhere on origin or on that machine.",
		)
		assert.strictEqual(
			fellBackWords({ why: "origin_unreachable", name: "release/2" }),
			"Started from release/2 as it stands on that machine: origin could not be reached for it.",
		)
		assert.strictEqual(
			fellBackWords({ why: "bad_name" }),
			"Started from where its folder stands: what was asked for is not a branch name.",
		)
		assert.strictEqual(
			fellBackWords({ why: "bad_number" }),
			"Started from where its folder stands: what was asked for is not a pull request's number.",
		)
		assert.strictEqual(
			fellBackWords({ why: "a_newer_reason" }),
			"Started from where its folder stands, not where it was asked to.",
		)
	})
})
