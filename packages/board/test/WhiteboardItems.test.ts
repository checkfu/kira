import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { ITEM_BYTES, ITEMS } from "../src/WhiteboardItems.ts"
import { memory } from "./sqlite.ts"

// The whiteboard library: shapes put aside to use again, the same for everyone.

const ada = (at = 10) => person("ada@example.com", at)
const bea = (at = 10) => person("bea@example.com", at)
const box = { id: "a", kind: "rect", parent: null, x: 1 }

const refusedAs = (work: () => void): string => {
	try {
		work()
	} catch (error) {
		if (isRefused(error)) {
			return `${error.tag}: ${error.message}`
		}
		throw error
	}
	return "not refused"
}

describe("the whiteboard library", () => {
	it("holds what anyone adds, the newest first, and puts back what was taken out", () => {
		const { whiteboardItems: items } = makeBoard(memory())
		const names = () => items.list().map((each) => each.name)
		items.add({ id: "one", name: "Login", shapes: [box] }, ada(1))
		items.add({ id: "two", name: "Server", shapes: [box] }, bea(2))
		// sent again it is there once
		items.add({ id: "two", name: "Server", shapes: [box] }, bea(3))
		assert.deepStrictEqual(names(), ["Server", "Login"])
		assert.deepStrictEqual(items.list()[1], {
			id: "one",
			name: "Login",
			shapes: [box],
			createdBy: "ada@example.com",
			createdAt: 1,
		})
		items.rename("one", "Sign in", bea())
		assert.deepStrictEqual(names(), ["Server", "Sign in"])
		items.rename("one", "Login", ada())
		items.archive("one", true, bea())
		assert.deepStrictEqual(names(), ["Server"])
		items.archive("one", false, bea())
		assert.deepStrictEqual(names(), ["Server", "Login"])
	})

	it("says why an item can't be kept, and keeps nothing of it", () => {
		const { whiteboardItems: items } = makeBoard(memory())
		const added = (shapes: Parameters<typeof items.add>[0]["shapes"]) =>
			refusedAs(() => items.add({ id: "x", name: "X", shapes }, ada()))
		assert.match(added([]), /^BadInput: There is nothing/u)
		assert.match(added([box, { id: "p", kind: "image" }]), /^BadInput: A picture/u)
		assert.match(added([{ ...box, text: "x".repeat(ITEM_BYTES) }]), /^BadInput: That is too large/u)
		assert.match(
			refusedAs(() => items.archive("x", true, ada())),
			/^NotFound/u,
		)
		for (let at = 0; at < ITEMS; at++) {
			items.add({ id: `i${at}`, name: "I", shapes: [box] }, ada(at))
		}
		assert.match(added([box]), /^TooMany/u)
		assert.strictEqual(items.list().length, ITEMS)
	})
})
