import { assert, describe, it } from "vitest"
import { QUIET_AFTER_MS } from "../src/AtWork.ts"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const PICTURE = new Uint8Array([1, 2, 3])

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.docs.create({ id: "d1", title: "Checkout", kind: "design" }, person(ADA, 1), "d1")
	const page = board.designs.html("d1")[0]?.id ?? ""
	const draw = (html: string, at: number) =>
		board.designs.paste("d1", { page }, html, person(ADA, at), `paste:${at}`)
	const listed = () => board.docs.list({ kind: "design" })[0]?.thumb
	return { board, draw, listed, thumbs: board.designThumbs }
}

describe("a design's small picture", () => {
	it("is due once the design has been quiet, and again only after it changes", () => {
		const { board, draw, listed, thumbs } = setUp()
		draw('<div style="width: 390px; height: 800px"></div>', 1000)
		assert.deepStrictEqual(thumbs.due(), [{ design: "d1", at: 1000 + QUIET_AFTER_MS }])
		assert.isNull(listed())
		const asked = thumbs.asked("d1")
		assert.ok(asked !== undefined)
		const before = board.pulse()
		thumbs.keep("d1", asked.mark, "image/webp", PICTURE)
		assert.isAbove(board.pulse(), before)
		assert.deepStrictEqual(thumbs.due(), [])
		assert.strictEqual(listed(), asked.mark)
		assert.deepStrictEqual(thumbs.get("d1")?.bytes, PICTURE)
		draw('<div style="width: 100px; height: 100px"></div>', 2000)
		assert.lengthOf(thumbs.due(), 1)
		// the older one is shown until the newer comes
		assert.strictEqual(listed(), asked.mark)
	})

	it("is the top of the first frame, no wider than a card", () => {
		const { draw, thumbs } = setUp()
		draw('<div style="width: 1920px; height: 4000px"></div>', 1000)
		draw('<div style="width: 390px; height: 800px"></div>', 2000)
		const look = thumbs.asked("d1")?.look
		assert.strictEqual(look?.scale, 0.25)
		assert.deepStrictEqual(look?.region, { x: 0, y: 0, width: 1920, height: 1440 })
	})

	it("is not asked for again when there is nothing to draw, or the design is put away", () => {
		const { board, draw, listed, thumbs } = setUp()
		draw('<div style="width: 390px; height: 800px"></div>', 1000)
		const { layers } = board.designs.edit("d1", 0, [], person(ADA, 1500))
		board.designs.change(
			"d1",
			layers.map(({ id }) => ({
				_tag: "SetLayer" as const,
				id: `r:${id}`,
				layer: id,
				slot: "deleted" as const,
				value: "1",
			})),
			person(ADA, 2000),
			"r",
		)
		assert.lengthOf(thumbs.due(), 1)
		assert.isUndefined(thumbs.asked("d1"))
		assert.deepStrictEqual(thumbs.due(), [])
		assert.isNull(listed())
		assert.isUndefined(thumbs.get("d1"))
		draw('<div style="width: 390px; height: 800px"></div>', 3000)
		board.docs.edit("d1", "archived", false, true, person(ADA, 3001), "away")
		assert.deepStrictEqual(thumbs.due(), [])
	})
})
