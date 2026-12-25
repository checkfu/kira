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

	// with no page open nothing else sets the alarm: the hook that only told the pages left an
	// automation on a merged pull request waiting for the next unrelated change
	it("sets the alarm after a pull request's delivery, as after an automation's own", () => {
		assert.match(source, /Effect\.ensuring\(hook, settled\)/u)
		assert.match(source, /Effect\.ensuring\(automationHook\(path\), settled\)/u)
	})

	// a public link made just now may be the first to end: with no alarm set for it, what it kept of
	// its page would stay until something else woke the workspace
	it("sets the alarm after a call that changes a public link, and not after one that reads them", () => {
		const [, after = ""] = source.split("const linked = yield* linkRoutes")
		const [answered = ""] = after.split("return linked.value")
		assert.match(answered, /if \(request\.method !== "GET"\) \{\s*yield\* scheduler\.wake\s*\}/u)
	})
})
