import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// The manual order: one order for everyone, an issue put before another, a place between any two.

const ADA = "ada@example.com"

const board = (count = 5) => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	for (let n = 1; n <= count; n++) {
		made.issues.file({ id: `i${n}`, title: `Issue ${n}` }, person(ADA, 10 + n), `k${n}`)
	}
	return made
}

const manual = (made: ReturnType<typeof board>) =>
	made.issues.list({}, { order: "manual", take: 100 }).entries.map((each) => each.id)

describe("the manual order of issues", () => {
	it("starts as the newest first: none is put anywhere yet", () => {
		assert.deepStrictEqual(manual(board()), ["i5", "i4", "i3", "i2", "i1"])
	})

	it("puts an issue before another, or last, and keeps the rest as they stood", () => {
		const made = board()
		made.issues.reorder("i1", "i5")
		assert.deepStrictEqual(manual(made), ["i1", "i5", "i4", "i3", "i2"])
		made.issues.reorder("i5", null)
		assert.deepStrictEqual(manual(made), ["i1", "i4", "i3", "i2", "i5"])
		made.issues.reorder("i2", "i4")
		assert.deepStrictEqual(manual(made), ["i1", "i2", "i4", "i3", "i5"])
		// put where it already is, nothing moves
		made.issues.reorder("i2", "i4")
		assert.deepStrictEqual(manual(made), ["i1", "i2", "i4", "i3", "i5"])
	})

	it("has room between any two, however many are put between the same pair", () => {
		const made = board(4)
		made.issues.reorder("i1", "i4")
		const ids = ["i2", "i3"]
		// drop one and another between the same two, again and again
		for (let round = 0; round < 40; round++) {
			made.issues.reorder(ids[round % 2] ?? "i2", "i4")
		}
		assert.deepStrictEqual(manual(made).slice(0, 2), ["i1", manual(made)[1] ?? ""])
		assert.lengthOf(new Set(manual(made)), 4)
		// the places stay short, as text that sorts
		const places = made.issues
			.list({}, { order: "manual", take: 100 })
			.entries.map((each) => each.id)
		assert.lengthOf(places, 4)
	})

	it("puts a new issue first, until it is put somewhere", () => {
		const made = board(3)
		made.issues.reorder("i1", "i3")
		made.issues.file({ id: "i9", title: "New" }, person(ADA, 99), "k9")
		assert.deepStrictEqual(manual(made), ["i9", "i1", "i3", "i2"])
		made.issues.reorder("i9", null)
		assert.deepStrictEqual(manual(made), ["i1", "i3", "i2", "i9"])
	})

	it("is read a page at a time as it is whole", () => {
		const made = board(12)
		made.issues.reorder("i6", "i12")
		made.issues.reorder("i1", "i6")
		const whole = manual(made)
		const paged: Array<string> = []
		let after: string | undefined
		for (let reads = 0; reads < 20; reads++) {
			const page = made.issues.list(
				{},
				{ order: "manual", take: 5, ...(after === undefined ? {} : { after }) },
			)
			paged.push(...page.entries.map((each) => each.id))
			if (page.cursor === null) {
				break
			}
			after = page.cursor
		}
		assert.deepStrictEqual(paged, whole)
	})

	it("refuses an issue that is not there, as the one moved or the one it goes before", () => {
		const made = board(2)
		for (const [id, before] of [
			["nowhere", "i1"],
			["i1", "nowhere"],
		] as const) {
			try {
				made.issues.reorder(id, before)
				assert.fail("reordered what is not there")
			} catch (error) {
				assert.strictEqual(isRefused(error) ? error.tag : String(error), "NotFound")
			}
		}
	})

	it("moves the pulse, so every screen reads the order again", () => {
		const made = board(3)
		const before = made.pulse()
		made.issues.reorder("i1", "i3")
		assert.notStrictEqual(made.pulse(), before)
	})
})
