import { makeBoard } from "@kira/board/Board"
import { Option } from "effect"
import { assert, describe, it } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { SCENES, seeded } from "../scenes/index.ts"
import { AppRoute, designHref } from "../src/routes.ts"

// `bun run look` moves a scene to a running workspace as a backup: each has to survive that, and to
// name a page the app has.

describe("the scenes a page is looked at with", () => {
	for (const [name, scene] of SCENES) {
		it(`${name} goes into an empty workspace whole, and has a page`, () => {
			const held = seeded(makeBoard(memory()), [scene]).backup()
			const other = makeBoard(memory())
			other.restore(held)
			assert.deepStrictEqual(other.backup(), held)
			const page = Option.getOrUndefined(AppRoute.parse(scene.path))
			assert.notInclude([undefined, "NotFound"], page?._tag)
		})
	}

	it("all go into one workspace together", () => {
		const board = seeded(makeBoard(memory()), [...SCENES.values()])
		assert.sameMembers(
			board.docs.list({ kind: "design" }).map((doc) => designHref(doc.id)),
			[...SCENES.values()].map((scene) => scene.path).filter((path) => path.startsWith("/design/")),
		)
	})
})
