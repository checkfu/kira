import { assert, describe, it } from "vitest"
import { NO_APPS } from "../src/AutomationDefinition.ts"

// What a step that calls a connected app says when kira holds none: where to connect one, and
// that something in kira is a step of its own, not a bot's doing.

describe("the words for a workspace with no connected apps", () => {
	it("say where to connect one and where kira's own actions are, and no longer send a person to a bot", () => {
		assert.include(NO_APPS, "Connections")
		assert.include(NO_APPS, "step menu")
		assert.notInclude(NO_APPS, "agent step")
	})
})
