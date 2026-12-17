import { assert, describe, it } from "vitest"
import { backup } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import { hearingOf, HOST_HOOK_EVENTS } from "../src/HostHook.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const SECRET = "whsec_c2lnbmluZyBzZWNyZXQgdGhhdCBpcyBsb25nIGVub3VnaA=="

// KIR-520: whether kira hears from the agent service as sessions move, as one named state.
describe("how kira stands with the agent service's webhook", () => {
	it("is one state: off, waiting for a first call, hearing, or missed", () => {
		assert.strictEqual(hearingOf(undefined), "off")
		assert.strictEqual(hearingOf({ heardAt: null, missedAt: null }), "waiting")
		assert.strictEqual(hearingOf({ heardAt: 5, missedAt: null }), "hearing")
		// a call missing was found after the last one heard: asked about as often as before, until one comes
		assert.strictEqual(hearingOf({ heardAt: 5, missedAt: 9 }), "missed")
		assert.strictEqual(hearingOf({ heardAt: 12, missedAt: 9 }), "hearing")
	})

	it("is kept by the board: registered, heard, found missing, heard again, taken away", () => {
		const board = makeBoard(memory())
		const hook = board.hostHook
		assert.strictEqual(hook.hearing(), "off")
		// a miss before any call was heard says nothing: there was no hearing to lose
		hook.missed(1)
		assert.strictEqual(hook.hearing(), "off")
		hook.register("wh_1", SECRET, "https://kira.example/api/code/github", 10)
		assert.deepStrictEqual(hook.shown(), { state: "waiting", registeredAt: 10, heardAt: null })
		hook.missed(11)
		assert.strictEqual(hook.hearing(), "waiting")
		hook.heard(20)
		assert.strictEqual(hook.hearing(), "hearing")
		hook.missed(30)
		assert.strictEqual(hook.hearing(), "missed")
		hook.heard(40)
		assert.strictEqual(hook.hearing(), "hearing")
		hook.forget()
		assert.strictEqual(hook.hearing(), "off")
		assert.isUndefined(hook.secret())
	})

	it("asks the agent service for what a session does, nothing more", () => {
		assert.deepStrictEqual(HOST_HOOK_EVENTS, [
			"session.status_run_started",
			"session.status_idled",
			"session.status_terminated",
			"session.outputs_recorded",
		])
	})

	it("keeps the signing secret out of what the screens read and out of every backup", () => {
		const sql = memory()
		const board = makeBoard(sql)
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.hostHook.register("wh_1", SECRET, "https://kira.example/api/code/github", 10)
		assert.notInclude(JSON.stringify(board.hostHook.shown()), SECRET)
		assert.notInclude(JSON.stringify(board.hostHook.registered()), SECRET)
		// the workspace's own backup, and one a person takes of what they may read
		const row = sql.all("SELECT secret FROM host_hook")
		assert.include(JSON.stringify(row), SECRET, "it is kept, here in the workspace's own database")
		assert.notInclude(JSON.stringify(backup(sql)), SECRET)
		assert.notInclude(JSON.stringify(backup(sql, ADA)), SECRET)
		assert.isUndefined(backup(sql).tables["host_hook"])
	})
})
