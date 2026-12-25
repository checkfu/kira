import { assert, describe, it } from "vitest"
import { LINE_HEADER, openHeaders, SESSION_HEADER, SHELL_HEADER } from "../src/Machine.ts"
import { pageLineOf } from "../src/PageLines.ts"

// The lines a page may have to a session's machine, by their paths. Who may have one is the board's to
// say (shellReach, in MachineRoutes.test.ts).

const SHELL = `shell_${"0".repeat(16)}`

describe("a page's line to a session's machine", () => {
	it("is to a shell, or to the browser of the session its path names", () => {
		const shell = pageLineOf(`/api/code/sessions/code_one/shells/${SHELL}/line`)
		assert.strictEqual(shell?.session, "code_one")
		assert.strictEqual(shell?.headers[SESSION_HEADER], "code_one")
		assert.strictEqual(shell?.headers[SHELL_HEADER], SHELL)
		const browser = pageLineOf("/api/code/sessions/code_one/browser/line")
		assert.strictEqual(browser?.session, "code_one")
		assert.deepStrictEqual(browser?.headers, openHeaders({ _tag: "Browser", session: "code_one" }))
		assert.notStrictEqual(browser?.headers[LINE_HEADER], shell?.headers[LINE_HEADER])
	})

	it("is none for any other path", () => {
		for (const path of [
			"/api/code/sessions/code_one/browser",
			"/api/code/sessions/code_one/browser/line/more",
			"/api/code/sessions/../browser/line",
			"/api/code/sessions/code_one/shells/line",
		]) {
			assert.isUndefined(pageLineOf(path), path)
		}
	})
})
