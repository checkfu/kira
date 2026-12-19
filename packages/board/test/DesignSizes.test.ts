import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { NOT_A_SIZE, refusedValue } from "../src/StyleValues.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const notASize = (prop: string, value: string) => refusedValue(prop, value) === NOT_A_SIZE

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

// SEEN (KIR-1325): W took "-50" and "abc" and wrote them as the frame's width; the browser dropped
// them and the frame went from the canvas. A size that can't be drawn is turned away.
describe("a layer's size", () => {
	it("is a length of 0 or more, a size's word, a function or a token", () => {
		for (const fine of [
			"240px",
			"0",
			"50%",
			"12.5rem",
			"auto",
			"fit-content",
			"var(--size-4)",
			"calc(100% - 8px)",
		]) {
			assert.isFalse(notASize("width", fine), fine)
		}
		assert.isFalse(notASize("max-width", "none"))
		for (const wrong of ["-50px", "abc", "50", "none", "12 px", "red"]) {
			assert.isTrue(notASize("width", wrong), wrong)
		}
		assert.isFalse(notASize("color", "abc"))
	})

	it("refuses through the door one that can't be drawn, saying what a size takes, and keeps the one it had", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.bots.connect(CLAUDE, "Claude", person(ADA, 1), { trusted: true })
		let ids = 0
		const call: DoorCall = {
			actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: 1_800_000_000_000 },
			link: (path) => `https://app.example${path}`,
			newId: (type) => `${type}_${(ids += 1)}`,
		}
		const { act } = makeDoor(board, false)
		let keys = 0
		const run = (command: Parameters<typeof act>[0]["command"], input: unknown) =>
			act({ command, input, key: `k${(keys += 1)}` }, call)
		const design = run("DesignCreate", { title: "Sizes" }).doc?.id ?? ""
		run("DesignDraw", { design, html: `<div style="width: 200px; height: 100px"></div>` })
		const frame =
			[...board.designs.canvas(design).layers.values()].find((each) => each.parent === null)?.id ??
			""
		for (const width of ["abc", "-50px"]) {
			const result = answering(() => {
				run("DesignChange", { design, layer: frame, styles: { width } })
			})
			assert.isTrue(Result.isFailure(result), width)
			const reason = Result.isFailure(result) ? result.failure.reason : ""
			assert.include(reason, `width: ${width}`)
			assert.include(reason, NOT_A_SIZE)
		}
		assert.strictEqual(board.designs.canvas(design).layers.get(frame)?.styles.get("width"), "200px")
	})
})
