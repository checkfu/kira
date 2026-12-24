import { assert, describe, it } from "vitest"
import { groupMenu } from "../src/bots/GroupMenu.ts"

// What a conversation of several bots keeps in its menu on a phone.

const members = (count: number) =>
	Array.from({ length: count }, (_, at) => ({ bot: `agent_${at}`, name: `Bot ${at}` }))

const said = (count: number, busy = false) =>
	groupMenu({ members: members(count), busy }).map((entry) =>
		entry._tag === "Item" ? entry.label : "-",
	)

describe("a conversation's menu on a phone", () => {
	it("holds Settings, Add a bot while there is room, Put away, and each bot to take out by name", () => {
		assert.deepStrictEqual(said(2), [
			"Settings",
			"Add a bot",
			"Put away",
			"-",
			"Take Bot 0 out",
			"Take Bot 1 out",
		])
	})

	it("offers no Add a bot at six bots, and nothing to take out of one", () => {
		assert.notInclude(said(6), "Add a bot")
		assert.deepStrictEqual(said(1), ["Settings", "Add a bot", "Put away"])
	})

	it("dims what takes a bot out while a change is on its way", () => {
		const taking = groupMenu({ members: members(2), busy: true }).filter(
			(entry) => entry._tag === "Item" && entry.value.startsWith("out:"),
		)
		assert.isTrue(taking.every((entry) => entry._tag === "Item" && entry.disabled === true))
	})
})
