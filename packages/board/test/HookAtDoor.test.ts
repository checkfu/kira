import { assert, describe, it } from "vitest"
import {
	AUTOMATION_HOOK_MOST,
	GITHUB_HOOK_MOST,
	hookAtDoor,
	WATCH_DELIVERY_MOST,
} from "../src/HookSecret.ts"

// A webhook as the public door meets it: what is turned away before the workspace hears anything.

const SECRET = "a".repeat(64)
const github = { method: "POST", path: "/api/code/github", length: "120", signed: true }
const automation = {
	method: "POST",
	path: `/api/hooks/automation/a1/${SECRET}`,
	length: "120",
	signed: false,
}
const refusedAs = (call: Parameters<typeof hookAtDoor>[0]) => {
	const met = hookAtDoor(call)
	return met._tag === "Refused" ? met.status : met._tag
}

describe("a webhook at the door", () => {
	it("passes a signed delivery from the code host, and an automation's at its address", () => {
		assert.strictEqual(refusedAs(github), "Pass")
		assert.strictEqual(refusedAs(automation), "Pass")
		// an automation's secret is its proof: it carries no signature
		assert.strictEqual(refusedAs({ ...automation, signed: true }), "Pass")
	})

	it("leaves every other path to the door's own routes", () => {
		for (const path of ["/mcp", "/dump", "/authorize", "/api/code/github/more", "/api/rpc", "/"]) {
			assert.strictEqual(refusedAs({ ...github, path }), "NotAHook", path)
		}
	})

	it("turns away anything but POST", () => {
		assert.strictEqual(refusedAs({ ...github, method: "GET" }), 405)
		assert.strictEqual(refusedAs({ ...automation, method: "PUT" }), 405)
	})

	it("turns away a delivery that does not say how much it weighs, or weighs too much", () => {
		assert.strictEqual(refusedAs({ ...github, length: null }), 411)
		assert.strictEqual(refusedAs({ ...github, length: "lots" }), 411)
		assert.strictEqual(refusedAs({ ...github, length: "-1" }), 411)
		assert.strictEqual(refusedAs({ ...github, length: String(GITHUB_HOOK_MOST) }), "Pass")
		assert.strictEqual(refusedAs({ ...github, length: String(GITHUB_HOOK_MOST + 1) }), 413)
		assert.strictEqual(refusedAs({ ...automation, length: String(AUTOMATION_HOOK_MOST) }), "Pass")
		assert.strictEqual(refusedAs({ ...automation, length: String(AUTOMATION_HOOK_MOST + 1) }), 413)
	})

	it("turns away a delivery from the code host with no signature", () => {
		assert.strictEqual(refusedAs({ ...github, signed: false }), 401)
	})

	it("finds nothing at an automation's prefix that is not an address", () => {
		for (const rest of ["", "a1", "a1/short", `a1/${SECRET}/more`, `a1/${"A".repeat(64)}`]) {
			assert.strictEqual(
				refusedAs({ ...automation, path: `/api/hooks/automation/${rest}` }),
				404,
				rest,
			)
		}
	})

	// a bot's watch has an address of an automation's shape, with its own id first: what is delivered
	// to it is handed to a bot whole, so it may weigh 16 KB, not an automation's 256
	it("turns away a delivery to a bot's watch that weighs more than 16 KB", () => {
		const watch = {
			...automation,
			path: `/api/hooks/automation/watch_abcdefgh12/${SECRET}`,
		}
		assert.strictEqual(WATCH_DELIVERY_MOST, 16 * 1024)
		assert.strictEqual(refusedAs(watch), "Pass")
		assert.strictEqual(refusedAs({ ...watch, length: String(WATCH_DELIVERY_MOST) }), "Pass")
		assert.strictEqual(refusedAs({ ...watch, length: String(WATCH_DELIVERY_MOST + 1) }), 413)
		// an automation's own is as it was
		assert.strictEqual(
			refusedAs({ ...automation, length: String(WATCH_DELIVERY_MOST + 1) }),
			"Pass",
		)
		// and it is still found by its address alone, wrong or missing secrets as before
		assert.strictEqual(
			refusedAs({ ...watch, path: "/api/hooks/automation/watch_abcdefgh12/short" }),
			404,
		)
	})
})
