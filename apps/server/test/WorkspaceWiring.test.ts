import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// What the Workspace gives the board's handlers beyond the board itself. Each is optional in the
// handlers' type, so a merge that drops one still compiles, and the call it serves answers "this
// workspace has no agent service" in production. SEEN: a merge dropped the two that serve
// "Try this step" and an app's actions, and nothing failed.

const source = readFileSync(new URL("../src/Workspace.ts", import.meta.url), "utf8")

describe("the workspace's handler wiring", () => {
	it("gives the handlers what tries a step and lists an app's actions", () => {
		for (const name of ["testStep", "catalogActions"]) {
			assert.match(source, new RegExp(`\\b${name}: \\(`, "u"), `${name} is not wired`)
		}
	})
})
