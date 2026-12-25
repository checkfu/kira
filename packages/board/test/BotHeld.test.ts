import { assert, describe, it } from "vitest"
import { isHeldBack } from "../src/BotHeld.ts"
import type { BotHeld } from "../src/BotHeld.ts"

// What a bot asks to do on its person's machine that they said no to already.

const NOTHING: BotHeld = { toolsOff: [], sites: [] }
const command = { kind: "execute", input: "ls" }
const page = (address: string) => ({ kind: "fetch", input: `${address} {"prompt":"Sum it up"}` })

describe("what a bot is held to on a machine", () => {
	it("refuses each command and each change to a file once its computer is off, and no reading", () => {
		const off: BotHeld = { ...NOTHING, toolsOff: ["computer"] }
		for (const kind of ["execute", "edit", "delete", "move"]) {
			assert.isTrue(isHeldBack(off, { kind, input: "" }), kind)
			assert.isFalse(isHeldBack(NOTHING, { kind, input: "" }), kind)
		}
		for (const kind of ["read", "search", "other", "fetch", undefined]) {
			assert.isFalse(isHeldBack(off, { kind, input: "" }), kind)
		}
	})

	it("refuses every page once the web is off, and else a page of a website they blocked", () => {
		assert.isTrue(isHeldBack({ ...NOTHING, toolsOff: ["web"] }, page("https://news.test")))
		assert.isFalse(isHeldBack({ ...NOTHING, toolsOff: ["web"] }, command))
		const sites: BotHeld = {
			...NOTHING,
			sites: [
				{ host: "example.com", says: "block" },
				{ host: "docs.example.com", says: "allow" },
				{ host: "bank.test", says: "ask" },
			],
		}
		assert.isTrue(isHeldBack(sites, page("https://www.example.com/a")))
		assert.isTrue(
			isHeldBack(sites, { kind: "fetch", input: 'news {"url":"https://shop.example.com/"}' }),
		)
		for (const address of [
			"https://docs.example.com/x",
			"https://bank.test",
			"https://news.test",
		]) {
			assert.isFalse(isHeldBack(sites, page(address)), address)
		}
		// no address, or one that can't be made out, is asked of its person
		assert.isFalse(isHeldBack(sites, { kind: "fetch", input: "the news" }))
		assert.isFalse(isHeldBack(sites, { kind: "fetch", input: "https://" }))
	})
})
