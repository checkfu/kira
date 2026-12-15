import { assert, it } from "vitest"
import { runsAsWords } from "../src/AutomationWords.ts"

it("says a draft with no bot picked runs as nobody yet", () => {
	assert.strictEqual(runsAsWords([], ""), "nobody yet")
})
