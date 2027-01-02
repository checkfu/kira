import { assert, describe, it } from "vitest"
import { chatMenu } from "../src/bots/ChatMenu.ts"
import type { ChatMenuState } from "../src/bots/ChatMenu.ts"

// What a chat's header keeps in its More menu, by what the chat is.

const base: ChatMenuState = {
	narrow: false,
	main: false,
	ended: false,
	archived: false,
	exportable: false,
	browser: null,
}

const said = (state: Partial<ChatMenuState>) =>
	chatMenu({ ...base, ...state }).map((entry) => (entry._tag === "Item" ? entry.label : "—"))

/** What opens beside the conversation, first in every menu. */
const PANELS = ["Library", "Commands"]

describe("a chat's More menu", () => {
	it("holds Archive for an earlier chat, and Export once there is something to save", () => {
		assert.deepStrictEqual(said({}), [...PANELS, "—", "Archive"])
		assert.deepStrictEqual(said({ exportable: true }), [...PANELS, "—", "Export", "Archive"])
	})

	it("holds Earlier conversations and Reset for the bot's one conversation, never Archive", () => {
		assert.deepStrictEqual(said({ main: true, exportable: true }), [
			...PANELS,
			"Settings",
			"—",
			"Earlier conversations",
			"Export",
			"Reset conversation",
		])
	})

	it("keeps nothing to put away in a chat that is put away, or whose bot has gone", () => {
		assert.deepStrictEqual(said({ archived: true }), PANELS)
		assert.deepStrictEqual(said({ ended: true, exportable: true }), [...PANELS, "—", "Export"])
		assert.deepStrictEqual(said({ ended: true, main: true }), [
			...PANELS,
			"—",
			"Earlier conversations",
		])
	})

	it("holds on a phone what the row has no room for, set apart by a line", () => {
		assert.deepStrictEqual(said({ narrow: true, main: true, browser: "Watch the browser" }), [
			"Watch the browser",
			"Library",
			"Commands",
			"Settings",
			"—",
			"Earlier conversations",
			"Reset conversation",
		])
		assert.deepStrictEqual(said({ narrow: true, ended: true }), ["Library", "Commands"])
	})

	it("holds Call on a phone, by what a press would do, where the bot can be called", () => {
		assert.strictEqual(said({ narrow: true, call: "Call" })[0], "Call")
		assert.strictEqual(said({ narrow: true, call: "End call" })[0], "End call")
		assert.notInclude(said({ narrow: true, call: null }), "Call")
		assert.notInclude(said({ call: "Call" }), "Call")
	})

	it("holds Add a bot where one may be added", () => {
		assert.include(said({ main: true, addBot: true }), "Add a bot")
		assert.notInclude(said({ main: true }), "Add a bot")
	})
})
