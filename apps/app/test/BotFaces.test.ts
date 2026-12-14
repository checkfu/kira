import { assert, describe, it } from "vitest"
import { FACES, faceIn, faceMark, faceOf, faceWords } from "../src/bots/Face.ts"

// A bot's face is the kit's persona: a shape in a color. It is kept in the bot's stored mark, and a
// bot whose mark is not a face (one made when a mark was an emoji) gets one fixed by its id.

/** The face of a bot made when a mark was an emoji. */
const old = (id: string) => faceOf({ id, emoji: "🦊" })

describe("a bot's face", () => {
	it("is kept in its mark, which the board takes: sixteen characters at most", () => {
		for (const face of FACES) {
			const mark = faceMark(face)
			assert.isAtMost(mark.length, 16)
			assert.deepStrictEqual(faceIn(mark), face)
		}
	})

	it("offers eight to choose from, no two alike in shape or in color", () => {
		assert.lengthOf(FACES, 8)
		assert.lengthOf(new Set(FACES.map((face) => face.shape)), 8)
		assert.lengthOf(new Set(FACES.map((face) => face.color)), 8)
	})

	it("is the one its mark names", () => {
		assert.deepStrictEqual(faceOf({ id: "bot_1", emoji: "drop-blue" }), {
			shape: "drop",
			color: "blue",
		})
	})

	it("is fixed by its id when its mark is not a face, the same each time and not one for all", () => {
		assert.deepStrictEqual(old("bot_1"), old("bot_1"))
		const seen = new Set(
			["bot_a", "bot_b", "bot_c", "bot_d", "bot_e", "bot_f"].map((id) => faceMark(old(id))),
		)
		assert.isAbove(seen.size, 1)
		assert.isUndefined(faceIn("🦊"))
		assert.isUndefined(faceIn("drop-plaid"))
	})

	it("is said in words for a picker", () => {
		assert.strictEqual(faceWords({ shape: "blob", color: "orange" }), "Orange blob")
	})
})
