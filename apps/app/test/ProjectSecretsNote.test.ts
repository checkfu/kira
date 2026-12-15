import { assert, describe, it } from "vitest"
import { SECRETS_NOTE } from "../src/ProjectSecretsForm.ts"

// A secret saved on a project whose network lists hosts reaches a machine only when one of its hosts is
// listed: the service leaves it out otherwise, and said nothing. The words say it where it is saved.

describe("the note on a project's secrets", () => {
	it("says that a network that lists hosts holds a secret back unless one of its hosts is listed", () => {
		assert.include(SECRETS_NOTE, "reaches the machine only if one of its hosts is listed")
	})
})
