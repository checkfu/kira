import { Refused } from "@kira/board/Refused"
import { AsyncResult } from "effect/reactivity"
import { assert, describe, it } from "vitest"
import { unread } from "../src/design/FileUnread.ts"

describe("why a file's page has no canvas to draw", () => {
	const here = AsyncResult.success({})
	const waiting = AsyncResult.initial()
	const gone = AsyncResult.fail(new Refused({ tag: "NotFound", message: "No such file." }))
	const down = AsyncResult.fail("offline")

	it("is still loading until a read fails", () => {
		assert.strictEqual(unread(waiting, waiting), "loading")
		assert.strictEqual(unread(here, waiting), "loading")
	})
	it("is no such file when the board says so of the file or of its canvas", () => {
		assert.strictEqual(unread(gone, waiting), "none")
		assert.strictEqual(unread(here, gone), "none")
		// the file is gone, whatever else failed beside it
		assert.strictEqual(unread(gone, down), "none")
	})
	it("is a read to try again for any other failure", () => {
		assert.strictEqual(unread(down, waiting), "failed")
		assert.strictEqual(unread(here, down), "failed")
	})
})
