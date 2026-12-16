import { assert, describe, it } from "vitest"
import { pageMessages } from "../src/design/DesignPageMessages.ts"
import { stageMessages } from "../src/design/StageTypes.ts"

describe("the design page's messages", () => {
	it("have names the stage's do not: one named alike takes its place, and a drag then fails", () => {
		const named = new Set(Object.keys(stageMessages))
		assert.deepStrictEqual(
			Object.keys(pageMessages).filter((name) => named.has(name)),
			[],
		)
	})
})
